import { isSoloBook, type Book } from '../../domain/types.js'
import { closeResult } from '../../domain/month-close.js'
import {
  briefEvent,
  briefRecovery,
  observeBrief,
  reconcileBrief,
  saveBrief,
  signedBasis,
  supplementBrief
} from './brief-recovery.js'
import { FollowUpAssistant } from '../follow-up/assistant.js'
import { FollowUpWake } from '../follow-up/wake.js'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'
import { FollowUpEntity } from '../follow-up/entity.js'
import { readStatus, directorIdentity, type DirectorContext, type StatusTarget } from './status.js'
import { Inject, Injectable, ConflictException, ForbiddenException } from '@nestjs/common'
import type {
  ProjectPipelineAssistantContext as Assistant,
  ProjectPipelineContext,
  ProjectPipelineOperationContext
} from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineEvidenceRef } from '@xpert-ai/contracts'
import type { FinanceRole } from '../roles.js'
import type { ReadingContext } from '../platform/evidence.js'
import { memberCode } from '../platform/collaboration.js'
import type { FinanceScope } from '../platform/index.js'
import { bookLabel } from '../ledger-tools.js'
import { nodeSpec, slotsForBook } from './configuration.js'
import { CloseProject, scope } from './project.js'
import { acceptedInput, workAt } from './decisions.js'
import {
  acceptance,
  actuals,
  check,
  closeState,
  digest,
  parseKey,
  reference,
  subject,
  submission,
  targetDigest,
  type Submission
} from './facts.js'

export const monthCloseToolName = (role: FinanceRole) => 'finance_' + role + '_month_close'
export type AppointmentScope = FinanceScope & { appointmentId: string }

const goals: Record<string, string> = {
  prepare_accounts: '核对业务来源、现金日记账、银行、往来和已启用子账。列出缺项和需要人工调整的事项。',
  check_journals: '独立复核本期凭证、科目和更正链，再对照归集清单说明疑点及证据。',
  propose_transfer: '核对系统按损益余额计算的结转分录，提交依据及建议，不得代制凭证。',
  check_transfer: '复算实际待审结转单，与系统建议逐项核对。有差异时列明退回原因。',
  final_check: '终检账平、已记账、损益结平和未决事项，说明剩余经营风险。',
  analyze: '仅据已签发汇总，解释利润、现金变动和差额，比较上月，说明无法确认的事项。',
  brief: '以已签发财报和本轮分析为据，向管理层说明结论、风险、跟进责任和待决策事项，不外发。'
}

@Injectable()
export class MonthCloseService {
  constructor(
    @Inject(CloseProject) readonly project: CloseProject,
    @Inject(FollowUpAssistant) private readonly followups?: FollowUpAssistant,
    @Inject(FollowUpWake) private readonly wake?: FollowUpWake,
    @InjectRepository(FollowUpEntity) private readonly records?: Repository<FollowUpEntity>
  ) {}
  bind(actor: FinanceScope, xpertId: string, raw: unknown) {
    return this.project.bind(actor, xpertId, raw)
  }
  readableProjectOptions(actor: FinanceScope, xpertId: string) {
    return this.project.readableOptions(actor, xpertId)
  }
  start(actor: FinanceScope, xpertId: string, raw: unknown) {
    return this.project.start(actor, xpertId, raw)
  }

  briefRecovery(actor: FinanceScope, xpertId: string, raw: unknown, explicitProject?: string) {
    return briefRecovery(this.project, actor, xpertId, raw, explicitProject)
  }

  supplementBrief(actor: FinanceScope, xpertId: string, raw: unknown, explicitProject?: string) {
    return observeBrief('supplement', () => supplementBrief(this.project, actor, xpertId, raw, explicitProject))
  }

  reconcileBrief(c: Assistant) {
    return observeBrief('reconcile', () => reconcileBrief(this.project, c))
  }

