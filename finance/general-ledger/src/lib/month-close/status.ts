import { ConflictException, ForbiddenException, HttpException } from '@nestjs/common'
import type { ProjectPipelineGraph, ProjectTaskGraph } from '@xpert-ai/contracts'
import {
  ProjectTasksRuntimeCapability,
  type IAgentMiddlewareContext,
  type ProjectPipelineContext
} from '@xpert-ai/plugin-sdk'
import type { Repository } from 'typeorm'
import { z } from 'zod/v3'
import { closeResult } from '../../domain/month-close.js'
import { followUpFacts } from '../../domain/follow-up.js'
import type { Book, Period } from '../../domain/types.js'
import { assistantExecutions } from '../follow-up/assistant-model.js'
import type { FollowUpEntity } from '../follow-up/entity.js'
import { roles } from '../roles.js'
import { memberCode } from '../platform/collaboration.js'
import type { ReadingContext } from '../platform/evidence.js'
import { assistantNodesForBook, subjectRef, slotsForBook, templateForBook } from './configuration.js'
import { check, closeState, digest, objectKey, period, reference, subject, targetSchema } from './facts.js'
import { managementFollowUp, pendingManagementFollowUp } from './management-follow-up.js'
import type { CloseProject } from './project.js'
import type { AppointmentScope } from './service.js'

export type DirectorContext = ReadingContext & Pick<IAgentMiddlewareContext, 'callerType'>
const statusTarget = targetSchema.extend({ revision: z.number().int().nonnegative() })
export type StatusTarget = z.infer<typeof statusTarget>
type Attempt = ProjectTaskGraph['executions'][number]
const followUpProvider = 'finance.close_follow_up'
const unavailable = (code: string, message: string) => ({ ok: false as const, code, message, executed: false as const })
const denied = () =>
  unavailable('CLOSE_STATUS_DENIED', '当前账簿、项目或岗位范围不允许核实月结进度。仅可依据已授权的经营概览说明情况。')
const stale = () => unavailable('REVISION_CHANGED', '账簿版本已变，请刷新后按当前版本核对。')

export function directorIdentity(context: DirectorContext, identity: AppointmentScope) {
  const { appointmentId, ...actor } = identity
  if (
    !context.xpertId ||
    !appointmentId ||
    !context.conversationId ||
    context.eventReceiptId ||
    (context.callerType && context.callerType !== 'xpert') ||
    !actor.organizationId ||
    actor.tenantId !== context.tenantId ||
    actor.userId !== context.userId ||
    actor.organizationId !== context.organizationId
  )
    throw new ForbiddenException()
  return { actor, chosen: { xpertId: context.xpertId, appointmentId } }
}

// "posted" is a failed completeness check, not a second set of vouchers.
function blockerLabel(key: string) {
  return key === 'posted' ? '存在未记账凭证' : key
}

function ledgerChecks(book: Book, p: Period) {
  const { state, errors } = check(book, p)
  const ordinary = p.vouchers.filter((v) => v.kind === 'regular' && !v.corrects)
  const count = (status: string) => ordinary.filter((v) => v.status === status).length
  const pendingReview = count('pending')
  const awaitingPosting = count('approved')
  const draft = count('draft')
  const returned = count('returned')
  // Disjoint categories only. A voucher waiting for review is also unposted.
  const otherUnposted = state.open.length - pendingReview - awaitingPosting - draft - returned
  return {
    totalVouchers: p.vouchers.length,
    posted: p.vouchers.length - state.open.length,
    postedUnit: '已记账凭证张数（张）',
    otherUnposted,
    pendingReview,
    awaitingPosting,
    draft,
    returned,
    transferPending: state.remaining.length > 0,
    closing: closeState(book, p),
    currentBlockers: errors.map(blockerLabel),
    modules: {
      banking: !book.banking
        ? 'not_enabled'
        : book.banking.batches.some((b) => b.period === p.id)
          ? 'enabled'
          : 'no_import',
      subledger: book.subledger ? 'enabled' : 'not_enabled',
      payroll: book.payroll ? 'enabled' : 'not_enabled',
      operations: book.operations ? 'enabled' : 'not_enabled'
    }
  }
}

function resultOf(a: Attempt) {
  const status = a.runtimeStatus
  if (!status) return a.status
  if (status === 'success') return 'succeeded'
  if (status === 'error') return 'failed'
  return status
}

