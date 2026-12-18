import { Inject, Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { GLOBAL_ORGANIZATION_SCOPE, MANAGED_QUEUE_SERVICE_TOKEN, PluginJobProcessor,
  type ManagedQueueJob, type ManagedQueueJobContext, type ManagedQueueService, type PluginContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { FeatureExtractionBatchEntity } from './feature-extraction-batch.entity'
import { FeatureExtractionBatchService, FEATURE_BATCH_RECONCILE, type FeatureBatchWatch } from './feature-extraction-batch.service'

@Injectable()
@PluginJobProcessor({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'feature-extraction-batch', jobName: FEATURE_BATCH_RECONCILE, concurrency: 1 })
export class FeatureExtractionBatchProcessor {
  constructor(private readonly batches: FeatureExtractionBatchService) {}
  async handle(job: ManagedQueueJob<FeatureBatchWatch>, context: ManagedQueueJobContext) {
    if (!context.tenantId || !context.organizationId || !context.userId) throw new Error('Feature extraction requires restored tenant, organization and user')
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }
    const fence = await this.batches.recoveryFence(scope, job.data)
    try {
      if (await this.batches.reconcile(scope, job.data)) await this.batches.schedule(scope, { ...job.data, pass: job.data.pass + 1 })
    } catch (error) {
      const attempts = job.opts?.['attempts']
      if (fence && typeof attempts === 'number' && job.attemptsMade + 1 >= attempts)
        await this.batches.pause(scope, job.data, 'feature_batch_recovery_failed', fence)
      throw error
    }
  }
}

@Injectable()
export class FeatureExtractionBatchRecoveryService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>
  private scanning = false
  private cursor?: string
  private readonly logger = new Logger(FeatureExtractionBatchRecoveryService.name)
  constructor(@InjectDataSource() private readonly db: DataSource,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext) {}
  onModuleInit() { this.timer = setInterval(() => void this.recover(), 10000); this.timer.unref?.(); void this.recover() }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer) }

  async recover() {
    if (this.scanning || !this.plugin.tenantId || !this.plugin.scopeKey) return
    this.scanning = true
    try {
      const query = this.db.getRepository(FeatureExtractionBatchEntity).createQueryBuilder('task')
        .where('task.tenantId = :tenantId', { tenantId: this.plugin.tenantId })
        .andWhere(`(task.status = 'running' OR (task.status = 'cancelled' AND EXISTS (SELECT 1 FROM jsonb_array_elements(task.state->'items') item WHERE item->>'status' = 'running')))`)
        .andWhere(`task."createdById" = task.state->>'userId' AND task."organizationId" IS NOT NULL`)
        .orderBy('task.id', 'ASC').take(50)
      if (this.plugin.organizationId && this.plugin.organizationId !== GLOBAL_ORGANIZATION_SCOPE)
        query.andWhere('task.organizationId = :organizationId', { organizationId: this.plugin.organizationId })
      if (this.cursor) query.andWhere('task.id > :cursor', { cursor: this.cursor })
      const rows = await query.getMany()
      const results = await Promise.allSettled(rows.map(row => this.queue.enqueue({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
        queueName: 'feature-extraction-batch', jobName: FEATURE_BATCH_RECONCILE, scopeKey: this.plugin.scopeKey,
        tenantId: row.tenantId, organizationId: row.organizationId, userId: row.createdById,
        payload: { caseId: row.caseId, generation: row.state.operationId, pass: 0 }, jobId: `feature-batch-recovery-${row.id}`,
        attempts: 3, backoffMs: 5000, removeOnComplete: true, removeOnFail: true })))
      if (results.some(result => result.status === 'rejected')) this.logger.warn('Feature batch notification deferred')
      else this.cursor = rows.length === 50 ? rows[rows.length - 1].id : undefined
    } catch { this.logger.warn('Feature batch recovery deferred') }
    finally { this.scanning = false }
  }
}