  async isFollowUp(context: ReadingContext) {
    return (await this.followups?.restricted(context)) ?? false
  }

  async status(
    context: DirectorContext,
    identity: AppointmentScope,
    input: StatusTarget,
    reauthorize: () => Promise<AppointmentScope>
  ) {
    return readStatus(this.project, this.records, context, identity, input, reauthorize)
  }

  async canStart(context: DirectorContext, identity: AppointmentScope) {
    if (!context.projectId || !(context.inputMessageId || context.executionId)) return false
    try {
      const { actor, chosen } = directorIdentity(context, identity)
      const book = await this.project.projectBook(actor, context.projectId)
      await this.project.directorLedger(
        actor,
        { bookId: book.id, entityId: book.entityId },
        chosen,
        context.projectId,
        true
      )
      return true
    } catch {
      return false
    }
  }

  async prepare(c: Assistant, node: string) {
    const { row, p } = await this.project.pinned(c)
    await this.project.active(c, c.work, node)
    const spec = nodeSpec(node, isSoloBook(row.book))
    if (!spec.executorSlot) throw new ForbiddenException('FINANCE_EXECUTOR_MISMATCH')
    const role = slotsForBook(row.book)[spec.executorSlot]
    const chosen = await this.project.selected(c, spec.executorSlot)
    if (
      !role ||
      chosen.xpertId !== c.executor.xpertId ||
      !c.executor.executionId ||
      (c.executor.userId && c.executor.userId !== c.actor.userId)
    )
      throw new ForbiddenException('FINANCE_EXECUTOR_MISMATCH')
    const status = closeState(row.book, p)
    const { state, errors } = check(row.book, p)
    if (
      (node === 'propose_transfer' && (status !== 'open' || !state.remaining.length || errors.length)) ||
      (node === 'check_transfer' && status !== 'pending') ||
      (node === 'final_check' && (!state.canClose || errors.length)) ||
      (['analyze', 'brief'].includes(node) && status !== 'published')
    )
      throw new ConflictException('MONTH_CLOSE_STAGE_NOT_READY')
    for (const [port, binding] of Object.entries(spec.inputBindings ?? {})) {
      if (
        binding &&
        typeof binding === 'object' &&
        'from' in binding &&
        binding.from === 'node_output' &&
        'nodeKey' in binding &&
        typeof binding.nodeKey === 'string'
      )
        acceptedInput(c, p, port, binding.nodeKey)
    }
    const work = workAt(c, p, node)
    work.executor = {
      ...chosen,
      executionId: c.executor.executionId,
      conversationId: c.executor.conversationId,
      actor: memberCode(scope(c))
    }
    const prior = p.monthClose!.work.find((w) => w.operationId === work.operationId)
    if (prior) {
      if (
        prior.node !== node ||
        prior.portDigest !== digest(c.inputs) ||
        prior.inputDigest !== work.inputDigest ||
        prior.target !== work.target ||
        digest(prior.executor) !== digest(work.executor)
      )
        throw new ConflictException('FINANCE_TASK_CHANGED')
    } else
      await this.project.store.saveClose(row, (book) => {
        book.periods.find((m) => m.id === p.id)!.monthClose!.work.push(work)
      })
    const title = goals[node]
    const handoff =
      node === 'analyze'
        ? '本步 submit 必须包含 sources 中的 signed_report，并填写 risk 和 followUp。'
        : node === 'brief'
          ? '本步 submit 必须包含 sources 中的 signed_report、analysis，并填写 risk、followUp 和 decision。'
          : ''
    return {
      prompt:
        p.id +
        ' 月结。' +
        title +
        ' 使用 ' +
        monthCloseToolName(role) +
        ' 的 read 读取本任务事实，submit 保存核对单。仅引用 read 返回的 sources。' +
        'read 成功后必须调用一次 submit 才算交付。submit 的 sources 只能取 read.facts.sources，blockers 只能取 read.facts.blocking 中已有的值，并且同时出现在 sources 中。' +
        '模块显示为 not_enabled 或未导入时，把它写进 summary 或 followUp，不能自行把它写成 blockers，除非 read.facts.blocking 明确列出该项。' +
        handoff +
        '只提交简短业务判断，金额由系统按分生成，正文不写数字、链接、姓名、员工资料或附件原文。' +
        '未启用或未导入不能表述为核对相符，缺合同期限不可声称逾期。真人操作必须通过项目待办。',
      context: { node, period: p.id, book: bookLabel(row.book).ref }
    }
  }

