import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { z } from 'zod/v3'
import { GLOBAL_ORGANIZATION_SCOPE, MANAGED_QUEUE_SERVICE_TOKEN, PluginJobProcessor,
  type ManagedQueueJob, type ManagedQueueJobContext, type ManagedQueueService, type PluginContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { OutboxEventEntity } from '../../infrastructure/entities'
import { REFERENCE_MATCH_EVENT, REFERENCE_MATCH_JOB, REFERENCE_MATCH_RECOVERY } from './reference-match-outbox'
import { ReferenceMatchRecoveryService } from './reference-match-recovery.service'

@Injectable()
@PluginJobProcessor({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'reference-match', jobName: REFERENCE_MATCH_JOB, concurrency: REFERENCE_MATCH_RECOVERY.concurrency })
export class ReferenceMatchRecoveryProcessor {
  constructor(private readonly matches: ReferenceMatchRecoveryService) {}
  async handle(job: ManagedQueueJob<unknown>, context: ManagedQueueJobContext) {
    const { eventId } = z.object({ eventId: z.string().uuid() }).strict().parse(job.data)
    if (!context.tenantId || !context.organizationId || !context.userId) throw new Error('Reference matching requires the restored tenant, organization and user')
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }
    try { await this.matches.process(scope, eventId) }
    catch (error) {
      const attempts = job.opts?.['attempts']
      if (typeof attempts === 'number' && job.attemptsMade + 1 >= attempts) await this.matches.failExhausted(scope, eventId, error)
      throw error
    }
  }
}

@Injectable()
export class ReferenceMatchRecoveryScanner implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>
  private scanning = false
  private cursor?: string
  private readonly logger = new Logger(ReferenceMatchRecoveryScanner.name)
  constructor(@InjectDataSource() private readonly db: DataSource,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext) {}
  onModuleInit() { this.timer = setInterval(() => void this.recover(), REFERENCE_MATCH_RECOVERY.scanIntervalMs); this.timer.unref?.(); void this.recover() }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer) }

  async recover() {
    if (this.scanning || !this.plugin.tenantId || !this.plugin.scopeKey) return
    this.scanning = true
    try {
      const query = this.db.getRepository(OutboxEventEntity).createQueryBuilder('event')
        .where('event.tenantId = :tenantId', { tenantId: this.plugin.tenantId })
        .andWhere('event.eventType = :type AND event.status = :status', { type: REFERENCE_MATCH_EVENT, status: 'pending' })
        .andWhere('event.createdById IS NOT NULL AND event.organizationId IS NOT NULL')
        .orderBy('event.id', 'ASC').take(REFERENCE_MATCH_RECOVERY.pageSize)
      if (this.plugin.organizationId && this.plugin.organizationId !== GLOBAL_ORGANIZATION_SCOPE)
        query.andWhere('event.organizationId = :organizationId', { organizationId: this.plugin.organizationId })
      if (this.cursor) query.andWhere('event.id > :cursor', { cursor: this.cursor })
      const events = await query.getMany()
      const results = await Promise.allSettled(events.map(event => this.queue.enqueue({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
        queueName: 'reference-match', jobName: REFERENCE_MATCH_JOB, scopeKey: this.plugin.scopeKey,
        tenantId: event.tenantId, organizationId: event.organizationId, userId: event.createdById,
        payload: { eventId: event.id }, jobId: `reference-match-${event.id}`, attempts: REFERENCE_MATCH_RECOVERY.attempts, backoffMs: REFERENCE_MATCH_RECOVERY.backoffMs,
        removeOnComplete: true, removeOnFail: true })))
      if (results.some(result => result.status === 'rejected')) this.logger.warn('Reference matching notification deferred')
      else this.cursor = events.length === REFERENCE_MATCH_RECOVERY.pageSize ? events[events.length - 1].id : undefined
    } catch { this.logger.warn('Reference matching recovery deferred') }
    finally { this.scanning = false }
  }
}
