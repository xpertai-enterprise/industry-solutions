jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { DataSource, InsertQueryBuilder, SelectQueryBuilder } from 'typeorm'
import { prepareCoverage, assertSourceCoverage, readSourceCoverage, preserveRequirementCoverage, sourceCoverageInputSchema, type SourceCoverageInput } from './source-coverage'
import { DocumentBomArtifactEntity, DocumentBomSourceSnapshotEntity, DocumentBomSourceReadEntity, LifecycleCaseProductEntity, DocumentBomCaseEntity } from './document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { DocumentBomStore, documentHash, type DocumentTransaction } from './document-bom.store'
import { requirementDiscoveryPage } from './requirement-discovery'
import { sourceScanPage } from './source-scan-page'
import { DocumentProductService } from './document-product.service'
import { DocumentEvolutionService } from '../evolution/document-evolution.service'
import { engineeringFeaturesSchema } from './engineering'
import { emptySuperBomModel, parseSuperBomModel } from '../../domain/super-bom-model'
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const sourceId = '10000000-0000-4000-8000-000000000001'
  const e = { sourceId, sourceRevision: 'r1', chunkId: 'requirements', quote: '汽车电机要求 IP67' }
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { sourceId, sourceRevision: 'r1', snapshot: { chunks: [{ id: 'requirements', text: e.quote }, { id: 'reference', text: '文档版本索引' }] } })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: '20000000-0000-4000-8000-000000000001', caseId: '30000000-0000-4000-8000-000000000001', input: { name: '汽车电机', sourceReferences: [e] }, artifacts: { context: 'context' }, observations: [{ featureKey: 'protection', value: 'IP67', confidence: 1, evidence: [e] }], changeIntents: [] })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: product.caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }), actor: { scope: { tenantId: 't', organizationId: 'o', userId: 'u' }, agentKey: 'Agent_BomEngineer', surface: 'agent', features: ['bom_lifecycle.document_engineering'], execution: { caseId: product.caseId, productLineId: product.id, nodeKey: 'product-features', operationId: 'scan-execution-1' } } }
  product.phase = 'features_draft'
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: sourceId, caseId: product.caseId, snapshotRevision: 'r1', status: 'recognized' })
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([source])
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOneBy').mockResolvedValue(source)
  const read = jest.spyOn(ds.getRepository(DocumentBomSourceReadEntity), 'findOneBy').mockResolvedValue(new DocumentBomSourceReadEntity())
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'find').mockResolvedValue([snapshot])
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOneBy').mockResolvedValue(snapshot)
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([])
  const artifacts: DocumentBomArtifactEntity[] = []
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockImplementation(async () => artifacts)
  const review: SourceCoverageInput = { sourceId, sourceRevision: 'r1', chunkId: 'requirements', disposition: 'requirements', explanation: '逐条核对汽车电机防护要求及证据' }
  return { ds, tx, artifacts, review, snapshot, source, read, record: (payload: DocumentBomArtifactEntity['payload']) => artifacts.push(Object.assign(new DocumentBomArtifactEntity(), { productLineId: product.id, kind: 'source_coverage', revision: artifacts.length + 1, payload })) }
}
it('blocks read-only coverage and unaccounted chunks, and accepts explicit reference-only justification', async () => {
  const f = fixture()
  expect(await assertSourceCoverage(f.tx)).toHaveLength(2)
  f.record(await prepareCoverage(f.tx, f.review))
  expect(await assertSourceCoverage(f.tx)).toEqual(['source_requirement_coverage_missing:' + f.review.sourceId + ':reference'])
  f.record(await prepareCoverage(f.tx, { ...f.review, chunkId: 'reference', disposition: 'reference_only', explanation: '本分块仅为文档版本索引，不含产品工程要求' }))
  expect(await assertSourceCoverage(f.tx)).toEqual([])
  f.tx.product!.observations[0].value = 'IP54'
  expect(await assertSourceCoverage(f.tx)).toEqual(['source_requirement_coverage_missing:' + f.review.sourceId + ':requirements'])
})
it('builds complete cross-chunk references on the server and prevents false reference-only claims', async () => {
  const f = fixture()
  const evidence = f.tx.product!.observations[0].evidence[0]
  f.tx.product!.observations.push({ featureKey: 'motor_sensor', value: 'PT100', confidence: 1, evidence: [evidence, { ...evidence, chunkId: 'reference' }] })
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: '10000000-0000-4000-8000-000000000002', productLineId: f.tx.product!.id, input: { evidence: [evidence], featureKey: 'motor_sensor' } })
  jest.mocked(f.tx.manager.getRepository(ProductRequirementGapEntity).find).mockResolvedValue([gap])
  const payload = await prepareCoverage(f.tx, f.review)
  expect(payload['review']).toMatchObject({ featureKeys: ['protection', 'motor_sensor'], gapIds: [gap.id], intentIds: [] })
  expect(sourceCoverageInputSchema.safeParse({ ...f.review, featureKeys: ['invented'] }).success).toBe(false)
  await expect(prepareCoverage(f.tx, { ...f.review, disposition: 'reference_only' })).rejects.toMatchObject({ code: 'coverage_has_requirements' })
  f.tx.product!.observations.pop()
  await expect(prepareCoverage(f.tx, { ...f.review, chunkId: 'reference' })).rejects.toMatchObject({ code: 'coverage_empty' })
  await expect(prepareCoverage(f.tx, { ...f.review, sourceRevision: 'stale' })).rejects.toMatchObject({ code: 'source_revision_stale' })
  await expect(prepareCoverage(f.tx, { ...f.review, sourceId: '10000000-0000-4000-8000-000000000099' })).rejects.toMatchObject({ code: 'product_source_mismatch' })
})
it('supports hundreds of linked fields and invalidates coverage after new associated requirements', async () => {
  const f = fixture(), observation = f.tx.product!.observations[0]
  f.tx.product!.observations = Array.from({ length: 300 }, (_, i) => ({ ...observation, featureKey: `auto_feature_${i}` }))
  const payload = await prepareCoverage(f.tx, f.review)
  expect((payload['review'] as { featureKeys: string[] }).featureKeys).toHaveLength(300)
  f.record(payload)
  expect(await assertSourceCoverage(f.tx)).toEqual(['source_requirement_coverage_missing:' + f.review.sourceId + ':reference'])
  f.tx.product!.observations.push({ ...observation, featureKey: 'new_feature' })
  expect(await assertSourceCoverage(f.tx)).toHaveLength(2)
})
it('requires the current context and exact source revision on reuse', async () => {
  const f = fixture(); f.record(await prepareCoverage(f.tx, f.review))
  f.tx.product!.artifacts.context = 'new-context'
  expect(await assertSourceCoverage(f.tx)).toHaveLength(2)
})

