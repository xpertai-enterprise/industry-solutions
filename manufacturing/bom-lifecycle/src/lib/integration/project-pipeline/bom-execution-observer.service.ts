// SQL execution receipts are the recovery source. Queue jobs only inspect the original
// native execution; they never start a replacement or decide business completion.
import { Inject, Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { z } from 'zod/v3'
import { GLOBAL_ORGANIZATION_SCOPE, MANAGED_QUEUE_SERVICE_TOKEN, PluginJobProcessor, type ManagedQueueService,
  type ManagedQueueJob, type ManagedQueueJobContext, type PluginContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { FlowNodeExecutionService } from '../../application/flow/flow-node-execution.service'

const JOB = { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'pipeline-observation', jobName: 'inspect' }
const payload = z.object({ executionRecordId: z.string().uuid() }).strict()

@Injectable()
@PluginJobProcessor({ ...JOB, concurrency: 2 })
export class BomExecutionObserverService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>
  private scanning = false
  private cursor?: string
  private readonly logger = new Logger(BomExecutionObserverService.name)
  constructor(@InjectDataSource() private readonly dataSource: DataSource,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    private readonly executions: FlowNodeExecutionService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.recover(), 10_000)
    this.timer.unref?.()
    void this.recover()
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer) }

  async recover() {
    if (this.scanning || !this.plugin.tenantId || !this.plugin.scopeKey) return
    this.scanning = true
    try {
      const query = this.dataSource.getRepository(LifecycleAgentExecutionEntity).createQueryBuilder('execution')
        .innerJoin(LifecycleCaseEntity, 'subject', 'subject.id = execution.caseId AND subject.tenantId = execution.tenantId AND subject.organizationId = execution.organizationId')
        .where('execution.tenantId = :tenantId', { tenantId: this.plugin.tenantId })
        .andWhere('execution.status IN (:...statuses)', { statuses: ['queued', 'running', 'unknown'] })
        .andWhere('execution.createdById IS NOT NULL AND execution.organizationId IS NOT NULL')
        .andWhere('subject.projectProvisioningStatus = :ready AND subject.workspaceProjectId IS NOT NULL', { ready: 'ready' })
        .orderBy('execution.id', 'ASC').take(50)
      if (this.plugin.organizationId && this.plugin.organizationId !== GLOBAL_ORGANIZATION_SCOPE)
        query.andWhere('execution.organizationId = :organizationId', { organizationId: this.plugin.organizationId })
      if (this.cursor) query.andWhere('execution.id > :cursor', { cursor: this.cursor })
      const rows = await query.getMany()
      const results = await Promise.allSettled(rows.map(row => this.queue.enqueue({ ...JOB,
        scopeKey: this.plugin.scopeKey, tenantId: row.tenantId, organizationId: row.organizationId, userId: row.createdById,
        payload: { executionRecordId: row.id }, jobId: `bom-inspect-${row.id}`, attempts: 3,
        backoffMs: { type: 'fixed', delay: 5000 }, removeOnComplete: true, removeOnFail: true })))
      // Failed enqueue pages are retried; healthy pages rotate so unknown receipts cannot starve later work.
      if (results.some(result => result.status === 'rejected')) this.logger.warn('BOM execution observation deferred')
      else this.cursor = rows.length === 50 ? rows[rows.length - 1].id : undefined
    } catch { this.logger.warn('BOM execution recovery deferred') }
    finally { this.scanning = false }
  }

  async handle(job: ManagedQueueJob<unknown>, context: ManagedQueueJobContext) {
    const { executionRecordId } = payload.parse(job.data)
    if (!context.tenantId || !context.organizationId || !context.userId)
      throw new Error('Execution observation actor is missing')
    if (context.tenantId !== this.plugin.tenantId ||
      (this.plugin.organizationId && this.plugin.organizationId !== GLOBAL_ORGANIZATION_SCOPE && context.organizationId !== this.plugin.organizationId))
      throw new Error('Execution observation installation scope mismatch')
    await this.executions.observeExecution({ executionRecordId, scope: {
      tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId
    } })
  }
}
