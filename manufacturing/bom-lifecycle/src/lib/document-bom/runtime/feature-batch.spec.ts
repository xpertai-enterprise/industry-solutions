import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { featureBatchSchema, featureResultSchema, prepareFeatureResult, unreportedRequiredFeatures, type FeatureResult } from './feature-batch'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { featureDiagnostics, featureValidation } from './engineering'
import { automotiveSelectionModel } from './component-selection.fixtures'
import { documentStoredFeatureObservationSchema, type DocumentActor } from './contracts'
import { DocumentProductService } from './document-product.service'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { sourceProductRows } from './product-source-rows'
import { DocumentBomStore, documentHash, documentPayload } from './document-bom.store'
import { DocumentBomCaseEntity, DocumentBomArtifactEntity, DocumentBomOperationEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { DocumentEvolutionService } from '../evolution/document-evolution.service'

const evidence = { sourceId: randomUUID(), sourceRevision: 'r1', chunkId: 'motor', quote: 'All products: Automotive motor rated power 150 kW', productScope: { kind: 'clause' as const, scopeChunkId: 'motor', scopeQuote: 'All products: Automotive motor rated power 150 kW', applicability: 'all_products' as const, rationale: 'Explicit shared automotive product requirement' } }
const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: 'Automotive motor' }], features: Array.from({ length: 300 }, (_, i) => ({revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: `auto_feature_${i}`, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: `auto_feature_${i}`, name: `Automotive parameter ${i}`, requirementCategoryCode: 'motor', valueType: 'number', required: i < 2, matchPolicy: { requiredForMatch: i === 2 } })), nodes: [], rules: [], featureBindings: [] }))
const found = (index: number): FeatureResult => ({ status: 'identified', observation: { featureKey: `auto_feature_${index}`, value: 150, confidence: 1, evidence: [evidence] } })
const absent: FeatureResult = { status: 'not_found', featureKey: 'auto_feature_0', reason: 'No applicable value in the reviewed automotive source documents.' }

it('checks component mandatory facts during selection without requiring one value for every position', () => {
  const model = automotiveSelectionModel()
  const observations = [{ featureKey: 'front-request', value: 10, unit: 'mm', confidence: 1, evidence: [evidence] }]
  expect(() => prepareFeatureResult(model, { status: 'identified', observation: { ...observations[0], featureKey: 'bore' } }, 'run')).toThrow('mapped input requirement')
  expect(featureDiagnostics(model, observations)).toEqual([])
  expect(unreportedRequiredFeatures(model, observations, 'run', new Set())).toEqual([])
  model.featureAssignments.find(f => f.key === 'front-request')!.required = true
  expect(featureDiagnostics(model, [])).toContain('required_feature_missing:front-request')
  expect(unreportedRequiredFeatures(model, [], 'run', new Set())).toEqual(['front-request'])
})

it('saves real evidence without a row association and records a nonblocking review warning', async () => {
  const f = fixture(), unscoped = found(1)
  if (unscoped.status === 'identified') unscoped.observation.evidence = [{ sourceId: evidence.sourceId, sourceRevision: evidence.sourceRevision, chunkId: evidence.chunkId, quote: evidence.quote }]
  const result = await f.service.putFeatures(f.actor, { ...f.input, results: [found(0), unscoped] })
  expect(result.featureBatch?.items).toMatchObject([{ status: 'saved' }, { status: 'saved' }])
  expect(f.product.observations.map(o => o.featureKey)).toEqual(['auto_feature_0', 'auto_feature_1'])
  expect(f.product.observations[1].evidence[0]).toMatchObject({ quote: evidence.quote, rowAssociation: { policy: 'warn', code: 'scope_unspecified' } })
  const validation = featureValidation(model, f.product.observations)
  expect(validation.warnings).toContain('feature_row_association_unverified:auto_feature_1')
  expect(validation.blockers).not.toContain('feature_row_association_unverified:auto_feature_1')
})

