import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'
import {
  ProjectTaskProvider,
  PluginJobProcessor,
  type IProjectTaskProvider,
  type ProjectTaskContext,
  type ProjectTaskProjection,
  type ManagedQueueJobContext,
  type ManagedQueueJob
} from '@xpert-ai/plugin-sdk'
import { digest } from '../month-close/facts.js'
import { scopeSchema } from '../platform/schemas.js'
import { FollowUpEntity } from './entity.js'
import { FollowUps } from './service.js'
import { assistantExecutions } from './assistant-model.js'
import { FOLLOW_UP_SCOPE, job, jobPayload } from './wake.js'

@PluginJobProcessor({ ...job, concurrency: 2 })
@Injectable()
export class FollowUpWorker {
  constructor(
    @Inject(FollowUps) private follow: FollowUps,
    @Inject(FOLLOW_UP_SCOPE) readonly scopeKey: string | null
  ) {}
  async handle(input: ManagedQueueJob<unknown>, context: ManagedQueueJobContext) {
    const { tenantId, organizationId, userId } = context
    const actor = scopeSchema.parse({ tenantId, organizationId, userId })
    const { probe, round, ...target } = jobPayload.parse(input.data)
    try {
      await this.follow.tick(actor, target, round, probe)
      if (input.data && probe > 0) Logger.debug('Rechecked current month-close route', 'FinanceFollowUpWorker')
    } catch (e) {
      const reason = e instanceof Error && /^[A-Z_]{2,68}$/.test(e.message) ? e.message : 'unresolved'
      Logger.warn('Month-close recheck deferred ' + reason, 'FinanceFollowUpWorker')
      throw e
    }
  }
}

export function taskFor(t: FollowUpEntity): ProjectTaskProjection {
  const { stage, paused, claimedBy, candidates } = t.state
  const label = {
    review: '待复核',
    correct: '待补正',
    post: '待记账',
    verify: '待复验',
    done: '已复验',
    blocked: '需核查',
    cancelled: '已取消'
  }[stage]
  const status =
    stage === 'done'
      ? 'done'
      : stage === 'cancelled'
        ? 'cancelled'
        : paused
          ? 'paused'
          : stage === 'blocked' || (!candidates.length && stage !== 'verify')
            ? 'blocked'
            : stage === 'verify'
              ? 'review'
              : claimedBy
                ? 'in_progress'
                : 'todo'
  return {
    key: t.id,
    title: t.periodId + ' 月结整改 · ' + label,
    kind: 'task',
    predecessorKeys: [],
    status,
    assigneeXpertId: t.assistantId,
    executions: assistantExecutions([...t.pastRuns, t.run])
  }
}

const provider = 'finance.close_follow_up'
@ProjectTaskProvider(provider)
@Injectable()
export class FollowUpProjection implements IProjectTaskProvider {
  readonly key = provider
  constructor(@InjectRepository(FollowUpEntity) private rows: Repository<FollowUpEntity>) {}
  async snapshot({ actor, projectId }: ProjectTaskContext) {
    const { tenantId, organizationId } = actor
    if (!tenantId || !organizationId || !projectId) return null
    const entries = await this.rows.find({ where: { tenantId, organizationId, projectId }, order: { id: 'ASC' } })
    if (!entries.length) return null
    const tasks = entries.map(taskFor)
    return { revision: digest(tasks), tasks }
  }
}
