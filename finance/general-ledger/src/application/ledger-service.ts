import { sha256 } from '../domain/documents-hash.js'
import { establish, type BookDefinition } from '../domain/book.js'
import { execute } from '../domain/actions.js'
import type { Book, Command, Locale, Source } from '../domain/types.js'
import type { LedgerRepository, LedgerKey, Receipt } from './repository.js'

export type Duty = 'prepare' | 'review' | 'post' | 'close'
/** Resolved by a trusted host or the offline simulator, never populated from a command payload. */
export type Grant = {
  kind: 'human' | 'assistant'
  actorId: string
  key: LedgerKey
  duties: readonly Duty[]
  monthCloseDecision?: string
}
export type Request = {
  key: LedgerKey
  periodId: string
  expectedRevision: number
  requestId: string
  command: Command
}
export type Acknowledgement = Omit<Receipt, 'fingerprint'>
export type FailureCode =
  | 'forbidden'
  | 'missing'
  | 'invalid_request'
  | 'stale_version'
  | 'request_reused'
  | 'domain_rejected'
  | 'unknown'
export type Outcome =
  | { ok: true; replayed: boolean; receipt: Acknowledgement; book: Book }
  | { ok: false; code: FailureCode; effect: 'none' | 'unknown'; message: string }

export function requiredDuty(c: Command): Duty {
  if (c.type === 'operations' && ['extend', 'enableDemoBackfill', 'backfillDemo'].includes(c.op.kind)) return 'close'
  return c.type === 'opening' ? (c.activate ? 'review' : 'prepare') : dutyForAction(c.type)
}
function dutyForAction(action: Exclude<Command['type'], 'opening'>): Duty {
  switch (action) {
    case 'controls':
    case 'migration':
    case 'access':
    case 'account':
    case 'publish':
    case 'close':
    case 'decision':
      return 'close'
    case 'approve':
    case 'reject':
      return 'review'
    case 'post':
      return 'post'
    case 'payroll':
    case 'banking':
    case 'documents':
    case 'subledger':
    case 'operations':
    case 'save':
    case 'cashAdd':
    case 'cashBatch':
    case 'cashEdit':
    case 'cashDelete':
    case 'cashGenerate':
    case 'cashLink':
    case 'cashUnlink':
    case 'submit':
    case 'discard':
    case 'generate':
    case 'correct':
    case 'withdrawReturnedClosing':
    case 'closing':
      return 'prepare'
  }
}

function authorize(grant: Grant, key: LedgerKey) {
  return (
    grant.kind === 'human' &&
    grant.actorId.trim() !== '' &&
    key.bookId !== '' &&
    key.entityId !== '' &&
    grant.key.entityId === key.entityId &&
    grant.key.bookId === key.bookId
  )
}
// A canonical command comparison, not a cryptographic signature. Keep it inside the repository.
function canonical(request: Request, actorId: string) {
  const c = request.command
  const comparable =
    c.type === 'documents' && c.op.type === 'upload' ? { ...c, op: { ...c.op, data: sha256(c.op.data) } } : c
  const raw = JSON.stringify([actorId, request.periodId, request.expectedRevision, comparable], (_, v) => {
    if (typeof v === 'number' && !Number.isSafeInteger(v)) throw new Error('Invalid numeric input')
    if (v && typeof v === 'object' && !Array.isArray(v))
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, v[k]])
      )
    return v
  })
  // New private commands never store personal inputs or the import payload in a receipt.
  return c.type === 'payroll' || c.type === 'migration' || (c.type === 'access' && c.rights)
    ? 'digest-v1:' + sha256(Array.from(new TextEncoder().encode(raw), (v) => String.fromCharCode(v)).join(''))
    : raw
}
function publicReceipt({ fingerprint: _, ...data }: Receipt): Acknowledgement {
  return data
}

export class LedgerService {
  constructor(private readonly repository: LedgerRepository) {}

  /** Register an empty, unactivated book. Optional evidence cannot supply balances, approvals or posted lines. */
  open(grant: Grant, definition: BookDefinition, exampleSources?: ReadonlyMap<string, readonly Source[]>): Book {
    const key = { entityId: definition.entity.id, bookId: definition.id }
    if (!authorize(grant, key) || !grant.duties.includes('close'))
      throw Error('Book creation requires a scoped supervisor')
    const book = establish(definition, grant.actorId)
    if (exampleSources) {
      const refs = new Set<string>()
      book.sample = true
      for (const period of book.periods) {
        for (const source of exampleSources.get(period.id) ?? []) {
          if (!source.id.trim() || refs.has(source.id) || !source.date.startsWith(period.id + '-'))
            throw Error('Invalid or repeated source')
          refs.add(source.id)
          period.sources.push(structuredClone(source))
        }
      }
    }
    if (!this.repository.create(book)) throw Error('Book already exists')
    return book
  }

