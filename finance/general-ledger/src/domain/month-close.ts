import type { Command, Period, Voucher } from './types.js'

export type MonthCloseStatus = { delivered: boolean; summary?: string }
export type CloseOutput = {
  node: string
  period: string
  roundId: string
  generation: number
  inputDigest: string
  target: string
  revision: number
  summary: string
  sources: string[]
  blockers: string[]
  amounts: Record<string, number>
  reportVersion?: number
}
export type CloseWork = {
  instanceId: string
  runId: string
  roundId: string
  nodeInstanceId: string
  operationId: string
  generation: number
  inputDigest: string
  node: string
  subjectDigest: string
  target: string
  inputs: string[]
  portDigest: string
  executor?: {
    executionId: string
    xpertId: string
    appointmentId: string
    actor: string
    conversationId: string
  }
  accepted?: CloseOutput
  submissionDigest?: string
  decisionId?: string
  receipt?: string
}
export type MonthClose = {
  work: CloseWork[]
  corrections: { voucher: Voucher; withdrawnBy: string; requestId: string }[]
}

/** Keep a book's governance in force during a pause, failed worker or new round. */
export function requiresDecision(p: Period, command: Command) {
  if (!p.monthClose && !p.monthCloseStatus) return false
  if (['closing', 'close', 'publish'].includes(command.type)) return true
  if (command.type === 'withdrawReturnedClosing') return false
  const ids = 'ids' in command ? command.ids : 'id' in command ? [command.id] : []
  return p.vouchers.some((v) => v.kind === 'closing' && ids.includes(v.id))
}

export function withdrawReturned(
  p: Period,
  cmd: Extract<Command, { type: 'withdrawReturnedClosing' }>,
  actor: string,
  requestId: string
) {
  const v = p.vouchers.find((v) => v.id === cmd.id)
  if (
    !p.monthClose ||
    p.status !== 'open' ||
    p.closeRun ||
    p.published ||
    !v ||
    v.kind !== 'closing' ||
    v.status !== 'returned' ||
    v.revision !== cmd.revision ||
    v.number ||
    v.postingSeq ||
    v.postedBy ||
    v.reviewer ||
    v.approval ||
    v.author !== actor ||
    !v.reason?.trim()
  )
    return false
  p.monthClose.corrections.push({ voucher: structuredClone(v), withdrawnBy: actor, requestId })
  p.sequence ??= p.vouchers.length
  p.vouchers = p.vouchers.filter((x) => x !== v)
  return true
}

/** Public handoff requires the signed report and both accepted deliveries from one round. */
export function monthCloseStatus(p: Period): MonthCloseStatus {
  if (p.status !== 'closed' || !p.published) return { delivered: false }
  if (!p.monthClose) return p.monthCloseStatus ?? { delivered: false }
  const report = p.reportRun
  if (!report || report.closeRunId !== p.closeRun?.id) return { delivered: false }
  const work = p.monthClose.work
  const brief = work.find(
    (w) =>
      w.node === 'brief' &&
      w.accepted?.reportVersion === report.version &&
      w.inputs.some((id) =>
        work.some(
          (a) =>
            a.operationId === id &&
            a.node === 'analyze' &&
            a.roundId === w.roundId &&
            a.inputDigest === w.inputDigest &&
            a.accepted?.reportVersion === report.version
        )
      )
  )
  return brief?.accepted ? { delivered: true, summary: brief.accepted.summary } : { delivered: false }
}

export function projectMonthClose(period: Period) {
  if (!period.monthClose) return
  period.monthCloseStatus = monthCloseStatus(period)
  delete period.monthClose
}
