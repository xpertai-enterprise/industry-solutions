import { getSuperBomFeatures, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import type { EntityManager } from 'typeorm'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity } from '../../infrastructure/entities'
import { documentHash } from '../runtime/document-bom.store'
import { evaluateFeatureResource, featureDatasetHash } from './feature-evaluation'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import { featureChangeCandidateSchema, featureGapSchema } from './contracts'
import { buildFeatureCandidate, superBomContentHash } from './feature-candidate'
import type { EvolutionChange } from '@xpert-ai/contracts'

const evidence = [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'SRC-R1', chunkId: 'CH-1', quote: 'TEST ONLY: motor power 150 kW; cooling: liquid; order quantity 12 SET' }]
function fixture(options: { unknown?: boolean; specified?: boolean; intent?: boolean } = {}) {
  const baseline = parseSuperBomModel(superBomFixture({ sourceEvidence: [], requirementCategories: [{ code: 'motor', name: 'Motor' }], features: [
    {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'rated_power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'rated_power', name: 'Rated power', valueType: 'number', unit: 'kW', requirementCategoryCode: 'motor', matchPolicy: { requiredForMatch: true, missingPolicy: 'block' } }
  ], featureBindings: [], nodes: [], rules: [] }))
  const candidate = featureChangeCandidateSchema.parse({ kind: 'new_feature', feature: {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'cooling', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'cooling', name: 'Cooling', valueType: 'string', requirementCategoryCode: 'motor' }, bindings: [{ featureKey: 'cooling', sourceKind: 'document_attribute', sourceAttributeCode: 'Cooling' }] })
  const model = buildFeatureCandidate(baseline, candidate, [{ id: 'EV-1', sourceType: 'human', sourceBlockIds: [], evidenceText: evidence[0].quote }])
  const productInput = { lineNo: '10', name: 'Automotive motor', model: 'AUTO-MOTOR-150', orderQuantity: 12, unit: 'SET', sourceReferences: evidence, ...(options.specified ? { specifiedBom: { itemNumber: 'MISSING-REFERENCE', version: '1' } } : {}) }
  const intents = options.intent ? [{ id: 'clause-1', type: 'remove_component' as const, targetNodeKey: 'missing', evidence }] : []
  const observations = [{ featureKey: 'rated_power', value: 150, unit: 'kW', confidence: 1, evidence }]
  const request = Object.assign(new FeatureChangeRequestEntity(), { id: 'request-1', familyId: 'auto-motor', baselineVersionId: 'base', baselineHash: superBomContentHash(baseline), draftVersionId: 'draft', draftHash: superBomContentHash(model), candidate, candidateHash: documentHash(candidate), observations, observationHash: documentHash(observations), sourceHash: documentHash(evidence), engineeringInputs: { product: productInput, intents } })
  const gap = Object.assign(new ProductRequirementGapEntity(), { input: featureGapSchema.parse({ label: 'Cooling', value: 'liquid', category: 'new_feature', engineeringImpact: true, explanation: 'Source clause', evidence }) })
  const roots = [150, 50].map((power, index) => Object.assign(new PbomRootEntity(), { id: `00000000-0000-4000-8000-00000000000${index}`, itemNumber: `AUTO-MOTOR-${power}`, version: '1', contentHash: `PBOM-${power}`, superBomVersionId: 'base', superBomFamilyId: 'auto-motor' }))
  const manager = { getRepository: (entity: unknown) => ({ find: async (query: { where: { rootId: string } }) => {
    if (entity === PbomRootEntity) return roots
    const index = roots.findIndex((root) => root.id === query.where.rootId)
    if (entity === PbomFeatureValueEntity) return [{ featureKey: 'rated_power', normalizedValue: index === 0 ? 150 : 50, unit: 'kW' }]
    if (entity === PbomNodeEntity) return [{ nodeKey: 'root', parentNodeKey: null, itemNumber: roots[index].itemNumber, name: 'Automotive motor', quantity: 1, unit: 'SET', attributes: options.unknown ? {} : { cooling: 'air' } }]
    throw new Error('Unexpected repository')
  } }) } as unknown as EntityManager
  const change = { evidenceHash: 'evidence-hash', createdAt: '2026-09-08T00:00:00.000Z' } as EvolutionChange
  return { input: { extractionEvaluation: { hash: 'separate-extractor-run', checks: [{ checkId: 'raw_source_reextraction', title: 'Raw source re-extraction', kind: 'evidence' as const, origin: 'business_evidence' as const, blocking: true, passed: true, details: 'Independent extractor boundary tested separately', evidenceRefs: [] }] }, manager, scope: {}, request, gap, baseline, model, observations, productInput, intents, change }, roots }
}
it('uses the best eligible reference and does not fail because other models are ineligible', async () => {
  const { input } = fixture()
  const result = await evaluateFeatureResource(input)
  expect(result.passed).toBe(true)
  expect(result.readiness[0]).toMatchObject({ key: 'bom.engineering', status: 'passed', reasons: [] })
  expect(result.checks.find((check) => check.checkId === 'engineering_preview')?.details).toContain('AUTO-MOTOR-150: 1 changes; 1 nodes')
  expect(result.checks.filter((check) => check.checkId.startsWith('bom_quantity_preserved_'))).toHaveLength(1)
})
it('keeps reference unknowns as an engineering block even if the schema is valid', async () => {
  const result = await evaluateFeatureResource(fixture({ unknown: true }).input)
  expect(result.passed).toBe(true)
  expect(result.readiness[0].status).toBe('blocked')
  expect(result.readiness[0].reasons.join()).toContain('reference_values_unknown:cooling')
})
it('never substitutes a specified BOM and evaluates actual explicit notice clauses', async () => {
  expect((await evaluateFeatureResource(fixture({ specified: true }).input)).readiness[0].reasons).toContain('specified_bom_not_found')
  expect((await evaluateFeatureResource(fixture({ intent: true }).input)).readiness[0].status).toBe('blocked')
})
it('freezes explicit product identity, order quantity and notice clauses into the dataset hash', () => {
  const { input, roots } = fixture(); const before = featureDatasetHash(input.request, roots)
  input.request.engineeringInputs!.product.orderQuantity = 999
  expect(featureDatasetHash(input.request, roots)).not.toBe(before)
})

it('evaluates an enum extension against both its baseline rejection and independent reference values', async () => {
  const { input } = fixture()
  upsertSuperBomFeature(input.baseline, getSuperBomFeatures(parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: 'Motor' }], features: [{revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'cooling', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'cooling', name: 'Cooling', valueType: 'enum', requirementCategoryCode: 'motor', options: [{ value: 'air' }] }], sourceEvidence: [], featureBindings: [], nodes: [], rules: [] })))[0])
  input.request.candidate = featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'cooling', options: [{ value: 'liquid', label: 'Liquid' }], bindings: [] })
  input.request.candidateHash = documentHash(input.request.candidate)
  input.request.baselineHash = superBomContentHash(input.baseline)
  input.model = buildFeatureCandidate(input.baseline, input.request.candidate, [{ id: 'EV-1', sourceType: 'human', sourceBlockIds: [], evidenceText: evidence[0].quote }])
  input.request.draftHash = superBomContentHash(input.model)
  input.gap.input.category = 'enum_extension'
  const result = await evaluateFeatureResource(input)
  expect(result.passed).toBe(true)
  expect(result.readiness[0].status).toBe('passed')
  expect(result.checks.find((check) => check.checkId === 'outside_model_scope')?.passed).toBe(true)
})