  async collect(c: Assistant, node: string) {
    const { p, s } = await this.project.pinned(c)
    const w = p.monthClose!.work.find((w) => w.operationId === c.work.operationId)
    if (!w?.accepted) return null
    if (
      w.node !== node ||
      w.roundId !== c.work.roundId ||
      w.inputDigest !== c.work.inputDigest ||
      w.portDigest !== digest(c.inputs) ||
      w.executor?.executionId !== c.executor.executionId ||
      w.executor.xpertId !== c.executor.xpertId ||
      w.executor.actor !== memberCode(scope(c)) ||
      w.executor.conversationId !== c.executor.conversationId ||
      w.target !== targetDigest(p)
    )
      throw new ConflictException('FINANCE_TASK_CHANGED')
    if (node === 'check_journals') await this.wake?.reviewed(scope(c), parseKey(s.objectKey), c.work.roundId)
    return { result: reference(s.objectKey, w) }
  }

  async evidence(c: ProjectPipelineContext, ref: ProjectPipelineEvidenceRef) {
    const { row, p } = await this.project.visible(c, parseKey(ref.objectKey))
    const w = p.monthClose?.work.find((w) => w.operationId === ref.producerOperationId)
    if (w?.manualBrief && signedBasis(row.book, p).work !== w) throw new ForbiddenException('INVALID_FINANCE_EVIDENCE')
    const result = w && closeResult(w)
    if (!w || !result || digest(reference(ref.objectKey, w)) !== digest(ref))
      throw new ForbiddenException('INVALID_FINANCE_EVIDENCE')
    return result
  }

  private execution(context: ReadingContext, identity: AppointmentScope) {
    const { appointmentId, ...actor } = identity
    const { projectId, executionId, xpertId, conversationId } = context
    if (
      !projectId ||
      !executionId ||
      !xpertId ||
      !conversationId ||
      !appointmentId ||
      context.eventReceiptId ||
      actor.userId !== context.userId ||
      actor.organizationId !== context.organizationId ||
      actor.tenantId !== context.tenantId
    )
      throw new ForbiddenException('MANAGED_TASK_REQUIRED')
    return { actor, appointmentId, projectId, executionId, xpertId, conversationId }
  }

  /** Discovery observes the same live assignment as task(), without reading facts or submitting work. */
  async isManaged(context: ReadingContext, role: FinanceRole, identity: AppointmentScope) {
    if (!context.projectId || !context.conversationId || !context.executionId || !context.xpertId) return false
    try {
      await this.managedWork(role, this.execution(context, identity))
      return true
    } catch {
      return false
    }
  }

