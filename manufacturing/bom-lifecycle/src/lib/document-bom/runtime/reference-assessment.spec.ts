jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { emptySuperBomModel, superBomModelSchema } from '../../domain/super-bom-model'
import { compareObjectFeatures } from '../../domain/pbom-object-comparison'
import { compareReferenceStructure } from '../../domain/pbom-reference-structure'
import { LifecycleCaseEntity, PbomRootEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { DocumentBomCaseEntity, DocumentBomArtifactEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { DocumentBomStore, documentPayload, type DocumentTransaction } from './document-bom.store'
import { DocumentEngineeringService } from './document-engineering.service'
import { compileDocumentPlan, type EngineeringLine, type EngineeringMatch } from './engineering'
import type { PlanReviewRecord } from './plan-review-contracts'
import { assessDocumentReference } from './reference-assessment'
import { projectMatchCandidate } from './match-view'
import { canAssessCandidate } from '../../remote-components/document-bom-studio/matching-workspace-state'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const model = superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'auto', name: '汽车电驱' }],
  featureDefinitions: [{ key: 'drive', revision: 1, name: '汽车驱动配置', categoryKey: 'auto', valueType: 'string', requirementCategoryCode: 'auto', purposes: ['configuration_input'] }],
  featureAssignments: [{ key: 'drive', definitionRef: 'drive', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: true, matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 10 } }]
})
const observations = [{ featureKey: 'drive', value: 'AWD', confidence: 1, evidence: [], humanReview: { artifactId: id(7), reviewedById: id(8), reviewedAt: '2026-09-13T00:00:00Z', reason: 'Confirmed automotive order requirement' } }]
const lines: EngineeringLine[] = [{ key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR-001', name: '汽车电驱总成', quantity: 1, unit: 'SET', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }]
const referenceFeatures = [{ featureKey: 'drive', featureName: '汽车驱动配置', normalizedValue: 'FWD' }]
const comparisons = compareObjectFeatures(model, observations, referenceFeatures, lines.map(n => ({ nodeKey: n.key, name: n.name, attributes: n.attributes })), [], model)
const candidate: EngineeringMatch['candidates'][number] = { id: id(20), code: 'AUTO-MOTOR-001', version: 'R1', score: 0, eligible: false, reason: 'required_feature_mismatch', differences: [], objectComparisons: comparisons, snapshot: { rootContentHash: 'reference-hash', lines, features: referenceFeatures } }
const search: EngineeringMatch = { selectedRootId: null, rootContentHash: null, candidates: [candidate], lines: [], features: [], evaluatedAt: '2026-09-13T00:00:00Z', algorithm: 'family-object-features-v5' }

function setup() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: id(1), caseId: id(2), phase: 'features_confirmed', input: {}, changeIntents: [], artifacts: { context: id(3), features: id(4), matchSearch: id(6) }, blockers: [] })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(2) }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }), actor: { scope: { userId: id(8) }, surface: 'view', agentKey: 'Agent_BomEngineer', features: [] } }
  const artifacts = new Map<string, DocumentBomArtifactEntity>([
    ['context', Object.assign(new DocumentBomArtifactEntity(), { payload: documentPayload({ versionId: id(5), familyId: id(9), version: 'R1', contentHash: 'model-hash', model }) })],
    ['features', Object.assign(new DocumentBomArtifactEntity(), { payload: documentPayload({ observations, intents: [], reviewedById: id(8), reviewedAt: '2026-09-13T00:00:00Z' }) })],
    ['match_search', Object.assign(new DocumentBomArtifactEntity(), { payload: structuredClone(search), inputArtifacts: { context: id(3), features: id(4) } })]
  ])
  const root = Object.assign(new PbomRootEntity(), { id: candidate.id, status: 'active', contentHash: 'reference-hash' })
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'findOne').mockResolvedValue(Object.assign(new SuperBomVersionEntity(), { contentHash: 'model-hash' }))
  jest.spyOn(ds.getRepository(PbomRootEntity), 'findOne').mockResolvedValue(root)
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([])
  jest.spyOn(store, 'requireArtifact').mockImplementation(async (_tx, kind) => { const a = artifacts.get(kind); if (!a) throw new Error(`Missing fixture: ${kind}`); return a })
  const save = jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => {
    const a = Object.assign(new DocumentBomArtifactEntity(), { id: id(100 + artifacts.size), kind, payload, inputArtifacts: { ...product.artifacts } }); artifacts.set(kind, a); return a
  })
  jest.spyOn(store, 'mutate').mockImplementation(async (_actor, _action, input, work) => { const result = await work(tx); return { caseId: input.caseId, revision: 1, caseRevision: 1, status: result.status ?? '', blockers: product.blockers } })
  return { service: new DocumentEngineeringService(store), tx, product, artifacts, root, save, input: { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'auto-reference-test', searchId: id(6), rootId: candidate.id } }
}

it('rechecks mandatory constraints on frozen searches even without a saved admission result', () => {
  expect(assessDocumentReference(candidate)).toEqual({ state: 'unavailable', reason: 'required_constraint_conflict' })
  const view = projectMatchCandidate(candidate, null)
  expect(view.eligible).toBe(false)
  expect(canAssessCandidate(view)).toBe(false)
  expect(view.admission).toBe('blocked')
  expect(view.objectComparisons?.[0]).toMatchObject({ required: true, status: 'value_mismatch' })
  expect(assessDocumentReference({ ...candidate, admission: 'passed' }).state).toBe('unavailable')
  expect(assessDocumentReference({ ...candidate, objectComparisons: comparisons.map(row => ({ ...row, status: 'reference_missing', referenceValue: null })) }).state).toBe('changes')
})

