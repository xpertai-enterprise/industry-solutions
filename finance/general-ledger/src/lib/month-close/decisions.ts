import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import {
  ProjectAccessRuntimeCapability,
  ProjectPipelineEvidenceRuntimeCapability,
  type ProjectPipelineOperationContext as Context
} from '@xpert-ai/plugin-sdk'
import type {
  ProjectPipelineEvidenceRef,
  ProjectPipelineOperationReceipt,
  ProjectPipelinePolicyReceipt,
  ApprovalRule
} from '@xpert-ai/contracts'
import type { Book, Period, Command } from '../../domain/types.js'
import type { CloseWork } from '../../domain/month-close.js'
import type { FinanceLedgerEntity } from '../platform/finance-ledger.entity.js'
import type { FinanceScope } from '../platform/schemas.js'
import { canAct, memberCode } from '../platform/collaboration.js'
import { CloseProject, scope } from './project.js'
import { proposalNode, templateForBook } from './configuration.js'
import { amounts, check, closeState, digest, parseKey, period, reference, targetDigest } from './facts.js'

const decision = z
  .object({
    id: z.string().uuid(),
    kind: z.literal('human'),
    actorId: z.string().uuid(),
    generation: z.number().int().positive(),
    nodeInstanceId: z.string().uuid(),
    roundId: z.string().uuid(),
    operationId: z.string().uuid(),
    outcome: z.enum(['confirm', 'decline']),
    policyRef: z.string(),
    inputDigest: z.string(),
    evidence: z.array(z.unknown())
  })
  .strict()
const gateActions: Record<string, string> = {
  apply_closing: 'confirm_closing',
  apply_approve: 'confirm_approve',
  apply_reject: 'confirm_approve',
  apply_post: 'confirm_post',
  apply_close: 'confirm_close',
  apply_publish: 'confirm_publish'
}
export function acceptedInput(c: Context, p: Period, port: string, from: string) {
  const input = c.inputs[port]
  const prior =
    input?.kind === 'evidence' && p.monthClose?.work.find((w) => w.operationId === input.value.producerOperationId)
  if (
    !prior ||
    !prior.accepted ||
    prior.node !== from ||
    prior.roundId !== c.work.roundId ||
    prior.runId !== c.work.runId ||
    prior.generation !== c.work.generation ||
    prior.inputDigest !== c.work.inputDigest ||
    input.kind !== 'evidence' ||
    digest(reference(c.subjects[0].objectKey, prior)) !== digest(input.value)
  )
    throw new ConflictException('INVALID_PREDECESSOR')
  return prior.accepted
}
export function workAt(c: Context, p: Period, node: string): CloseWork {
  return {
    ...c.work,
    node,
    subjectDigest: c.subjects[0].digest,
    target: targetDigest(p),
    portDigest: digest(c.inputs),
    inputs: Object.values(c.inputs).flatMap((i) =>
      i.kind === 'evidence' && i.value.producerOperationId ? [i.value.producerOperationId] : []
    )
  }
}
function gateCommand(
  row: FinanceLedgerEntity,
  p: Period,
  c: Context,
  gate: string,
  actor: FinanceScope,
  outcome: string
): Command {
  const prior = acceptedInput(c, p, 'proposal', proposalNode(gate))
  const b = row.book
  if (prior.target !== targetDigest(p) || prior.revision > b.revision || !['confirm', 'decline'].includes(outcome))
    throw new ConflictException('STALE_MONTH_CLOSE_DECISION')
  const { state, errors, transfer } = check(b, p)
  let command: Command
  const status = closeState(b, p)
  const confirm = outcome === 'confirm'
  if (confirm && prior.blockers.length) throw new ConflictException('REVIEW_BLOCKERS_REMAIN')
  if (gate === 'confirm_closing' && status === 'open' && !errors.length && state.remaining.length)
    command = { type: 'closing' }
  else if (
    gate === 'confirm_approve' &&
    status === 'pending' &&
    transfer &&
    // Collaborative books require a distinct reviewer. Solo books intentionally
    // keep the human confirmation/audit gate while allowing the owner to confirm
    // the same transfer that the all-in-one assistant prepared.
    (transfer.author !== memberCode(actor) || row.book.workflowMode === 'solo') &&
    (!confirm || (errors.every((k) => k === 'posted') && state.open.length === 1))
  )
    command = confirm
      ? { type: 'approve', ids: [transfer.id] }
      : { type: 'reject', ids: [transfer.id], reason: '月结复核退回 · ' + prior.summary.slice(0, 280) }
  else if (
    gate === 'confirm_post' &&
    status === 'approved' &&
    transfer &&
    errors.every((k) => k === 'posted') &&
    state.open.length === 1
  )
    command = { type: 'post', ids: [transfer.id] }
  else if (gate === 'confirm_close' && state.canClose && !errors.length) command = { type: 'close' }
  else if (gate === 'confirm_publish' && status === 'closed' && !errors.length) command = { type: 'publish' }
  else throw new ConflictException('MONTH_CLOSE_GATE_BLOCKED')
  if (!canAct(actor, row, command)) throw new ForbiddenException('LEDGER_DUTY_REQUIRED')
  return command
}

