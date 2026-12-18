import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { LedgerKey, LedgerRepository, Receipt } from '../application/repository.js'
import { hasValidApproval } from '../domain/journal.js'
import type { Balance, Book, Entry, Period, Voucher } from '../domain/types.js'
import { schema, trialBalance } from './sqlite-schema.js'

const balanceRow = z.object({
  code: z.string(),
  name: z.string(),
  category: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
  auxiliary: z.enum(['customer', 'supplier', 'department']).nullable(),
  cash: z.union([z.literal(0), z.literal(1)]).nullable(),
  opening: z.number().int().safe(),
  debit: z.number().int().safe(),
  credit: z.number().int().safe()
})

function validateLines(entries: Entry[]) {
  let balance = 0n
  for (const line of entries) {
    if (
      ![line.debit, line.credit].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      Boolean(line.debit) === Boolean(line.credit)
    )
      throw new Error('Each posted line must have exactly one positive integer amount in fen')
    balance += BigInt(line.debit) - BigInt(line.credit)
  }
  if (balance !== 0n) throw new Error('Unbalanced ledger lines')
}

/** One local SQLite file per authorized installation. Not a browser store or a source of identity. */
export class SqliteLedgerRepository implements LedgerRepository {
  private readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    try {
      this.db.exec(
        'PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON; PRAGMA synchronous=FULL;'
      )
      this.write(() => {
        this.db.exec(schema)
        return true
      })
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  close() {
    this.db.close()
  }

  private write(change: () => boolean) {
    // Acquire the SQLite writer lock before reading the prior revision or checking request IDs.
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const changed = change()
      this.db.exec(changed ? 'COMMIT' : 'ROLLBACK')
      return changed
    } catch (error) {
      // SQLite may already have rolled back after an I/O failure. Preserve the original error.
      try {
        this.db.exec('ROLLBACK')
      } catch {
        /* No active transaction. */
      }
      throw error
    }
  }

  load(key: LedgerKey, revision?: number): Book | undefined {
    const scope = [key.entityId, key.bookId]
    const row =
      revision === undefined
        ? this.db
            .prepare(
              'SELECT payload FROM plugin_finance_book_snapshot WHERE entity_id=? AND book_id=? ORDER BY revision DESC LIMIT 1'
            )
            .get(...scope)
        : this.db
            .prepare('SELECT payload FROM plugin_finance_book_snapshot WHERE entity_id=? AND book_id=? AND revision=?')
            .get(...scope, revision)
    return typeof row?.payload === 'string' ? JSON.parse(row.payload) : undefined
  }

  receipt(key: LedgerKey, requestId: string): Receipt | undefined {
    const row = this.db
      .prepare('SELECT payload FROM plugin_finance_receipt WHERE entity_id=? AND book_id=? AND request_id=?')
      .get(key.entityId, key.bookId, requestId)
    return typeof row?.payload === 'string' ? JSON.parse(row.payload) : undefined
  }

  create(book: Book) {
    return this.write(() => {
      if (this.load({ entityId: book.entityId, bookId: book.id })) return false
      this.append(book)
      return true
    })
  }

  commit(key: LedgerKey, expectedRevision: number, book: Book, receipt: Receipt) {
    if (
      key.entityId !== book.entityId ||
      key.bookId !== book.id ||
      book.revision !== expectedRevision + 1 ||
      !Number.isSafeInteger(expectedRevision) ||
      receipt.revision !== book.revision ||
      !receipt.requestId.trim()
    )
      return false
    return this.write(() => {
      const previous = this.load(key)
      if (previous?.revision !== expectedRevision || this.receipt(key, receipt.requestId)) return false
      this.append(book, previous)
      this.db
        .prepare(
          `INSERT INTO plugin_finance_receipt (entity_id,book_id,request_id,revision,payload)
        VALUES (?,?,?,?,?)`
        )
        .run(key.entityId, key.bookId, receipt.requestId, book.revision, JSON.stringify(receipt))
      return true
    })
  }

  /** Rebuild a trial balance only from the normalized chart, approved opening and posted journal. */
  recomputeBalances(key: LedgerKey, periodId: string, throughRevision = Number.MAX_SAFE_INTEGER): Balance[] {
    if (!Number.isSafeInteger(throughRevision) || throughRevision < 0) throw new Error('Invalid revision cutoff')
    return this.db
      .prepare(trialBalance)
      .all({ $entity: key.entityId, $book: key.bookId, $period: periodId, $cutoff: throughRevision })
      .map((raw) => {
        const { code, name, category, auxiliary, cash, opening, debit, credit } = balanceRow.parse(raw)
        const closing = Number(BigInt(opening) + BigInt(debit) - BigInt(credit))
        if (!Number.isSafeInteger(closing)) throw new Error('Ledger balance exceeds safe integer precision')
        return {
          account: {
            code,
            name,
            category,
            ...(auxiliary === null ? {} : { aux: auxiliary }),
            ...(cash === null ? {} : { cash: !!cash })
          },
          opening,
          debit,
          credit,
          closing
        }
      })
  }