it('requires a read in the exact product execution, and prevents a View or investigation from certifying a scan', async () => {
  const f = fixture()
  f.read.mockResolvedValue(null)
  await expect(prepareCoverage(f.tx, f.review)).rejects.toMatchObject({ code: 'coverage_read_required' })
  expect(f.read).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't', organizationId: 'o', caseId: f.tx.product!.caseId, productScope: f.tx.product!.id, operationId: 'scan-execution-1', sourceId: f.review.sourceId, sourceRevision: 'r1', chunkId: 'requirements' }))
  f.read.mockResolvedValue(new DocumentBomSourceReadEntity())
  f.tx.actor.execution!.nodeKey = 'product-feature-investigation'
  await expect(prepareCoverage(f.tx, f.review)).rejects.toMatchObject({ code: 'coverage_execution_required' })
  f.tx.actor.surface = 'view'
  await expect(prepareCoverage(f.tx, f.review)).rejects.toMatchObject({ code: 'coverage_execution_required' })
  f.tx.product!.phase = 'features_confirmed'
  await expect(prepareCoverage(f.tx, f.review)).rejects.toMatchObject({ code: 'product_extraction_not_writable' })
})

it('resumes unchanged progress across executions, but invalidates changed product scope and rejects another product record', async () => {
  const f = fixture()
  f.record(await prepareCoverage(f.tx, f.review))
  f.tx.actor.execution!.operationId = 'scan-execution-2'
  expect(await readSourceCoverage(f.tx)).toMatchObject({ total: 2, reviewed: 1, pending: [{ chunkId: 'reference', offset: 1 }] })
  f.tx.product!.input.name = '汽车驱动电机补充范围'
  expect((await readSourceCoverage(f.tx)).reviewed).toBe(0)
  f.tx.product!.input.name = '汽车电机'
  f.artifacts[0].productLineId = 'another-product'
  expect((await readSourceCoverage(f.tx)).reviewed).toBe(0)
})

