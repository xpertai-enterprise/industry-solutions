import { Injectable } from '@nestjs/common'
import {
  PluginJobProcessor,
  type ManagedQueueJob,
  type ManagedQueueJobContext
} from '@xpert-ai/plugin-sdk'
import {
  SALES_RECONCILIATION_PLUGIN_NAME,
  SALES_RECONCILIATION_QUEUE,
  SALES_RECONCILIATION_RUN_JOB
} from './constants'
import { SalesReconciliationService } from './reconciliation.service'
import type { QueueRunPayload } from './types'

@Injectable()
@PluginJobProcessor({
  pluginName: SALES_RECONCILIATION_PLUGIN_NAME,
  queueName: SALES_RECONCILIATION_QUEUE,
  jobName: SALES_RECONCILIATION_RUN_JOB,
  concurrency: 3
})
export class SalesReconciliationRunProcessor {
  constructor(private readonly reconciliation: SalesReconciliationService) {}

  async handle(job: ManagedQueueJob<QueueRunPayload>, _context: ManagedQueueJobContext) {
    const payload = job.data
    await this.reconciliation.executeRun({
      ...payload.scope,
      userId: payload.actorId
    }, payload.batchId, payload.runId)
  }
}
