jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { emptySuperBomModel, superBomModelSchema } from '../../domain/super-bom-model'
import { documentFeatureObservationSchema, documentStoredFeatureObservationSchema, type DocumentFeatureObservation } from './contracts'
import { derivationInputHash, reconcileFeatureDerivations } from './feature-derivation'
import { prepareFeatureReview } from './feature-review'
import { featureDiagnostics, engineeringFeaturesSchema } from './engineering'
import { DocumentProductService } from './document-product.service'
import { DocumentBomStore, documentPayload, type DocumentTransaction } from './document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { DocumentEvolutionService } from '../evolution/document-evolution.service'
import type { DocumentActor } from './contracts'

const model = superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'motor', name: '汽车电机' }],
  featureDefinitions: ['rotation', 'plate'].map(key => ({ key, name: key, revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', valueType: 'string', purposes: ['configuration_input'] })),
  featureAssignments: ['rotation', 'plate'].map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })),
  featureDerivations: [{ id: 'rotation-plate', name: '汽车电机方向牌', kind: 'rotation_plate', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true, mappings: [{ from: '双', to: '双向' }, { from: '顺时针', to: '顺时针' }], rationale: '汽车电机标识设计依据', evidenceIds: [] }] })
const source: DocumentFeatureObservation = { featureKey: 'rotation', value: '双', confidence: 0.9, evidence: [{ sourceId: randomUUID(), chunkId: 'automotive-motor-row', sourceRevision: '1', quote: '汽车电机旋转方向：双' }] }
const human = { artifactId: randomUUID(), reviewedById: randomUUID(), reviewedAt: '2026-09-29', reason: '按汽车总成设计要求确认' }
const run = (observations: DocumentFeatureObservation[]) => reconcileFeatureDerivations(model, observations, 'context-1')

it('uses the frozen glossary after extraction normalizes a source and preserves direct evidence', () => {
  const frozen = superBomModelSchema.parse({ ...model, terminology: [{ canonicalTerm: '双向', aliases: ['双'] }],
    featureDerivations: model.featureDerivations!.map(rule => ({ ...rule, kind: 'value_mapping', bidirectional: true })) })
  const normalized = { ...source, value: '双向' }
  const observations = reconcileFeatureDerivations(frozen, [normalized], 'term-context')
  expect(observations).toContain(normalized)
  expect(observations.find(o => o.featureKey === 'plate')).toMatchObject({ value: '双向', evidence: source.evidence,
    derivation: { sourceFeatureKey: 'rotation', sourceValue: '双向' } })
  expect(featureDiagnostics(frozen, observations)).toEqual([])
  const direct = { ...source, featureKey: 'plate', value: '双向' }
  expect(reconcileFeatureDerivations(frozen, [...observations, direct], 'term-context')).toEqual([normalized, direct])
  // The immutable context already freezes terminology. Preserve hashes used by existing human decisions.
  const override = { ...direct, value: '专用标识', humanReview: human }
  const priorHash = derivationInputHash({ ...frozen, terminology: [] }, [normalized, override], 'term-context', 'plate')!
  expect(reconcileFeatureDerivations(frozen, [normalized, override], 'term-context', [{ featureKey: 'plate', inputHash: priorHash, artifactId: human.artifactId, absent: false }])).toEqual([normalized, override])
})

