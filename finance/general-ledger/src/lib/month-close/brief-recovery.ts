import { createHash } from 'node:crypto'
import { ConflictException, ForbiddenException, Logger } from '@nestjs/common'
import { z } from 'zod/v3'
import type { ProjectPipelineGraph } from '@xpert-ai/contracts'
import type { ProjectPipelineAssistantContext } from '@xpert-ai/plugin-sdk'
import { isSoloBook, type Book, type Period } from '../../domain/types.js'
import { closeResult, type BriefRecovery, type CloseWork } from '../../domain/month-close.js'
import type { FinanceScope } from '../platform/index.js'
import { memberCode } from '../platform/collaboration.js'
import { CloseProject, scope } from './project.js'
import { acceptedInput } from './decisions.js'
import { soloAssistantSlot, subjectRef, templateForBook } from './configuration.js'
import {
  acceptance,
  amounts,
  closeState,
  digest,
  outputSchema,
  period,
  reference,
  subject,
  targetDigest,
  targetSchema,
  type Target
} from './facts.js'

const hash = z.string().regex(/^[a-f0-9]{64}$/)
const supplement = targetSchema.extend({
  basis: hash,
  expectedRevision: z.number().int().nonnegative(),
  requestId: z.string().uuid(),
  summary: z.string().trim().min(4).max(450),
  risk: z.string().trim().min(2).max(200),
  followUp: z.string().trim().min(2).max(145),
  decision: z.string().trim().min(2).max(200),
  responsible: z.string().trim().min(2).max(35),
  dueDate: z.string().date(),
  reason: z.string().trim().min(4).max(200)
})

const conflict = () => new ConflictException('BRIEF_RECOVERY_CONFLICT')
const unavailable = () => new ConflictException('BRIEF_RECOVERY_UNAVAILABLE')

// Same opaque execution key as platform lease diagnostics. Never emit prompts, identities or accounting facts.
export function briefEvent(
  executionId: string,
  stage: 'submit' | 'supplement' | 'reconcile',
  outcome: 'valid' | 'entered' | 'saved' | 'stale' | 'unknown' | 'missing' | 'verified'
) {
  const execution = createHash('sha256').update(executionId).digest('hex').slice(0, 16)
  const affected =
    outcome === 'saved'
      ? ' affected=1'
      : outcome === 'stale'
        ? ' affected=0'
        : outcome === 'unknown'
          ? ' affected=unknown'
          : ''
  Logger.log(stage + ' ' + outcome + ' execution=' + execution + affected, 'FinanceBrief')
}

/** FinanceStore.saveClose guarantees exactly one affected row or a typed stale/unknown result. */
export async function saveBrief(
  project: CloseProject,
  work: CloseWork,
  stage: 'submit' | 'supplement',
  row: Parameters<CloseProject['store']['saveClose']>[0],
  change: (book: Book) => void
) {
  const executionId = work.executor!.executionId
  let valid = false
  try {
    await project.store.saveClose(row, (book) => {
      change(book)
      valid = true
      briefEvent(executionId, stage, 'valid')
    })
    briefEvent(executionId, stage, 'saved')
  } catch (error) {
    if (valid)
      briefEvent(
        executionId,
        stage,
        error instanceof ConflictException && error.message === 'MONTH_CLOSE_RELOAD_REQUIRED' ? 'stale' : 'unknown'
      )
    throw error
  }
}

/** Diagnostic events contain only a stage, a known outcome and elapsed time. Never log the input or identity. */
export async function observeBrief<T>(stage: 'submit' | 'supplement' | 'reconcile', run: () => Promise<T>) {
  const started = Date.now()
  Logger.log(stage + ' started', 'FinanceBrief')
  try {
    const result = await run()
    const outcome =
      result === null
        ? 'missing'
        : typeof result === 'object' && result && 'replayed' in result && result.replayed
          ? 'duplicate'
          : stage === 'reconcile'
            ? 'verified'
            : stage === 'supplement'
              ? 'registered'
              : 'accepted'
    Logger.log(stage + ' ' + outcome + ' elapsedMs=' + (Date.now() - started), 'FinanceBrief')
    return result
  } catch (error) {
    const reason =
      error instanceof z.ZodError
        ? 'INVALID_INPUT'
        : error instanceof ForbiddenException
          ? 'ACCESS_DENIED'
          : error instanceof ConflictException && /^[A-Z_]{1,60}$/.test(error.message)
            ? error.message
            : 'UNCONFIRMED'
    Logger.warn(stage + ' ' + reason + ' elapsedMs=' + (Date.now() - started), 'FinanceBrief')
    throw error
  }
}

