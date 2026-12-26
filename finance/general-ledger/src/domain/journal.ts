import { totalsFit } from './amount.js'
import { numberRule, officialNumber } from './documents-number.js'
import { preservesCashLink } from './cash-links.js'
import { matchesReversal, validate, posted } from './ledger.js'
import { isSoloBook, type Book, type Command, type Locale, type Period, type Voucher } from './types.js'

type Batch = Extract<Command, { ids: string[] }>
type Decision = Batch['type']
type BatchResult = { ok: true; rows: Voucher[] } | { ok: false; message: string }

const allowed: Record<Decision, Voucher['status'][]> = {
  submit: ['draft', 'returned'],
  approve: ['pending'],
  reject: ['pending'],
  post: ['approved']
}

// Ordered JSON tuples retain exact content without a lossy digest, delimiter collisions
// or dependencies on object property order. This is an equality check, not authentication.
function contentKey(book: Book, period: Period, v: Voucher, revision: number) {
  return JSON.stringify([
    'finance.approval.v1',
    book.entityId,
    book.id,
    book.currency,
    period.id,
    v.id,
    revision,
    v.author,
    v.reviewer,
    v.kind,
    v.source,
    v.corrects,
    v.date,
    v.summary,
    v.evidence,
    v.reason,
    v.entries.map((e) => [e.code, e.aux, e.memo, e.flow, e.debit, e.credit]),
    // Historical approvals without these optional fields must compare byte-for-byte.
    ...(v.attachmentCount === undefined && v.note === undefined ? [] : [v.attachmentCount, v.note]),
    ...(v.cashOriginId === undefined ? [] : [['cashOrigin', v.cashOriginId]]),
    ...(v.bankOrigins === undefined ? [] : [['bankOrigins', v.bankOrigins.map((o) => [o.id, o.amount])]])
  ])
}

/** Posting is a separate transition. Its sequence and official number are assigned after approval. */
export function hasValidApproval(book: Book, period: Period, v: Voucher): boolean {
  if (v.status !== 'approved' && v.status !== 'posted') return false
  const approval = v.approval
  const revision = v.status === 'posted' ? v.revision - 1 : v.revision
  return (
    !!approval &&
    Number.isSafeInteger(revision) &&
    revision > 0 &&
    approval.revision === revision &&
    typeof v.author === 'string' &&
    !!v.author.trim() &&
    typeof v.reviewer === 'string' &&
    !!v.reviewer.trim() &&
    (isSoloBook(book) || v.reviewer.trim() !== v.author.trim()) &&
    approval.reviewer === v.reviewer &&
    Array.isArray(v.entries) &&
    v.entries.every((e) => e != null) &&
    approval.contentKey === contentKey(book, period, v, revision)
  )
}

// The in-memory aggregate contains the full posting history. Derive the two high-water
// marks from issued values so abandoned draft IDs and a new fiscal month cannot reuse a sequence.
function postingCounters(book: Book, period: Period, count: number) {
  let seq = 0
  const rule = numberRule(book, period)
  let number = rule.first - 1
  const sequences = new Set<number>()
  const numbers = new Set<number>()
  for (const p of book.periods) {
    for (const v of p.vouchers) {
      if (v.status !== 'posted') continue
      const s = v.postingSeq
      if (s === undefined || !Number.isSafeInteger(s) || s < 1 || sequences.has(s)) return null
      sequences.add(s)
      seq = Math.max(seq, s)
      if (p !== period) continue
      const n = Number(v.number?.slice(rule.prefix.length + 1))
      if (!Number.isSafeInteger(n) || n < rule.first || v.number !== officialNumber(rule, n) || numbers.has(n))
        return null
      numbers.add(n)
      number = Math.max(number, n)
    }
  }
  if (!Number.isSafeInteger(seq + count) || !Number.isSafeInteger(number + count)) return null
  return { seq, number }
}