it('accepts ten independent raw members and validates each member without rejecting its siblings', () => {
  expect(featureBatchSchema.parse(Array.from({ length: 10 }, (_, i) => found(i)))).toHaveLength(10)
  expect(featureBatchSchema.safeParse(Array.from({ length: 11 }, (_, i) => found(i))).success).toBe(false)
  expect(featureBatchSchema.safeParse([found(0), absent]).success).toBe(true)
  expect(featureBatchSchema.safeParse([]).success).toBe(false)
  const result = found(0)
  if (result.status === 'identified') expect(featureResultSchema.safeParse({ ...result, observation: { ...result.observation, humanReview: {} } }).success).toBe(false)
})
it('records missing required values without fabricated evidence, and omits absent optional fields', () => {
  const missing = prepareFeatureResult(model, absent, 'run-1')
  expect(documentStoredFeatureObservationSchema.safeParse(missing).success).toBe(true)
  expect(missing).toMatchObject({ value: null, evidence: [], extraction: { status: 'not_found' } })
  expect(featureDiagnostics(model, [missing])).toContain('feature_value_missing:auto_feature_0')
  expect(featureDiagnostics(model, [missing])).not.toContain('feature_confidence_low:auto_feature_0')
  expect(() => prepareFeatureResult(model, { ...absent, featureKey: 'auto_feature_3' }, 'run-1')).toThrow('optional features')
  expect(unreportedRequiredFeatures(model, [missing], 'run-1', new Set(['auto_feature_1']))).toEqual(['auto_feature_2'])
  expect(unreportedRequiredFeatures(model, [missing], 'run-2', new Set())).toHaveLength(3)
})

function fixture(frozenModel = model, sourceText = evidence.quote) {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const caseId = randomUUID(), productLineId = randomUUID(), contextId = randomUUID()
  const actor: DocumentActor = { surface: 'agent', agentKey: 'Agent_BomEngineer', scope: { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }, features: ['bom_lifecycle.document_engineering'], execution: { caseId, productLineId, nodeKey: 'product-features', operationId: 'automotive-extraction-1' } }
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'findOne').mockResolvedValue(Object.assign(new LifecycleAgentExecutionEntity(), { ...actor.execution, agentKey: actor.agentKey, status: 'running' }))
  const product: LifecycleCaseProductEntity = Object.assign(new LifecycleCaseProductEntity(), { id: productLineId, caseId, revision: 1, phase: 'features_draft', artifacts: { context: contextId }, observations: [], changeIntents: [], blockers: [], input: { sourceReferences: [evidence] } })
  const caseEntity = Object.assign(new LifecycleCaseEntity(), { id: caseId, revision: 1 })
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { caseId, revision: 1, productsConfirmed: true })
  // Match persisted artifacts: JSON serialization omits undefined optional fields.
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: contextId, payload: documentPayload({ versionId: randomUUID(), familyId: randomUUID(), version: '1', contentHash: 'model', model: frozenModel }) })
  const operations: DocumentBomOperationEntity[] = [], reviews: DocumentBomArtifactEntity[] = []
  jest.spyOn(ds, 'transaction').mockImplementation(async (work) => typeof work === 'function' ? work(ds.manager) : undefined as never)
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity, documentCase })
  jest.spyOn(store, 'requireArtifact').mockResolvedValue(context)
  for (const [type, value] of [[LifecycleCaseProductEntity, product], [LifecycleCaseEntity, caseEntity], [DocumentBomCaseEntity, documentCase]] as const) {
    const repo = ds.getRepository(type)
    jest.spyOn(repo, 'save').mockImplementation(async () => value as never)
  }
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'findOne').mockImplementation(async options => {
    const where = Array.isArray(options.where) ? options.where[0] : options.where
    return where?.id === product.id ? product : null
  })
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([product])
  const ops = ds.getRepository(DocumentBomOperationEntity)
  jest.spyOn(ops, 'findOne').mockImplementation(async options => { const where = Array.isArray(options.where) ? options.where[0] : options.where; return operations.find(o => o.operationId === where?.operationId) ?? null })
  jest.spyOn(ops, 'create').mockImplementation(value => Object.assign(new DocumentBomOperationEntity(), value))
  jest.spyOn(ops, 'save').mockImplementation(async value => { const row = Object.assign(new DocumentBomOperationEntity(), value); operations.push(row); return row })
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockResolvedValue(reviews)
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: evidence.sourceId, snapshotRevision: 'r1', status: 'recognized' })
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(source)
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOneByOrFail').mockResolvedValue(source)
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { sourceRevision: 'r1', snapshot: { chunks: [{ id: 'motor', text: sourceText }] } })
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(snapshot)
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOneByOrFail').mockResolvedValue(snapshot)
  const reads = jest.spyOn(ds.getRepository(DocumentBomSourceReadEntity), 'find').mockResolvedValue([Object.assign(new DocumentBomSourceReadEntity(), { chunkId: 'motor' })])
  const service = new DocumentProductService(store, {} as DocumentEvolutionService)
  const input = { caseId, productLineId, expectedRevision: 1, operationId: 'automotive-batch-1', results: Array.from({ length: 10 }, (_, i) => found(i)) }
  return { service, actor, product, input, operations, reviews, reads, ds }
}
const electricalModel = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: '电机参数' }], features: [
  { key: 'rated_voltage', name: '额定电压', valueType: 'enum', unit: 'V', options: [{ value: '380' }, { value: '660' }], required: true, requirementCategoryCode: 'motor' },
  { key: 'rated_frequency', name: '额定频率', valueType: 'enum', unit: 'Hz', options: [{ value: '50' }], required: true, requirementCategoryCode: 'motor' }
] }))
function electricalRow(headers = '电压(V) | 频率(Hz)', values = '380 | 50') {
  const text = `| 序号 | 型号 | ${headers} |\n| --- | --- | --- | --- |\n| 1 | YE3-112M-4 | ${values} |`
  const f = fixture(electricalModel, text)
  const [row] = sourceProductRows({ id: evidence.sourceId, revision: 'r1', chunks: [{ id: 'motor', text }] })
  Object.assign(f.product.input, { lineNo: '1', rawExtraction: { schemaVersion: 1, rows: [row] } })
  const result = (key: string, value: string, unit?: string) => ({
    status: 'identified', observation: { featureKey: key, value, ...(unit !== undefined ? { unit } : {}), confidence: 1, evidence: [{
      sourceId: evidence.sourceId, sourceRevision: 'r1', chunkId: 'motor', quote: value, productScope: { kind: 'row' as const, rowId: row.rowId }
    }] }
  })
  return { ...f, result }
}

