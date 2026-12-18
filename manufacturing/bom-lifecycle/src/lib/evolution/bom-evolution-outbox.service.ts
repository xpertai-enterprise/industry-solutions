import type { LearningEventInput, EvolutionRuntimeObservationInput } from '@xpert-ai/contracts'
import {
  MANAGED_QUEUE_SERVICE_TOKEN,
  type ManagedQueueService,
  type PluginContext
} from '@xpert-ai/plugin-sdk'
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, LessThanOrEqual } from 'typeorm'
import type { EntityManager } from 'typeorm'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../tokens'
import type { JsonObject, LifecycleScope } from '../domain/types'
import { scopedColumns, scopedWhere } from '../application/core/scope'
import { BomEvolutionOutboxEntity } from './evolution.entities'

export const BOM_EVOLUTION_QUEUE = 'evolution'
export const BOM_EVOLUTION_PUBLISH_JOB = 'publish-learning-event'

export function buildBomEvolutionOutboxJobId(outboxId: string) {
  // BullMQ reserves `:` in custom job IDs. Keep this deterministic so repeated
  // dispatch attempts remain idempotent without relying on a forbidden separator.
  return `bom-evolution-outbox-${outboxId}`
}

@Injectable()
export class BomEvolutionOutboxService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly pluginContext: PluginContext
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.dispatchPending(), 30_000)
    this.timer.unref?.()
    void this.dispatchPending()
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer)
  }

  async append(manager: EntityManager, input: {
    caseId: string
    targetId: string
    event: LearningEventInput
    scope: LifecycleScope
  }) {
    const repository = manager.getRepository(BomEvolutionOutboxEntity)
    const existing = await repository.findOne({
      where: scopedWhere<BomEvolutionOutboxEntity>(input.scope, { idempotencyKey: input.event.idempotencyKey })
    })
    if (existing) return existing
    return repository.save(repository.create({
      ...scopedColumns(input.scope),
      caseId: input.caseId,
      targetId: input.targetId,
      idempotencyKey: input.event.idempotencyKey,
      event: toJsonObject(input.event),
      status: 'pending',
      attemptCount: 0,
      availableAt: new Date()
    }))
  }

  async appendObservation(manager: EntityManager, input: { caseId: string; scope: LifecycleScope; observation: EvolutionRuntimeObservationInput }) {
    const repository = manager.getRepository(BomEvolutionOutboxEntity)
    const idempotencyKey = `observation:${input.observation.observationId}`
    const existing = await repository.findOneBy(scopedWhere<BomEvolutionOutboxEntity>(input.scope, { idempotencyKey }))
    if (existing) return existing
    return repository.save(repository.create({ ...scopedColumns(input.scope), caseId: input.caseId, targetId: input.observation.targetId,
      idempotencyKey, eventKind: 'runtime_observation', event: toJsonObject(input.observation), status: 'pending', attemptCount: 0, availableAt: new Date() }))
  }

  async dispatchPending() {
    const repository = this.dataSource.getRepository(BomEvolutionOutboxEntity)
    const events = await repository.find({
      where: { status: 'pending', availableAt: LessThanOrEqual(new Date()) },
      order: { createdAt: 'ASC' },
      take: 50
    })
    for (const event of events) await this.enqueue(event)
  }

  private async enqueue(event: BomEvolutionOutboxEntity) {
    const repository = this.dataSource.getRepository(BomEvolutionOutboxEntity)
    event.status = 'queued'
    event.attemptCount += 1
    await repository.save(event)
    try {
      const queued = await this.queue.enqueue({
        pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
        queueName: BOM_EVOLUTION_QUEUE,
        jobName: BOM_EVOLUTION_PUBLISH_JOB,
        payload: { outboxId: event.id },
        tenantId: event.tenantId ?? null,
        organizationId: event.organizationId ?? null,
        // Managed Queue routes by plugin installation scope. Business isolation
        // remains in tenantId/organizationId and in the persisted Outbox row.
        scopeKey: this.pluginContext.scopeKey,
        userId: event.createdById ?? null,
        jobId: buildBomEvolutionOutboxJobId(event.id),
        attempts: 5,
        backoffMs: { type: 'exponential', delay: 2_000 },
        removeOnComplete: { age: 86_400, count: 5_000 },
        removeOnFail: { age: 604_800, count: 5_000 }
      })
      await repository.update({ id: event.id, status: 'queued' }, { queueJobId: queued.jobId })
    } catch (error) {
      event.status = event.attemptCount >= 5 ? 'failed' : 'pending'
      event.lastErrorCode = errorCode(error)
      event.availableAt = new Date(Date.now() + Math.min(300_000, 2 ** event.attemptCount * 2_000))
      await repository.save(event)
    }
  }
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

function errorCode(error: unknown) {
  if (error instanceof Error && error.message.includes('Custom Id cannot contain :')) {
    return 'queue_job_id_invalid'
  }
  return 'queue_enqueue_failed'
}