function completed(g: ProjectPipelineGraph, key: string) {
  return g.nodes.find(
    (n) =>
      n.projection.nodeKey === key &&
      n.projection.state.applicability === 'selected' &&
      n.projection.state.lifecycle === 'completed' &&
      n.projection.state.freshness === 'current'
  )
}

/** Match the accepted output against the references actually used by the router. */
function workFacts(g: ProjectPipelineGraph, book: Book, p: Period, key: string, gaps: Set<string>) {
  const route = completed(g, 'ready')
  const work = assistantNodesForBook(book).flatMap((spec) => {
    const n = completed(g, spec.key)
    if (!n) return []
    const w = p.monthClose?.work.find(
      (w) =>
        w.instanceId === g.instance.id &&
        w.runId === g.runId &&
        w.roundId === g.roundId &&
        w.generation === g.round.generation &&
        w.inputDigest === g.round.inputDigest &&
        w.nodeInstanceId === n.id &&
        w.node === spec.key &&
        closeResult(w) &&
        w.executor &&
        n.projection.evidence.some((ref) => digest(ref) === digest(reference(key, w)))
    )
    const result = w && closeResult(w)
    if (
      !w ||
      !result ||
      result.node !== spec.key ||
      result.period !== p.id ||
      result.roundId !== g.roundId ||
      result.inputDigest !== g.round.inputDigest ||
      result.generation !== g.round.generation ||
      result.target !== w.target
    ) {
      gaps.add('accepted_evidence')
      return []
    }
    const ids = n.executionIds ?? []
    const attempts = g.tasks.executions.filter((a) => a.id && ids?.includes(a.id) && n.taskIds.includes(a.taskId))
    const observed = attempts.find(
      (a) => a.agentExecutionId === w.executor?.executionId && (!a.xpertId || a.xpertId === w.executor?.xpertId)
    )
    const verified =
      !!ids?.length &&
      attempts.length === ids.length &&
      observed &&
      resultOf(observed) === 'succeeded' &&
      n.projection.state.runtime === 'succeeded'
    const recovered = spec.key === 'brief' && observed?.status === 'failed' && attempts.length === ids.length
    if (!verified && !recovered) gaps.add('node_execution')
    const reviewed = spec.key === 'prepare_accounts' || spec.key === 'check_journals'
    const used = route && reviewed && route.projection.evidence.some((ref) => digest(ref) === digest(reference(key, w)))
    if (route && reviewed && !used) gaps.add('route_evidence')
    if (!spec.executorSlot) return []
    return [
      {
        node: spec.key,
        task: spec.label,
        actorType: w.manualBrief ? 'human' : 'assistant',
        evidenceUse: w.manualBrief
          ? '原助手执行中断，真人补交的经营简报已核验'
          : recovered
            ? '原助手执行中断，已有交付已核验'
            : used
              ? '助手交付已采纳并用于本轮路由判断'
              : '助手交付已采纳',
        role: slotsForBook(book)[spec.executorSlot],
        accepted: true,
        revision: result.revision,
        blockers: result.blockers.map(blockerLabel),
        usedByRoute: !!used,
        ...(verified || recovered ? { attempts: attempts.sort((a, b) => a.attempt - b.attempt).map(resultOf) } : {})
      }
    ]
  })
  if (route && work.filter((w) => w.usedByRoute).length !== 2) gaps.add('route_evidence')
  return work
}

function taskFacts(t: FollowUpEntity, tasks: ProjectTaskGraph, gaps: Set<string>) {
  const matched = tasks.tasks.filter((task) => task.providerKey === followUpProvider && task.sourceKey === t.id)
  const task = matched[0]
  if (matched.length !== 1 || task.assigneeXpertId !== t.assistantId) {
    gaps.add('follow_up_task')
    return
  }
  const actual = tasks.executions.filter((a) => a.taskId === task.id)
  const expected = assistantExecutions([...t.pastRuns, t.run])
  if (
    actual.length !== expected.length ||
    expected.some(
      (e) =>
        !actual.some(
          (a) =>
            a.attempt === e.attempt &&
            a.agentExecutionId === e.agentExecutionId &&
            a.xpertId === e.xpertId &&
            a.sourceKey === e.key &&
            a.status === e.status
        )
    ) ||
    t.pastRuns.some((r) => !r.observed || r.status === 'unknown') ||
    (t.run && (!t.run.observed || t.run.status === 'unknown'))
  ) {
    gaps.add('follow_up_execution')
    return
  }
  const runs = actual.sort((a, b) => a.attempt - b.attempt)
  if (
    runs.some(
      (a) => resultOf(a) === 'unknown' || (['failed', 'succeeded'].includes(a.status) && resultOf(a) !== a.status)
    )
  ) {
    gaps.add('follow_up_execution')
    return
  }
  const attempts = runs.map(resultOf)
  const history = attempts.map(
    (result, i) =>
      '第' + runs[i].attempt + '次' + (result === 'succeeded' ? '成功' : result === 'failed' ? '失败' : result)
  )
  return { attempts, executionHistory: '独立整改任务的助手执行记录为' + history.join('、') }
}