it('requires evaluated structure before describing matching features as a complete match', () => {
  const matched = { ...candidate, objectComparisons: comparisons.map(row => ({ ...row, status: 'matched' as const, referenceValue: row.caseValue })) }
  expect(assessDocumentReference(matched).state).toBe('changes')
  const unavailable = compareReferenceStructure([], [], 'AUTO')
  expect(assessDocumentReference({ ...matched, structureComparison: unavailable }).state).toBe('changes')
  expect(assessDocumentReference({ ...matched, structureComparison: { ...unavailable, status: 'evaluated', targets: 1, aligned: 1, score: 100, fullMatch: true } }).state).toBe('matched')
  expect(assessDocumentReference({ ...candidate, objectComparisons: comparisons.map(row => ({ ...row, required: false, priority: 'core' })) }).state).toBe('changes')
})

it.each(['missing', 'invalid', 'uncompared'] as const)('blocks %s references even when legacy eligible is true', kind => {
  const c = { ...candidate, eligible: true, ...(kind === 'missing' ? { snapshot: undefined } : kind === 'invalid' ? { snapshot: { ...candidate.snapshot!, lines: [{ ...lines[0], parentKey: 'absent' }] } } : { objectComparisons: undefined }) }
  expect(assessDocumentReference(c).state).toBe('unavailable')
  expect(canAssessCandidate(projectMatchCandidate(c, null))).toBe(false)
})

it('rejects a historical hard conflict without writing a draft or altering the standard PBOM', async () => {
  const f = setup(), original = JSON.stringify({ root: f.root, candidate })
  await expect(f.service.adoptReference(f.tx.actor, f.input)).rejects.toMatchObject({ code: 'pbom_candidate_unavailable' })
  expect(f.product.phase).toBe('features_confirmed')
  expect(f.save).not.toHaveBeenCalled()
  expect(JSON.stringify({ root: f.root, candidate })).toBe(original)
  expect(f.artifacts.has('bom')).toBe(false)
})

it('requires an explicit key-feature decision before a generated change can proceed, with approval still pending', () => {
  const match: EngineeringMatch = { ...search, selectedRootId: candidate.id, rootContentHash: 'reference-hash', lines, features: referenceFeatures }
  const review: PlanReviewRecord = { id: id(30), matchId: id(31), featuresId: id(4), contextId: id(3), featureKey: 'drive', reference: { mode: 'original' }, change: { mode: 'root_attribute' }, reason: 'Reviewed the automotive configuration change against the reference design', reviewedAt: '2026-09-13T00:00:00Z', reviewedById: id(8) }
  const plan = compileDocumentPlan(model, observations, [], match, [review])
  expect(plan.blockers).toEqual([])
  expect(plan.operations).toHaveLength(1)
  expect(plan.operations[0]).toMatchObject({ oldValue: 'FWD', newValue: 'AWD', status: 'pending', humanReview: { artifactId: review.id } })
  expect(match.features[0].normalizedValue).toBe('FWD')
})

it.each(['search', 'features', 'reference'] as const)('still rejects stale %s before creating a draft', async stale => {
  const f = setup()
  f.artifacts.get('match_search')!.payload = documentPayload({ ...search, candidates: [{ ...candidate, objectComparisons: comparisons.map(row => ({ ...row, status: 'matched', referenceValue: row.caseValue })) }] })
  if (stale === 'search') f.product.artifacts.matchSearch = id(99)
  if (stale === 'features') f.artifacts.get('match_search')!.inputArtifacts.features = id(99)
  if (stale === 'reference') f.root.contentHash = 'new-reference-hash'
  await expect(f.service.adoptReference(f.tx.actor, f.input)).rejects.toMatchObject({ code: stale === 'reference' ? 'pbom_revision_stale' : 'pbom_search_stale' })
  expect(f.save).not.toHaveBeenCalled()
})

it('does not let the adoption API bypass structural validation', async () => {
  const f = setup()
  f.artifacts.get('match_search')!.payload = documentPayload({ ...search, candidates: [{ ...candidate, eligible: true, snapshot: { ...candidate.snapshot!, lines: [] } }] })
  await expect(f.service.adoptReference(f.tx.actor, f.input)).rejects.toMatchObject({ code: 'pbom_candidate_unavailable' })
  expect(f.save).not.toHaveBeenCalled()
})

it('allows a missing reference to enter a draft but requires review before approval', async () => {
  const f = setup()
  const missing = { ...candidate, admission: 'unresolved' as const, objectComparisons: comparisons.map(row => ({ ...row, status: 'reference_missing' as const, referenceValue: null })), snapshot: { ...candidate.snapshot!, features: [] } }
  f.artifacts.get('match_search')!.payload = documentPayload({ ...search, candidates: [missing] })
  const view = projectMatchCandidate(missing, null)
  expect(view.admission).toBe('passed')
  expect(view.eligible).toBe(true)
  expect(canAssessCandidate(view)).toBe(true)
  const result = await f.service.adoptReference(f.tx.actor, f.input)
  expect(result.blockers).toContain('reference_key_feature_review_required:drive')
  expect(f.artifacts.has('plan')).toBe(true)
  expect(f.artifacts.has('bom')).toBe(false)
})
