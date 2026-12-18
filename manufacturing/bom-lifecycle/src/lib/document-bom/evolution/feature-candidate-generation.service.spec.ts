jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`,
  XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN: 'runtime', XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities'
}))
import type { PluginContext } from '@xpert-ai/plugin-sdk'
import { emptySuperBomModel, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import { featureChangeCandidateSchema, featureGapSchema } from './contracts'
import type { FeatureEvaluationModelService } from './feature-evaluation-model.service'
import type { FeatureChangeRequestEntity } from './entities'
import { FeatureCandidateGenerationService, validateGeneratedFeatureCandidate } from './feature-candidate-generation.service'
import type { z } from 'zod/v3'
import { featureCandidateOutputSchema, parseFeatureCandidateOutput } from './feature-candidate-output'

// Exercise the provider boundary instead of accepting any schema in the model stub.
function assertStructuredOutputSchema(schema: z.ZodTypeAny) {
  const visit = (node: z.ZodTypeAny, path: string) => {
    const def = node._def as any
    if (def.typeName === 'ZodObject') {
      expect({ path, unknownKeys: def.unknownKeys }).toEqual({ path, unknownKeys: 'strict' })
      for (const [key, field] of Object.entries(def.shape()) as [string, z.ZodTypeAny][]) {
        expect({ path: `${path}.${key}`, optional: field.isOptional() }).toEqual({ path: `${path}.${key}`, optional: false })
        visit(field, `${path}.${key}`)
      }
    } else if (def.typeName === 'ZodArray') visit(def.type, `${path}[]`)
    else if (def.typeName === 'ZodNullable') visit(def.innerType, path)
    else if (['ZodUnion', 'ZodDiscriminatedUnion'].includes(def.typeName)) for (const option of def.options) visit(option, path)
    else expect(['ZodRecord', 'ZodUnknown', 'ZodAny', 'ZodOptional', 'ZodDefault', 'ZodEffects']).not.toContain(def.typeName)
  }
  visit(schema, '$')
}

function fixture() {
  const model = emptySuperBomModel()
  model.requirementCategories = [{ code: 'automotive', name: '汽车电机', position: 0, evidenceIds: [] }]
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({ revision: 1, definitionRevision: 1, definitionRef: 'protection', key: 'protection', name: '防护等级',
    categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'enum', options: [{ value: 'IP54' }], ownerKind: 'root', ownerRef: 'root' }))
  const proposal = featureGapSchema.parse({ label: '防护等级', featureKey: 'protection', category: 'enum_extension', value: 'IP67', explanation: '汽车电机要求 IP67', suggestion: '增加 IP67 枚举项',
    evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'auto-chunk', quote: '汽车电机防护等级 IP67' }] })
  const candidate = featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'protection', options: [{ value: 'IP67', label: 'IP67' }], bindings: [] })
  return { model, proposal, candidate }
}

it('uses the organization model and supplies the frozen proposal, Super BOM identity and existing enum values', async () => {
  const { model, proposal, candidate } = fixture()
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'engineer-auto' }
  const configured = { copilotId: 'copilot-auto', model: 'automotive-test-model' }
  const resolve = jest.fn(async () => configured)
  const invoke = jest.fn(async () => ({ candidate }))
  const createModelClient = jest.fn(async () => ({ withStructuredOutput: (schema: z.ZodTypeAny) => { assertStructuredOutputSchema(schema); return { invoke } } }))
  const createScopedApi = jest.fn(() => ({ createModelClient }))
  const service = new FeatureCandidateGenerationService({ resolve } as unknown as FeatureEvaluationModelService, { resolve: () => ({ createScopedApi }) } as unknown as PluginContext)
  const request = { proposal, gapId: 'gap-auto', productLineId: 'product-auto', baselineVersionId: 'base-auto', familyId: 'family-auto', baselineVersion: '1', baselineHash: 'frozen',
    engineeringInputs: { product: { lineNo: '1', model: 'AUTO-MOTOR-001' }, intents: [] } } as unknown as FeatureChangeRequestEntity
  const result = await service.generate(scope, request, model)
  expect(resolve).toHaveBeenCalledWith(scope)
  expect(createScopedApi).toHaveBeenCalledWith(scope)
  expect(createModelClient).toHaveBeenCalledWith(expect.objectContaining(configured), expect.anything())
  const input = JSON.parse(invoke.mock.calls[0][0][1].content)
  expect(input).toMatchObject({ baseline: { versionId: 'base-auto', familyId: 'family-auto', contentHash: 'frozen' }, gap: { input: proposal }, existingFeatures: [{ key: 'protection', options: [{ value: 'IP54' }] }] })
  expect(result).toMatchObject({ candidate, generation: { ...configured, promptHash: expect.any(String) } })
  expect(model.featureDefinitions[0].options).toEqual([{ value: 'IP54' }])
})

it('fails clearly before calling a model when no organization model is configured', async () => {
  const { model, proposal } = fixture()
  const resolve = jest.fn()
  const service = new FeatureCandidateGenerationService({ resolve: async () => null } as unknown as FeatureEvaluationModelService, { resolve } as unknown as PluginContext)
  await expect(service.generate({ tenantId: 'tenant-auto', organizationId: 'org-auto' }, { proposal, engineeringInputs: {} } as FeatureChangeRequestEntity, model)).rejects.toThrow('Configure the organization')
  expect(resolve).not.toHaveBeenCalled()
})

it('supplies JSON instructions and the complete output schema in messages for JSON-object providers', async () => {
  const { model, proposal, candidate } = fixture()
  const invoke = jest.fn(async (messages: Array<{ role: string; content: string }>) => {
    const system = messages.find(message => message.role === 'system')?.content ?? ''
    if (!/\bjson\b/i.test(system)) throw new Error("'messages' must contain the word 'json' to use response_format json_object")
    const schema = JSON.parse(system.split('Output JSON Schema:\n')[1])
    expect(schema.required).toEqual(['candidate'])
    expect(schema.additionalProperties).toBe(false)
    const alternatives = schema.properties.candidate.anyOf
    expect(alternatives.map((item: { properties: { kind: { const: string } } }) => item.properties.kind.const)).toEqual(['new_feature', 'enum_extension'])
    expect(alternatives[0].properties.feature.required).toContain('description')
    expect(alternatives[0].properties.feature.properties.description.anyOf).toEqual([
      expect.objectContaining({ type: 'string' }), { type: 'null' }
    ])
    return { candidate }
  })
  const service = new FeatureCandidateGenerationService({ resolve: async () => ({ copilotId: 'copilot-auto', model: 'automotive-test-model' }) } as unknown as FeatureEvaluationModelService,
    { resolve: () => ({ createScopedApi: () => ({ createModelClient: async () => ({ withStructuredOutput: () => ({ invoke }) }) }) }) } as unknown as PluginContext)
  const result = await service.generate({ tenantId: 'tenant-auto', organizationId: 'org-auto' },
    { proposal, engineeringInputs: { product: { lineNo: '1', model: 'AUTO-MOTOR-001' }, intents: [] } } as unknown as FeatureChangeRequestEntity, model)
  expect(result.candidate).toEqual(candidate)
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('rejects an unrelated target and existing enum values before persisting a candidate', () => {
  const { model, proposal, candidate } = fixture()
  expect(() => validateGeneratedFeatureCandidate({ ...candidate, featureKey: 'unrelated_feature' }, proposal, model)).toThrow('exact submitted requirement')
  expect(() => validateGeneratedFeatureCandidate({ ...candidate, options: [{ value: 'IP54', label: 'IP54' }] }, proposal, model)).toThrow('already exists')
})

it('rejects generated global requirements and invented engineering units', () => {
  const { model, proposal } = fixture()
  const gap = { ...proposal, category: 'new_feature', label: '汽车电机涂装颜色', value: '蓝色', featureKey: undefined }
  const candidate = { kind: 'new_feature', feature: { revision: 1, definitionRevision: 1, definitionRef: 'paint_color', key: 'paint_color', name: gap.label,
    categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'string', ownerKind: 'root', ownerRef: 'root' },
    bindings: [{ featureKey: 'paint_color', sourceKind: 'document_attribute', sourceAttributeCode: gap.label }] }
  expect(() => validateGeneratedFeatureCandidate({ ...candidate, feature: { ...candidate.feature, required: true } }, gap, model)).toThrow('optional')
  expect(() => validateGeneratedFeatureCandidate({ ...candidate, feature: { ...candidate.feature, unit: 'N/A' } }, gap, model)).toThrow('omit feature.unit')
  expect(validateGeneratedFeatureCandidate(candidate, gap, model).kind).toBe('new_feature')
})

function newFeatureOutput() {
  const definition = superBomFeatureSchema.parse({ revision: 1, definitionRevision: 1, definitionRef: 'paint_color', key: 'paint_color',
    name: '汽车电机涂装颜色', categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'string',
    ownerKind: 'root', ownerRef: 'root' })
  return { candidate: { kind: 'new_feature' as const, feature: { ...definition,
    description: null, unit: null, valueDomain: null, applicability: null, selectionPolicy: null, valueConstraint: null },
    bindings: [{ featureKey: 'paint_color', sourceKind: 'document_attribute', sourceAttributeCode: '汽车电机涂装颜色',
      sourceCategoryCode: null, priority: 100, confirmationPolicy: 'manual', active: true, evidenceIds: [] }] } }
}

it.each(['汽车电机涂装颜色', 'paint_color'])('generates a named automotive feature and repairs a copied key without regenerating the candidate: %s', async (name) => {
  const { model, proposal } = fixture(), wire = newFeatureOutput()
  wire.candidate.feature.name = name
  const gap = { ...proposal, category: 'new_feature', label: '汽车电机涂装颜色', value: '蓝色', featureKey: undefined }
  const invoke = jest.fn(async () => wire)
  const repairName = jest.fn(async () => ({ name: '汽车电机涂装颜色' }))
  const service = new FeatureCandidateGenerationService({ resolve: async () => ({ copilotId: 'copilot-auto', model: 'automotive-test-model' }) } as unknown as FeatureEvaluationModelService,
    { resolve: () => ({ createScopedApi: () => ({ createModelClient: async () => ({ withStructuredOutput: (schema: z.ZodTypeAny, options: { name: string }) => {
      assertStructuredOutputSchema(schema)
      return { invoke: options.name === 'super_bom_feature_name' ? repairName : invoke }
    } }) }) }) } as unknown as PluginContext)
  const result = await service.generate({ tenantId: 'tenant-auto', organizationId: 'org-auto' },
    { proposal: gap, engineeringInputs: { product: { lineNo: '1', model: 'AUTO-MOTOR-001' }, intents: [] } } as unknown as FeatureChangeRequestEntity, model)
  expect(result.candidate).toMatchObject({ kind: 'new_feature', feature: { key: 'paint_color', name: '汽车电机涂装颜色', required: false }, bindings: [{ confirmationPolicy: 'manual' }] })
  expect(result.candidate).not.toHaveProperty('feature.unit')
  expect(result.candidate).not.toHaveProperty('feature.description')
  expect(result.candidate.bindings[0]).not.toHaveProperty('sourceCategoryCode')
  expect(wire.candidate.feature.unit).toBeNull()
  expect(wire.candidate.feature.name).toBe(name)
  expect(repairName).toHaveBeenCalledTimes(name === 'paint_color' ? 1 : 0)
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('preserves numeric zero, false and concrete nested constraints across the transport boundary', () => {
  const wire = newFeatureOutput()
  const candidate = parseFeatureCandidateOutput({ candidate: { ...wire.candidate, feature: { ...wire.candidate.feature,
    valueType: 'number', unit: 'A', valueDomain: { minimum: 0, maximum: null, minimumInclusive: true, maximumInclusive: false, precision: 0 },
    applicability: { all: [{ featureKey: 'protection', operator: 'exists', value: null }] },
    selectionPolicy: { visible: false, group: 'advanced', priority: 0, widget: null },
    valueConstraint: { minimum: 0, maximum: null, allowedValues: [0, 1] } } } })
  expect(candidate).toMatchObject({ feature: { unit: 'A', valueDomain: { minimum: 0, maximumInclusive: false, precision: 0 },
    applicability: { all: [{ featureKey: 'protection', operator: 'exists' }] }, selectionPolicy: { visible: false, priority: 0 }, valueConstraint: { minimum: 0, allowedValues: [0, 1] } } })
  expect(candidate).not.toHaveProperty('feature.valueDomain.maximum')
})

it('rejects undeclared transport fields and null scalar values instead of silently relaxing the model contract', () => {
  const wire = newFeatureOutput()
  expect(() => featureCandidateOutputSchema.parse({ candidate: { ...wire.candidate, feature: { ...wire.candidate.feature, defaultValue: '蓝色' } } })).toThrow()
  expect(() => parseFeatureCandidateOutput({ candidate: { ...wire.candidate, feature: { ...wire.candidate.feature, options: [{ value: null, label: '未知' }] } } })).toThrow()
  expect(() => parseFeatureCandidateOutput({ candidate: { ...wire.candidate, feature: { ...wire.candidate.feature,
    applicability: { all: [{ featureKey: 'protection', operator: 'eq', value: null }] } } } })).toThrow('applicability_operator_value_invalid')
})

it('prepares an exact human-reviewed revision without fabricating a model invocation', async () => {
  const { model, proposal } = fixture()
  const candidate = featureChangeCandidateSchema.parse({ kind: 'feature_assignment_update', featureKey: 'protection', definitionRevision: 1, change: { field: 'required', required: true } })
  const resolve = jest.fn()
  const service = new FeatureCandidateGenerationService({ resolve } as unknown as FeatureEvaluationModelService, {} as PluginContext)
  const request = { proposal: { ...proposal, category: candidate.kind, modelChange: candidate }, engineeringInputs: {} } as unknown as FeatureChangeRequestEntity
  expect(await service.generate({ tenantId: 'auto', organizationId: 'auto' }, request, model)).toEqual({ candidate, generation: null })
  expect(resolve).not.toHaveBeenCalled()
  expect(() => validateGeneratedFeatureCandidate({ ...candidate, change: { field: 'required', required: false } }, request.proposal, model)).toThrow('exact human-submitted')
})


it('does not accept a technical key as the generated display name', () => {
  const { model, proposal } = fixture(), wire = newFeatureOutput()
  wire.candidate.feature.name = wire.candidate.feature.key
  const gap = { ...proposal, category: 'new_feature', label: '汽车电机涂装颜色', value: '蓝色', featureKey: undefined }
  expect(() => validateGeneratedFeatureCandidate(parseFeatureCandidateOutput(wire), gap, model)).toThrow('display name')
})