it('creates an idempotent derived candidate with provenance and input evidence, available to the frozen features snapshot', () => {
  const observations = run([source]), derived = observations[1]
  expect(derived).toMatchObject({ featureKey: 'plate', value: '双向', confidence: 0.9, evidence: source.evidence, derivation: { sourceFeatureKey: 'rotation', sourceValue: '双', ruleId: 'rotation-plate', contextId: 'context-1' } })
  expect(run(observations)).toEqual(observations)
  expect(featureDiagnostics(model, observations)).toEqual([])
  expect(engineeringFeaturesSchema.parse({ observations, intents: [], reviewedById: human.reviewedById, reviewedAt: human.reviewedAt }).observations[1].derivation).toEqual(derived.derivation)
  expect(documentFeatureObservationSchema.safeParse(derived).success).toBe(false)
  expect(documentStoredFeatureObservationSchema.safeParse(derived).success).toBe(true)
})
it('keeps direct values and flags differences without overwriting them', () => {
  const direct = { ...source, featureKey: 'plate', value: '单向' }
  const observations = run([source, direct])
  expect(observations).toContain(direct)
  expect(featureDiagnostics(model, observations)).toContain('feature_conflict:plate')
  expect(run([source, { ...direct, value: '双向' }])).toHaveLength(2)
})
it('invalidates derived results when a source becomes missing, conflicting, unmapped, disabled or changes context', () => {
  const derived = run([source])[1]
  for (const inputs of [[], [{ ...source, value: '未知' }], [source, { ...source, value: '顺时针' }]]) expect(run([...inputs, derived]).some(o => o.derivation)).toBe(false)
  expect(reconcileFeatureDerivations({ ...model, featureDerivations: [] }, [source, derived], 'context-1')).toEqual([source])
  expect(reconcileFeatureDerivations(model, [source, derived], 'context-2')[1].derivation?.inputHash).not.toBe(derived.derivation?.inputHash)
})
it('honors a reviewed derived choice only while its inputs remain current', () => {
  const derived = run([source])[1]
  const chosen = prepareFeatureReview(model, [source, derived], { caseId: randomUUID(), productLineId: randomUUID(), operationId: 'review-choice', expectedRevision: 1, featureKey: 'plate', reason: human.reason, decision: { mode: 'select', value: derived.value } })!
  expect(chosen.derivation).toEqual(derived.derivation)
  const approved = { ...chosen, humanReview: human }
  const decisions = [{ featureKey: 'plate', inputHash: derivationInputHash(model, [source], 'context-1', 'plate')!, artifactId: human.artifactId, absent: false }]
  expect(reconcileFeatureDerivations(model, [source, approved], 'context-1', decisions)[1]).toEqual(approved)
  const updated = reconcileFeatureDerivations(model, [{ ...source, value: '顺时针' }, approved], 'context-1', decisions)
  expect(updated[1]).toMatchObject({ value: '顺时针' }); expect(updated[1].humanReview).toBeUndefined()
})
it('retains an explicit human override, but reopens the conflict after source changes', () => {
  const chosen = { ...source, featureKey: 'plate', value: '专用标识', humanReview: human }
  const decisions = [{ featureKey: 'plate', inputHash: derivationInputHash(model, [source], 'context-1', 'plate')!, artifactId: human.artifactId, absent: false }]
  expect(reconcileFeatureDerivations(model, [source, chosen], 'context-1', decisions)).toEqual([source, chosen])
  const updated = reconcileFeatureDerivations(model, [{ ...source, value: '顺时针' }, chosen], 'context-1', decisions)
  expect(updated).toContain(chosen); expect(featureDiagnostics(model, updated)).toContain('feature_conflict:plate')
  expect(reconcileFeatureDerivations(model, [source], 'context-1', [{ ...decisions[0], absent: true }])).toEqual([source])
})
it('supports human inputs without fabricated citations and keeps low confidence inputs pending', () => {
  const humanInput = { ...source, evidence: [], humanReview: human }
  expect(documentStoredFeatureObservationSchema.safeParse(run([humanInput])[1]).success).toBe(true)
  expect(run([{ ...source, confidence: 0.5 }])[1].confidence).toBe(0.5)
  expect(featureDiagnostics(model, run([{ ...source, confidence: 0.5 }]))).toContain('feature_confidence_low:plate')
})
it('replaces a missing target report when its value can be derived', () => {
  const missing: DocumentFeatureObservation = { featureKey: 'plate', value: null, confidence: 0, evidence: [], extraction: { status: 'not_found', operationId: 'run', reason: '原始资料没有单独列出方向牌' } }
  expect(run([source, missing]).filter(o => o.featureKey === 'plate')).toHaveLength(1)
  expect(featureDiagnostics(model, run([source, missing]))).toEqual([])
})

