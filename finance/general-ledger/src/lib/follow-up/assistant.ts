import { randomUUID } from 'node:crypto'
import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import {
  AssistantTaskRuntimeCapability,
  ProjectAccessRuntimeCapability,
  RequestContext,
  type AgentMiddlewareAssistantTaskResult
} from '@xpert-ai/plugin-sdk'
import type { Repository } from 'typeorm'
import { bindings } from '../capabilities.js'
import { FEATURE, PLUGIN } from '../workbench.js'
import { memberCode } from '../platform/collaboration.js'
import type { ReadingContext } from '../platform/evidence.js'
import type { AppointmentScope } from '../month-close/service.js'
import { CloseProject } from '../month-close/project.js'
import { digest, type Submission } from '../month-close/facts.js'
import type { FinanceRole } from '../roles.js'
import { FollowUpEntity, scoped } from './entity.js'
import { address, initiator } from './wake.js'
import { followUpOpinion, followUpPrompt, followUpReading } from './assistant-facts.js'
import { type AssistantRun, observeRun } from './assistant-model.js'

const denied = () => new ForbiddenException('WRONG_FINANCE_EXECUTOR')
const stale = () => new ConflictException('INVALID_OR_STALE_BASIS')

/**
 * Follow-up jobs run outside the finished Pipeline node. Reserve one execution before dispatch,
 * then inspect that identity only. The financial journal and previous evidence remain read-only.
 */
@Injectable()
export class FollowUpAssistant {
  constructor(
    @Inject(CloseProject) private readonly project: CloseProject,
    @InjectRepository(FollowUpEntity) private readonly rows: Repository<FollowUpEntity>
  ) {}

  private get api() {
    return this.project.runtime.require(AssistantTaskRuntimeCapability)
  }

  private async authorize(ticket: FollowUpEntity) {
    const { tenantId, organizationId, userId, assistantId, projectId, assistantRole: role, state } = ticket
    if (
      !assistantId ||
      !ticket.runKey ||
      state.paused ||
      ['cancelled', 'done'].includes(state.stage) ||
      RequestContext.currentTenantId() !== tenantId ||
      RequestContext.getOrganizationId() !== organizationId ||
      RequestContext.currentUserId() !== userId
    )
      throw denied()
    const actor = initiator(ticket)
    const { c, row, p, graph } = await this.project.followUpScope(actor, address(ticket))
    if (
      c.projectId !== projectId ||
      graph.instance.id !== ticket.instanceId ||
      graph.runState !== 'waiting' ||
      graph.round.state !== 'awaiting_new_subject' ||
      graph.dispatchEnabled === false ||
      !graph.nodes.some(
        (n) =>
          n.projection.nodeKey === 'rework' &&
          n.projection.state.applicability === 'selected' &&
          n.projection.state.lifecycle === 'completed'
      ) ||
      !p.monthClose?.work.some(
        (w) =>
          w.instanceId === ticket.instanceId &&
          w.roundId === ticket.sourceRoundId &&
          w.accepted?.node === 'check_journals'
      )
    )
      throw stale()
    const choice = await this.project.followUpSelection(c, role)
    if (choice.xpertId !== assistantId || !choice.appointmentId) throw denied()
    await this.project.runtime.require(ProjectAccessRuntimeCapability).assertAssistant({ ...c, assistantId })
    const published = await this.api.getPublishedContext?.(assistantId)
    const agentKey = bindings[role].agent
    if (
      !published?.publishedVersion ||
      published.primaryAgentKey !== agentKey ||
      published.templateSource?.pluginName !== PLUGIN ||
      published.templateSource.templateKey !== 'finance-' + role ||
      !published.features.includes(FEATURE) ||
      !published.features.includes(bindings[role].feature)
    )
      throw denied()
    const identity = {
      role,
      key: ticket.runKey,
      actor: memberCode(actor),
      xpertId: assistantId,
      appointmentId: choice.appointmentId,
      publishedVersion: published.publishedVersion,
      agentKey,
      roundId: graph.roundId
    }
    const run = ticket.run
    if (
      run &&
      (run.executionId !== ticket.executionId ||
        run.actor !== identity.actor ||
        run.key !== identity.key ||
        run.role !== role ||
        run.roundId !== identity.roundId ||
        run.xpertId !== assistantId ||
        run.appointmentId !== identity.appointmentId ||
        run.agentKey !== agentKey ||
        run.publishedVersion !== identity.publishedVersion)
    )
      throw denied()
    return { identity, reading: followUpReading(ticket, row.book, p) }
  }

  private async save(ticket: FollowUpEntity, run: AssistantRun) {
    // A claim, cancellation or phase change wins over a delayed response.
    const result = await this.rows.update(scoped(ticket), {
      run,
      executionId: run.executionId,
      version: ticket.version + 1
    })
    return result.affected === 1
  }

