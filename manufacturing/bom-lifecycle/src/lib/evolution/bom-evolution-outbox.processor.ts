import { z } from 'zod/v3'
import type { EvolutionRuntimeApi, LearningEventInput } from '@xpert-ai/contracts'
import {
  PluginJobProcessor,
  type ManagedQueueJob,
  type ManagedQueueJobContext,
  type ManagedQueueJobProcessor
} from '@xpert-ai/plugin-sdk'
import { EvolutionRuntimeCapability, type RuntimeCapabilityRegistry, XPERT_RUNTIME_CAPABILITIES_TOKEN } from '@xpert-ai/plugin-sdk'
import { Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, IsNull } from 'typeorm'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../constants'
import { BomEvolutionOutboxEntity } from './evolution.entities'
import { BOM_EVOLUTION_PUBLISH_JOB, BOM_EVOLUTION_QUEUE } from './bom-evolution-outbox.service'

interface PublishLearningEventPayload {
  outboxId: string
}

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
  queueName: BOM_EVOLUTION_QUEUE,
  jobName: BOM_EVOLUTION_PUBLISH_JOB,
  concurrency: 4
})
export class BomEvolutionOutboxProcessor implements ManagedQueueJobProcessor<PublishLearningEventPayload> {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry
  ) {}

  async handle(job: ManagedQueueJob<PublishLearningEventPayload>, context: ManagedQueueJobContext) {
    const repository = this.dataSource.getRepository(BomEvolutionOutboxEntity)
    const event = await repository.findOne({
      where: {
        id: job.data.outboxId,
        tenantId: context.tenantId ?? IsNull(),
        organizationId: context.organizationId ?? IsNull()
      }
    })
    if (!event || event.status === 'published') return
    try {
      if (event.eventKind === 'runtime_observation') {
        const observation = z.object({ observationId: z.string(), targetId: z.string(), scope: z.object({ type: z.literal('organization'), key: z.string() }),
          executionId: z.string(), bundleId: z.string(), deploymentId: z.string().optional(), subjectKey: z.string(), channel: z.enum(['production', 'shadow', 'canary']),
          success: z.boolean(), severeError: z.boolean(), latencyMs: z.number().nonnegative(), correctionRequired: z.boolean().optional(), observedAt: z.string() }).strict().parse(event.event)
        await this.runtime().recordRuntimeObservation({ tenantId: requireTenant(event.tenantId), organizationId: event.organizationId ?? null, observation })
      } else {
      await this.runtime().ingestLearningEvent({
        tenantId: requireTenant(event.tenantId),
        organizationId: event.organizationId ?? null,
        event: event.event as unknown as LearningEventInput
      })
      }
      event.status = 'published'
      event.publishedAt = new Date()
      event.lastErrorCode = undefined
      await repository.save(event)
    } catch (error) {
      event.attemptCount = Math.max(event.attemptCount, job.attemptsMade + 1)
      event.status = job.attemptsMade >= 4 ? 'failed' : 'queued'
      event.lastErrorCode = error instanceof Error ? error.name.slice(0, 120) : 'learning_event_publish_failed'
      await repository.save(event)
      throw error
    }
  }

  private runtime(): EvolutionRuntimeApi {
    return this.capabilities.require(EvolutionRuntimeCapability)
  }
}

function requireTenant(tenantId?: string) {
  if (!tenantId) throw new Error('Evolution Outbox event is missing tenant scope')
  return tenantId
}
