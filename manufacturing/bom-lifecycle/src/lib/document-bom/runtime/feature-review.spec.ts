import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { confirmAdoptedRequirements } from '../evolution/feature-gap.service'
import { DOCUMENT_ACTION_SCHEMAS } from './actions'
import { DOCUMENT_AGENT_TOOL_NAMES } from './capability-contracts'
import { documentStoredFeatureObservationSchema, type DocumentActor, type DocumentFeatureObservation } from './contracts'
import { DocumentBomStore, documentHash, documentPayload, type DocumentTransaction } from './document-bom.store'
import { assertSourceCoverage, prepareCoverage } from './source-coverage'
import { DocumentBomSourceReadEntity, DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { applyFeatureReview, currentFeatureReview, prepareFeatureReview } from './feature-review'
import { reviewFeatureSchema, featureReviewRecordSchema, type FeatureReviewInput } from './feature-review-contracts'
import { compileDocumentPlan, engineeringPlanSchema, type EngineeringMatch } from './engineering'

const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: '汽车电机' }], features: [
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'motor_sensor', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'motor_sensor', name: '汽车电机测温', valueType: 'enum', requirementCategoryCode: 'motor', options: [{ value: 'NONE' }, { value: 'PTC' }] },
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'power', name: '电机功率', valueType: 'number', unit: 'kW', requirementCategoryCode: 'motor', required: true },
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'color', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'color', name: '电机颜色', valueType: 'enum', requirementCategoryCode: 'motor', optionValidation: 'warn', options: [{ value: '银色' }] }
], nodes: [], rules: [], featureBindings: [] }))
const evidence = { sourceId: randomUUID(), sourceRevision: 'r1', chunkId: 'motor-clause', quote: '汽车驱动电机可选绕组测温 PTC' }
const observations: DocumentFeatureObservation[] = ['NONE', 'PTC'].map(value => ({ featureKey: 'motor_sensor', value, confidence: 0.5, evidence: [evidence] }))
const base: FeatureReviewInput = { caseId: randomUUID(), productLineId: randomUUID(), expectedRevision: 1, operationId: 'manual-test-001', featureKey: 'motor_sensor', reason: '已核对当前汽车产品适用条件', decision: { mode: 'select', value: 'PTC' } }
const actor: DocumentActor = { surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'], scope: { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() } }

it('supports choosing a conflicting value, entering new values and retaining only the chosen evidence', () => {
  expect(prepareFeatureReview(model, observations, base)).toEqual({ ...observations[1], confidence: 1 })
  expect(prepareFeatureReview(model, observations, { ...base, decision: { mode: 'custom', value: 'NONE', evidence: [] } })).toMatchObject({ value: 'NONE', confidence: 1, evidence: [] })
  expect(prepareFeatureReview(model, [], { ...base, featureKey: 'power', decision: { mode: 'custom', value: 150, evidence: [] } })).toMatchObject({ value: 150, unit: 'kW' })
  expect(prepareFeatureReview(model, [], { ...base, featureKey: 'color', decision: { mode: 'custom', value: '蓝色', evidence: [] } })).toMatchObject({ value: '蓝色' })
})
it('rejects invalid types, unknown contract keys, stale selections and strict enum values', () => {
  for (const input of [
    { ...base, featureKey: 'unknown' }, { ...base, featureKey: 'power' },
    { ...base, decision: { mode: 'select' as const, value: 'MISSING' } },
    { ...base, decision: { mode: 'custom' as const, value: 'UNKNOWN', evidence: [] } },
    { ...base, featureKey: 'power', decision: { mode: 'custom' as const, value: '150', evidence: [] } },
    { ...base, featureKey: 'power', decision: { mode: 'custom' as const, value: 150, unit: 'V', evidence: [] } }
  ]) expect(() => prepareFeatureReview(model, observations, input)).toThrow()
})
it('allows optional non-applicability without converting it to absent, and protects required fields', () => {
  expect(prepareFeatureReview(model, observations, { ...base, decision: { mode: 'not_applicable' } })).toBeNull()
  expect(() => prepareFeatureReview(model, observations, { ...base, featureKey: 'power', decision: { mode: 'not_applicable' } })).toThrow('必填')
})
it('requires an explicit rationale and prevents Agent tools from forging human attribution', async () => {
  expect(reviewFeatureSchema.safeParse({ ...base, reason: ' ' }).success).toBe(false)
  const humanReview = { artifactId: randomUUID(), reviewedById: actor.scope.userId!, reviewedAt: '2026-09-09', reason: base.reason }
  expect(documentStoredFeatureObservationSchema.safeParse({ ...observations[0], evidence: [], humanReview }).success).toBe(true)
  expect(documentStoredFeatureObservationSchema.safeParse({ ...observations[0], evidence: [] }).success).toBe(false)
  expect(DOCUMENT_ACTION_SCHEMAS.put_feature.safeParse({ ...base, observation: { ...observations[0], humanReview } }).success).toBe(false)
  expect(DOCUMENT_AGENT_TOOL_NAMES).not.toContain('bom_lifecycle_document_review_feature')
  const store = new DocumentBomStore(new DataSource({ type: 'postgres', driver: {} }))
  await expect(store.mutate({ ...actor, surface: 'agent' }, 'review_feature', base, async () => ({}))).rejects.toMatchObject({ code: 'human_decision_required' })
})

function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: base.productLineId!, caseId: base.caseId, revision: 1, phase: 'matched', observations: [...observations, { featureKey: 'power', value: 150, confidence: 1, unit: 'kW', evidence: [evidence] }], changeIntents: [], artifacts: { context: randomUUID(), match: randomUUID(), features: randomUUID() }, input: { lineNo: '10', name: '汽车驱动电机', model: 'AUTO-MOTOR-150', unit: 'SET', orderQuantity: 1, sourceReferences: [evidence] } })
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: product.artifacts.context, caseId: product.caseId, productLineId: product.id, kind: 'context', payload: documentPayload({ versionId: randomUUID(), familyId: randomUUID(), version: '1', contentHash: 'model', model }) })
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: randomUUID(), caseId: product.caseId, productLineId: product.id, contextArtifactId: context.id, input: { featureKey: 'motor_sensor', category: 'source_conflict', label: '汽车电机测温冲突', value: 'NONE', engineeringImpact: true, evidence: [evidence] }, status: 'open' })
  const artifacts = [context]
  const tx: DocumentTransaction = { actor, product, manager: ds.manager, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: product.caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }) }
  jest.spyOn(store, 'requireArtifact').mockResolvedValue(context)
  jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => { const row = Object.assign(new DocumentBomArtifactEntity(), { id: randomUUID(), caseId: product.caseId, productLineId: product.id, kind, revision: artifacts.length, payload: documentPayload(payload) }); artifacts.push(row); return row })
  const sources = ds.getRepository(LifecycleSourceDocumentEntity)
  jest.spyOn(sources, 'findOne').mockResolvedValue(Object.assign(new LifecycleSourceDocumentEntity(), { snapshotRevision: 'r1', status: 'recognized' }))
  const snapshots = ds.getRepository(DocumentBomSourceSnapshotEntity)
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { sourceId: evidence.sourceId, sourceRevision: 'r1', snapshot: { chunks: [{ id: evidence.chunkId, text: evidence.quote }] } })
  jest.spyOn(snapshots, 'findOne').mockResolvedValue(snapshot); jest.spyOn(snapshots, 'find').mockResolvedValue([snapshot])
  const artifactRepo = ds.getRepository(DocumentBomArtifactEntity)
  jest.spyOn(artifactRepo, 'find').mockResolvedValue(artifacts)
  jest.spyOn(artifactRepo, 'findOneBy').mockImplementation(async where => { const w = Array.isArray(where) ? where[0] : where; return artifacts.find(a => a.id === w.id && a.kind === w.kind) ?? null })
  const gaps = ds.getRepository(ProductRequirementGapEntity)
  jest.spyOn(gaps, 'find').mockResolvedValue([gap]); jest.spyOn(gaps, 'save').mockImplementation(async value => Object.assign(new ProductRequirementGapEntity(), value))
  return { store, tx, product, gap, artifacts }
}
it('records the before/after decision, closes its conflict, invalidates downstream without requiring unrelated source coverage', async () => {
  const f = fixture(), receipt = await applyFeatureReview(f.store, f.tx, base)
  expect(f.product.observations.filter(o => o.featureKey === 'motor_sensor')).toEqual([expect.objectContaining({ value: 'PTC', confidence: 1, humanReview: expect.objectContaining({ artifactId: receipt.artifactId, reviewedById: actor.scope.userId }) })])
  expect(f.gap).toMatchObject({ status: 'adopted', resolutionArtifactId: receipt.artifactId })
  expect(f.product.artifacts).toEqual({ context: f.artifacts[0].id })
  expect(f.product.phase).toBe('features_draft'); expect(f.product.extractionComplete).toBe(true)
  expect(f.product.blockers).toEqual([])
  expect(f.artifacts[1].payload['previous']).toHaveLength(2)
  await expect(confirmAdoptedRequirements(f.tx)).resolves.toBeUndefined()
})
it('removes optional observations by an auditable applicability decision accepted by feature confirmation', async () => {
  const f = fixture(); await applyFeatureReview(f.store, f.tx, { ...base, decision: { mode: 'not_applicable' } })
  expect(f.product.observations.some(o => o.featureKey === 'motor_sensor')).toBe(false)
  await expect(confirmAdoptedRequirements(f.tx)).resolves.toBeUndefined()
  const record = featureReviewRecordSchema.parse(f.artifacts[1].payload)
  expect(currentFeatureReview(record, f.artifacts[1].id, f.product)).toBe(true)
  f.product.artifacts.context = randomUUID()
  expect(currentFeatureReview(record, f.artifacts[1].id, f.product)).toBe(false)
  await expect(confirmAdoptedRequirements(f.tx)).resolves.toBeUndefined()
  // A current-model conflict still requires a current decision.
  f.gap.contextArtifactId = f.product.artifacts.context!
  jest.spyOn(f.tx.manager.getRepository(DocumentBomArtifactEntity), 'findOneByOrFail').mockResolvedValue(f.artifacts[0])
  await expect(confirmAdoptedRequirements(f.tx)).rejects.toMatchObject({ code: 'source_conflict_unresolved' })
})
it('marks decisions stale when value or source changes, and rejects evidence belonging to another product', async () => {
  const f = fixture(); await applyFeatureReview(f.store, f.tx, base)
  const record = featureReviewRecordSchema.parse(f.artifacts[1].payload)
  expect(currentFeatureReview(record, f.artifacts[1].id, f.product)).toBe(true)
  f.product.observations.find(o => o.featureKey === 'motor_sensor')!.value = 'NONE'
  expect(currentFeatureReview(record, f.artifacts[1].id, f.product)).toBe(false)
  await expect(applyFeatureReview(f.store, f.tx, { ...base, decision: { mode: 'custom', value: 'PTC', evidence: [{ ...evidence, sourceId: randomUUID() }] } })).rejects.toMatchObject({ code: 'product_source_mismatch' })
})
it('carries a human-entered feature into real change compilation without inventing document evidence', async () => {
  const f = fixture(); await applyFeatureReview(f.store, f.tx, { ...base, featureKey: 'color', decision: { mode: 'custom', value: '蓝色', evidence: [] } })
  const color = f.product.observations.find(o => o.featureKey === 'color')!
  expect(color.evidence).toEqual([])
  const match: EngineeringMatch = { selectedRootId: randomUUID(), rootContentHash: 'root', candidates: [], lines: [{ key: 'motor', parentKey: null, materialNo: 'AUTO-MOTOR-150', name: '汽车驱动电机', quantity: 1, unit: 'SET', attributes: { color: '银色' }, status: 'active', change: 'unchanged', materialStatus: 'formal' }], features: [{ featureKey: 'color', featureName: '颜色', normalizedValue: '银色' }], evaluatedAt: '2026-09-09', algorithm: 'feature-contract-v1' }
  const plan = compileDocumentPlan(model, [color], [], match)
  // Other required fields still block; manual input never bypasses their validation.
  expect(plan.blockers).toContain('required_feature_missing:power')
  const operation = plan.operations.find(o => o.featureKey === 'color')!
  expect(operation).toMatchObject({ evidence: [], humanReview: { artifactId: color.humanReview!.artifactId } })
  expect(engineeringPlanSchema.safeParse(documentPayload(plan)).success).toBe(true)
  expect(engineeringPlanSchema.safeParse({ ...plan, operations: [{ ...operation, humanReview: undefined }] }).success).toBe(false)
})