@Injectable()
export class CloseDecisions {
  constructor(@Inject(CloseProject) private readonly project: CloseProject) {}

  async route(c: Context, node: string): Promise<ProjectPipelinePolicyReceipt> {
    const { row, p } = await this.project.pinned(c)
    await this.project.active(c, c.work, node)
    const status = closeState(row.book, p)
    if (node === 'period_state') return { status: 'decided', outcome: status, evidence: [] }
    if (node !== 'ready' || status !== 'open') return { status: 'blocked', code: 'INVALID_CLOSE_STATE' }
    const a = acceptedInput(c, p, 'list', 'prepare_accounts')
    const r = acceptedInput(c, p, 'review', 'check_journals')
    const { state, errors } = check(row.book, p)
    const outcome =
      errors.length || a.blockers.length || r.blockers.length ? 'fix' : state.remaining.length ? 'transfer' : 'clear'
    return {
      status: 'decided',
      outcome,
      evidence: Object.values(c.inputs).flatMap((i) => (i.kind === 'evidence' ? [i.value] : []))
    }
  }

  async authorize(
    c: Context,
    gate: string,
    input: {
      candidateSelectionKey: string
      approval?: ApprovalRule
      outcome: string
      evidence: ProjectPipelineEvidenceRef[]
    }
  ) {
    // The shared and Solo templates use the same policy refs and gate keys,
    // but Solo deliberately binds both human gates to the project owner.
    // Resolve the candidate role from the active book template instead of the
    // shared-template registry, which would incorrectly require `signer`.
    const { row, p } = await this.project.pinned(c)
    const spec = templateForBook(row.book).nodes.find((n) => n.key === gate)
    if (
      spec?.kind !== 'human_gate' ||
      !input.approval ||
      spec.candidateRoleKey !== input.candidateSelectionKey ||
      !spec.outcomes.includes(input.outcome)
    )
      return false
    await this.project.active(c, c.work, gate)
    const access = await this.project.runtime.require(ProjectAccessRuntimeCapability).assertEdit(c)
    if (access.role === 'assistant' || access.archived || access.projectId !== c.projectId) return false
    const proposal = c.inputs.proposal
    if (proposal.kind !== 'evidence' || input.evidence.some((r) => digest(r) !== digest(proposal.value))) return false
    // The host rechecks assignment, groups and membership transactionally when storing this human decision.
    try {
      gateCommand(row, p, c, gate, scope(c), input.outcome)
      return true
    } catch (e) {
      if (e instanceof ConflictException || e instanceof ForbiddenException) return false
      throw e
    }
  }

  private async signed(c: Context, node: string, row: FinanceLedgerEntity, p: Period) {
    const gate = gateActions[node]
    const ref = c.inputs.decision
    const proposal = c.inputs.proposal
    if (
      !gate ||
      ref?.kind !== 'evidence' ||
      ref.value.schemaRef !== 'platform.human-decision@1' ||
      ref.value.resolverRef !== 'platform.pipeline-decision@1' ||
      proposal?.kind !== 'evidence'
    )
      throw new ForbiddenException('HUMAN_DECISION_REQUIRED')
    const d = decision.parse(
      await this.project.runtime.require(ProjectPipelineEvidenceRuntimeCapability).read(c, ref.value)
    )
    if (
      ref.value.objectKey !== d.id ||
      ref.value.producerOperationId !== d.operationId ||
      d.roundId !== c.work.roundId ||
      d.generation !== c.work.generation ||
      d.inputDigest !== c.work.inputDigest ||
      d.policyRef !== 'finance.' + gate + '@1' ||
      d.outcome !== (node === 'apply_reject' ? 'decline' : 'confirm') ||
      !d.evidence.some((e) => digest(e) === digest(proposal.value))
    )
      throw new ForbiddenException('DECISION_MISMATCH')
    const graph = await this.project.active(c, c.work, node)
    const gateNode = graph.nodes.find((n) => n.id === d.nodeInstanceId)
    if (
      gateNode?.projection.nodeKey !== gate ||
      gateNode.projection.state.lifecycle !== 'completed' ||
      gateNode.projection.state.freshness !== 'current' ||
      gateNode.projection.state.applicability !== 'selected'
    )
      throw new ForbiddenException('DECISION_GATE_MISMATCH')
    const actor = { ...scope(c), userId: d.actorId }
    const access = await this.project.runtime
      .require(ProjectAccessRuntimeCapability)
      .assertEdit({ actor, projectId: c.projectId })
    if (access.role === 'assistant' || access.projectId !== c.projectId || access.archived)
      throw new ForbiddenException('DECISION_ACTOR_REVOKED')
    const command = gateCommand(row, p, c, gate, actor, d.outcome)
    const requestId = 'close-' + digest([d.id, node, proposal.value.digest])
    if (p.monthClose?.work.some((w) => w.decisionId === d.id)) throw new ConflictException('DECISION_ALREADY_USED')
    return {
      id: d.id,
      actor,
      input: {
        entityId: row.entityId,
        bookId: row.bookId,
        periodId: p.id,
        expectedRevision: row.revision,
        requestId,
        command
      }
    }
  }