function missingEnumFixture() {
  const { input } = fixture({ unknown: true })
  upsertSuperBomFeature(input.baseline, getSuperBomFeatures(parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: 'Motor' }], features: [{revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'cooling', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'cooling', name: 'Cooling', valueType: 'enum', required: true, requirementCategoryCode: 'motor', options: [{ value: 'air' }], matchPolicy: { unlistedOptionPolicy: 'warn' } }], sourceEvidence: [], featureBindings: [], nodes: [], rules: [] })))[0])
  input.request.candidate = featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'cooling', options: [{ value: 'liquid', label: 'Liquid' }], bindings: [] })
  input.model = buildFeatureCandidate(input.baseline, input.request.candidate, [])
  input.gap.input.value = null
  input.gap.input.category = 'enum_extension'
  return input
}
it('tests sourced enum values independently of a missing product value and leaves engineering blocked', async () => {
  const input = missingEnumFixture()
  const before = documentHash(input.observations)
  const result = await evaluateFeatureResource(input)
  expect(result.passed).toBe(true)
  expect(result.checks.find((item) => item.checkId === 'source_requirement_positive')?.passed).toBe(true)
  expect(result.checks.some((item) => item.checkId === 'optional_new_feature')).toBe(false)
  expect(result.readiness[0].status).toBe('blocked')
  expect(result.readiness[0].reasons).toContain('feature_value_missing:cooling')
  expect(documentHash(input.observations)).toBe(before)
})
it('rejects additional candidate options that have no supporting source evidence', async () => {
  const input = missingEnumFixture()
  if (input.request.candidate.kind !== 'enum_extension') throw new Error('expected enum')
  input.request.candidate.options.push({ value: 'unsupported', label: 'Unsupported' })
  input.model = buildFeatureCandidate(input.baseline, input.request.candidate, [])
  const result = await evaluateFeatureResource(input)
  expect(result.passed).toBe(false)
  expect(result.checks.find((item) => item.checkId === 'source_requirement_positive')?.details).toContain('enum_source_evidence_missing:unsupported')
})
it('tests each multi-enum addition using the required array type', async () => {
  const input = missingEnumFixture()
  input.baseline.featureDefinitions.find((item) => item.key === 'cooling')!.valueType = 'multi_enum'
  input.model = buildFeatureCandidate(input.baseline, input.request.candidate, [])
  expect((await evaluateFeatureResource(input)).passed).toBe(true)
})


it('keeps unrelated extraction diagnostics visible without failing the model publication verdict', async () => {
  const { input } = fixture()
  const diagnostic = { ...input.extractionEvaluation.checks[0], checkId: 'raw_feedback_unchanged', blocking: false, passed: false, details: 'Unchanged field: separate extractor investigation' }
  const result = await evaluateFeatureResource({ ...input, extractionEvaluation: { ...input.extractionEvaluation, checks: [...input.extractionEvaluation.checks, diagnostic] } })
  expect(result.passed).toBe(true)
  expect(result.checks.find(check => check.checkId === diagnostic.checkId)).toMatchObject({ passed: false, blocking: false })
  const failedSource = await evaluateFeatureResource({ ...input, extractionEvaluation: { ...input.extractionEvaluation, checks: [{ ...input.extractionEvaluation.checks[0], passed: false }] } })
  expect(failedSource.passed).toBe(false)
})