  private append(input: Book, previous?: Book) {
    if (!input.id.trim() || !input.entityId.trim() || !Number.isSafeInteger(input.revision))
      throw new Error('Invalid book identity')
    // Compare the exact JSON representation that will be loaded on the next command.
    const json = JSON.stringify(input, (_key, value) => {
      if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('Invalid numeric ledger value')
      return value
    })
    const book: Book = JSON.parse(json)
    const scope = [book.entityId, book.id]
    this.db
      .prepare('INSERT INTO plugin_finance_book_snapshot (entity_id,book_id,revision,payload) VALUES (?,?,?,?)')
      .run(...scope, book.revision, json)
    const previousAccounts = new Map(previous?.accounts.map((a) => [a.code, a]))
    const addAccount = this.db.prepare(`INSERT INTO plugin_finance_account
      (entity_id,book_id,code,revision,name,category,auxiliary,cash) VALUES (?,?,?,?,?,?,?,?)`)
    for (const a of book.accounts) {
      const prior = previousAccounts.get(a.code)
      if (prior) {
        if (!isDeepStrictEqual(prior, a)) throw new Error('Previously recorded accounts cannot change')
        previousAccounts.delete(a.code)
      } else {
        addAccount.run(
          ...scope,
          a.code,
          book.revision,
          a.name,
          a.category,
          a.aux ?? null,
          a.cash === undefined ? null : Number(a.cash)
        )
      }
    }
    if (previousAccounts.size) throw new Error('Previously recorded accounts cannot be removed')

    if (previous?.active) {
      if (!book.active || !isDeepStrictEqual(previous.opening, book.opening))
        throw new Error('Approved opening cannot change')
    } else if (book.active) {
      validateLines(book.opening)
      const insert = this.db.prepare(`INSERT INTO plugin_finance_opening_line
        (entity_id,book_id,revision,line_no,code,auxiliary,side,cents,memo) VALUES (?,?,?,?,?,?,?,?,?)`)
      book.opening.forEach((e, i) =>
        insert.run(
          ...scope,
          book.revision,
          i + 1,
          e.code,
          e.aux ?? null,
          e.debit ? 'D' : 'C',
          e.debit || e.credit,
          e.memo ?? null
        )
      )
    }

    let highWater = 0
    const oldPeriods = new Map(previous?.periods.map((p) => [p.id, p]))
    const newPostings: { period: Period; voucher: Voucher }[] = []
    for (const p of book.periods) {
      const prior = oldPeriods.get(p.id)
      if (!prior)
        this.db
          .prepare('INSERT INTO plugin_finance_period (entity_id,book_id,period_id,revision) VALUES (?,?,?,?)')
          .run(...scope, p.id, book.revision)
      else if (prior.status === 'closed' && p.status !== 'closed') throw new Error('Closed period cannot be reopened')
      if (prior?.closeRun && !isDeepStrictEqual(prior.closeRun, p.closeRun))
        throw new Error('Closing snapshot cannot change')
      if (prior?.published && (!p.published || !isDeepStrictEqual(prior.reportRun, p.reportRun)))
        throw new Error('Published report cannot change')
      // Imported historical books can contain accounts introduced after the closed period.
      if (!prior?.closeRun && p.closeRun) {
        const insert = this.db.prepare(`INSERT INTO plugin_finance_closed_account
          (entity_id,book_id,period_id,code,revision) VALUES (?,?,?,?,?)`)
        for (const account of p.closeRun.accounts) insert.run(...scope, p.id, account.code, book.revision)
      }
      oldPeriods.delete(p.id)
      const issued = new Map(prior?.vouchers.filter((v) => v.status === 'posted').map((v) => [v.id, v]))
      for (const voucher of p.vouchers) {
        if (voucher.status !== 'posted') continue
        const old = issued.get(voucher.id)
        if (old) {
          if (!isDeepStrictEqual(old, voucher)) throw new Error('Posted vouchers cannot change')
          highWater = Math.max(highWater, old.postingSeq!)
          issued.delete(voucher.id)
        } else {
          if (!book.active || p.status === 'future' || prior?.status === 'closed')
            throw new Error('Posting outside an active period')
          newPostings.push({ period: p, voucher })
        }
      }
      if (issued.size) throw new Error('Posted vouchers cannot be removed')
    }
    if (oldPeriods.size) throw new Error('Recorded periods cannot be removed')
    for (const { period, voucher } of newPostings) {
      if (!voucher.postingSeq || voucher.postingSeq <= highWater) throw new Error('Posting sequence must advance')
      this.appendVoucher(book, period, voucher)
    }
  }

  private appendVoucher(book: Book, p: Period, v: Voucher) {
    if (
      !v.number ||
      !v.postingSeq ||
      !v.postedBy?.trim() ||
      !v.approval ||
      !hasValidApproval(book, p, v) ||
      v.entries.length < 2
    )
      throw new Error('Incomplete or invalid posted voucher')
    validateLines(v.entries)
    const scope = [book.entityId, book.id]
    this.db
      .prepare(
        `INSERT INTO plugin_finance_voucher
      (entity_id,book_id,period_id,voucher_id,number,posting_seq,revision,voucher_revision,accounting_date,
       kind,summary,evidence,source_id,corrects,author,posted_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        ...scope,
        p.id,
        v.id,
        v.number,
        v.postingSeq,
        book.revision,
        v.revision,
        v.date,
        v.kind,
        v.summary,
        v.evidence,
        v.source ?? null,
        v.corrects ?? null,
        v.author,
        v.postedBy
      )
    this.db
      .prepare(
        `INSERT INTO plugin_finance_approval
      (entity_id,book_id,voucher_id,approved_revision,reviewer,content_key) VALUES (?,?,?,?,?,?)`
      )
      .run(...scope, v.id, v.approval.revision, v.approval.reviewer, v.approval.contentKey)
    const insert = this.db.prepare(`INSERT INTO plugin_finance_journal_line
      (entity_id,book_id,voucher_id,line_no,code,auxiliary,side,cents,memo,flow) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    v.entries.forEach((e, i) =>
      insert.run(
        ...scope,
        v.id,
        i + 1,
        e.code,
        e.aux ?? null,
        e.debit ? 'D' : 'C',
        e.debit || e.credit,
        e.memo ?? null,
        e.flow ?? null
      )
    )
  }
}
