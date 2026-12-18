import { emptySuperBomModel, superBomModelSchema } from './super-bom-model'
import { buildGeneratedMapping, mappingGenerationInputSchema, mappingGenerationOutputSchema, validateMappingGenerationInput } from './feature-mapping-generation'

const model = superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'auto', name: '汽车电机' }],
  featureDefinitions: ['rotation', 'plate'].map(key => ({ key, name: key, revision: 1, categoryKey: 'auto', requirementCategoryCode: 'auto', valueType: 'string', purposes: ['configuration_input'] })),
  featureAssignments: ['rotation', 'plate'].map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })) })
const input = mappingGenerationInputSchema.parse({ versionId: '11111111-1111-4111-8111-111111111111', expectedRevision: 1, model,
  id: 'auto-pair', kind: 'value_mapping', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', prompt: '双与双向相互映射，其余待确认', sourceUnit: '', targetUnit: '', decimals: 2, reverseDecimals: 2 })
const output = mappingGenerationOutputSchema.parse({ candidate: { kind: 'value_mapping', name: '汽车电机方向标识', mappings: [{ from: '双', to: '双向' }] }, clarification: null })

it('builds a bidirectional draft bound to the selected pair, retaining the user prompt without changing the model', () => {
  const before = JSON.stringify(model)
  expect(buildGeneratedMapping(input, output)).toMatchObject({ sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', bidirectional: true, mappings: [{ from: '双', to: '双向' }], prompt: input.prompt })
  expect(JSON.stringify(model)).toBe(before)
})
it('rejects invented endpoints, code, unknown features and unresolved descriptions', () => {
  expect(mappingGenerationOutputSchema.safeParse({ ...output, candidate: { ...output.candidate, sourceAssignmentRef: 'other' } }).success).toBe(false)
  expect(mappingGenerationOutputSchema.safeParse({ ...output, code: 'eval()' }).success).toBe(false)
  expect(() => buildGeneratedMapping({ ...input, targetAssignmentRef: 'missing' }, output)).toThrow('两个不同')
  expect(() => buildGeneratedMapping(input, { candidate: null, clarification: '请明确对应值' })).toThrow('请明确对应值')
})
it('requires explicit units before generation and uses deterministic standard conversion coefficients', () => {
  const numeric = { ...input, kind: 'numeric_mapping' as const }
  expect(() => validateMappingGenerationInput(numeric)).toThrow('PS')
  expect(() => validateMappingGenerationInput({ ...numeric, sourceUnit: '马力', targetUnit: 'kW' })).toThrow('PS')
  const candidate = { kind: 'numeric_mapping' as const, name: '汽车电机功率换算', factor: 1, offset: 0 }
  expect(buildGeneratedMapping({ ...numeric, sourceUnit: 'PS', targetUnit: 'kW' }, { candidate, clarification: null })).toMatchObject({ factor: 0.7354988, offset: 0, bidirectional: true })
  expect(() => buildGeneratedMapping({ ...numeric, sourceUnit: 'mm', targetUnit: 'm' }, { candidate: { ...candidate, factor: 0 }, clarification: null })).toThrow()
})
