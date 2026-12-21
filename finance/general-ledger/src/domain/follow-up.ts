import { preservesCashLink } from './cash-links.js'
import { numberRule, officialNumber } from './documents-number.js'
import { bankVerifier } from './documents-origins.js'
import type { FollowUpCard, FollowUpStage } from './follow-up-view.js'
import { hasValidApproval } from './journal.js'
import { validate } from './ledger.js'
import type { CloseWork } from './month-close.js'
import type { Book, Period, Voucher } from './types.js'

export type { FollowUpStage } from './follow-up-view.js'

/** Server-only. Candidate and claimant codes must not appear in project task titles or client cards. */
export interface FollowUpState {
  stage: FollowUpStage
  role: FollowUpCard['role']
  since: number
  candidates: string[]
  claimedBy?: string
  paused: boolean
  ready: boolean
  voucherRevision?: number
  remindedAt?: number
  escalatedAt?: number
}

export interface FollowUpInput {
  book: Book
  period: Period
  voucherId: string
  ownerCode: string
  now: number
  /** Eligible project member codes may only narrow the book's own grants. */
  allowed?: readonly string[]
  paused?: boolean
  cancelled?: boolean
  /** Current-period checks cleared and the original round may be resumed with a new subject. */
  ready?: boolean
  /** A later round accepted both linked reviews for the current subject. */
  verified?: boolean
}

const hour = 3_600_000

function validPosting(book: Book, period: Period, v: Voucher) {
  if (!v.number || !v.postedBy?.trim() || !Number.isSafeInteger(v.postingSeq) || (v.postingSeq ?? 0) < 1) return false
  const rule = numberRule(book, period)
  const n = Number(v.number.slice(rule.prefix.length + 1))
  return (
    Number.isSafeInteger(n) &&
    n >= rule.first &&
    v.number === officialNumber(rule, n) &&
    period.vouchers.filter((x) => x.number === v.number).length === 1 &&
    book.periods.flatMap((p) => p.vouchers.filter((x) => x.postingSeq === v.postingSeq)).length === 1
  )
}

/** Only ordinary vouchers are actionable here. A missing, ambiguous or inconsistent record needs a human check. */
export function followUpFacts(book: Book, period: Period, voucherId: string, verified = false): FollowUpStage {
  const rows = period.vouchers.filter((v) => v.id === voucherId)
  const v = rows[0]
  if (
    !book.active ||
    period.status === 'future' ||
    rows.length !== 1 ||
    !voucherId ||
    v.kind !== 'regular' ||
    v.corrects ||
    !v.author?.trim() ||
    !Number.isSafeInteger(v.revision) ||
    v.revision < 1
  )
    return 'blocked'
  if (
    v.status !== 'posted' &&
    (period.status !== 'open' || v.number !== undefined || v.postingSeq !== undefined || v.postedBy !== undefined)
  )
    return 'blocked'

  if (v.status === 'draft' || v.status === 'returned' || v.status === 'pending') {
    if (v.approval || v.reviewer) return 'blocked'
    if (v.status !== 'pending') return 'correct'
    // No signature is expected on a submitted voucher. An approval check here would reject every first review.
    return 'review'
  }
  if (
    !hasValidApproval(book, period, v) ||
    validate(book, period, v, 'zh-CN') ||
    !preservesCashLink(book, period, v, v) ||
    (v.bankOrigins && !bankVerifier(book, period)(v))
  )
    return 'blocked'
  if (v.status === 'approved') return 'post'
  if (v.status !== 'posted' || !validPosting(book, period, v)) return 'blocked'
  return verified ? 'done' : 'verify'
}

function accepted(work: CloseWork, period: Period, digest: string) {
  const result = work.accepted
  return (
    !!result &&
    !!work.executor?.executionId &&
    !!work.executor.appointmentId &&
    !!work.operationId &&
    work.subjectDigest === digest &&
    result.period === period.id &&
    result.node === work.node &&
    result.roundId === work.roundId &&
    result.generation === work.generation &&
    result.inputDigest === work.inputDigest &&
    result.target === work.target
  )
}

/**
 * Compare immutable submissions from the current graph round. The caller checks the live instance, route
 * and execution statuses before accepting the pair. Other open vouchers can still block the overall month.
 */