  /** Query a lost acknowledgement without sending another accounting command. */
  lookup(grant: Grant, key: LedgerKey, requestId: string): Acknowledgement | undefined {
    if (!authorize(grant, key)) return
    const found = this.repository.receipt(key, requestId)
    if (found?.actorId !== grant.actorId) return
    const permitted =
      found.command === 'opening'
        ? grant.duties.includes('review') || grant.duties.includes('prepare')
        : grant.duties.includes(dutyForAction(found.command))
    return permitted ? publicReceipt(found) : undefined
  }

  dispatch(grant: Grant, request: Request, locale: Locale = 'zh-CN'): Outcome {
    const { key, requestId, expectedRevision, periodId, command } = request
    const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
    const fail = (code: FailureCode, message: string): Outcome => ({
      ok: false,
      code,
      effect: code === 'unknown' ? 'unknown' : 'none',
      message
    })
    if (!authorize(grant, key) || !grant.duties.includes(requiredDuty(command)))
      return fail('forbidden', t('当前身份没有该账簿的操作权限', 'No access to this operation'))
    const invalid = () =>
      fail('invalid_request', t('请求编号、版本或金额无效', 'Invalid request ID, revision or amount'))
    if (
      !requestId.trim() ||
      requestId.length > 160 ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      expectedRevision === Number.MAX_SAFE_INTEGER
    )
      return invalid()
    let fingerprint: string
    try {
      fingerprint = canonical(request, grant.actorId)
    } catch {
      return invalid()
    }
    const stale = () =>
      fail('stale_version', t('账簿已有更新，请重新核对后再提交', 'Book changed. Review before submitting.'))
    const replay = (stored: Receipt): Outcome => {
      if (stored.actorId !== grant.actorId || stored.fingerprint !== fingerprint)
        return fail('request_reused', t('请求编号已用于其他操作', 'Request ID already used for another operation'))
      const current = this.repository.load(key)
      if (!current) return fail('missing', t('账簿不存在', 'Book missing'))
      return { ok: true, replayed: true, receipt: publicReceipt(stored), book: current }
    }
    // Check current authorization before consulting receipts, then compare versions.
    const previous = this.repository.receipt(key, requestId)
    if (previous) return replay(previous)
    const before = this.repository.load(key)
    if (!before) return fail('missing', t('账簿不存在', 'Book missing'))
    if (before.revision !== expectedRevision) {
      const concurrent = this.repository.receipt(key, requestId)
      return concurrent ? replay(concurrent) : stale()
    }
    const result = execute(before, periodId, command, locale, grant.actorId, {
      requestId,
      decision: grant.monthCloseDecision
    })
    if (!result.ok) return fail('domain_rejected', result.message)
    const book = result.book
    if (book.revision !== expectedRevision + 1) throw Error('Unexpected ledger revision')
    const voucherNumbers =
      command.type === 'post'
        ? book.periods
            .find((p) => p.id === periodId)!
            .vouchers.filter((v) => command.ids.includes(v.id))
            .map((v) => v.number!)
        : []
    const createdDraft =
      command.type === 'save' && !command.id && !command.submit
        ? book.periods.find((p) => p.id === periodId)?.vouchers.at(-1)
        : undefined
    const receipt: Receipt = {
      ...(createdDraft?.status === 'draft' ? { createdDraftId: createdDraft.id } : {}),
      requestId,
      fingerprint,
      periodId,
      revision: book.revision,
      actorId: grant.actorId,
      message: result.message,
      command: command.type,
      voucherNumbers
    }
    try {
      if (this.repository.commit(key, expectedRevision, book, receipt))
        return { ok: true, replayed: false, book, receipt: publicReceipt(receipt) }
      const concurrent = this.repository.receipt(key, requestId)
      return concurrent ? replay(concurrent) : stale()
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error)
      return fail(
        'unknown',
        t('写入结果待核对，请先查询回执。', 'Check the receipt before retrying. ') + requestId + ' · ' + cause
      )
    }
  }
}
