// SQL owns intake intent. Rebuild lost queue notifications without replacing an execution;
// the existing worker rechecks the actor and claims the original durable dispatch once.
import { Inject, Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { z } from 'zod/v3'
import { GLOBAL_ORGANIZATION_SCOPE, MANAGED_QUEUE_SERVICE_TOKEN, type ManagedQueueService, type PluginContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { ProductIntakeTaskEntity } from './document-bom.entities'
import { PRODUCT_INTAKE_RECONCILE } from './product-intake-task.service'

const identity = z.object({ userId: z.string().uuid(), rootOperationId: z.string().min(8).max(128) }).passthrough()

@Injectable()
export class ProductIntakeRecoveryService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>
  private scanning = false
  private cursor?: string
  private readonly logger = new Logger(ProductIntakeRecoveryService.name)
  constructor(@InjectDataSource() private readonly db: DataSource,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext) {}

  onModuleInit() { this.timer = setInterval(() => void this.recover(), 10_000); this.timer.unref?.(); void this.recover() }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer) }

  async recover() {
    if (this.scanning || !this.plugin.tenantId || !this.plugin.scopeKey) return
    this.scanning = true
    try {
      const query = this.db.getRepository(ProductIntakeTaskEntity).createQueryBuilder('task')
        .innerJoin(LifecycleCaseEntity, 'subject', 'subject.id = task.caseId AND subject.tenantId = task.tenantId AND subject.organizationId = task.organizationId')
        .innerJoin(LifecycleAgentExecutionEntity, 'intent', `"intent"."caseId" = "task"."caseId" AND "intent"."tenantId" = "task"."tenantId" AND "intent"."organizationId" = "task"."organizationId"
          AND "intent"."operationId" = ("task"."state"->>'rootOperationId') AND "intent"."nodeKey" = :nodeKey
          AND "intent"."createdById"::text = ("task"."state"->>'userId')`, { nodeKey: 'document-products' })
        .where('task.tenantId = :tenantId', { tenantId: this.plugin.tenantId }).andWhere('task.status = :status', { status: 'running' })
        .andWhere('task.createdById IS NOT NULL AND task.organizationId IS NOT NULL')
        .andWhere('subject.projectProvisioningStatus = :ready AND subject.workspaceProjectId IS NOT NULL', { ready: 'ready' })
        .orderBy('task.id', 'ASC').take(50)
      if (this.plugin.organizationId && this.plugin.organizationId !== GLOBAL_ORGANIZATION_SCOPE)
        query.andWhere('task.organizationId = :organizationId', { organizationId: this.plugin.organizationId })
      if (this.cursor) query.andWhere('task.id > :cursor', { cursor: this.cursor })
      const rows = await query.getMany()
      const results = await Promise.allSettled(rows.map(async row => {
        const parsed = identity.safeParse(row.state)
        if (!parsed.success) return
        await this.queue.enqueue({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'product-intake', jobName: PRODUCT_INTAKE_RECONCILE,
          scopeKey: this.plugin.scopeKey, tenantId: row.tenantId, organizationId: row.organizationId, userId: parsed.data.userId,
          payload: { caseId: row.caseId, generation: parsed.data.rootOperationId, pass: 0 },
          jobId: `intake-recovery-${row.id}`, attempts: 3, backoffMs: 5000, removeOnComplete: true, removeOnFail: true })
      }))
      if (results.some(result => result.status === 'rejected')) this.logger.warn('Product intake notification deferred')
      else this.cursor = rows.length === 50 ? rows[rows.length - 1].id : undefined
    } catch { this.logger.warn('Product intake recovery deferred') }
    finally { this.scanning = false }
  }
}