  async dispatch(ticket: FollowUpEntity): Promise<void> {
    if (ticket.run?.completedAt || ticket.state.paused || ['done', 'cancelled'].includes(ticket.state.stage)) return
    const { identity } = await this.authorize(ticket)
    const api = this.api
    if (!api.getTaskStatus) throw new ConflictException('EXECUTOR_INSPECTION_UNAVAILABLE')
    const run: AssistantRun = ticket.run ?? {
      ...identity,
      operationId: randomUUID(),
      executionId: randomUUID(),
      conversationId: randomUUID(),
      status: 'unknown',
      startedAt: new Date().toISOString()
    }
    const { operationId, executionId, conversationId, xpertId, agentKey, publishedVersion } = run
    if (!ticket.run && !(await this.save(ticket, run))) return
    const lookup = { executionId, conversationId, xpertId, clientMessageId: operationId }
    let receipt: AgentMiddlewareAssistantTaskResult | null
    try {
      receipt = ticket.run
        ? await api.getTaskStatus(lookup)
        : await api.startTask({
            ...lookup,
            agentKey,
            expectedPublishedVersion: publishedVersion,
            projectId: ticket.projectId,
            prompt: followUpPrompt(ticket),
            correlation: {
              namespace: 'finance.close_follow_up',
              operationId,
              subjectId: ticket.id,
              attributes: {
                role: run.role,
                stage: ticket.state.stage,
                sourceRound: ticket.sourceRoundId,
                round: run.roundId,
                version: run.key
              }
            }
          })
    } catch {
      // The reservation may already have resulted in a real execution. A later wake inspects it.
      return
    }
    const { version, ...key } = scoped(ticket)
    const current = await this.rows.findOneBy({ ...key, executionId })
    if (current?.run?.operationId !== operationId || current.runKey !== run.key) return
    const updated = observeRun(current.run, receipt, new Date().toISOString())
    if (digest(updated) !== digest(current.run)) await this.save(current, updated)
  }

  /** A resumed execution may receive a new id. The original protected conversation
   * remains restricted, even after a handoff or a change of project context.
   * Matching either key only removes privileges; task() requires both to grant access. */
  async restricted(context: ReadingContext) {
    const { tenantId, organizationId, executionId, conversationId } = context
    if (!tenantId || !organizationId || (!executionId && !conversationId)) return false
    const matches = (r: AssistantRun) =>
      (!!executionId && r.executionId === executionId) || (!!conversationId && r.conversationId === conversationId)
    // A project filter would let a resumed conversation without that binding obtain ordinary Finance tools.
    const rows = await this.rows.find({
      where: { tenantId, organizationId },
      select: { executionId: true, run: true, pastRuns: true }
    })
    return rows.some(
      (row) =>
        (!!executionId && row.executionId === executionId) ||
        (row.run && matches(row.run)) ||
        row.pastRuns.some(matches)
    )
  }

  /** Match by trusted execution, never by an assistant-supplied case ID, period or role. */
  async task(
    role: FinanceRole,
    context: ReadingContext,
    identity: AppointmentScope,
    input?: Submission,
    requestedPeriod?: string
  ) {
    const { projectId, executionId, xpertId, conversationId } = context
    if (!projectId || !executionId || !xpertId || !conversationId) return
    const { appointmentId, ...actor } = identity
    const row = await this.rows.findOneBy({ ...actor, projectId, executionId })
    if (!row) {
      if (await this.restricted(context)) throw denied()
      return
    }
    const { run } = row
    if (
      !run ||
      run.executionId !== executionId ||
      run.xpertId !== xpertId ||
      run.conversationId !== conversationId ||
      run.role !== role ||
      run.appointmentId !== appointmentId ||
      actor.userId !== context.userId ||
      actor.organizationId !== context.organizationId ||
      actor.tenantId !== context.tenantId ||
      run.completedAt ||
      context.eventReceiptId
    )
      throw denied()
    if (requestedPeriod && requestedPeriod !== row.periodId) throw new ConflictException('MONTH_CLOSE_PERIOD_MISMATCH')
    const { reading } = await this.authorize(row)
    const common = { node: 'follow_up', period: row.periodId }
    const update = { ...run, observed: true, status: 'running' as const }
    if (!input) {
      if (run.readBasis && run.readBasis !== reading.basis) throw stale()
      if (
        !run.readBasis &&
        !(await this.save(row, { ...update, readBasis: reading.basis, comparison: reading.comparison }))
      )
        throw stale()
      return { ...common, accepted: !!run.submittedAt, goal: reading.goal, facts: reading.facts }
    }
    if (run.readBasis !== reading.basis) throw stale()
    const opinion = followUpOpinion(reading, input)
    if (run.submissionDigest && run.submissionDigest !== opinion.submissionDigest)
      throw new ConflictException('ALREADY_SUBMITTED_DIFFERENT_RESULT')
    if (!run.submittedAt && !(await this.save(row, { ...update, ...opinion, submittedAt: new Date().toISOString() })))
      throw stale()
    return { ...common, accepted: true, replayed: !!run.submittedAt, escalationRequested: opinion.escalationRequested }
  }
}