function workFor(p: Period, node: string) {
  const work = p.monthClose?.work.filter((x) => x.node === node).at(-1)
  if (!work) throw unavailable()
  return work
}

export function signedBasis(book: Book, p: Period) {
  const work = workFor(p, 'brief')
  const analysis = workFor(p, 'analyze')
  const report = workFor(p, 'load_signed')
  if (closeState(book, p) !== 'published' || !work.executor || !analysis.accepted || !report.accepted) throw conflict()
  const facts = amounts(book, p)
  const reportVersion = p.reportRun!.version
  const s = subject(book, p)
  const target = targetDigest(p)
  const reportRef = reference(s.objectKey, report)
  const analysisRef = reference(s.objectKey, analysis)
  const ports = {
    subject: { kind: 'subjects', value: [s] },
    report: { kind: 'evidence', value: reportRef },
    analysis: { kind: 'evidence', value: analysisRef }
  }
  if (
    work.inputDigest !== digest([s]) ||
    work.portDigest !== digest(ports) ||
    work.inputs.length !== 2 ||
    !work.inputs.includes(report.operationId) ||
    !work.inputs.includes(analysis.operationId) ||
    analysis.inputs.length !== 1 ||
    analysis.inputs[0] !== report.operationId ||
    !hash.safeParse(analysis.submissionDigest).success ||
    !!work.accepted !== !!work.submissionDigest ||
    (work.submissionDigest && !hash.safeParse(work.submissionDigest).success) ||
    (work.manualBrief && work.accepted) ||
    p.monthClose!.work.some(
      (w) =>
        w !== work &&
        w.node === 'brief' &&
        w.roundId === work.roundId &&
        (w.accepted || w.manualBrief || w.submissionDigest)
    )
  )
    throw conflict()

  for (const item of [report, analysis, work]) {
    if (
      item.runId !== work.runId ||
      item.instanceId !== work.instanceId ||
      item.roundId !== work.roundId ||
      item.generation !== work.generation ||
      item.inputDigest !== work.inputDigest ||
      item.subjectDigest !== s.digest ||
      item.target !== target
    )
      throw conflict()
    const result = closeResult(item)
    if (!result && item === work && !work.manualBrief) continue
    if (
      !result ||
      !outputSchema(item.node).safeParse(result).success ||
      result.roundId !== work.roundId ||
      result.inputDigest !== work.inputDigest ||
      result.generation !== work.generation ||
      result.period !== p.id ||
      result.target !== target ||
      result.reportVersion !== reportVersion ||
      result.blockers.length ||
      !result.sources.includes('signed_report') ||
      digest(result.amounts) !== digest(facts) ||
      (item === work && !result.sources.includes('analysis'))
    )
      throw conflict()
  }

  const basis = digest([
    s,
    target,
    work.instanceId,
    work.runId,
    work.roundId,
    work.generation,
    work.nodeInstanceId,
    work.operationId,
    work.executor,
    work.portDigest
  ])
  if (work.manualBrief) {
    const { receiptDigest, ...receipt } = work.manualBrief
    if (
      !receipt.result.summary.includes('【真人补交】') ||
      receipt.basis !== basis ||
      receiptDigest !== digest(receipt) ||
      receipt.result.revision !== receipt.expectedRevision + 1 ||
      !hash.safeParse(receipt.submissionDigest).success
    )
      throw conflict()
  }
  return {
    work,
    executor: work.executor,
    analysis,
    analysisSummary: analysis.accepted.summary,
    report,
    basis,
    facts,
    reportVersion,
    key: s.objectKey
  }
}

/** Host recovery already fences the latest failed operation. Read only its original pinned evidence. */
export async function reconcileBrief(project: CloseProject, c: ProjectPipelineAssistantContext) {
  briefEvent(c.executor.executionId, 'reconcile', 'entered')
  const { row, p } = await project.pinned(c)
  const { work, executor, key } = signedBasis(row.book, p)
  const chosen = await project.selected(c, isSoloBook(row.book) ? soloAssistantSlot : 'director_slot')
  if (
    c.work.operationId !== work.operationId ||
    c.work.instanceId !== work.instanceId ||
    c.work.nodeInstanceId !== work.nodeInstanceId ||
    c.work.runId !== work.runId ||
    c.work.roundId !== work.roundId ||
    c.work.generation !== work.generation ||
    c.work.inputDigest !== work.inputDigest ||
    digest(c.inputs) !== work.portDigest ||
    chosen.xpertId !== executor.xpertId ||
    chosen.appointmentId !== executor.appointmentId ||
    c.executor.executionId !== executor.executionId ||
    c.executor.xpertId !== executor.xpertId ||
    c.executor.conversationId !== executor.conversationId ||
    executor.actor !== memberCode(scope(c)) ||
    (c.executor.userId && c.actor.userId !== c.executor.userId)
  )
    throw conflict()
  acceptedInput(c, p, 'report', 'load_signed')
  acceptedInput(c, p, 'analysis', 'analyze')
  briefEvent(executor.executionId, 'reconcile', closeResult(work) ? 'verified' : 'missing')
  return closeResult(work) ? { result: reference(key, work) } : null
}

