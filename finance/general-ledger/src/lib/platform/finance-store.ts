import { memberCode, memberIndex, canAct, presentBook, roleIn } from './collaboration.js'
import { FollowUpWake } from '../follow-up/wake.js'
import { Inject } from '@nestjs/common'
import { captureChanges } from './events.js'
import { randomUUID } from 'node:crypto'
import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Like, MoreThan, type Repository } from 'typeorm'
import { LedgerService, requiredDuty } from '../../application/ledger-service.js'
import { keyOf, type LedgerKey, type Receipt } from '../../application/repository.js'
import type { Book, Command } from '../../domain/types.js'
import { MemoryLedgerRepository } from '../../infrastructure/memory-ledger.js'
import { demoBook } from '../../simulation/actions.js'
import { accountingMonths } from '../../domain/book.js'
import { extendedChart, chart, months, sources } from '../../simulation/fixtures.js'
import { FinanceLedgerEntity } from './finance-ledger.entity.js'
import {
  inspectionSchema,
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

function evaluate(
  row: FinanceLedgerEntity,
  input: RunPayload,
  principal: string,
  monthCloseDecision?: string,
  repository: CommandSnapshot = new CommandSnapshot(row)
) {
  const { requestId, expectedRevision, periodId, command, locale } = input
  const key = keyOf(row.book)
  const duty = requiredDuty(command)
  // The row owner is the platform user. These names only represent distinct duties in the practice book.
  const outcome = new LedgerService(repository).dispatch(
    { kind: 'human', actorId: principal, duties: [duty], key, monthCloseDecision },
    { key, requestId, expectedRevision, periodId, command },
    locale
  )
  return { outcome, receipt: repository.receipt(key, requestId) }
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
    ? { ok: true, book: presentBook(row.book, 'owner'), message: '该演练账簿已创建。' }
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
      actorId: principal,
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
  private async saveWithEvents(
    row: FinanceLedgerEntity,
    after: Book,
    key: string,
    update: (repo: Repository<FinanceLedgerEntity>) => Promise<import('typeorm').UpdateResult>
  ) {
    const manager = this.ledgers.manager
    if (manager.connection.options.type !== 'postgres') return update(this.ledgers)
    return manager.transaction(async (tx) => {
      const result = await update(tx.getRepository(FinanceLedgerEntity))
      if (result.affected === 1)
        await captureChanges(
          tx,
          { tenantId: row.tenantId, organizationId: row.organizationId, userId: row.userId },
          row.book,
          after,
          key
        )
      return result
    })
  }

  constructor(
    @InjectRepository(FinanceLedgerEntity) private readonly ledgers: Repository<FinanceLedgerEntity>,
    @Inject(FollowUpWake) private readonly wake?: FollowUpWake
  ) {}

  /** Internal only. The caller must also verify the specific project's membership and type. */
  async closeRow(scope: FinanceScope, target: LedgerKey) {
    const actor = scopeSchema.parse(scope)
    const row = await this.ledgers.findOneBy({
      tenantId: actor.tenantId,
      organizationId: actor.organizationId,
      bookId: target.bookId,
      entityId: target.entityId
    })
    // Private Solo books intentionally have no team. The authenticated owner is
    // still the authorized month-close actor, while shared books continue to
    // require a non-viewer role resolved by roleIn().
    if (!row || !usable(row) || !roleIn(row, actor) || roleIn(row, actor) === 'viewer')
      throw new ForbiddenException('SHARED_LEDGER_ACCESS_REQUIRED')
    return row
  }

  /** The decision and receipt are never taken from runCommand input. The effect and its evidence commit together. */
  async saveClose(
    row: FinanceLedgerEntity,
    change: (book: Book) => void,
    decision?: { id: string; actor: FinanceScope; input: RunPayload }
  ) {
    let book: Book
    const receipts = [...row.receipts]
    if (decision) {
      const { actor, id, input } = decision
      if (
        !id ||
        !row.book.monthCloseProjectId ||
        !row.book.periods.find((p) => p.id === input.periodId)?.monthClose ||
        input.bookId !== row.bookId ||
        input.entityId !== row.entityId ||
        !canAct(actor, row, input.command)
      )
        throw new ForbiddenException('MONTH_CLOSE_DECISION_REQUIRED')
      const { outcome, receipt } = evaluate(row, input, memberCode(actor), id)
      if (!outcome.ok) throw new ConflictException(outcome.message)
      if (!receipt || outcome.replayed) throw new ConflictException('MONTH_CLOSE_RECEIPT_CONFLICT')
      book = outcome.book
      receipts.push(receipt)
    } else {
      book = structuredClone(row.book)
      book.revision++
    }
    change(book)
    const { tenantId, organizationId, userId, bookId, entityId, revision } = row
    const update = (repo: Repository<FinanceLedgerEntity>) =>
      repo.update(
        { tenantId, organizationId, userId, bookId, entityId, revision },
        { revision: book.revision, book, receipts }
      )
    const result = decision ? await this.saveWithEvents(row, book, decision.id, update) : await update(this.ledgers)
    if (result.affected === 0) throw new ConflictException('MONTH_CLOSE_RELOAD_REQUIRED')
    if (result.affected !== 1) throw new Error('MONTH_CLOSE_WRITE_UNKNOWN')
    return book
  }

  /**
   * Apply a Solo confirmation as one CAS update while retaining one ledger
   * receipt and audit log for every underlying command. The command factory is
   * evaluated against the in-memory snapshot after each successful command so
   * generated voucher IDs and report versions remain authoritative.
   */
  async saveCloseBatch(
    row: FinanceLedgerEntity,
    change: (book: Book) => void,
    decision: { id: string; actor: FinanceScope; input: RunPayload },
    nextCommand: (book: Book, step: number) => Command | undefined
  ) {
    const { actor, id, input } = decision
    if (
      !id ||
      !row.book.monthCloseProjectId ||
      !row.book.periods.find((p) => p.id === input.periodId)?.monthClose ||
      input.bookId !== row.bookId ||
      input.entityId !== row.entityId
    )
      throw new ForbiddenException('MONTH_CLOSE_DECISION_REQUIRED')

    const key = keyOf(row.book)
    const snapshot = new CommandSnapshot(row)
    const receipts = [] as import('../../application/repository.js').Receipt[]
    let current = row.book
    for (let step = 0; step < 8; step++) {
      const command = nextCommand(current, step)
      if (!command) break
      const requestId = input.requestId + ':' + step
      const result = evaluate(
        row,
        { ...input, requestId, expectedRevision: current.revision, command },
        memberCode(actor),
        id,
        snapshot
      )
      if (!result.outcome.ok) throw new ConflictException(result.outcome.message)
      if (!result.receipt || result.outcome.replayed) throw new ConflictException('MONTH_CLOSE_RECEIPT_CONFLICT')
      receipts.push(result.receipt)
      current = result.outcome.book
    }
    if (!receipts.length) throw new ConflictException('MONTH_CLOSE_BATCH_EMPTY')

    const book = structuredClone(current)
    change(book)
    const { tenantId, organizationId, userId, bookId, entityId, revision } = row
    const update = (repo: Repository<FinanceLedgerEntity>) =>
      repo.update(
        { tenantId, organizationId, userId, bookId, entityId, revision },
        { revision: book.revision, book, receipts: [...row.receipts, ...receipts] }
      )
    const result = await this.saveWithEvents(row, book, id, update)
    if (result.affected === 0) throw new ConflictException('MONTH_CLOSE_RELOAD_REQUIRED')
    if (result.affected !== 1) throw new Error('MONTH_CLOSE_WRITE_UNKNOWN')
    return book
  }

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
        if (role && (view || role !== 'viewer')) books.push(presentBook(row.book, role, memberCode(owner), view))
      }
      if (rows.length < pageSize) return books
      cursor = rows[rows.length - 1].bookId
    }
  }

  async inspect(scope: FinanceScope, raw: unknown) {
    const input = inspectionSchema.parse(raw)
    const user = scopeSchema.parse(scope)
    const code = memberCode(user)
    const key = {
      tenantId: user.tenantId,
      organizationId: user.organizationId,
      bookId: input.bookId,
      entityId: input.entityId
    }
    const row = await this.ledgers.findOneBy([
      { ...key, userId: user.userId },
      { ...key, memberIndex: Like('%|' + code + '|%') }
    ])
    const role = row && roleIn(row, user)
    if (!row || !usable(row) || !role || role === 'viewer') return { inspection: null }
    const member = row.book.team?.members.find((m) => m.code === code)
    const receipt =
      input.lookup && row.receipts.find((r) => r.requestId === input.lookup && (!row.book.team || r.actorId === code))
    return {
      inspection: {
        revision: row.revision,
        allowExport: input.revision === row.revision && (role === 'owner' || !!member?.rights?.export),
        changes: row.book.logs
          .slice(0, Math.max(0, Math.min(row.revision - input.revision, 10)))
          .map((l) => ({ action: l.action, period: l.period })),
        saved: receipt
          ? {
              revision: receipt.revision,
              command: receipt.command,
              period: receipt.periodId,
              ...(receipt.createdDraftId ? { createdDraftId: receipt.createdDraftId } : {}),
              numbers: receipt.voucherNumbers
            }
          : undefined
      }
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
    book.workflowMode = input.shared ? 'collaborative' : 'solo'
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
    if (outcome.replayed) return { ok: true, book: presentBook(book, role, principal), message }
    if (this.wake && !(await this.wake.writable(scope, row, input.periodId, input.command)))
      return failure('forbidden', '请刷新整改任务，核对认领人、凭证版本及经办权限。')
    const update = (repo: Repository<FinanceLedgerEntity>) =>
      repo.update(
        { ...key, revision: input.expectedRevision },
        { revision: book.revision, book, memberIndex: memberIndex(book), receipts: [...row.receipts, receipt] }
      )
    const result = await this.saveWithEvents(row, book, principal + '-' + input.requestId, update)
    if (result.affected === 1) {
      await this.wake?.changed(row, input.command.type === 'access' ? undefined : input.periodId, scope)
      return { ok: true, book: presentBook(book, role, principal), message }
    }
    if (result.affected !== 0) return uncertain()
    const latest = await this.ledgers.findOneBy(key)
    if (!latest || !usable(latest)) return uncertain()
    if (!canAct(scope, latest, input.command)) return missing()
    if (!latest.receipts.some((item) => item.requestId === input.requestId)) return stale()
    // The same request won the race. Let the shared application layer verify its fingerprint.
    const { outcome: retry } = evaluate(latest, input, principal)
    if (!retry.ok) return failure(retry.code, retry.message)
    return retry.replayed
      ? { ok: true, book: presentBook(retry.book, roleIn(latest, scope), principal), message: retry.receipt.message }
      : uncertain()
  }
}