function followUpFactsFor(
  t: FollowUpEntity,
  book: Book,
  p: Period,
  graph: ProjectPipelineGraph,
  tasks: ProjectTaskGraph | undefined,
  who: string,
  gaps: Set<string>
) {
  const voucher = p.vouchers.find((v) => v.id === t.voucherId)
  const run = t.run
  const stage = t.state.stage
  if (
    !voucher ||
    t.maker !== voucher.author ||
    t.state.voucherRevision !== voucher.revision ||
    (stage !== 'cancelled' && stage !== followUpFacts(book, p, voucher.id, stage === 'done')) ||
    (run &&
      (t.executionId !== run.executionId ||
        run.key !== t.runKey ||
        run.xpertId !== t.assistantId ||
        run.role !== t.assistantRole ||
        run.roundId !== graph.roundId)) ||
    (t.sourceRoundId !== graph.roundId && !run && !['done', 'cancelled'].includes(stage))
  ) {
    gaps.add('follow_up_version')
    return
  }
  const linked = tasks && taskFacts(t, tasks, gaps)
  const accepted = !!(run?.submittedAt && run.submissionDigest && run.readBasis)
  if (run?.submittedAt && !accepted) gaps.add('opinion_receipt')
  return {
    task: '独立整改跟进，执行次数单独统计',
    actorType: 'assistant',
    version: t.version,
    stage,
    role: t.assistantRole,
    ...linked,
    ...(linked && (!run?.submittedAt || accepted) ? { opinionAccepted: accepted } : {}),
    humanReview:
      stage === 'review'
        ? 'pending'
        : stage === 'correct'
          ? voucher.status
          : ['post', 'verify', 'done'].includes(stage)
            ? 'approved'
            : 'unknown',
    posted: voucher.status === 'posted',
    currentUserIsMaker: who === t.maker,
    ...(stage === 'review'
      ? {
          requires: 'independent_human_reviewer',
          nextAction:
            (who === t.maker ? '您（正在提问的真人）是制单人，不能自审或退回。' : '') +
            '待复核的普通凭证尚未记账。请另一位有复核权的真人核验依据并审签。若退回，交原制单人更正后重提。若批准，交有记账权的真人记账。助手的意见无法替代真人签署。'
        }
      : stage === 'post'
        ? { requires: 'authorized_human_poster' }
        : stage === 'correct'
          ? { requires: 'original_maker' }
          : {}),
    readyForRecheck: t.state.ready,
    claimed: !!t.state.claimedBy,
    paused: t.state.paused
  }
}

// Express the *two different kinds* of accepted work together. Do not assign a
// current office-holder to historical work or infer a signature from an AI run.
function reworkBrief(
  round: number,
  work: ReturnType<typeof workFacts>,
  followUps: NonNullable<ReturnType<typeof followUpFactsFor>>[]
) {
  const roleTitle = (role: unknown) =>
    typeof role === 'string' && role in roles ? roles[role as keyof typeof roles].title : '全能财务助手'
  const used = work.filter((w) => w.usedByRoute).map((w) => roleTitle(w.role) + '的“' + w.task + '”')
  const handover = followUps.flatMap((t) => {
    if (!t.executionHistory) return []
    const outcome =
      t.opinionAccepted === true
        ? '跟进意见已提交并采纳'
        : t.opinionAccepted === false
          ? '未取得已采纳的意见'
          : '意见提交情况未核实'
    const signature = t.humanReview === 'pending' ? '，仍待真人复核签字' : ''
    return [roles[t.role].title + '助手的' + t.executionHistory + '，' + outcome + signature + '。']
  })
  return {
    decision:
      '第' + round + '轮进入待更正后重新核验。' + (used.length ? '本轮判断已采纳' + used.join('和') + '。' : ''),
    ...(handover.length ? { independentTasks: handover } : {}),
    resumption:
      '全部阻塞解除后，由有权的真人负责人启动新一轮核验。核验通过后，按需由有权真人确认生成结转凭证、审核和记账，再办理关账及三表签发。不能自动关账。'
  }
}

