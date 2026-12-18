import { executionReference } from './execution-reference'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  MANAGED_QUEUE_SERVICE_TOKEN,
  SYSTEM_GLOBAL_SCOPE,
  type ManagedQueueService
} from '@xpert-ai/plugin-sdk'
import {
  SALES_RECONCILIATION_PLUGIN_NAME,
  SALES_RECONCILIATION_QUEUE,
  SALES_RECONCILIATION_RUN_JOB
} from './constants'
import { SalesReconciliationService } from './reconciliation.service'
import type { QueueRunPayload, ReconciliationScope } from './types'

@Injectable()
export class SalesReconciliationQueueService {
  constructor(
    private readonly reconciliation: SalesReconciliationService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly queue?: ManagedQueueService
  ) {}

  async start(scope: ReconciliationScope, batchId: string) {
    if (!this.queue) throw new Error('Managed Queue is not available')
    scope = await this.reconciliation.projectScope(scope, batchId)
    const health = await this.queue.getExecutionPoolHealth({ executionPool: 'default' })
    if (!health.available) {
      throw new Error(health.warning || 'Managed Queue worker pool is not available')
    }
    scope = { ...scope, ...executionReference(scope) }
    const run = await this.reconciliation.createRun(scope, batchId)
    const payload: QueueRunPayload = {
      batchId,
      runId: run.id,
      scope: {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        userId: scope.userId,
        xpertId: scope.xpertId,
        projectId: scope.projectId,
        conversationId: scope.conversationId,
        threadId: scope.threadId,
        executionId: scope.executionId
      },
      actorId: scope.userId
    }
    const result = await this.queue.enqueue({
      pluginName: SALES_RECONCILIATION_PLUGIN_NAME,
      queueName: SALES_RECONCILIATION_QUEUE,
      jobName: SALES_RECONCILIATION_RUN_JOB,
      payload,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      scopeKey: SYSTEM_GLOBAL_SCOPE,
      userId: scope.userId,
      jobId: `sales-reconciliation-${run.id}-${randomUUID()}`,
      attempts: 2,
      backoffMs: { type: 'exponential', delay: 1_000 },
      removeOnComplete: { age: 86_400, count: 500 },
      removeOnFail: { age: 604_800, count: 500 },
      executionPool: 'default'
    })
    await this.reconciliation.attachJobId(scope, run.id, result.jobId)
    return { runId: run.id, jobId: result.jobId, status: 'queued' as const }
  }
}
