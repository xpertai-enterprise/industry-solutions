import { Inject, Injectable } from '@nestjs/common'
import {
  MANAGED_QUEUE_SERVICE_TOKEN,
  PluginJobProcessor,
  type ManagedQueueJob,
  type ManagedQueueJobContext,
  type ManagedQueueJobProcessor,
  type ManagedQueueService
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../../constants'
import { mappingGenerationInputSchema } from '../../../domain/feature-mapping-generation'
import {
  FEATURE_MAPPING_GENERATION_JOB,
  FEATURE_MAPPING_GENERATION_QUEUE,
  FEATURE_MAPPING_RESULT_TTL_SECONDS,
  FeatureMappingGenerationService,
  featureMappingResultKey,
  type FeatureMappingJobPayload,
  type FeatureMappingJobResult
} from './feature-mapping-generation.service'

const jobPayloadSchema = z.object({
  requestId: z.string().uuid(),
  configured: z.object({
    copilotId: z.string().uuid(),
    model: z.string().trim().min(1)
  }).strict(),
  input: mappingGenerationInputSchema
}).strict()

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
  queueName: FEATURE_MAPPING_GENERATION_QUEUE,
  jobName: FEATURE_MAPPING_GENERATION_JOB,
  concurrency: 2
})
export class FeatureMappingGenerationProcessor implements ManagedQueueJobProcessor<FeatureMappingJobPayload> {
  constructor(
    private readonly service: FeatureMappingGenerationService,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService
  ) {}

  async handle(job: ManagedQueueJob<FeatureMappingJobPayload>, context: ManagedQueueJobContext) {
    const payload = jobPayloadSchema.parse(job.data)
    const redis = await this.queue.getRedis()
    const resultKey = featureMappingResultKey(payload.requestId)
    let result: FeatureMappingJobResult
    try {
      if (!context.tenantId || !context.organizationId || !context.userId) {
        throw new Error('生成取值映射需要租户、组织与发起人上下文')
      }
      const output = await this.service.invokeMappingModel(
        { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId },
        payload.configured,
        payload.input
      )
      result = { ok: true, output }
    } catch (error) {
      result = {
        ok: false,
        error: error instanceof Error ? error.message.slice(0, 500) : '取值映射生成失败'
      }
    }
    await redis.set(resultKey, JSON.stringify(result))
    await redis.expire(resultKey, FEATURE_MAPPING_RESULT_TTL_SECONDS)
  }
}
