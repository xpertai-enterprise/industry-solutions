import { memberCode, memberIndex, canAct, presentBook, roleIn } from './collaboration.js'
import { captureChanges } from './events.js'
import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Like, MoreThan, type Repository } from 'typeorm'
import { LedgerService, requiredDuty } from '../../application/ledger-service.js'
import { keyOf, type LedgerKey, type Receipt } from '../../application/repository.js'
import type { Book } from '../../domain/types.js'
import { MemoryLedgerRepository } from '../../infrastructure/memory-ledger.js'
import { demoBook, people } from '../../simulation/actions.js'
import { accountingMonths } from '../../domain/book.js'
import { extendedChart, chart, months, sources } from '../../simulation/fixtures.js'
import { FinanceLedgerEntity } from './finance-ledger.entity.js'
import {
  createSchema,
  runSchema,
  scopeSchema,
  type CreatePayload,
  type RunPayload,
  type FinanceScope
} from './schemas.js'

export type FinanceResult = { ok: true; book: Book; message: string } | { ok: false; code: string; message: string }

function failure(code: string, message: string): FinanceResult {
  return { ok: false, code, message }
}
const invalid = () => failure('invalid_request', '请检查操作参数、编号和金额。')
const missing = () => failure('missing', '未找到当前用户的演练账簿或核算主体。')
const stale = () => failure('stale_version', '账簿已更新，请重新加载后核对。')
const uncertain = () => failure('unknown', '暂时无法确认保存结果，请刷新核对账簿后再决定下一步。')
const duplicate = () => failure('duplicate_book', '该主体或账簿名称已使用，请选择已有主体或更换账簿名称。')

// Command execution is local to this instance. The durable write occurs only in FinanceStore's CAS.
class CommandSnapshot extends MemoryLedgerRepository {
  private readonly key: LedgerKey
  constructor(private readonly row: FinanceLedgerEntity) {
    super()
    this.key = keyOf(row.book)
    this.create(row.book)
  }
  override receipt(key: LedgerKey, requestId: string): Receipt | undefined {
    if (this.key.bookId !== key.bookId || this.key.entityId !== key.entityId) return
    return this.row.receipts.find((item) => item.requestId === requestId) ?? super.receipt(key, requestId)
  }
}

function evaluate(row: FinanceLedgerEntity, input: RunPayload, principal: string) {
  const { requestId, expectedRevision, periodId, command, locale } = input
  const key = keyOf(row.book)
  const duty = requiredDuty(command)
  const snapshot = new CommandSnapshot(row)
  // The row owner is the platform user. These names only represent distinct duties in the practice book.
  const outcome = new LedgerService(snapshot).dispatch(
    { kind: 'human', actorId: row.book.team ? principal : people[duty], duties: [duty], key },
    { key, requestId, expectedRevision, periodId, command },
    locale
  )
  return { outcome, receipt: snapshot.receipt(key, requestId) }
}

function creationFingerprint(input: CreatePayload) {
  return JSON.stringify([
    input.company,
    input.name,
    input.sample,
    input.entityId ?? null,
    input.preset ?? false,
    ...(input.start ? [input.start] : []),
    ...(input.shared ? [true] : [])
  ])
}
function existing(row: FinanceLedgerEntity, input: CreatePayload): FinanceResult {
  return row.createFingerprint === creationFingerprint(input)
    ? { ok: true, book: row.book, message: '该演练账簿已创建。' }
    : failure('request_reused', '该请求编号已用于其他建账操作。')
}

function newBook(input: CreatePayload, principal: string) {
  const id = randomUUID()
  const entityId = input.entityId ?? randomUUID()
  const { name, company } = input
  if (input.preset) return demoBook('zh-CN', { id, entityId, name, company })
  const service = new LedgerService(new MemoryLedgerRepository())
  return service.open(
    {
      kind: 'human',
      actorId: input.shared ? principal : people.close,
      duties: ['close'],
      key: { bookId: id, entityId }
    },
    {
      id,
      entity: { id: entityId, name: company },
      name,
      periods: input.start ? accountingMonths(input.start, 2) : months,
      chart: input.sample ? chart : extendedChart
    },
    input.sample ? new Map(months.map((period) => [period, sources(period)])) : undefined
  )
}

function usable(row: FinanceLedgerEntity) {
  return row.entityId === row.book.entityId && row.bookId === row.book.id && row.revision === row.book.revision
}

/** A private practice book belongs to a single tenant, organization and authenticated page user. */
@Injectable()
export class FinanceStore {
  constructor(@InjectRepository(FinanceLedgerEntity) private readonly ledgers: Repository<FinanceLedgerEntity>) {}