/** Independent follow-ups are not members of the SOP node graph. Compare both projections by persisted keys. */
async function followUpSnapshot(
  project: CloseProject,
  records: Repository<FollowUpEntity>,
  c: ProjectPipelineContext,
  book: Book,
  p: Period,
  graph: ProjectPipelineGraph,
  gaps: Set<string>
) {
  const { tenantId, organizationId } = c.actor
  if (!organizationId) throw new ForbiddenException()
  const where = {
    tenantId,
    organizationId,
    projectId: c.projectId,
    bookId: book.id,
    entityId: book.entityId,
    periodId: p.id,
    instanceId: graph.instance.id
  }
  const rows = await records.find({ where, order: { id: 'ASC' } })
  if (!rows.length) return []
  let tasks: ProjectTaskGraph | undefined
  try {
    const reader = project.runtime.require(ProjectTasksRuntimeCapability)
    const first = await reader.graph(c)
    const second = await reader.graph(c)
    if (
      first.projectId === c.projectId &&
      second.projectId === c.projectId &&
      first.cursor === second.cursor &&
      !second.diagnostics.some((d) => d.providerKey === followUpProvider || d.providerKey === 'platform.project.tasks')
    )
      tasks = second
  } catch (error) {
    if (accessDenied(error)) throw error
  }
  if (!tasks) gaps.add('follow_up_task')
  const versions = await records.find({ where, order: { id: 'ASC' }, select: { id: true, version: true } })
  if (
    rows.length !== versions.length ||
    rows.some((t, i) => versions[i].id !== t.id || versions[i].version !== t.version)
  ) {
    gaps.add('follow_up_version')
    return []
  }
  const who = memberCode({ tenantId, organizationId, userId: c.actor.userId })
  return rows.flatMap((t) => {
    const fact = followUpFactsFor(t, book, p, graph, tasks, who, gaps)
    return fact ? [fact] : []
  })
}

const accessDenied = (error: unknown) => error instanceof HttpException && [401, 403].includes(error.getStatus())

async function snapshot(
  project: CloseProject,
  records: Repository<FollowUpEntity> | undefined,
  c: ProjectPipelineContext,
  book: Book,
  p: Period,
  checks: ReturnType<typeof ledgerChecks>,
  chosen: ReturnType<typeof directorIdentity>['chosen']
) {
  const key = objectKey({ bookId: book.id, entityId: book.entityId, periodId: p.id })
  const sources = ['ledger_check']
  const incomplete = { stage: 'unknown', canContinue: false, sources, unverified: ['current_round'] }
  try {
    const g = await project.graph(c, key)
    if (!g) return p.monthClose ? incomplete : { stage: 'not_started', canContinue: false, sources, unverified: [] }
    if (
      g.historical ||
      !p.monthClose ||
      g.projectId !== c.projectId ||
      g.tasks.projectId !== c.projectId ||
      g.instance.authority !== 'platform' ||
      g.instance.sourceKey !== JSON.stringify([templateForBook(book).key, subjectRef, key]) ||
      digest(g.definition) !== digest(templateForBook(book))
    )
      return incomplete
    const gaps = new Set<string>()
    const work = workFacts(g, book, p, key, gaps)
    const rework = !!completed(g, 'rework')
    const waiting = g.round.state === 'awaiting_new_subject' && g.runState === 'waiting'
    if (waiting && !rework) gaps.add('route')
    if (rework && !completed(g, 'ready')) gaps.add('route_evidence')
    if (g.attentions.some((a) => a.kind === 'unknown' && a.state === 'open')) gaps.add('operation_receipt')
    let followUps: Awaited<ReturnType<typeof followUpSnapshot>> = []
    try {
      if (records) followUps = await followUpSnapshot(project, records, c, book, p, g, gaps)
      else if (rework) gaps.add('follow_up_task')
    } catch (error) {
      if (accessDenied(error)) throw error
      gaps.add('follow_up_task')
    }
    if (
      rework &&
      checks.pendingReview + checks.awaitingPosting + checks.draft + checks.returned >
        followUps.filter((t) => ['review', 'post', 'correct', 'blocked'].includes(t.stage)).length
    )
      gaps.add('follow_up_task')
    const current = await project.graph(c, key)
    if (
      !current ||
      current.historical ||
      current.projectId !== c.projectId ||
      current.instance.id !== g.instance.id ||
      current.instance.revision !== g.instance.revision ||
      current.roundId !== g.roundId ||
      current.runId !== g.runId ||
      current.cursor !== g.cursor ||
      current.round.inputDigest !== g.round.inputDigest ||
      current.round.state !== g.round.state
    )
      return incomplete
    sources.push('current_round')
    if (work.length) sources.push('accepted_evidence')
    if (followUps.some((t) => !!t.attempts)) sources.push('follow_up_task')
    const changed = digest([subject(book, p)]) !== g.round.inputDigest
    const canContinue =
      !gaps.size &&
      waiting &&
      rework &&
      !!completed(g, 'ready') &&
      changed &&
      g.permissions.canManage &&
      g.dispatchEnabled !== false &&
      !checks.currentBlockers.length &&
      followUps.every((t) => !t.paused && (t.stage === 'done' || (t.stage === 'verify' && t.readyForRecheck)))
    return {
      round: g.round.sequence,
      roundVersion: g.instance.revision,
      snapshotAt: g.snapshotAt,
      stage: g.round.state,
      runState: g.runState,
      ...(rework
        ? { route: 'rework', stageLabel: '待更正后重新核验', briefing: reworkBrief(g.round.sequence, work, followUps) }
        : {}),
      ...(p.published && work.some((w) => w.node === 'brief' && w.attempts)
        ? { managementFollowUp: managementFollowUp(book, p, current, chosen) }
        : {}),
      inputsChanged: changed,
      work,
      ...(followUps.length === 1 ? { followUp: followUps[0] } : followUps.length ? { followUps } : {}),
      canContinue,
      sources,
      unverified: [...gaps]
    }
  } catch (error) {
    if (accessDenied(error)) throw error
    return incomplete
  }
}