it('keeps missing, stale and empty sources incomplete, even when all known values are present', async () => {
  const f = fixture()
  f.record(await prepareCoverage(f.tx, f.review))
  f.source.snapshotRevision = 'r2'
  expect(await readSourceCoverage(f.tx)).toMatchObject({ reviewed: 0, unavailableSourceIds: [f.source.id] })
  await expect(prepareCoverage(f.tx, f.review)).rejects.toMatchObject({ code: 'source_revision_stale' })
  f.source.snapshotRevision = 'r1'
  f.snapshot.snapshot.chunks.push({ ...f.snapshot.snapshot.chunks[0], text: '汽车电机附加要求，解析产生重复分块编号' })
  expect((await readSourceCoverage(f.tx)).unavailableSourceIds).toEqual([f.source.id])
  f.snapshot.snapshot.chunks = []
  expect(await assertSourceCoverage(f.tx)).toEqual(['source_requirement_coverage_missing:' + f.source.id + ':source_unavailable'])
})

it('skips whitespace-only chunks without changing source identity, offsets or saved reviews', async () => {
  const f = fixture()
  f.record(await prepareCoverage(f.tx, f.review))
  const [requirements, reference] = f.snapshot.snapshot.chunks
  f.snapshot.snapshot.chunks = [
    { id: 'blank-start', text: '' }, requirements,
    { id: 'blank-middle', text: '\n\t ' }, reference,
    { id: 'blank-end', text: '\r\n\u00a0' }
  ]
  const original = JSON.stringify(f.snapshot)
  const state = await readSourceCoverage(f.tx)
  expect(state).toMatchObject({ total: 2, reviewed: 1, unavailableSourceIds: [],
    missingChunkIds: ['reference'], pending: [{ chunkId: 'reference', sourceRevision: 'r1', offset: 3 }] })
  expect(sourceScanPage(f.tx.product!, state.pending, [f.snapshot], 6)).toMatchObject({
    items: [{ chunkId: 'reference', offset: 3, text: reference.text }], blockedChunks: []
  })
  f.record(await prepareCoverage(f.tx, { ...f.review, chunkId: 'reference', disposition: 'reference_only', explanation: '本分块仅为汽车文档版本索引，不含产品工程要求' }))
  expect(await readSourceCoverage(f.tx)).toMatchObject({ total: 2, reviewed: 2, pending: [], unavailableSourceIds: [] })
  expect(await assertSourceCoverage(f.tx)).toEqual([])
  expect(JSON.stringify(f.snapshot)).toBe(original)
  expect(f.tx.product!.observations).toHaveLength(1)
})