type GraphNode = ProjectPipelineGraph['nodes'][number]
function currentNode(graph: ProjectPipelineGraph, node: string) {
  const matches = graph.nodes.filter((n) => n.projection.nodeKey === node)
  const item = matches[0]
  if (
    matches.length !== 1 ||
    item.projection.state.applicability !== 'selected' ||
    item.projection.state.freshness !== 'current'
  )
    throw unavailable()
  return item
}
function matchesEvidence(n: GraphNode, key: string, work: CloseWork) {
  return (
    n.id === work.nodeInstanceId &&
    n.projection.state.lifecycle === 'completed' &&
    n.projection.evidence.some((r) => digest(r) === digest(reference(key, work)))
  )
}

/** Missing data never authorizes a manual write. Observe the exact terminal native attempt. */
function failedAttempt(graph: ProjectPipelineGraph, node: GraphNode, work: CloseWork) {
  const ids = node.executionIds ?? []
  const attempts = graph.tasks.executions.filter((e) => e.id && ids.includes(e.id) && node.taskIds.includes(e.taskId))
  const latest = attempts.sort((a, b) => b.attempt - a.attempt)[0]
  return (
    graph.round.state === 'active' &&
    ['active', 'waiting'].includes(graph.runState) &&
    node.projection.state.lifecycle === 'failed' &&
    node.projection.state.readiness === 'blocked' &&
    !node.projection.evidence.length &&
    !graph.attentions.some((a) => a.state === 'open' && a.kind === 'unknown') &&
    graph.attentions.some(
      (a) =>
        a.nodeInstanceId === node.id &&
        a.state === 'open' &&
        a.kind === 'blocked' &&
        a.generation === work.generation &&
        a.inputDigest === work.inputDigest
    ) &&
    ids.length === attempts.length &&
    latest &&
    latest.sourceKey === work.operationId &&
    latest.agentExecutionId === work.executor?.executionId &&
    latest.conversationId === work.executor?.conversationId &&
    latest.xpertId === work.executor?.xpertId &&
    latest.status === 'failed' &&
    attempts.every(
      (a) =>
        a.status === 'failed' &&
        !!a.completedAt &&
        !!a.runtimeStatus &&
        ['failed', 'error', 'interrupted', 'timeout'].includes(a.runtimeStatus)
    ) &&
    !graph.actions.retries.some((a) => a.nodeInstanceId === node.id)
  )
}

// Progress reads and recovery must agree on the exact set of signed and delivered evidence.
export function briefDelivery(
  graph: ProjectPipelineGraph,
  values: ReturnType<typeof signedBasis>,
  projectId: string,
  chosen: { xpertId: string; appointmentId: string },
  template = templateForBook({ workflowMode: 'collaborative' })
) {
  const { work, executor, report, analysis, key } = values
  if (
    graph.historical ||
    graph.projectId !== projectId ||
    graph.tasks.projectId !== projectId ||
    graph.instance.authority !== 'platform' ||
    graph.instance.id !== work.instanceId ||
    graph.instance.sourceKey !== JSON.stringify([template.key, subjectRef, key]) ||
    graph.runId !== work.runId ||
    graph.roundId !== work.roundId ||
    graph.round.inputDigest !== work.inputDigest ||
    graph.round.generation !== work.generation ||
    digest(graph.definition) !== digest(template) ||
    chosen.appointmentId !== executor.appointmentId ||
    chosen.xpertId !== executor.xpertId ||
    !matchesEvidence(currentNode(graph, 'load_signed'), key, report) ||
    !matchesEvidence(currentNode(graph, 'analyze'), key, analysis)
  )
    throw conflict()
  const node = currentNode(graph, 'brief')
  if (node.id !== work.nodeInstanceId) throw conflict()
  const result = closeResult(work)
  const verified = !!result && matchesEvidence(node, key, work)
  const delivered =
    verified &&
    graph.runState === 'completed' &&
    graph.round.state === 'completed' &&
    !graph.attentions.some((a) => a.state === 'open' && (a.kind === 'unknown' || a.kind === 'blocked')) &&
    currentNode(graph, 'delivered').projection.state.lifecycle === 'completed'
  return { node, result, verified, delivered }
}