it('uses verified column units on the first write and merges the same enum values resubmitted with units', async () => {
  const f = electricalRow()
  const results = [f.result('rated_voltage', '380'), f.result('rated_frequency', '50')]
  const first = await f.service.putFeatures(f.actor, { ...f.input, results })
  expect(first.featureBatch?.items).toMatchObject([{ status: 'saved' }, { status: 'saved' }])
  expect(first.blockers).toEqual([])
  expect(f.product.observations.map(({ value, unit }) => [value, unit])).toEqual([['380', 'V'], ['50', 'Hz']])
  const again = await f.service.putFeatures(f.actor, { ...f.input, operationId: 'unit-retry', expectedRevision: first.revision,
    results: [f.result('rated_voltage', '380', 'V'), f.result('rated_frequency', '50', 'Hz')] })
  expect(again).toMatchObject({ revision: first.revision, blockers: [] })
  expect(f.product.observations).toHaveLength(2)
  expect(f.product.observations.map(o => o.evidence)).toEqual(results.map(r => r.observation.evidence))
})

it('still requires distinct conflict observations after verifying a missing unit', async () => {
  const f = electricalRow()
  const observations = [f.result('rated_voltage', '380').observation, f.result('rated_voltage', '380', 'V').observation]
  await expect(f.service.putConflict(f.actor, { ...f.input, observations })).rejects.toMatchObject({ code: 'distinct_conflict_observations_required' })
  expect(f.product.observations).toEqual([])
})

it('keeps different voltages in conflict even when both column units can be recovered', async () => {
  const f = electricalRow('电压(V) | 备用电压（V）', '380 | 660')
  const repo = f.ds.getRepository(ProductRequirementGapEntity)
  const gap = Object.assign(new ProductRequirementGapEntity(), { contextArtifactId: f.product.artifacts.context, input: { featureKey: 'rated_voltage', category: 'normalization' } })
  jest.spyOn(repo, 'find').mockResolvedValue([gap])
  jest.spyOn(repo, 'save').mockResolvedValue(gap)
  const observations = ['380', '660'].map(value => f.result('rated_voltage', value).observation)
  const saved = await f.service.putConflict(f.actor, { ...f.input, observations })
  expect(saved.blockers).toEqual(expect.arrayContaining(['feature_conflict:rated_voltage']))
  expect(f.product.observations.map(({ value, unit }) => [value, unit])).toEqual([['380', 'V'], ['660', 'V']])
  expect(gap.input.category).toBe('source_conflict')
})