it('keeps whitespace-only documents unavailable and does not let blank chunks hide duplicate IDs', async () => {
  const f = fixture()
  f.snapshot.snapshot.chunks.push({ id: 'requirements', text: '\n' })
  expect((await readSourceCoverage(f.tx)).unavailableSourceIds).toEqual([f.source.id])
  f.snapshot.snapshot.chunks = [{ id: 'blank', text: '\n\t ' }]
  expect(await readSourceCoverage(f.tx)).toMatchObject({ total: 0, reviewed: 0, pending: [], unavailableSourceIds: [f.source.id] })
  expect(await assertSourceCoverage(f.tx)).toEqual(['source_requirement_coverage_missing:' + f.source.id + ':source_unavailable'])
})

it('keeps reviewed attribution stable but invalidates an additional unmapped requirement', async () => {
  const f = fixture()
  f.record(await prepareCoverage(f.tx, f.review))
  f.tx.product!.observations[0].confidence = 0.7
  expect((await readSourceCoverage(f.tx)).reviewed).toBe(1)
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: '10000000-0000-4000-8000-000000000003', productLineId: f.tx.product!.id,
    input: { label: '涂层附加要求', category: 'new_feature', value: '按样板', evidence: [f.tx.product!.observations[0].evidence[0]] } })
  jest.mocked(f.tx.manager.getRepository(ProductRequirementGapEntity).find).mockResolvedValue([gap])
  expect((await readSourceCoverage(f.tx)).reviewed).toBe(0)
})

it('returns bounded open discovery work with no feature keys, resumes persisted progress and scopes access', async () => {
  const f = fixture(), store = new DocumentBomStore(f.ds), product = f.tx.product!
  product.phase = 'features_draft'; product.revision = 4
  // No defined fields or observations are needed to discover source requirements.
  product.observations = []
  const transaction = jest.spyOn(f.ds, 'transaction').mockImplementation(async work => {
    if (typeof work !== 'function') throw new Error('Unexpected isolation argument')
    return work(f.ds.manager)
  })
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: f.tx.caseEntity, documentCase: f.tx.documentCase })
  const productRead = jest.spyOn(f.ds.getRepository(LifecycleCaseProductEntity), 'findOneBy').mockResolvedValue(product)
  const insert = new InsertQueryBuilder(f.ds)
  const query = new SelectQueryBuilder<DocumentBomSourceReadEntity>(f.ds)
  jest.spyOn(f.ds.getRepository(DocumentBomSourceReadEntity), 'createQueryBuilder').mockReturnValue(query)
  jest.spyOn(query, 'insert').mockReturnValue(insert)
  jest.spyOn(insert, 'values').mockReturnValue(insert)
  const delivered = jest.spyOn(insert, 'execute').mockResolvedValue({ identifiers: [], generatedMaps: [], raw: [] })
  jest.spyOn(store, 'artifact').mockImplementation(async (_tx, _kind, payload) => { f.record(payload); return f.artifacts.at(-1)! })
  const input = { caseId: product.caseId, productLineId: product.id, limit: 1 }
  expect(await requirementDiscoveryPage(store, f.tx.actor, input)).toMatchObject({ status: 'scan_pending', total: 2, reviewed: 0, remaining: 2, hasMore: true, items: [{ sourceId: f.source.id, chunkId: 'requirements', offset: 0 }] })
  expect(delivered).toHaveBeenCalledTimes(1)
  expect(f.artifacts[0].payload).toMatchObject({ type: 'source_scan_batch', operationId: 'scan-execution-1' })
  expect((await readSourceCoverage(f.tx)).reviewed).toBe(0)
  for (let batch = 1; batch < 6; batch++) await requirementDiscoveryPage(store, f.tx.actor, input)
  expect(await requirementDiscoveryPage(store, f.tx.actor, input)).toMatchObject({ status: 'run_budget_reached', items: [], remainingBatches: 0 })
  expect(delivered).toHaveBeenCalledTimes(6)
  expect(productRead).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't', organizationId: 'o', id: product.id, caseId: product.caseId }))
  f.record(await prepareCoverage(f.tx, { ...f.review, chunkId: 'reference', disposition: 'reference_only', explanation: '该分块仅有版本索引，无汽车产品工程要求' }))
  f.tx.actor.execution!.operationId = 'resumed-run'
  expect(await requirementDiscoveryPage(store, f.tx.actor, input)).toMatchObject({ status: 'scan_pending', reviewed: 1, remaining: 1, hasMore: false, items: [{ chunkId: 'requirements' }] })
  f.source.snapshotRevision = 'r2'
  expect(await requirementDiscoveryPage(store, f.tx.actor, input)).toMatchObject({ status: 'source_unavailable', items: [], unavailableSourceIds: [f.source.id] })
  transaction.mockClear()
  await expect(requirementDiscoveryPage(store, f.tx.actor, { ...input, productLineId: '20000000-0000-4000-8000-000000000099' })).rejects.toMatchObject({ code: 'document_execution_scope_mismatch' })
  await expect(requirementDiscoveryPage(store, { ...f.tx.actor, surface: 'view' }, input)).rejects.toMatchObject({ code: 'document_execution_scope_mismatch' })
  await expect(requirementDiscoveryPage(store, { ...f.tx.actor, features: [] }, input)).rejects.toMatchObject({ code: 'document_action_forbidden' })
  await expect(requirementDiscoveryPage(store, f.tx.actor, { ...input, limit: 21 })).rejects.toThrow()
  expect(transaction).not.toHaveBeenCalled()
})