  async operation(c: Context, node: string, execute: boolean): Promise<ProjectPipelineOperationReceipt> {
    const [s] = c.subjects
    if (c.subjects.length !== 1 || !s || c.work.inputDigest !== digest([s]))
      throw new ConflictException('INVALID_MONTH_CLOSE_SCOPE')
    // An earlier operation's immutable receipt remains inspectable after a correction.
    // Never execute from the historical lookup, even when its inputs happen to match.
    const { row, p } = execute ? await this.project.pinned(c) : await this.project.visible(c, parseKey(s.objectKey))
    const receiptKey = c.work.operationId
    const existing = p.monthClose?.work.find((w) => w.operationId === receiptKey)
    if (existing) {
      if (
        existing.portDigest !== digest(c.inputs) ||
        existing.runId !== c.work.runId ||
        existing.node !== node ||
        existing.roundId !== c.work.roundId ||
        existing.inputDigest !== c.work.inputDigest ||
        existing.nodeInstanceId !== c.work.nodeInstanceId ||
        existing.generation !== c.work.generation ||
        !existing.accepted ||
        (existing.receipt &&
          !row.receipts.some(
            (r) => r.requestId === existing.receipt && r.periodId === p.id && r.revision === existing.accepted?.revision
          ))
      )
        throw new ConflictException('MONTH_CLOSE_RECEIPT_CONFLICT')
      return { status: 'succeeded', receiptKey, outputs: { result: reference(s.objectKey, existing) } }
    }
    if (!execute) return { status: 'unknown', receiptKey }
    const desired: Record<string, string | string[]> = {
      load_approved: 'approved',
      load_reports: ['closed', 'published'],
      load_signed: 'published'
    }
    const action = gateActions[node] ? await this.signed(c, node, row, p) : undefined
    if (!action) {
      await this.project.active(c, c.work, node)
      const expected = desired[node]
      if (!expected || !(Array.isArray(expected) ? expected : [expected]).includes(closeState(row.book, p)))
        throw new ConflictException('MISSING_LEDGER_FACT')
    }
    const work = workAt(c, p, node)
    const change = (book: Book) => {
        const next = period(book, p.id)
        if (action) {
          work.decisionId = action.id
          work.receipt =
            row.book.workflowMode === 'solo'
              ? action.input.requestId + (node === 'apply_closing' ? ':2' : ':1')
              : action.input.requestId
        }
        const transfer = next.vouchers.find((v) => v.kind === 'closing')
        const description: Record<string, string> = {
          apply_closing:
            row.book.workflowMode === 'solo' ? '结转凭证已生成、复核并记账' : '结转凭证已生成，待真人复核',
          apply_approve: '结转凭证已复核',
          apply_reject: '结转凭证已退回，待原制单人撤回整改',
          apply_post: '结转凭证已记账',
          apply_close: row.book.workflowMode === 'solo' ? '已关账并签发三表' : '已关账，三表待签发',
          apply_publish: '三表已签发',
          load_approved: '已核对审核签名和结转版本',
          load_reports: '已核对关账三表，待签发',
          load_signed: '已核对签发版本'
        }
        work.accepted = {
          node,
          period: p.id,
          roundId: work.roundId,
          generation: work.generation,
          inputDigest: work.inputDigest,
          target: targetDigest(next),
          revision: book.revision,
          summary: description[node],
          sources: [
            next.reportRun
              ? 'signed_report'
              : next.closeRun
                ? 'closed_report'
                : transfer
                  ? 'transfer_entries'
                  : 'ledger_totals'
          ],
          blockers: [],
          amounts: amounts(book, next),
          ...(next.reportRun ? { reportVersion: next.reportRun.version } : {})
        }
        next.monthClose!.work.push(work)
      }
    if (action && row.book.workflowMode === 'solo' && node === 'apply_closing') {
      await this.project.store.saveCloseBatch(row, change, action, (book, step) => {
        const current = book.periods.find((item) => item.id === p.id)!
        const transfer = current.vouchers.find((voucher) => voucher.kind === 'closing')
        if (step === 0) return { type: 'closing' }
        if (!transfer) throw new ConflictException('MONTH_CLOSE_TRANSFER_MISSING')
        if (step === 1) return { type: 'approve', ids: [transfer.id] }
        if (step === 2) return { type: 'post', ids: [transfer.id] }
        return
      })
    } else if (action && row.book.workflowMode === 'solo' && node === 'apply_close') {
      await this.project.store.saveCloseBatch(row, change, action, (_book, step) => {
        if (step === 0) return { type: 'close' }
        if (step === 1) return { type: 'publish' }
        return
      })
    } else {
      await this.project.store.saveClose(row, change, action)
    }
    return { status: 'succeeded', receiptKey, outputs: { result: reference(s.objectKey, work) } }
  }
}
