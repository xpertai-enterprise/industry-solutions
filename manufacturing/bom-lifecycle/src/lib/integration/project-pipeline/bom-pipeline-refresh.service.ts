import { Inject, Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { z } from 'zod/v3'
import { GLOBAL_ORGANIZATION_SCOPE, MANAGED_QUEUE_SERVICE_TOKEN, XPERT_RUNTIME_CAPABILITIES_TOKEN, ProjectPipelinesRuntimeCapability,
  PluginJobProcessor, type ManagedQueueService, type ManagedQueueJob, type ManagedQueueJobContext,
  type PluginContext, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
import { BomPipelineRefreshEntity } from './bom-pipeline.entity'
import { BOM_PIPELINE_PROVIDER } from './constants'

const JOB = { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'pipeline-projection', jobName: 'refresh' }
const payload = z.object({ outboxId: z.string().uuid() }).strict()

/** Only enqueues projection reads. SQL survives broker outages and plugin reconstruction. */
@Injectable()
@PluginJobProcessor({ ...JOB, concurrency: 2 })
export class BomPipelineRefreshService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>
  private scanning = false
  private readonly logger = new Logger(BomPipelineRefreshService.name)
  constructor(@InjectDataSource() private readonly dataSource: DataSource,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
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
      const organizationId = this.plugin.organizationId === GLOBAL_ORGANIZATION_SCOPE ? undefined : this.plugin.organizationId
      const rows = await this.dataSource.getRepository(BomPipelineRefreshEntity).find({
        where: { status: 'pending', tenantId: this.plugin.tenantId,
          ...(organizationId ? { organizationId } : {}) }, order: { createdAt: 'ASC', id: 'ASC' }, take: 50 })
      const results = await Promise.allSettled(rows.map(row => this.queue.enqueue({ ...JOB, scopeKey: this.plugin.scopeKey,
        tenantId: row.tenantId, organizationId: row.organizationId, userId: row.createdById,
        payload: { outboxId: row.id }, jobId: `bom-pipeline-refresh-${row.id}`, attempts: 3,
        backoffMs: { type: 'fixed', delay: 5000 }, removeOnComplete: true, removeOnFail: true })))
      if (results.some(result => result.status === 'rejected')) this.logger.warn('BOM projection delivery deferred')
    } catch { this.logger.warn('BOM projection recovery deferred') }
    finally { this.scanning = false }
  }

  async handle(job: ManagedQueueJob<unknown>, context: ManagedQueueJobContext) {
    const { outboxId } = payload.parse(job.data)
    if (!context.tenantId || !context.organizationId || !context.userId) throw new Error('Pipeline projection actor is missing')
    if (context.tenantId !== this.plugin.tenantId || (this.plugin.organizationId &&
      this.plugin.organizationId !== GLOBAL_ORGANIZATION_SCOPE && context.organizationId !== this.plugin.organizationId))
      throw new Error('Pipeline projection installation scope mismatch')
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }
    const repository = this.dataSource.getRepository(BomPipelineRefreshEntity)
    const row = await repository.findOneBy(scopedWhere<BomPipelineRefreshEntity>(scope, { id: outboxId, createdById: context.userId }))
    if (!row || row.status === 'delivered') return
    const entity = await this.dataSource.getRepository(LifecycleCaseEntity).findOneBy(scopedWhere<LifecycleCaseEntity>(scope,
      { id: row.caseId, workspaceProjectId: row.projectId, projectProvisioningStatus: 'ready' }))
    if (!entity) throw new Error('Pipeline projection Case mapping changed')
    // The platform rechecks current Project edit access before durably accepting the refresh.
    await this.capabilities.require(ProjectPipelinesRuntimeCapability).refresh({ projectId: row.projectId, actor: scope },
      { providerRef: BOM_PIPELINE_PROVIDER, sourceKey: row.caseId })
    await repository.update(scopedWhere<BomPipelineRefreshEntity>(scope, { id: row.id, status: 'pending' }),
      { status: 'delivered', deliveredAt: new Date() })
  }
}