it('blocks finish and human confirmation until every chunk is reviewed, and rechecks after outputs change', async () => {
  const f = fixture(), product = f.tx.product!, store = new DocumentBomStore(f.ds)
  product.phase = 'features_draft'; product.revision = 1; product.blockers = []
  const model = parseSuperBomModel({ ...emptySuperBomModel(), requirementCategories: [{ code: 'motor', name: '汽车电机' }],
    featureDefinitions: [{ key: 'protection', revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', name: '汽车电机防护等级', valueType: 'string', purposes: ['display'] }],
    featureAssignments: [{ key: 'protection', definitionRef: 'protection', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: true }] })
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: product.artifacts.context, payload: { model, versionId: f.source.id, familyId: product.id, version: '1', contentHash: 'model' } })
  jest.spyOn(store, 'requireArtifact').mockResolvedValue(context)
  jest.spyOn(f.ds.getRepository(DocumentBomArtifactEntity), 'findOneByOrFail').mockResolvedValue(context)
  jest.spyOn(f.ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(f.source)
  jest.spyOn(f.ds.getRepository(LifecycleSourceDocumentEntity), 'findOneByOrFail').mockResolvedValue(f.source)
  jest.spyOn(f.ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(f.snapshot)
  jest.spyOn(store, 'mutate').mockImplementation(async (actor, _action, input, work) => {
    const result = await work({ ...f.tx, actor })
    return { ...result, caseId: input.caseId, productLineId: product.id, revision: ++product.revision, caseRevision: 1, status: result.status ?? product.phase, blockers: product.blockers }
  })
  const save = jest.spyOn(store, 'artifact').mockResolvedValue(Object.assign(new DocumentBomArtifactEntity(), { id: 'confirmed' }))
  // Context has no evolution bundle; these dependencies are not invoked by this local transaction test.
  const evolution = new DocumentEvolutionService(undefined!, undefined!)
  const observe = jest.spyOn(evolution, 'observe')
  const service = new DocumentProductService(store, evolution)
  const input = { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'finish-1', sourceIds: [f.source.id], uncoveredRequirements: [] }
  f.record(await prepareCoverage(f.tx, f.review))
  expect(await service.finishExtraction(f.tx.actor, input)).toMatchObject({ status: 'extraction_blocked', blockers: ['source_requirement_coverage_missing:' + f.source.id + ':reference'] })
  expect(observe).toHaveBeenLastCalledWith(expect.anything(), context.payload, 'finish-1', false)
  product.extractionComplete = true // Simulate a stale flag or a field-only human edit.
  await expect(service.confirmFeatures({ ...f.tx.actor, surface: 'view' }, input)).rejects.toMatchObject({ code: 'feature_validation_failed' })
  expect(save).not.toHaveBeenCalled()
  f.record(await prepareCoverage(f.tx, { ...f.review, chunkId: 'reference', disposition: 'reference_only', explanation: '该分块仅列版本索引，无汽车产品工程要求' }))
  expect(await service.finishExtraction(f.tx.actor, input)).toMatchObject({ status: 'extraction_ready_for_review', blockers: [] })
  const optional = { key: 'cooling', revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', name: '汽车电机冷却方式', valueType: 'string' as const, purposes: ['display' as const] }
  context.payload.model = parseSuperBomModel({ ...model, featureDefinitions: [...model.featureDefinitions, optional], featureAssignments: [...model.featureAssignments, { key: 'cooling', definitionRef: 'cooling', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: false }] })
  await expect(service.finishExtraction(f.tx.actor, input)).rejects.toMatchObject({ code: 'feature_search_incomplete', targets: ['cooling'] })
  context.payload.model = model
  await expect(service.confirmFeatures({ ...f.tx.actor, surface: 'view' }, input)).resolves.toMatchObject({ artifactId: 'confirmed' })
  product.phase = 'features_draft'; product.artifacts.context = context.id
  // Changing a saved value invalidates the affected review even if the completion flag survives.
  product.observations[0].value = 'IP54'
  f.snapshot.snapshot.chunks[0].text += '，修订为 IP54'
  await expect(service.confirmFeatures({ ...f.tx.actor, surface: 'view' }, input)).rejects.toMatchObject({ code: 'feature_validation_failed' })
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([1, 2])('preserves version %s reviewed progress when another chunk contributes evidence to the same requirement', async version => {
  const f = fixture()
  f.tx.product!.observations = []
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: '40000000-0000-4000-8000-000000000001', productLineId: f.tx.product!.id,
    input: { label: '汽车电机防护', category: 'new_feature', value: 'IP67', explanation: '防护要求', engineeringImpact: true, evidence: [f.tx.product!.input.sourceReferences[0]] } })
  jest.spyOn(f.ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([gap])
  const payload = await prepareCoverage(f.tx, f.review)
  if (version === 1) {
    payload['scanVersion'] = 1
    payload['outputHash'] = documentHash({ features: [], intents: [], gaps: [{ id: gap.id, input: gap.input }] })
  }
  f.record(payload)
  const original = JSON.stringify(f.artifacts[0])
  f.record(await prepareCoverage(f.tx, { ...f.review, chunkId: 'reference', disposition: 'reference_only', explanation: '已核对仅为资料索引，不含工程要求' }))
  const append = jest.spyOn(DocumentBomStore.prototype, 'artifact').mockImplementation(async (_tx, _kind, next) => { f.record(next); return f.artifacts[f.artifacts.length - 1] })
  const input = { ...gap.input, evidence: [...gap.input.evidence, { ...gap.input.evidence[0], chunkId: 'reference' }] }
  await preserveRequirementCoverage(f.tx, [gap], gap.id, input)
  gap.input = input
  expect(await readSourceCoverage(f.tx)).toMatchObject({ total: 2, reviewed: 1, missingChunkIds: ['reference'] })
  expect(JSON.stringify(f.artifacts[0])).toBe(original)
  expect(append).toHaveBeenCalledTimes(version === 1 ? 1 : 0)
  f.record(await prepareCoverage(f.tx, { ...f.review, chunkId: 'reference' }))
  expect((await readSourceCoverage(f.tx)).reviewed).toBe(2)
  gap.input.value = 'IP54'
  expect((await readSourceCoverage(f.tx)).reviewed).toBe(0)
  append.mockRestore()
})


it.each(['open', 'adopted'])('confirms extracted values and preserves earlier decisions and optional absences despite a %s model requirement', async gapStatus => {
  const f = fixture(), product = f.tx.product!, store = new DocumentBomStore(f.ds)
  product.revision = 1; product.blockers = []; product.extractionComplete = true
  const observation = product.observations[0]
  const earlierReview = { artifactId: '40000000-0000-4000-8000-000000000001', reviewedById: '50000000-0000-4000-8000-000000000001', reviewedAt: '2026-09-01T00:00:00.000Z', reason: '已人工核对汽车电机防护要求' }
  product.observations = [
    { ...observation, humanReview: earlierReview },
    ...Array.from({ length: 21 }, (_, i) => ({ ...observation, featureKey: `auto_feature_${i}` }))
  ]
  const keys = [...product.observations.map(item => item.featureKey), 'auto_color', ...Array.from({ length: 44 }, (_, i) => `optional_${i}`)]
  const model = parseSuperBomModel({ ...emptySuperBomModel(), requirementCategories: [{ code: 'motor', name: '汽车电机' }],
    featureDefinitions: keys.map(key => ({ key, revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', name: `汽车电机特征 ${key}`, valueType: 'string', purposes: ['display'] })),
    featureAssignments: keys.map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: false })) })
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: product.artifacts.context, payload: { model, versionId: f.source.id, familyId: product.id, version: '1', contentHash: 'model' } })
  jest.spyOn(store, 'requireArtifact').mockResolvedValue(context)
  jest.spyOn(f.ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(f.source)
  jest.spyOn(f.ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(f.snapshot)
  // A model requirement stays independent even when its adopted optional field was not found.
  jest.mocked(f.ds.getRepository(ProductRequirementGapEntity).find).mockResolvedValue([
    Object.assign(new ProductRequirementGapEntity(), { id: '60000000-0000-4000-8000-000000000001', productLineId: product.id, status: gapStatus, taskStatus: null, input: { category: 'new_feature', featureKey: 'auto_color', label: '汽车电机颜色', value: '蓝色', engineeringImpact: true, evidence: [observation.evidence[0]] } })
  ])
  f.record(await prepareCoverage(f.tx, f.review))
  f.record(await prepareCoverage(f.tx, { ...f.review, chunkId: 'reference', disposition: 'reference_only', explanation: '该分块仅列文档版本索引，不含汽车工程要求' }))
  jest.spyOn(store, 'mutate').mockImplementation(async (actor, _action, input, work) => {
    const result = await work({ ...f.tx, actor })
    return { ...result, caseId: input.caseId, productLineId: product.id, revision: ++product.revision, caseRevision: 1, status: result.status ?? product.phase, blockers: product.blockers }
  })
  const save = jest.spyOn(store, 'artifact').mockResolvedValue(Object.assign(new DocumentBomArtifactEntity(), { id: 'confirmed' }))
  const service = new DocumentProductService(store, new DocumentEvolutionService(undefined!, undefined!))
  const before = structuredClone(product.observations)
  const started = Date.now()
  await expect(service.confirmFeatures({ ...f.tx.actor, surface: 'view' }, { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'confirm-current-extraction' })).resolves.toMatchObject({ artifactId: 'confirmed', status: 'features_confirmed' })
  const saved = engineeringFeaturesSchema.parse(save.mock.calls[0][2])
  expect(saved.reviewedById).toBe(f.tx.actor.scope.userId)
  expect(Date.parse(saved.reviewedAt)).toBeGreaterThanOrEqual(started)
  expect(Date.parse(saved.reviewedAt)).toBeLessThanOrEqual(Date.now())
  expect(saved.observations).toEqual(before)
  expect(saved.observations).toHaveLength(22)
  expect(saved.observations.some(item => item.featureKey === 'auto_color' || item.featureKey.startsWith('optional_'))).toBe(false)
  expect(product.observations).toEqual(before)
  expect(product.observations[0].humanReview).toEqual(earlierReview)
  expect(product.artifacts.features).toBe('confirmed')
})