it.each([
  ['no header unit', '电压', '50', undefined],
  ['malformed header unit', '电压(V）', '50', undefined],
  ['different header unit', '电压(kV)', '50', undefined],
  ['ambiguous cell', '电压(V)', '380', undefined],
  ['explicit mismatch', '电压(V)', '50', 'kV'],
  ['mixed units in the header', '电压(kV) / 电压(V)', '50', undefined]
] as const)('leaves %s for review instead of forcing the contract unit', async (_, header, other, unit) => {
  const f = electricalRow(`${header} | 频率(Hz)`, `380 | ${other}`)
  const saved = await f.service.putFeatures(f.actor, { ...f.input, results: [f.result('rated_voltage', '380', unit)] })
  expect(saved.blockers).toContain('feature_unit_mismatch:rated_voltage:V')
  expect(f.product.observations[0].unit).toBe(unit)
})

it('keeps unverified row associations out of automatic unit completion', async () => {
  const f = electricalRow()
  const item = f.result('rated_voltage', '380')
  item.observation.evidence[0].productScope.rowId = 'unlinked'
  const saved = await f.service.putFeatures(f.actor, { ...f.input, results: [item] })
  expect(saved.blockers).toContain('feature_unit_mismatch:rated_voltage:V')
  expect(f.product.observations[0].evidence[0].rowAssociation?.code).toBe('row_unlinked')
})

it('commits ten independent feature writes and replays their receipts without rewriting', async () => {
  const f = fixture(), first = await f.service.putFeatures(f.actor, f.input)
  expect(first).toMatchObject({ revision: 11, caseRevision: 11, featureBatch: { submitted: 10, identified: 10, notFound: 0 } })
  expect(f.product.observations).toHaveLength(10)
  expect(await f.service.putFeatures(f.actor, f.input)).toEqual(first)
  expect(f.operations).toHaveLength(10)
  expect(f.ds.getRepository(LifecycleSourceDocumentEntity).findOne).toHaveBeenCalledTimes(10)
  expect(f.ds.getRepository(DocumentBomSourceSnapshotEntity).findOne).toHaveBeenCalledTimes(10)
})
it('commits correct members despite an invalid member and retries only that failed field', async () => {
  const f = fixture(), bad = found(9)
  if (bad.status === 'identified') bad.observation.evidence = [{ ...evidence, chunkId: 'missing-chunk' }]
  const first = await f.service.putFeatures(f.actor, { ...f.input, results: [...f.input.results.slice(0, 9), bad] })
  expect(first).toMatchObject({ status: 'feature_batch_partial', revision: 10 })
  expect(first.featureBatch?.items?.[9]).toMatchObject({ status: 'failed', featureKey: 'auto_feature_9', code: 'source_evidence_mismatch' })
  expect(f.product.observations).toHaveLength(9); expect(f.operations).toHaveLength(9)
  const corrected = await f.service.putFeatures(f.actor, { ...f.input, operationId: 'automotive-retry-9', expectedRevision: 10, results: [found(9)] })
  expect(corrected.status).toBe('feature_batch_saved'); expect(f.product.observations).toHaveLength(10); expect(f.operations).toHaveLength(10)
  await expect(f.service.putFeatures(f.actor, { ...f.input, productLineId: randomUUID() })).rejects.toMatchObject({ code: 'document_execution_scope_mismatch' })
})
it('isolates malformed members and duplicate keys from unrelated valid fields', async () => {
  const f = fixture()
  const result = await f.service.putFeatures(f.actor, { ...f.input, results: [found(0), { status: 'identified', observation: { featureKey: 'auto_feature_1', value: 150, confidence: 4, evidence: [] } }, found(2), found(2), found(3)] })
  expect(result.featureBatch?.items?.map(i => i.status)).toEqual(['saved', 'failed', 'failed', 'failed', 'saved'])
  expect(result.featureBatch?.items?.[1]).toMatchObject({ featureKey: 'auto_feature_1', code: 'invalid_feature_result' })
  expect(f.product.observations.map(o => o.featureKey)).toEqual(['auto_feature_0', 'auto_feature_3'])
})