function serviceFixture(frozenModel = model) {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const actor: DocumentActor = { surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'], scope: { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() } }
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: randomUUID(), caseId: randomUUID(), revision: 1, phase: 'features_draft', observations: [], changeIntents: [], artifacts: { context: randomUUID() }, input: { name: '汽车电机', sourceReferences: source.evidence } })
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: product.artifacts.context, kind: 'context', createdAt: new Date(), payload: documentPayload({ versionId: randomUUID(), familyId: randomUUID(), version: '1', contentHash: 'model', model: frozenModel }) })
  const artifacts = [context]
  const tx: DocumentTransaction = { actor, product, manager: ds.manager, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: product.caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }) }
  jest.spyOn(store, 'requireArtifact').mockResolvedValue(context)
  jest.spyOn(store, 'mutate').mockImplementation(async (_actor, _action, _input, work) => await work(tx) as never)
  jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => { const artifact = Object.assign(new DocumentBomArtifactEntity(), { id: randomUUID(), kind, payload, revision: artifacts.length, createdAt: new Date() }); artifacts.push(artifact); return artifact })
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockImplementation(async options => {
    const where = Array.isArray(options?.where) ? options.where[0] : options?.where
    return artifacts.filter(a => a.kind === where?.kind).reverse()
  })
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(Object.assign(new LifecycleSourceDocumentEntity(), { snapshotRevision: '1', status: 'recognized' }))
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks: [{ id: source.evidence[0].chunkId, text: source.evidence[0].quote }] } }))
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([])
  const service = new DocumentProductService(store, {} as DocumentEvolutionService, undefined!)
  const input = { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'automotive-derivation' }
  return { service, actor, input, product, artifacts }
}
it('runs through the real save and manual review paths and refreshes derived choices after an input change', async () => {
  const f = serviceFixture()
  await f.service.putObservation(f.actor, { ...f.input, observation: source })
  expect(f.product.observations.find(o => o.featureKey === 'plate')).toMatchObject({ value: '双向', derivation: { ruleId: 'rotation-plate' } })
  await f.service.reviewFeature(f.actor, { ...f.input, featureKey: 'plate', reason: human.reason, decision: { mode: 'select', value: '双向' } })
  expect(f.product.observations.find(o => o.featureKey === 'plate')?.humanReview).toBeDefined()
  await f.service.putObservation(f.actor, { ...f.input, observation: { ...source, value: '顺时针' } })
  expect(f.product.observations.find(o => o.featureKey === 'plate')).toMatchObject({ value: '顺时针' })
  expect(f.product.observations.find(o => o.featureKey === 'plate')?.humanReview).toBeUndefined()
})
it('persists non-applicability for the same inputs and rebuilds it after the input changes', async () => {
  const f = serviceFixture()
  await f.service.putObservation(f.actor, { ...f.input, observation: source })
  await f.service.reviewFeature(f.actor, { ...f.input, featureKey: 'plate', reason: human.reason, decision: { mode: 'not_applicable' } })
  expect(f.product.observations.map(o => o.featureKey)).toEqual(['rotation'])
  await f.service.putObservation(f.actor, { ...f.input, observation: { ...source, value: '顺时针' } })
  expect(f.product.observations.find(o => o.featureKey === 'plate')?.value).toBe('顺时针')
})
it('routes a derived disagreement to feature review without inventing a source-conflict requirement', async () => {
  const f = serviceFixture()
  f.product.observations = [{ featureKey: 'plate', value: '专用标识', confidence: 1, evidence: [], humanReview: human }]
  await f.service.putObservation(f.actor, { ...f.input, observation: source })
  expect(f.product.blockers).toContain('feature_conflict:plate')
  expect(f.product.observations.filter(o => o.featureKey === 'plate')).toHaveLength(2)
})

const bidirectionalModel = superBomModelSchema.parse({ ...model, featureDerivations: model.featureDerivations!.map(rule => ({ ...rule, kind: 'value_mapping', bidirectional: true })) })
it('recomputes a previously pending alias through the feature save transaction', async () => {
  const frozen = { ...bidirectionalModel, terminology: [{ canonicalTerm: '双向', aliases: ['双'] }] }
  const f = serviceFixture(frozen), normalized = { ...source, value: '双向' }
  // Persisted candidates produced before glossary-aware mapping are replaced on the next feature write.
  f.product.observations = reconcileFeatureDerivations(bidirectionalModel, [normalized], f.product.artifacts.context!)
  expect(f.product.observations.find(o => o.featureKey === 'plate')?.derivation?.pendingReason).toBe('unmapped')
  await f.service.putObservation(f.actor, { ...f.input, observation: normalized })
  expect(f.product.observations.find(o => o.featureKey === 'plate')).toMatchObject({ value: '双向', evidence: source.evidence })
  expect(f.product.observations.find(o => o.featureKey === 'plate')?.derivation?.pendingReason).toBeUndefined()
  expect(f.product.blockers).not.toContain('feature_value_missing:plate')
})
it('derives from either side in the persisted runtime without feeding the output back', () => {
  const reverseSource = { ...source, featureKey: 'plate', value: '双向' }
  const first = reconcileFeatureDerivations(bidirectionalModel, [reverseSource], 'pair-context')
  expect(first).toHaveLength(2)
  expect(first[1]).toMatchObject({ featureKey: 'rotation', value: '双', derivation: { sourceFeatureKey: 'plate', sourceValue: '双向' } })
  expect(reconcileFeatureDerivations(bidirectionalModel, first, 'pair-context')).toEqual(first)
  expect(reconcileFeatureDerivations(bidirectionalModel, [first[1]], 'pair-context')).toEqual([])
  expect(reconcileFeatureDerivations(bidirectionalModel, [{ ...reverseSource, value: '未知' }, first[1]], 'pair-context')[1]).toMatchObject({ value: null, derivation: { pendingReason: 'unmapped' } })
})
it('retains two disagreeing raw values and routes both to review', () => {
  const direct = { ...source, featureKey: 'plate', value: '顺时针' }
  const output = reconcileFeatureDerivations(bidirectionalModel, [source, direct], 'pair-context')
  expect(output).toEqual(expect.arrayContaining([source, direct]))
  expect(featureDiagnostics(bidirectionalModel, output)).toEqual(expect.arrayContaining(['feature_conflict:rotation', 'feature_conflict:plate']))
  expect(reconcileFeatureDerivations(bidirectionalModel, [source, { ...direct, value: '双向' }], 'pair-context')).toHaveLength(2)
})
it('invalidates a reviewed reverse result when the independent plate value changes', () => {
  const input = { ...source, featureKey: 'plate', value: '双向' }
  const initial = reconcileFeatureDerivations(bidirectionalModel, [input], 'pair-context')
  const chosen = { ...initial[1], humanReview: human }
  const decisions = [{ featureKey: 'rotation', inputHash: derivationInputHash(bidirectionalModel, [input], 'pair-context', 'rotation')!, artifactId: human.artifactId, absent: false }]
  expect(reconcileFeatureDerivations(bidirectionalModel, [input, chosen], 'pair-context', decisions)).toEqual([input, chosen])
  const updated = reconcileFeatureDerivations(bidirectionalModel, [{ ...input, value: '顺时针' }, chosen], 'pair-context', decisions)
  expect(updated[1]).toMatchObject({ value: '顺时针' }); expect(updated[1].humanReview).toBeUndefined()
})

