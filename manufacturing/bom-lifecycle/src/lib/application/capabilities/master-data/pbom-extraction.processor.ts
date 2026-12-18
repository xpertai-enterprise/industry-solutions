import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob, type ManagedQueueJobContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../../constants'
import { PBOM_EXTRACTION_BATCH_JOB, PbomExtractionTasksService } from './pbom-extraction-tasks.service'

@Injectable()
@PluginJobProcessor({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'pbom-extraction', jobName: PBOM_EXTRACTION_BATCH_JOB, concurrency: 1 })
export class PbomExtractionProcessor {
  constructor(private readonly tasks: PbomExtractionTasksService) {}
  async handle(job: ManagedQueueJob<{ runId: string }>, context: ManagedQueueJobContext) {
    if (!context.tenantId || !context.organizationId || !context.userId) throw new Error('PBOM extraction requires restored tenant, organization and user')
    await this.tasks.tick({ tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }, job.data.runId)
  }
}