/** Process a batch as one decision. No caller-owned record changes, including on success. */
export function journalBatch(
  book: Book,
  periodId: string,
  command: Batch,
  actor: string,
  locale: Locale = 'zh-CN'
): BatchResult {
  const fail = (zh: string, en: string): BatchResult => ({ ok: false, message: locale === 'zh-CN' ? zh : en })
  const stale = () => fail('记录已变化，请重新核对', 'Record changed. Review the current version.')
  const period = book.periods.find((p) => p.id === periodId)
  if (!book.active || period?.status !== 'open') return fail('账簿或期间未开放', 'Book or period is not open')
  const signer = actor.trim()
  if (!signer) return fail('缺少经办人身份', 'Missing operator identity')
  const { type, ids } = command
  const selected = new Set(ids)
  if (!Object.hasOwn(allowed, type) || !ids.length || selected.size !== ids.length) return stale()
  const rows = period.vouchers.filter((v) => selected.has(v.id))
  if (rows.length !== ids.length || new Set(rows.map((v) => v.id)).size !== ids.length) return stale()
  if (type === 'reject' && !command.reason?.trim()) return fail('请填写退回原因', 'Provide a reason for return')

  const byId = new Map(period.vouchers.map((v) => [v.id, v]))
  const corrections = new Map<string, Voucher[]>()
  for (const v of period.vouchers) {
    if (!v.corrects) continue
    const group = corrections.get(v.corrects) ?? []
    group.push(v)
    corrections.set(v.corrects, group)
  }
  for (const v of rows) {
    if (
      !allowed[type].includes(v.status) ||
      typeof v.author !== 'string' ||
      !v.author.trim() ||
      !Number.isSafeInteger(v.revision) ||
      v.revision < 1 ||
      !Number.isSafeInteger(v.revision + 1) ||
      v.number !== undefined ||
      v.postingSeq !== undefined ||
      v.postedBy !== undefined
    )
      return stale()
    if (type === 'post' && !hasValidApproval(book, period, v))
      return fail(
        '复核签署与当前凭证版本或内容不符',
        'The approval does not match the current voucher revision and content'
      )
    if (type !== 'reject') {
      if (!preservesCashLink(book, period, v, v))
        return fail('凭证与已关联日记账不符', 'Voucher differs from its linked cash movement')
      const error = validate(book, period, v, locale)
      if (error) return { ok: false, message: v.summary + ' · ' + error }
    }
    if (!isSoloBook(book) && (type === 'approve' || type === 'reject') && v.author.trim() === signer)
      return fail('制单与复核人员必须分离', 'Separate preparation and review')
    if (type !== 'post') continue
    if (!v.corrects) {
      if (v.kind === 'reversal' || v.kind === 'replacement') return stale()
      continue
    }

    const original = byId.get(v.corrects)
    if (
      !original ||
      original === v ||
      original.kind === 'reversal' ||
      original.kind === 'closing' ||
      !(selected.has(original.id) || (original.status === 'posted' && hasValidApproval(book, period, original)))
    )
      return fail('请先记账原始凭证，或与更正一起记账', 'Post the original before or with the correction')
    const group = corrections.get(v.corrects)!
    if (
      group.length !== 2 ||
      group.some((r) => !selected.has(r.id)) ||
      !group.some((r) => r.kind === 'reversal') ||
      !group.some((r) => r.kind === 'replacement')
    )
      return fail('冲回和重制凭证须同时记账', 'Post reversal and replacement together')
    if (v.kind === 'reversal' && !matchesReversal(original, v))
      return fail(
        '原凭证与冲回凭证金额、科目或辅助项不一致，请退回原凭证核对',
        'The reversal no longer matches the original'
      )
  }

  if (
    type === 'post' &&
    !totalsFit([
      book.opening,
      ...book.periods.flatMap((p) => posted(p).map((v) => v.entries)),
      ...rows.map((v) => v.entries)
    ])
  ) {
    return fail('过账后账簿累计发生额超过精确范围', 'Accumulated postings exceed exact integer precision')
  }
  const counters = type === 'post' ? postingCounters(book, period, rows.length) : { seq: 0, number: 0 }
  if (!counters) return fail('过账序号或凭证号异常，请先核对', 'Check posting sequences and voucher numbers')
  const updated = rows.map((previous): Voucher => {
    const v = structuredClone(previous)
    v.revision++
    switch (type) {
      case 'submit':
      case 'reject':
        v.status = type === 'submit' ? 'pending' : 'returned'
        v.reason = type === 'reject' ? command.reason?.trim() : undefined
        v.reviewer = undefined
        v.approval = undefined
        break
      case 'approve':
        v.status = 'approved'
        v.reviewer = signer
        v.approval = { revision: v.revision, reviewer: signer, contentKey: contentKey(book, period, v, v.revision) }
        break
      case 'post':
        v.status = 'posted'
        v.postedBy = signer
        v.number = officialNumber(numberRule(book, period), ++counters.number)
        v.postingSeq = ++counters.seq
        break
    }
    return v
  })
  return { ok: true, rows: updated }
}