it('persists an unresolved mapping for review and respects non-applicability until its input changes', () => {
  const input = { ...source, featureKey: 'plate', value: '未知' }
  const pending = reconcileFeatureDerivations(bidirectionalModel, [input], 'pair-context')
  expect(documentStoredFeatureObservationSchema.safeParse(pending[1]).success).toBe(true)
  expect(featureDiagnostics(bidirectionalModel, pending)).toContain('feature_value_missing:rotation')
  const decision = { featureKey: 'rotation', inputHash: derivationInputHash(bidirectionalModel, [input], 'pair-context', 'rotation')!, artifactId: human.artifactId, absent: true }
  expect(reconcileFeatureDerivations(bidirectionalModel, [input], 'pair-context', [decision])).toEqual([input])
  const changed = reconcileFeatureDerivations(bidirectionalModel, [{ ...input, value: '未指定' }], 'pair-context', [decision])
  expect(changed[1]).toMatchObject({ value: null, derivation: { pendingReason: 'unmapped' } })
})

it('refreshes the other side through real save and manual edit paths for a bidirectional pair', async () => {
  const f = serviceFixture(bidirectionalModel)
  await f.service.putObservation(f.actor, { ...f.input, observation: { ...source, featureKey: 'plate', value: '双向' } })
  expect(f.product.observations.find(o => o.featureKey === 'rotation')).toMatchObject({ value: '双', derivation: { sourceFeatureKey: 'plate' } })
  await f.service.reviewFeature(f.actor, { ...f.input, featureKey: 'plate', reason: human.reason, decision: { mode: 'custom', value: '顺时针', evidence: source.evidence } })
  expect(f.product.observations.find(o => o.featureKey === 'rotation')).toMatchObject({ value: '顺时针' })
})
it('keeps unresolved mappings pending through the real review path until explicitly resolved', async () => {
  const f = serviceFixture(bidirectionalModel)
  await f.service.putObservation(f.actor, { ...f.input, observation: { ...source, featureKey: 'plate', value: '未知' } })
  expect(f.product.blockers).toContain('feature_value_missing:rotation')
  await f.service.reviewFeature(f.actor, { ...f.input, featureKey: 'rotation', reason: human.reason, decision: { mode: 'not_applicable' } })
  expect(f.product.observations.map(o => o.featureKey)).toEqual(['plate'])
  await f.service.putObservation(f.actor, { ...f.input, observation: { ...source, featureKey: 'plate', value: '另一个未知值' } })
  expect(f.product.observations.find(o => o.featureKey === 'rotation')).toMatchObject({ value: null, derivation: { pendingReason: 'unmapped' } })
})

it('keeps a documented direction outside a partial mapping when the plate is manually supplied', () => {
  const pair = { ...bidirectionalModel, featureDerivations: bidirectionalModel.featureDerivations!.map(rule =>
    rule.kind === 'value_mapping' ? { ...rule, mappings: [{ from: '双', to: '双向' }] } : rule) }
  const direction = { ...source, value: '顺时针', evidence: [{ ...source.evidence[0], quote: '从轴伸端看顺时针' }] }
  const plate = { ...source, featureKey: 'plate', value: '双向', humanReview: human }
  const observed = reconcileFeatureDerivations(pair, [direction, plate], 'partial')
  expect(observed).toEqual([direction, plate])
  expect(reconcileFeatureDerivations(pair, [plate], 'partial')).toContainEqual(expect.objectContaining({featureKey:'rotation',value:'双'}))
  expect(reconcileFeatureDerivations(pair, [direction], 'partial')).toContainEqual(expect.objectContaining({featureKey:'plate',value:null}))
})