/** No commands, provider refreshes, evidence registrations, or queue wakes on this read path. */
export async function readStatus(
  project: CloseProject,
  records: Repository<FollowUpEntity> | undefined,
  context: DirectorContext,
  identity: AppointmentScope,
  input: StatusTarget,
  reauthorize: () => Promise<AppointmentScope>
) {
  const parsed = statusTarget.safeParse(input)
  if (!parsed.success) return unavailable('INVALID_CLOSE_SCOPE', '请核对本次账簿和期间。')
  const { revision, ...target } = parsed.data
  try {
    const { actor, chosen } = directorIdentity(context, identity)
    const row = await project.directorLedger(actor, target, chosen, context.projectId)
    if (row.revision !== revision) return stale()
    const p = period(row.book, target.periodId)
    if (
      p.monthClose?.work.some(
        (w) =>
          w.executor &&
          (w.executor.executionId === context.executionId || w.executor.conversationId === context.conversationId)
      )
    )
      return denied()
    const checks = ledgerChecks(row.book, p)
    const projectId = row.book.monthCloseProjectId
    const info = projectId
      ? await snapshot(project, records, { actor, projectId }, row.book, p, checks, chosen)
      : { stage: 'unbound', canContinue: false, sources: ['ledger_check'], unverified: [] }
    const final = await project.directorLedger(actor, target, chosen, context.projectId, info.canContinue)
    if (final.book.monthCloseProjectId !== projectId) return denied()
    if (final.revision !== revision) return stale()
    if (digest(directorIdentity(context, await reauthorize())) !== digest({ actor, chosen })) return denied()
    return {
      ok: true as const,
      period: p.id,
      revision,
      checkedAt: new Date().toISOString(),
      authority:
        '您指提问的真人用户。所有岗位助手只提供核查和建议，无权代替真人审签、退回、记账、关账、签发或启动新一轮。',
      checks,
      ...(p.published ? { managementFollowUp: pendingManagementFollowUp } : {}),
      ...info
    }
  } catch (error) {
    if (accessDenied(error)) return denied()
    if (error instanceof ConflictException && error.message === 'MONTH_NOT_READY')
      return unavailable('MONTH_NOT_READY', '本期账簿尚不可核实。请检查启用期间和前期结账状态。')
    return unavailable('CLOSE_STATUS_UNAVAILABLE', '当前无法核实月结进度，请以授权工作台和已有依据为准。')
  }
}
