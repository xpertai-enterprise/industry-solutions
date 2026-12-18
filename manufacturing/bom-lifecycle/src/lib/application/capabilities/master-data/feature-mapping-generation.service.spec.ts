jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}`, XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN: 'mapping-runtime' }))
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import type { PluginContext } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'
import { FeatureMappingGenerationService } from './feature-mapping-generation.service'
import { FeatureEvaluationModelService } from '../../../document-bom/evolution/feature-evaluation-model.service'
import { SuperBomService } from './super-bom.service'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../../infrastructure/entities/master-data.entities'
import { emptySuperBomModel, superBomModelSchema } from '../../../domain/super-bom-model'
import { mappingGenerationOutputSchema } from '../../../domain/feature-mapping-generation'
import type { LifecycleScope } from '../../../domain/types'

function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const family = Object.assign(new SuperBomFamilyEntity(), { id: randomUUID(), code: 'AUTO-MOTOR', name: '汽车电机' })
  const model = superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'auto', name: '汽车电机' }],
    featureDefinitions: ['rotation', 'plate'].map(key => ({ key, name: key, revision: 1, categoryKey: 'auto', requirementCategoryCode: 'auto', valueType: 'string', purposes: ['configuration_input'] })),
    featureAssignments: ['rotation', 'plate'].map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })) })
  const version = Object.assign(new SuperBomVersionEntity(), { id: randomUUID(), familyId: family.id, status: 'draft', revision: 1, model })
  const families = ds.getRepository(SuperBomFamilyEntity), versions = ds.getRepository(SuperBomVersionEntity)
  jest.spyOn(families, 'findOne').mockResolvedValue(family); jest.spyOn(versions, 'findOne').mockResolvedValue(version)
  const write = jest.spyOn(versions, 'save')
  const models = new FeatureEvaluationModelService(ds, {} as never), configured = { copilotId: randomUUID(), model: 'automotive-model' }
  jest.spyOn(models, 'resolve').mockResolvedValue(configured)
  const invoke = jest.fn(async (_messages: Array<{ role: string; content: string }>, _options: { signal: AbortSignal; runName: string }): Promise<z.infer<typeof mappingGenerationOutputSchema>> => ({ candidate: { kind: 'value_mapping', name: '汽车电机方向标识', mappings: [{ from: '双', to: '双向' }] }, clarification: null }))
  const createModelClient = jest.fn(async () => ({ withStructuredOutput: (schema: typeof mappingGenerationOutputSchema) => { expect(schema).toBe(mappingGenerationOutputSchema); return { invoke } } }))
  const createScopedApi = jest.fn((_scope: LifecycleScope) => ({ createModelClient }))
  const runtime = { createScopedApi }
  // The SDK's generic DI boundary returns the registered runtime; unused lifecycle fields are not exercised here.
  const logger: PluginContext['logger'] = { child: () => logger, log: () => {}, debug: () => {}, warn: () => {}, error: () => {} }
  const plugin: PluginContext = { module: undefined!, config: {}, logger, resolve: <TInput, TResult = TInput>() => runtime as TResult }
  const service = new FeatureMappingGenerationService(models, new SuperBomService(families, versions), plugin)
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const input = { versionId: version.id, expectedRevision: 1, model, id: 'auto-map', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', kind: 'value_mapping', prompt: '双与双向相互映射，其余待确认', sourceUnit: '', targetUnit: '', decimals: 2, reverseDecimals: 2 }
  return { service, input, scope, version, models, invoke, createScopedApi, write, versions }
}
it('uses the scoped configured model and returns a draft without writing or publishing', async () => {
  const f = fixture()
  const result = await f.service.generate(f.scope, f.input)
  expect(f.createScopedApi).toHaveBeenCalledWith(f.scope)
  expect(result.rule).toMatchObject({ bidirectional: true, sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate' })
  expect(f.invoke.mock.calls[0][0][0].content).toContain('Output JSON Schema:')
  expect(f.invoke.mock.calls[0][0][1].content).toContain(f.input.prompt)
  expect(f.versions.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: f.scope.tenantId, organizationId: f.scope.organizationId, id: f.version.id }) }))
  expect(f.write).not.toHaveBeenCalled()
})
it('requires a draft, a current revision and a configured model before invocation', async () => {
  const f = fixture()
  f.version.status = 'published'
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('草稿')
  f.version.status = 'draft'; f.version.revision = 2
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('已变化')
  f.version.revision = 1; jest.spyOn(f.models, 'resolve').mockResolvedValue(null)
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('特征评估模型')
  expect(f.invoke).not.toHaveBeenCalled()
})
it('rejects a result when the saved revision changes while the model is running', async () => {
  const f = fixture()
  f.invoke.mockImplementation(async () => { f.version.revision++; return { candidate: null, clarification: 'missing' } })
  await expect(f.service.generate(f.scope, f.input)).rejects.toThrow('已变化')
  expect(f.write).not.toHaveBeenCalled()
})