it('stores selected multi-enum values as arrays and refuses values outside current observations', () => {
  const multi = parseSuperBomModel({ ...model, featureDefinitions: [{ ...model.featureDefinitions[0], key: 'bearing_brand', valueType: 'multi_enum', options: [{ value: 'AUTO-A' }, { value: 'AUTO-B' }] }], featureAssignments: [{ ...model.featureAssignments[0], key: 'bearing_brand', definitionRef: 'bearing_brand' }] })
  const rows = ['AUTO-A', 'AUTO-B'].map(value => ({ ...observations[0], featureKey: 'bearing_brand', value }))
  const input = { ...base, featureKey: 'bearing_brand' }
  expect(prepareFeatureReview(multi, rows, { ...input, decision: { mode: 'select', value: 'AUTO-A' } })?.value).toEqual(['AUTO-A'])
  expect(prepareFeatureReview(multi, rows, { ...input, decision: { mode: 'select', value: ['AUTO-A', 'AUTO-B'] } })?.value).toEqual(['AUTO-A', 'AUTO-B'])
  expect(() => prepareFeatureReview(multi, rows, { ...input, decision: { mode: 'select', value: ['AUTO-X'] } })).toThrow()
})

import { conflictRequirementIssues } from './conflict-requirement-readiness'
import { projectStudioFeatureGroups } from './studio-feature-groups'
it('keeps old-model conflicts as history while allowing a valid current automotive bearing brand set', async () => {
  const f = fixture()
  f.gap.contextArtifactId = randomUUID()
  f.gap.input.featureKey = 'bearing_brand'
  f.gap.status = 'adopted'; f.gap.resolutionArtifactId = randomUUID()
  f.product.observations = [{ featureKey: 'bearing_brand', value: ['AUTO-A', 'AUTO-B'], confidence: 1, evidence: [evidence] }]
  const before = JSON.stringify(f.gap)
  await expect(confirmAdoptedRequirements(f.tx)).resolves.toBeUndefined()
  expect(JSON.stringify(f.gap)).toBe(before)
})
it('projects a stale current decision into the same blocking feature used at confirmation', async () => {
  const f = fixture()
  await applyFeatureReview(f.store, f.tx, base)
  f.product.observations.find(o => o.featureKey === 'motor_sensor')!.value = 'NONE'
  const issues = conflictRequirementIssues(f.product, [f.gap], f.artifacts)
  expect(issues).toEqual(['source_conflict_unresolved:motor_sensor'])
  expect(projectStudioFeatureGroups(model, f.product.observations, issues).flatMap(g => g.fields).find(f => f.key === 'motor_sensor')!.issues).toContain('source_conflict_unresolved')
  jest.spyOn(f.tx.manager.getRepository(DocumentBomArtifactEntity), 'findOneByOrFail').mockResolvedValue(f.artifacts[0])
  await expect(confirmAdoptedRequirements(f.tx)).rejects.toMatchObject({ code: 'source_conflict_unresolved', targets: ['motor_sensor'], message: expect.stringContaining('修改') })
})
it('does not accept an old published decision after the selected value or evidence changes', () => {
  const f = fixture(), selected = { ...observations[0] }
  f.product.observations = [selected]
  const resolution = Object.assign(new DocumentBomArtifactEntity(), { id: randomUUID(), caseId: f.product.caseId, productLineId: f.product.id, kind: 'conflict_resolution', payload: documentPayload({ featureKey: selected.featureKey, selected }) })
  f.gap.status = 'adopted'; f.gap.resolutionArtifactId = resolution.id
  expect(conflictRequirementIssues(f.product, [f.gap], [resolution])).toEqual([])
  f.product.observations = [{ ...selected, value: 'PTC' }]
  expect(conflictRequirementIssues(f.product, [f.gap], [resolution])).toEqual(['source_conflict_unresolved:motor_sensor'])
})