it('persists clause text records through the shared feature write without treating text mismatch as failure', async () => {
  const f = fixture(), split = found(0), unmatched = found(1)
  if (split.status !== 'identified' || unmatched.status !== 'identified') throw Error('fixture')
  split.observation.evidence = [{ ...evidence, quote: '150 / kW / rated power', productScope: { ...evidence.productScope, scopeQuote: 'All products / rated power / 150 kW' } }]
  unmatched.observation.evidence = [{ ...evidence, quote: 'Unlocated colour clause', productScope: { ...evidence.productScope, scopeQuote: 'Unlocated applicability' } }]
  const result = await f.service.putFeatures(f.actor, { ...f.input, results: [split, unmatched] })
  expect(result.featureBatch?.items?.map(i => i.status)).toEqual(['saved', 'saved'])
  expect(f.product.observations.map(o => o.evidence[0].clauseRecord)).toMatchObject([
    { policy: 'record_only', value: { status: 'keywords' }, scope: { status: 'keywords' } },
    { policy: 'record_only', value: { status: 'unmatched' }, scope: { status: 'unmatched' }, scopeAssessment: 'unverified' }
  ])
  expect(f.product.observations[1].evidence[0].quote).toBe('Unlocated colour clause')
})
it('records retrieval absence without requiring exhaustive chunk reads', async () => {
  const f = fixture()
  f.reads.mockResolvedValueOnce([])
  const receipt = await f.service.putFeatures(f.actor, { ...f.input, results: [absent] })
  expect(receipt).toMatchObject({ status: 'feature_batch_saved', featureBatch: { notFound: 1 } })
  expect(receipt.blockers).toContain('feature_value_missing:auto_feature_0')
})
it('preserves a current human decision during re-extraction and returns its key', async () => {
  const f = fixture(), value = prepareFeatureResult(model, found(0), 'old-run'), reviewId = randomUUID()
  value.value = 120
  value.humanReview = { artifactId: reviewId, reviewedById: f.actor.scope.userId, reviewedAt: '2026-09-09', reason: 'Verified automotive product rating' }
  f.product.observations = [value]
  const { extraction: _extraction, humanReview: _humanReview, ...selected } = value
  f.reviews.push(Object.assign(new DocumentBomArtifactEntity(), { id: reviewId, payload: { featureKey: value.featureKey, mode: 'custom', contextId: f.product.artifacts.context, sourceHash: documentHash(f.product.input.sourceReferences), previous: [], selected, reason: value.humanReview.reason, reviewedById: f.actor.scope.userId, reviewedAt: '2026-09-09' } }))
  const result = await f.service.putFeatures(f.actor, f.input)
  expect(result.featureBatch?.preservedManualKeys).toEqual(['auto_feature_0'])
  expect(f.product.observations.find(o => o.featureKey === value.featureKey)).toEqual(value)
})
it('updates 300 automotive fields through 30 tool batches with independently committed members', async () => {
  const f = fixture()
  for (let offset = 0; offset < 300; offset += 10) await f.service.putFeatures(f.actor, { ...f.input, expectedRevision: f.product.revision, operationId: `automotive-batch-${offset}`, results: Array.from({ length: 10 }, (_, i) => found(offset + i)) })
  expect(f.product.observations).toHaveLength(300); expect(f.product.revision).toBe(301); expect(f.operations).toHaveLength(300)
})

it('preserves identified values across incremental runs even when an Agent tries to overwrite them', async () => {
  const f = fixture()
  const original = prepareFeatureResult(model, found(0), 'previous-run')
  f.product.observations = [original]
  const changed = found(0)
  if (changed.status === 'identified') changed.observation.value = 999
  await f.service.putFeatures(f.actor, { ...f.input, results: [changed] })
  expect(f.product.observations).toEqual([original])
})
