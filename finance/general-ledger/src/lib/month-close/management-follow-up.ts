import type { ProjectPipelineGraph } from '@xpert-ai/contracts'
import { z } from 'zod/v3'
import type { ManualBrief } from '../../domain/month-close.js'
import type { Book, Period } from '../../domain/types.js'
import { briefDelivery, signedBasis } from './brief-recovery.js'
import { templateForBook } from './configuration.js'
import { digest, type Target } from './facts.js'

export const pendingManagementFollowUp = {
  status: 'unverified',
  taskStatus: 'unverified',
  basis: '正式跟进事项或期限待核实，请由有权负责人查阅已交付简报。本期无阻塞或整改完成不能证明下期没有安排。'
} as const

// Old manual receipts stored only the rendered narrative. Accept a single unambiguous split
// only when the reconstructed submission reproduces the original digest byte for byte.
function legacyAction(receipt: ManualBrief, target: Target) {
  const { basis, expectedRevision, requestId, responsible, dueDate, reason, result } = receipt
  const tail = ' 跟进期限 · ' + dueDate
  if (!result.summary.endsWith(tail)) return
  let body = result.summary.slice(0, -tail.length)
  const parts: string[] = []
  for (const marker of ['【真人补交】', ' 风险 · ', ' 跟进 · ' + responsible + ' · ', ' 待决策 · ']) {
    const split = body.split(marker)
    if (split.length !== 2 || !split[1]) return
    parts.push(split[0])
    body = split[1]
  }
  const [, summary, risk, followUp] = parts
  const input = {
    ...target,
    requestId,
    basis,
    expectedRevision,
    summary,
    risk,
    followUp,
    decision: body,
    responsible,
    dueDate,
    reason
  }
  return digest(input) === receipt.submissionDigest ? followUp : undefined
}

/** Called only from the authorized director's private progress query. Never expose raw evidence or identities. */
export function managementFollowUp(
  book: Book,
  period: Period,
  graph: ProjectPipelineGraph,
  chosen: { xpertId: string; appointmentId: string }
) {
  try {
    if (!book.monthCloseProjectId || !period.published) return pendingManagementFollowUp
    const values = signedBasis(book, period)
    const { delivered } = briefDelivery(graph, values, book.monthCloseProjectId, chosen, templateForBook(book))
    const receipt = values.work.manualBrief
    if (!delivered || !receipt || !z.string().date().safeParse(receipt.dueDate).success)
      return pendingManagementFollowUp
    const action =
      receipt.followUp ?? legacyAction(receipt, { entityId: book.entityId, bookId: book.id, periodId: period.id })
    if (
      !action ||
      action.length > 145 ||
      !receipt.responsible ||
      receipt.responsible.length > 35 ||
      !receipt.result.summary.includes(' 跟进 · ' + receipt.responsible + ' · ' + action + ' 待决策 · ') ||
      !receipt.result.summary.endsWith(' 跟进期限 · ' + receipt.dueDate)
    )
      return pendingManagementFollowUp
    return {
      status: 'verified',
      source: 'delivered_manual_brief',
      reportVersion: values.reportVersion,
      responsible: receipt.responsible,
      dueDate: receipt.dueDate,
      action,
      taskStatus: 'unverified',
      basis: '已核对正式简报中的安排。未核实是否另建任务、是否已办或逾期。与本期阻塞及整改状态分开说明。'
    } as const
  } catch {
    return pendingManagementFollowUp
  }
}
