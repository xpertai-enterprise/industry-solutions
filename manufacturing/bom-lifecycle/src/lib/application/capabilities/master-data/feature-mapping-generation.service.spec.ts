jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}`,
  XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN: 'mapping-runtime',
  MANAGED_QUEUE_SERVICE_TOKEN: 'MANAGED_QUEUE_SERVICE',
  PluginJobProcessor: () => () => undefined
}))
import { ForbiddenException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import type { ManagedQueueEnqueueInput, ManagedQueueService, PluginContext } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'
import {
  FeatureMappingGenerationService,
  featureMappingResultKey,
  type FeatureMappingJobPayload
} from './feature-mapping-generation.service'
import { FeatureMappingGenerationProcessor } from './feature-mapping-generation.processor'
import { FeatureEvaluationModelService } from '../../../document-bom/evolution/feature-evaluation-model.service'
import { SuperBomService } from './super-bom.service'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../../infrastructure/entities/master-data.entities'
import { emptySuperBomModel, superBomModelSchema } from '../../../domain/super-bom-model'
import { mappingGenerationOutputSchema } from '../../../domain/feature-mapping-generation'
import type { LifecycleScope } from '../../../domain/types'

function fixture(options?: { withQueue?: boolean; blockPluginResolveInCaller?: boolean }) {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const family = Object.assign(new SuperBomFamilyEntity(), { id: randomUUID(), code: 'AUTO-MOTOR', name: '汽车电机' })
  const model = superBomModelSchema.parse({
    ...emptySuperBomModel(),
    requirementCategories: [{ code: 'auto', name: '汽车电机' }],
    featureDefinitions: ['rotation', 'plate'].map((key) => ({
      key, name: key, revision: 1, categoryKey: 'auto', requirementCategoryCode: 'auto', valueType: 'string', purposes: ['configuration_input']
    })),
    featureAssignments: ['rotation', 'plate'].map((key) => ({
      key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root'
    }))
  })
  const version = Object.assign(new SuperBomVersionEntity(), { id: randomUUID(), familyId: family.id, status: 'draft', revision: 1, model })
  const families = ds.getRepository(SuperBomFamilyEntity)
  const versions = ds.getRepository(SuperBomVersionEntity)
  jest.spyOn(families, 'findOne').mockResolvedValue(family)
  jest.spyOn(versions, 'findOne').mockResolvedValue(version)
  const write = jest.spyOn(versions, 'save')
  const models = new FeatureEvaluationModelService(ds, {} as never)
  const configured = { copilotId: randomUUID(), model: 'automotive-model' }
  jest.spyOn(models, 'resolve').mockResolvedValue(configured)
  const invoke = jest.fn(async (_messages: Array<{ role: string; content: string }>, _options: { signal: AbortSignal; runName: string }): Promise<z.infer<typeof mappingGenerationOutputSchema>> => ({
    candidate: { kind: 'value_mapping', name: '汽车电机方向标识', mappings: [{ from: '双', to: '双向' }] },
    clarification: null
  }))
  const createModelClient = jest.fn(async () => ({
    withStructuredOutput: (schema: typeof mappingGenerationOutputSchema) => {
      expect(schema).toBe(mappingGenerationOutputSchema)
      return { invoke }
    }
  }))
  const createScopedApi = jest.fn((_scope: LifecycleScope) => ({ createModelClient }))
  const runtime = { createScopedApi }
  let inViewCallback = Boolean(options?.blockPluginResolveInCaller)
  const logger: PluginContext['logger'] = { child: () => logger, log: () => {}, debug: () => {}, warn: () => {}, error: () => {} }
  const plugin: PluginContext = {
    module: undefined!,
    config: {},
    scopeKey: 'system:global',
    logger,
    resolve: <TInput, TResult = TInput>() => {
      if (inViewCallback) {
        throw new ForbiddenException('middlewareViewLease(plugin) forbids plugin runtime inside View callbacks')
      }
      return runtime as TResult
    }
  }

  const redisStore = new Map<string, string>()
  const redis = {
    get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => { redisStore.set(key, value); return 'OK' }),
    del: jest.fn(async (...keys: string[]) => {
      let deleted = 0
      for (const key of keys) if (redisStore.delete(key)) deleted += 1
      return deleted
    }),
    expire: jest.fn(async () => 1)
  }
  let processor: FeatureMappingGenerationProcessor | undefined
  const enqueue = jest.fn(async (jobInput: ManagedQueueEnqueueInput<FeatureMappingJobPayload>) => {
    setImmediate(() => {
      const previous = inViewCallback
      inViewCallback = false
      void processor!.handle(
        { id: jobInput.jobId, name: jobInput.jobName, data: jobInput.payload, attemptsMade: 0, updateData: async () => undefined },
        {
          pluginName: jobInput.pluginName,
          queueName: jobInput.queueName,
          jobName: jobInput.jobName,
          scopeKey: jobInput.scopeKey,
          tenantId: jobInput.tenantId,
          organizationId: jobInput.organizationId,
          userId: jobInput.userId
        }
      ).finally(() => {
        inViewCallback = previous
      })
    })
    return { jobId: jobInput.jobId ?? 'job-1' }
  })
  const queue = options?.withQueue
    ? ({
        enqueue,
        cancel: jest.fn(async () => ({ success: true, jobId: 'job-1' })),
        getJob: jest.fn(async () => ({ id: 'job-1', name: 'generate', data: {}, attemptsMade: 0, state: 'active' })),
        getExecutionPoolHealth: jest.fn(),
        getRedis: jest.fn(async () => redis)
      } as unknown as ManagedQueueService)
    : undefined

  const service = new FeatureMappingGenerationService(models, new SuperBomService(families, versions), plugin, queue)
  if (queue) processor = new FeatureMappingGenerationProcessor(service, queue)

  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const input = {
    versionId: version.id, expectedRevision: 1, model, id: 'auto-map', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate',
    kind: 'value_mapping', prompt: '双与双向相互映射，其余待确认', sourceUnit: '', targetUnit: '', decimals: 2, reverseDecimals: 2
  }
  return { service, processor, input, scope, version, models, invoke, createScopedApi, write, versions, redis, redisStore, enqueue }
}

it('uses the scoped configured model and returns a draft without writing or publishing', async () => {
  const f = fixture()
  const result = await f.service.generate(f.scope, f.input)
  expect(f.createScopedApi).toHaveBeenCalledWith(f.scope)
  expect(result.rule).toMatchObject({ bidirectional: true, sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate' })
  expect(f.invoke.mock.calls[0][0][0].content).toContain('Output JSON Schema:')
  expect(f.invoke.mock.calls[0][0][1].content).toContain(f.input.prompt)
  expect(f.versions.findOne).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ tenantId: f.scope.tenantId, organizationId: f.scope.organizationId, id: f.version.id })
  }))
  expect(f.write).not.toHaveBeenCalled()
})

it('runs model invocation in the managed queue processor outside a View call stack and cleans up Redis', async () => {
  const f = fixture({ withQueue: true, blockPluginResolveInCaller: true })
  const result = await f.service.generate(f.scope, f.input)
  const payload = f.enqueue.mock.calls[0][0].payload
  const resultKey = featureMappingResultKey(payload.requestId)

  expect(result.rule).toMatchObject({ bidirectional: true, sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate' })
  expect(f.enqueue).toHaveBeenCalledTimes(1)
  expect(f.createScopedApi).toHaveBeenCalledWith(f.scope)
  expect(f.redis.expire).toHaveBeenCalledWith(resultKey, 120)
  expect(f.redis.del).toHaveBeenCalledWith(resultKey)
  expect(f.redisStore.size).toBe(0)
  expect(f.write).not.toHaveBeenCalled()
})

it('propagates worker errors from Redis and cleans up the temporary key', async () => {
  const f = fixture({ withQueue: true, blockPluginResolveInCaller: true })
  f.invoke.mockRejectedValueOnce(new Error('model upstream failed'))
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('model upstream failed')
  const resultKey = featureMappingResultKey(f.enqueue.mock.calls[0][0].payload.requestId)
  expect(f.redis.del).toHaveBeenCalledWith(resultKey)
  expect(f.redisStore.size).toBe(0)
})

it('requires a draft, a current revision and a configured model before invocation', async () => {
  const f = fixture()
  f.version.status = 'published'
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('草稿')
  f.version.status = 'draft'
  f.version.revision = 2
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('已变化')
  f.version.revision = 1
  jest.spyOn(f.models, 'resolve').mockResolvedValue(null)
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('特征评估模型')
  expect(f.invoke).not.toHaveBeenCalled()
})

it('rejects a result when the saved revision changes while the queued model job is running', async () => {
  const f = fixture({ withQueue: true, blockPluginResolveInCaller: true })
  f.invoke.mockImplementation(async () => {
    f.version.revision += 1
    return { candidate: null, clarification: 'missing' }
  })
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('已变化')
  expect(f.redisStore.size).toBe(0)
  expect(f.write).not.toHaveBeenCalled()
})
