import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob, type ManagedQueueJobContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { FeatureDraftTaskService, FEATURE_DRAFT_JOB, FEATURE_DRAFT_RECONCILE_JOB } from './feature-draft-task.service'

@PluginJobProcessor({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'evolution', jobName: FEATURE_DRAFT_RECONCILE_JOB, concurrency: 2 })
@Injectable()
@PluginJobProcessor({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'evolution', jobName: FEATURE_DRAFT_JOB, concurrency: 2 })
export class FeatureDraftProcessor {
  constructor(private readonly tasks: FeatureDraftTaskService) {}
  async handle(job: ManagedQueueJob<{ gapId: string; pass?: number; attempt?: number }>, context: ManagedQueueJobContext) {
    if (!context.tenantId || !context.organizationId || !context.userId) throw new Error('Feature draft task requires restored tenant, organization and user')
    if (job.name === FEATURE_DRAFT_RECONCILE_JOB) {
      await this.tasks.reconcile({ tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }, job.data.gapId, job.data.pass ?? 0, job.data.attempt ?? 0)
      return
    }
    await this.tasks.start({ tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }, job.data.gapId, job.data.attempt ?? 0)
  }
}