export function followUpVerified(
  period: Period,
  instanceId: string,
  sourceRoundId: string,
  newRoundId: string,
  subjectDigest: string,
  inputDigest?: string
): boolean {
  if (!instanceId || !sourceRoundId || !newRoundId || newRoundId === sourceRoundId || !subjectDigest) return false
  const work = period.monthClose?.work.filter((w) => w.instanceId === instanceId) ?? []
  const source = work.filter((w) => w.roundId === sourceRoundId && w.node === 'check_journals').at(-1)
  const current = work.filter((w) => w.roundId === newRoundId)
  const preparation = current.filter((w) => w.node === 'prepare_accounts').at(-1)
  const review = current.filter((w) => w.node === 'check_journals').at(-1)
  if (!source?.accepted || !preparation || !review || work.at(-1)?.roundId !== newRoundId) return false
  return (
    source.runId === review.runId &&
    source.generation < review.generation &&
    source.subjectDigest !== subjectDigest &&
    preparation.runId === review.runId &&
    preparation.generation === review.generation &&
    preparation.inputDigest === review.inputDigest &&
    (inputDigest === undefined || inputDigest === review.inputDigest) &&
    preparation.target === review.target &&
    accepted(preparation, period, subjectDigest) &&
    accepted(review, period, subjectDigest) &&
    preparation.executor?.xpertId !== review.executor?.xpertId &&
    preparation.executor?.executionId !== review.executor?.executionId &&
    review.inputs.includes(preparation.operationId) &&
    review.accepted?.sources.includes('preparation') === true
  )
}

export function followUpCandidates(
  book: Book,
  ownerCode: string,
  voucher: Voucher | undefined,
  stage: FollowUpStage,
  now: number,
  allowed?: readonly string[]
): string[] {
  if (!book.team || !voucher?.author?.trim() || voucher.kind !== 'regular' || !Number.isFinite(now)) return []
  if (stage !== 'review' && stage !== 'correct' && stage !== 'post') return []
  const day = new Date(now + 8 * hour).toISOString().slice(0, 10)
  const duty = stage === 'correct' ? 'prepare' : stage
  const eligible = new Set([ownerCode])
  for (const member of book.team.members) {
    if (member.role === duty && member.expires >= day) eligible.add(member.code)
  }
  return [...eligible]
    .filter((code) => {
      if (!code || code !== code.trim() || (allowed && !allowed.includes(code))) return false
      if (stage === 'correct') return code === voucher.author.trim()
      return stage !== 'review' || code !== voucher.author.trim()
    })
    .sort()
}

/** Rebuild only from freshly authorized server facts. A second read of unchanged facts preserves every timer. */
export function reconcileFollowUp(previous: FollowUpState | undefined, input: FollowUpInput): FollowUpState {
  const { book, period, voucherId, ownerCode, now, allowed } = input
  const voucher = period.vouchers.find((v) => v.id === voucherId)
  const stage = input.cancelled ? 'cancelled' : followUpFacts(book, period, voucherId, input.verified)
  const ready = stage === 'verify' && !!input.ready
  const candidates = followUpCandidates(book, ownerCode, voucher, stage, now, allowed)
  const missing = !candidates.length && (stage === 'review' || stage === 'correct' || stage === 'post')
  const role = missing || stage === 'blocked' || ready ? 'director' : stage === 'correct' ? 'accountant' : 'reviewer'
  // A rapidly returned and re-submitted voucher may reach the same stage before an event is consumed.
  const same =
    previous?.stage === stage &&
    previous.ready === ready &&
    (stage === 'correct' || previous.voucherRevision === voucher?.revision)
  const claimedBy =
    same && previous.claimedBy && candidates.includes(previous.claimedBy)
      ? previous.claimedBy
      : candidates.length === 1
        ? candidates[0]
        : undefined
  return {
    stage,
    role,
    ready,
    candidates,
    voucherRevision: voucher?.revision,
    since: same ? previous.since : now,
    paused: !!input.paused && stage !== 'done' && stage !== 'cancelled',
    ...(claimedBy && { claimedBy }),
    ...(same && previous.remindedAt !== undefined && { remindedAt: previous.remindedAt }),
    ...(same && previous.escalatedAt !== undefined && { escalatedAt: previous.escalatedAt })
  }
}

/** Persist with the caller's expected row version after reconciling the latest membership and voucher. */
export function claimFollowUp(state: FollowUpState, actor: string): FollowUpState | undefined {
  if (
    state.paused ||
    (state.stage !== 'review' && state.stage !== 'post') ||
    !state.candidates.includes(actor) ||
    (state.claimedBy && state.claimedBy !== actor)
  )
    return
  return { ...state, claimedBy: actor }
}

export function dueFollowUp(state: FollowUpState, now: number): 'remind' | 'escalate' | undefined {
  if (
    state.paused ||
    state.stage === 'done' ||
    state.stage === 'cancelled' ||
    (state.stage === 'verify' && !state.ready) ||
    !Number.isFinite(now) ||
    now < state.since ||
    state.escalatedAt !== undefined
  )
    return
  const localHour = new Date(now + 8 * hour).getUTCHours()
  if (localHour < 9 || localHour >= 18) return
  const age = now - state.since
  // For a delayed job send only the most urgent notice. Don't send a reminder after escalating.
  if (state.stage === 'blocked' || (!state.candidates.length && !state.ready) || age >= 48 * hour) return 'escalate'
  if (age >= 24 * hour && state.remindedAt === undefined) return 'remind'
  return
}