  async list(scope: FinanceScope, view = false): Promise<Book[]> {
    const owner = scopeSchema.parse(scope)
    const books: Book[] = []
    const pageSize = 20
    let cursor: string | undefined
    for (;;) {
      const rows: FinanceLedgerEntity[] = await this.ledgers.find({
        where: [
          cursor ? { ...owner, bookId: MoreThan(cursor) } : owner,
          {
            tenantId: owner.tenantId,
            organizationId: owner.organizationId,
            memberIndex: Like('%|' + memberCode(owner) + '|%'),
            ...(cursor ? { bookId: MoreThan(cursor) } : {})
          }
        ],
        select: ['bookId', 'entityId', 'revision', 'book', 'tenantId', 'organizationId', 'userId'],
        order: { bookId: 'ASC' },
        take: pageSize
      })
      for (const row of rows) {
        if (!usable(row)) throw new Error('Inconsistent practice ledger')
        const role = roleIn(row, owner)
        if (role && (view || role !== 'viewer')) books.push(presentBook(row.book, role))
      }
      if (rows.length < pageSize) return books
      cursor = rows[rows.length - 1].bookId
    }
  }

  async act(scope: FinanceScope, action: string, payload: unknown): Promise<FinanceResult> {
    const owner = scopeSchema.safeParse(scope)
    if (!owner.success) return failure('forbidden', '需要当前组织和用户身份。')
    try {
      if (action === 'createBook') {
        const data = createSchema.safeParse(payload)
        return data.success ? await this.create(owner.data, data.data) : invalid()
      }
      if (action === 'runCommand') {
        const data = runSchema.safeParse(payload)
        return data.success ? await this.run(owner.data, data.data) : invalid()
      }
      return invalid()
    } catch {
      // Do not expose ORM errors, identifiers or payloads to the frame. The owner may inspect the saved book.
      return uncertain()
    }
  }

  private async create(scope: FinanceScope, input: CreatePayload): Promise<FinanceResult> {
    const request = { ...scope, createRequestId: input.requestId }
    const seen = await this.ledgers.findOneBy(request)
    if (seen) return existing(seen, input)
    if (input.entityId) {
      const parent = await this.ledgers.findOneBy({ ...scope, entityId: input.entityId, newCompany: input.company })
      if (!parent) return missing()
    }
    const book = newBook(input, memberCode(scope))
    if (input.shared) book.team = { members: [] }
    try {
      await this.ledgers.insert({
        ...request,
        entityId: book.entityId,
        bookId: book.id,
        name: book.name,
        newCompany: input.entityId ? null : book.company,
        createFingerprint: creationFingerprint(input),
        memberIndex: memberIndex(book),
        revision: book.revision,
        book,
        receipts: []
      })
      return { ok: true, book, message: '演练账簿已创建。' }
    } catch {
      // A unique constraint serializes concurrent creation requests. Only read back, never repeat the insert.
      const concurrent = await this.ledgers.findOneBy(request)
      if (concurrent) return existing(concurrent, input)
      const reserved = input.entityId
        ? { ...scope, entityId: input.entityId, name: input.name }
        : { ...scope, newCompany: input.company }
      return (await this.ledgers.existsBy(reserved)) ? duplicate() : uncertain()
    }
  }

  private async run(scope: FinanceScope, input: RunPayload): Promise<FinanceResult> {
    const target = {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      bookId: input.bookId,
      entityId: input.entityId
    }
    const row = await this.ledgers.findOneBy([
      { ...target, userId: scope.userId },
      { ...target, memberIndex: Like('%|' + memberCode(scope) + '|%') }
    ])
    const role = row && roleIn(row, scope)
    if (!row || !role) return missing()
    if (!canAct(scope, row, input.command)) return failure('forbidden', '当前岗位没有这项操作权限。')
    const key = { ...target, userId: row.userId }
    const principal = memberCode(scope)
    if (!usable(row)) return uncertain()
    const { outcome, receipt } = evaluate(row, input, principal)
    if (!outcome.ok) return failure(outcome.code, outcome.message)
    if (!receipt) return uncertain()
    const { book } = outcome
    const message = outcome.receipt.message
    if (outcome.replayed) return { ok: true, book: presentBook(book, role), message }
    const update = (repo: Repository<FinanceLedgerEntity>) =>
      repo.update(
        { ...key, revision: input.expectedRevision },
        { revision: book.revision, book, memberIndex: memberIndex(book), receipts: [...row.receipts, receipt] }
      )
    const manager = this.ledgers.manager
    const result =
      !row.book.team && manager.connection.options.type === 'postgres'
        ? await manager.transaction(async (tx) => {
            const result = await update(tx.getRepository(FinanceLedgerEntity))
            if (result.affected === 1) await captureChanges(tx, scope, row.book, book, input.requestId)
            return result
          })
        : await update(this.ledgers)
    if (result.affected === 1) return { ok: true, book: presentBook(book, role), message }
    if (result.affected !== 0) return uncertain()
    const latest = await this.ledgers.findOneBy(key)
    if (!latest || !usable(latest)) return uncertain()
    if (!canAct(scope, latest, input.command)) return missing()
    if (!latest.receipts.some((item) => item.requestId === input.requestId)) return stale()
    // The same request won the race. Let the shared application layer verify its fingerprint.
    const { outcome: retry } = evaluate(latest, input, principal)
    if (!retry.ok) return failure(retry.code, retry.message)
    return retry.replayed
      ? { ok: true, book: presentBook(retry.book, roleIn(latest, scope)), message: retry.receipt.message }
      : uncertain()
  }
}