async function scannedProduct() {
  const f = fixture()
  Object.assign(f.product, { phase: 'features_draft', artifacts: { context: f.product.artifacts.context } })
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: evidence.sourceId, snapshotRevision: 'r1', status: 'recognized' })
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { sourceId: source.id, sourceRevision: 'r1', snapshot: { chunks: [{ id: evidence.chunkId, text: evidence.quote }] } })
  const m = f.tx.manager
  jest.spyOn(m.getRepository(LifecycleSourceDocumentEntity), 'findOneBy').mockResolvedValue(source)
  jest.spyOn(m.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([source])
  jest.spyOn(m.getRepository(DocumentBomSourceSnapshotEntity), 'findOneBy').mockResolvedValue(snapshot)
  jest.spyOn(m.getRepository(DocumentBomSourceReadEntity), 'findOneBy').mockResolvedValue(new DocumentBomSourceReadEntity())
  const tx = { ...f.tx, actor: { ...actor, surface: 'agent' as const, execution: { caseId: f.product.caseId, productLineId: f.product.id, nodeKey: 'product-features' as const, operationId: 'source-review' } } }
  const payload = await prepareCoverage(tx, { sourceId: source.id, sourceRevision: 'r1', chunkId: evidence.chunkId, disposition: 'requirements', explanation: '汽车电机测温要求已完成原文核对' })
  await f.store.artifact(tx, 'source_coverage', payload)
  expect(await assertSourceCoverage(f.tx)).toEqual([])
  return f
}
it('keeps an independently scanned clause covered through an attributable human correction', async () => {
  const f = await scannedProduct()
  const original = structuredClone(f.artifacts[1].payload)
  const receipt = await applyFeatureReview(f.store, f.tx, base)
  expect(f.product.extractionComplete).toBe(true)
  expect(await assertSourceCoverage(f.tx)).toEqual([])
  expect(f.artifacts[1].payload).toEqual(original)
  expect(f.artifacts[f.artifacts.length - 1]?.payload).toMatchObject({ featureReviewArtifactId: receipt.artifactId })
  f.product.observations[0].value = 999
  expect(await assertSourceCoverage(f.tx)).toHaveLength(1)
})
it.each(['stale', 'removed', 'new-source'])('does not certify %s coverage during a field correction', async mode => {
  const f = await scannedProduct()
  if (mode === 'stale') f.product.observations.find(o => o.featureKey === 'power')!.value = 200
  if (mode === 'new-source') f.product.input.sourceReferences.push({ ...evidence, sourceId: randomUUID() })
  await applyFeatureReview(f.store, f.tx, mode === 'removed' ? { ...base, decision: { mode: 'not_applicable' } } : base)
  expect((await assertSourceCoverage(f.tx)).length).toBeGreaterThan(0)
  expect(f.artifacts.filter(a => a.kind === 'source_coverage')).toHaveLength(1)
})