async function inspect(
  project: CloseProject,
  actor: FinanceScope,
  xpertId: string,
  target: Target,
  explicitProject?: string
) {
  const initial = await project.store.closeRow(actor, target)
  const projectId = initial.book.monthCloseProjectId
  if (!projectId || (explicitProject && projectId !== explicitProject)) throw new ForbiddenException()
  const c = { actor, projectId }
  const chosen = workFor(period(initial.book, target.periodId), 'brief').executor
  if (!chosen || chosen.xpertId !== xpertId) throw new ForbiddenException()
  const row = await project.directorLedger(actor, target, chosen, projectId)
  const p = period(row.book, target.periodId)
  const values = signedBasis(row.book, p)
  const { work, key } = values
  const graph = await project.graph(c, key)
  if (!graph) throw conflict()
  const { node, result, verified, delivered } = briefDelivery(graph, values, projectId, chosen, templateForBook(row.book))
  if (!verified && !failedAttempt(graph, node, work)) throw unavailable()
  return { ...values, row, delivered, result }
}

export async function briefRecovery(
  project: CloseProject,
  actor: FinanceScope,
  xpertId: string,
  raw: unknown,
  explicitProject?: string
): Promise<BriefRecovery> {
  const { work, basis, row, analysisSummary, facts, reportVersion, delivered, result } = await inspect(
    project,
    actor,
    xpertId,
    targetSchema.parse(raw),
    explicitProject
  )
  return {
    state: delivered ? 'delivered' : work.accepted ? 'accepted' : work.manualBrief ? 'registered' : 'missing',
    basis,
    revision: row.revision,
    reportVersion,
    generation: work.generation,
    analysis: analysisSummary,
    amounts: facts,
    ...(result ? { summary: result.summary, source: work.manualBrief ? 'human' : 'assistant' } : {}),
    ...(work.manualBrief ? { submittedAt: work.manualBrief.submittedAt } : {})
  }
}

export async function supplementBrief(
  project: CloseProject,
  actor: FinanceScope,
  xpertId: string,
  raw: unknown,
  explicitProject?: string
) {
  const input = supplement.parse(raw)
  const {
    entityId,
    bookId,
    periodId,
    requestId,
    expectedRevision,
    summary,
    risk,
    followUp,
    decision,
    responsible,
    dueDate,
    reason
  } = input
  const target = { entityId, bookId, periodId }
  const { row, work, basis } = await inspect(project, actor, xpertId, target, explicitProject)
  briefEvent(work.executor!.executionId, 'supplement', 'entered')
  if (basis !== input.basis || work.accepted) throw conflict()
  const submittedBy = memberCode(actor)
  const submissionDigest = digest(input)
  function sameRequest(previous: NonNullable<CloseWork['manualBrief']>) {
    if (
      previous.requestId !== requestId ||
      previous.actor !== submittedBy ||
      previous.submissionDigest !== submissionDigest
    )
      throw conflict()
    return { registered: true, replayed: true } as const
  }
  if (work.manualBrief) return sameRequest(work.manualBrief)
  if (row.revision !== expectedRevision) throw new ConflictException('STALE_BOOK')
  try {
    await saveBrief(project, work, 'supplement', row, (book) => {
      const month = period(book, periodId)
      const saved = workFor(month, 'brief')
      if (saved.operationId !== work.operationId || saved.manualBrief || saved.accepted || saved.submissionDigest)
        throw conflict()
      const result = acceptance(book, month, saved, {
        sources: ['signed_report', 'analysis'],
        summary: '【真人补交】' + summary,
        risk,
        followUp: responsible + ' · ' + followUp,
        decision
      })
      result.summary += ' 跟进期限 · ' + dueDate
      const receipt = {
        actor: submittedBy,
        requestId,
        submittedAt: new Date().toISOString(),
        submissionDigest,
        reason,
        responsible,
        followUp,
        dueDate,
        basis,
        expectedRevision,
        result
      }
      saved.manualBrief = { ...receipt, receiptDigest: digest(receipt) }
      // Keep the authorized audit page and private receipt atomic. Never copy the narrative or source IDs.
      book.logs.unshift({
        actor: submittedBy,
        period: month.id,
        date: receipt.submittedAt.slice(0, 10),
        action: 'supplementBrief',
        detail: 'V' + result.reportVersion + ' · ' + receipt.submittedAt
      })
    })
  } catch (error) {
    // A simultaneous submission may have won the compare-and-set. Only re-read. Never repeat a write.
    if (!(error instanceof ConflictException && error.message === 'MONTH_CLOSE_RELOAD_REQUIRED')) throw error
    const latest = await inspect(project, actor, xpertId, target, explicitProject)
    if (latest.work.manualBrief) return sameRequest(latest.work.manualBrief)
    throw error
  }
  return { registered: true, replayed: false } as const
}