  private async managedWork(role: FinanceRole, execution: ReturnType<MonthCloseService['execution']>) {
    const { actor, appointmentId, projectId, executionId, xpertId, conversationId } = execution
    const book = await this.project.projectBook(actor, projectId)
    const c = { actor, projectId }
    const row = await this.project.store.closeRow(actor, { entityId: book.entityId, bookId: book.id })
    const matches = row.book.periods.flatMap(
      (p) => p.monthClose?.work.filter((w) => w.executor?.executionId === executionId).map((w) => ({ p, w })) ?? []
    )
    if (matches.length !== 1) throw new ForbiddenException('MANAGED_TASK_REQUIRED')
    const [{ p, w }] = matches
    if (
      !w.executor ||
      w.executor.xpertId !== xpertId ||
      w.executor.appointmentId !== appointmentId ||
      w.executor.conversationId !== conversationId ||
      w.executor.actor !== memberCode(actor) ||
        !nodeSpec(w.node, isSoloBook(row.book)).executorSlot ||
        slotsForBook(row.book)[nodeSpec(w.node, isSoloBook(row.book)).executorSlot!] !== role
    )
      throw new ForbiddenException('WRONG_FINANCE_EXECUTOR')
    const s = subject(row.book, p)
    if (s.digest !== w.subjectDigest || w.inputDigest !== digest([s]) || w.target !== targetDigest(p))
      throw new ConflictException('FINANCE_TASK_CHANGED')
    await this.project.visible(c, parseKey(s.objectKey))
    const graph = await this.project.active({ ...c, subjects: [s] } as ProjectPipelineOperationContext, w, w.node)
    const attempts = graph.nodes.find((n) => n.id === w.nodeInstanceId)?.executionIds
    // executionIds identify Project Task attempts. Only agentExecutionId identifies an Assistant turn.
    const known = graph.tasks.executions.filter((e) => e.id && attempts?.includes(e.id) && !!e.agentExecutionId)
    const latest = p
      .monthClose!.work.filter((x) => x.nodeInstanceId === w.nodeInstanceId && x.roundId === w.roundId)
      .at(-1)
    if (latest !== w || (known.length && !known.some((e) => e.agentExecutionId === executionId)))
      throw new ForbiddenException('INACTIVE_FINANCE_EXECUTION')
    return { row, p, w }
  }

  async task(
    role: FinanceRole,
    context: ReadingContext,
    identity: AppointmentScope,
    input?: Submission,
    requestedPeriod?: string
  ) {
    const execution = this.execution(context, identity)
    const follow = await this.followups?.task(role, context, identity, input, requestedPeriod)
    if (follow) return follow
    const { row, p, w } = await this.managedWork(role, execution)
    if (requestedPeriod && requestedPeriod !== p.id) throw new ConflictException('MONTH_CLOSE_PERIOD_MISMATCH')
    if (!input) {
      const prerequisites = w.inputs.map((id) => {
        const upstream = p.monthClose!.work.find((x) => x.roundId === w.roundId && x.operationId === id)
        if (!upstream?.accepted) throw new ConflictException('MISSING_FINANCE_INPUT')
        const { node, summary, blockers } = upstream.accepted
        return { node, summary, blockers }
      })
      return {
        book: bookLabel(row.book),
        node: w.node,
        goal: goals[w.node],
        revision: row.revision,
        accepted: !!w.accepted,
        facts: actuals(row.book, p, w.node),
        prerequisites
      }
    }
    const submit = async () => {
      if (w.node === 'brief') briefEvent(execution.executionId, 'submit', 'entered')
      if (w.manualBrief) throw new ConflictException('BRIEF_RECOVERY_CONFLICT')
      const parsed = submission.parse(input)
      const data = parsed.sources.length ? parsed : { ...parsed, sources: actuals(row.book, p, w.node).sources }
      const hash = digest(data)
      if (w.accepted && w.submissionDigest !== hash) throw new ConflictException('ALREADY_SUBMITTED_DIFFERENT_RESULT')
      if (!w.accepted) {
        const change = (b: Book) => {
          const month = b.periods.find((m) => m.id === p.id)!
          const saved = month.monthClose!.work.find((m) => m.operationId === w.operationId)!
          saved.accepted = acceptance(b, month, saved, data)
          saved.submissionDigest = hash
        }
        if (w.node === 'brief') await saveBrief(this.project, w, 'submit', row, change)
        else await this.project.store.saveClose(row, change)
      }
      return { node: w.node, period: p.id, accepted: true, replayed: !!w.accepted }
    }
    return w.node === 'brief' ? observeBrief('submit', submit) : submit()
  }
}
