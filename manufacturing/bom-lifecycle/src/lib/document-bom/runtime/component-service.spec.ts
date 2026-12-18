jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
jest.mock('./document-product.service', () => ({ assertDocumentEvidence: jest.fn(), assertProductSource: jest.fn() }))
import { PbomComponentRecallService } from '../../application/nodes/pbom-selection/pbom-component-recall.service'
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DataSource, SelectQueryBuilder } from 'typeorm'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { DocumentComponentService } from './document-component.service'
import { DocumentBomStore, documentPayload, type DocumentTransaction } from './document-bom.store'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity, DocumentBomArtifactEntity } from './document-bom.entities'
import { LifecycleCaseEntity, PbomNodeEntity, PbomNodeFeatureEntity, PbomRootEntity, SuperBomFamilyEntity } from '../../infrastructure/entities'
import { MaterialCatalogService } from '../../application/capabilities/master-data/material-catalog.service'
import { ComponentSelectionService } from './component-selection.service'
import { ComponentSelectionCandidateEntity } from '../../infrastructure/entities/material-catalog.entities'
import { automotiveSelectionModel } from './component-selection.fixtures'
import type { CatalogMaterialRecord } from '../../domain/material-catalog'
import { componentChangeInputSchema, componentSearchInputSchema, componentChangeRecordSchema } from './component-change-contracts'
import { engineeringMatchSchema, compileDocumentPlan, materializeDocumentBom } from './engineering'
import { previewDocumentPlan } from './plan-preview'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const evidence = [{ sourceId: id(30), chunkId: 'auto-temperature', sourceRevision: 'R1', quote: '汽车驱动电机定子采用六支温度传感器。' }]
function fixture(recall?: PbomComponentRecallService, accuracy = false) {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电机' }], features: [
    { key: 'bearing_brand', name: '轴承品牌', requirementCategoryCode: 'auto', valueType: 'multi_enum' },
    { key: 'stator_temperature_sensor', name: '定子测温', requirementCategoryCode: 'auto', valueType: 'string' },
    { key: 'stator_temperature_count', name: '定子测温数量', requirementCategoryCode: 'auto', valueType: 'number' }
  ], nodes: [], rules: [] }))
  const observations = [{ featureKey: 'bearing_brand', value: ['BRAND-A', 'BRAND-B'], confidence: 1, evidence }, { featureKey: 'stator_temperature_sensor', value: 'RTD', confidence: 1, evidence }, { featureKey: 'stator_temperature_count', value: 6, confidence: 1, evidence }]
  const match = engineeringMatchSchema.parse({ selectedRootId: id(10), rootContentHash: 'pbom', candidates: [], features: [], evaluatedAt: '2026-09-10', algorithm: 'feature-contract-v1', lines: [
    { key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR', name: '汽车电机', quantity: 1, unit: 'SET', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' },
    { key: 'bearing', parentKey: 'root', materialNo: 'AUTO-BEARING', name: '汽车轴承 BRAND-A', quantity: 1, unit: 'UNKNOWN', attributes: { component_brand: 'BRAND-A', component_specification: 'B-10', sourceFile: '汽车示例.xlsx', sourceRow: 2, factory: 'AUTO-FACTORY', sourceOrderQuantity: 8 }, status: 'active', change: 'unchanged', materialStatus: 'formal' }
  ] })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: id(1), caseId: id(2), phase: 'plan_draft', input: { sourceReferences: [] }, observations, changeIntents: [], artifacts: { context: id(3), features: id(4), match: id(5) }, blockers: [] })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(2) }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }), actor: { scope: { userId: id(9) }, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' } }
  const artifacts = [
    Object.assign(new DocumentBomArtifactEntity(), { id: id(3), kind: 'context', payload: documentPayload({ versionId: id(6), familyId: id(7), version: '1', contentHash: 'model', model }) }),
    Object.assign(new DocumentBomArtifactEntity(), { id: id(4), kind: 'features', payload: documentPayload({ observations, intents: [], reviewedById: id(9), reviewedAt: '2026-09-10' }) }),
    Object.assign(new DocumentBomArtifactEntity(), { id: id(5), kind: 'match', payload: documentPayload(match) })
  ]
  jest.spyOn(store, 'requireArtifact').mockImplementation(async (_tx, kind, artifactId) => artifacts.find(a => a.id === artifactId && a.kind === kind)!)
  jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => { const a = Object.assign(new DocumentBomArtifactEntity(), { id: id(50 + artifacts.length), kind, payload }); artifacts.push(a); return a })
  jest.spyOn(store, 'mutate').mockImplementation(async (_actor, _action, input, work) => { const result = await work(tx); return { caseId: input.caseId, artifactId: result.artifactId, revision: 2, caseRevision: 2, status: result.status ?? '', blockers: product.blockers } })
  const query = new SelectQueryBuilder<PbomNodeEntity>(ds)
  jest.spyOn(query, 'innerJoin').mockReturnValue(query)
  jest.spyOn(query, 'leftJoin').mockReturnValue(query)
  jest.spyOn(query, 'where').mockReturnValue(query)
  jest.spyOn(query, 'andWhere').mockReturnValue(query)
  const nodeRead = jest.spyOn(query, 'getMany').mockResolvedValue([])
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'createQueryBuilder').mockReturnValue(query)
  const valueRead = jest.spyOn(ds.getRepository(PbomNodeFeatureEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(PbomRootEntity), 'findOneBy').mockResolvedValue(null)
  jest.spyOn(ds.getRepository(PbomRootEntity), 'find').mockResolvedValue([])
  const catalog = new MaterialCatalogService(ds), selection = new ComponentSelectionService(catalog)
  const savedCandidates: ComponentSelectionCandidateEntity[] = []
  const repo = ds.getRepository(ComponentSelectionCandidateEntity)
  jest.spyOn(repo, 'create').mockImplementation(v => Object.assign(new ComponentSelectionCandidateEntity(), v))
  jest.spyOn(repo, 'save').mockImplementation(async value => { if (Array.isArray(value)) savedCandidates.push(...value); return value })
  jest.spyOn(repo, 'find').mockImplementation(async () => [...savedCandidates].sort((a,b) => a.rank - b.rank || a.ordinal - b.ordinal).slice(0, 20))
  jest.spyOn(catalog, 'assertCurrent').mockResolvedValue()
  jest.spyOn(ds.getRepository(SuperBomFamilyEntity), 'findOneBy').mockResolvedValue(null)
  const service = new DocumentComponentService(store, undefined, recall, accuracy ? selection : undefined)
  const input = { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'component-auto-test' }
  const search = async (args: object) => { await service.search(tx.actor, { ...input, query: componentSearchInputSchema.parse(args) }); return artifacts.at(-1)! }
  return { service, tx, input, search, artifacts, model, observations, match, nodeRead, valueRead, ds, catalog, savedCandidates }
}

function accuracyFixture(originalBore: number | null, catalogBore: number | null = 10, requestedBore = 10) {
  const f = fixture(undefined, true), model = automotiveSelectionModel()
  const observations = [{ featureKey: 'front-request', value: requestedBore, unit: 'mm', confidence: 1, evidence }]
  const original = { key: 'front', parentKey: 'root', name: 'Front bearing', materialNo: 'AUTO-ORIGINAL', quantity: 1, unit: 'EA', attributes: { superBomNodeKey: 'front', objectClassRef: 'bearing', bore: originalBore, bore_unit: 'mm' }, materialStatus: 'formal' as const, status: 'active' as const, change: 'unchanged' as const }
  f.match.lines = [f.match.lines[0], ...(originalBore === null ? [] : [original]), { ...original, key: 'rear', name: 'Rear bearing', attributes: { ...original.attributes, superBomNodeKey: 'rear' } }]
  Object.assign(f.artifacts[0].payload, { model }); Object.assign(f.artifacts[1].payload, { observations }); f.artifacts[2].payload = documentPayload(f.match)
  const material: CatalogMaterialRecord = { id: id(80), snapshotId: id(81), contentHash: 'catalog', namespace: 'automotive-test', plant: 'AUTO-PLANT', materialNo: 'AUTO-CATALOG', version: 'R1', name: 'Catalog bearing', unit: 'EA', materialClass: 'bearing', status: 'active', aliases: [], componentRoles: ['front-bearing'], features: [{ key: 'bore', value: catalogBore, unit: 'mm', row: 2 }], row: 2 }
  const scan = jest.spyOn(f.catalog, 'searchWithManager').mockResolvedValue({ items: [material], total: 1, offset: 0, limit: 250, nextOffset: null, complete: true, reasons: [], coverage: [{ snapshotId: id(81), contentHash: 'catalog', namespace: 'automotive-test', plants: ['AUTO-PLANT'], materialClasses: ['bearing'], count: 1, complete: true, exportedAt: '2026-01-01T00:00:00Z', validUntil: '2099-01-01T00:00:00Z' }] })
  return { ...f, model, observations, scan, material }
}
it.each([
  { label: 'reuse satisfactory original', original: 10, catalog: 10, request: 10, proposal: 'replace_component', expected: 'reuse_component', decision: 'existing_material_available' },
  { label: 'replace incompatible original', original: 8, catalog: 10, request: 10, proposal: 'replace_component', expected: 'replace_component', decision: 'existing_material_available' },
  { label: 'add existing formal material', original: null, catalog: 10, request: 10, proposal: 'add_component', expected: 'add_component', decision: 'existing_material_available' },
  { label: 'suggest new code only with exhaustive proof', original: null, catalog: 10, request: 12, proposal: 'add_component', expected: 'add_component', decision: 'new_code_required' },
  { label: 'retain unknown material facts', original: null, catalog: null, request: 12, proposal: 'add_component', expected: 'add_component', decision: 'needs_verification' }
])('v2 $label and preserves the rear instance', async c => {
  const f = accuracyFixture(c.original, c.catalog, c.request)
  const search = await f.search({ featureKeys: ['front-request'], search: 'Catalog bearing', targetNodeKey: c.original === null ? 'root' : 'front' })
  if (c.original === null) expect(search.payload['originalComponent']).toBeUndefined()
  expect(search.payload['materialDecision']).toMatchObject({ status: c.decision })
  const proposal = componentChangeInputSchema.parse({ id: 'front-investigation', title: c.label, searchId: search.id, type: c.proposal, targetNodeKey: c.original === null ? 'root' : 'front', ...(c.decision === 'existing_material_available' ? { candidateId: `catalog:${id(80)}` } : {}), materialName: 'Front bearing', quantity: 1, unit: 'EA', baseline: 'unknown', rationale: 'Neutral automotive requirement and explicit structure mapping', unresolved: [], evidence })
  await f.service.put(f.tx.actor, { ...f.input, proposal })
  const record = componentChangeRecordSchema.parse(f.artifacts.at(-1)!.payload)
  expect(record).toMatchObject({ schemaVersion: 2, type: c.expected, materialDecision: { status: c.decision }, structureDecision: { status: 'determined' } })
  const plan = compileDocumentPlan(f.model, f.observations, [], f.match, [], [record])
  expect(plan.operations.some(o => o.targetNodeKey === 'rear')).toBe(false)
  const materialized = materializeDocumentBom(f.match.lines, plan.operations, 'draft')
  expect(materialized.find(n => n.key === 'rear')).toEqual(f.match.lines.find(n => n.key === 'rear'))
  if (c.decision === 'existing_material_available' && c.expected !== 'reuse_component') {
    const changed = materialized.find(n => n.key === (c.original === null ? 'change:component:front-investigation' : 'front'))!
    expect(changed.attributes).toMatchObject({ bore: 10, bore_unit: 'mm', superBomNodeKey: 'front', componentRole: 'front-bearing' })
    expect(changed.materialIdentity).toMatchObject({ itemId: id(80), snapshotId: id(81), version: 'R1' })
    expect(changed.quantity).toBe(1)
  }
  if (c.expected === 'reuse_component') expect(plan.operations.some(o => o.type === 'replace_component')).toBe(false)
  if (c.decision === 'existing_material_available') expect(plan.blockers.filter(b => b.startsWith('component_'))).toEqual([])
  else expect(plan.blockers).toContain('component_material_unresolved:front-investigation')
})
it('v2 refuses a stale catalog even when it found compatible candidates', async () => {
  const f = accuracyFixture(8)
  jest.spyOn(f.catalog, 'assertCurrent').mockRejectedValue(new Error('stale'))
  const search = await f.search({ featureKeys: ['front-request'], targetNodeKey: 'front', search: 'Catalog bearing' })
  expect(search.payload['materialDecision']).toMatchObject({ status: 'needs_verification', complete: false, reasons: expect.arrayContaining(['catalog_snapshot_stale']) })
})
it('v2 rejects an Agent new-code claim when a candidate has unknown required parameters', async () => {
  const f = accuracyFixture(null, null, 12)
  const search = await f.search({ featureKeys: ['front-request'], targetNodeKey: 'root', search: 'Front bearing' })
  const proposal = componentChangeInputSchema.parse({ id: 'front', title: 'Front bearing', searchId: search.id, type: 'add_component', targetNodeKey: 'root', materialName: 'Front bearing', quantity: 1, unit: 'EA', baseline: 'verified_absent', rationale: 'Apply for a new code', unresolved: ['new_code_required'], evidence })
  await expect(f.service.put(f.tx.actor, { ...f.input, proposal })).rejects.toMatchObject({ code: 'component_new_code_unproven' })
  expect(f.artifacts.at(-1)!.kind).toBe('component_search')
})
it('maps product brand requirements, reads saved library node values and excludes provenance from compatibility checks', async () => {
  const f = fixture()
  f.nodeRead.mockResolvedValue([Object.assign(new PbomNodeEntity(), { id: id(21), rootId: id(22), nodeKey: 'library-bearing', itemNumber: 'AUTO-BEARING-B', name: '汽车轴承 BRAND-A', unit: 'EA', attributes: { component_specification: 'B-10', sourceRow: 99 } })])
  f.valueRead.mockResolvedValue([Object.assign(new PbomNodeFeatureEntity(), { rootId: id(22), nodeKey: 'library-bearing', featureKey: 'component_brand', normalizedValue: 'BRAND-A' })])
  const s = await f.search({ featureKeys: ['bearing_brand'], search: 'BRAND-A', targetNodeKey: 'bearing', constraints: [{ key: 'bearing_brand', value: 'BRAND-A' }] })
  expect(s.payload).toMatchObject({ requirements: { bearing_brand: ['BRAND-A', 'BRAND-B'] }, candidates: expect.arrayContaining([expect.objectContaining({ materialNo: 'AUTO-BEARING-B', status: 'compatible', attributes: expect.objectContaining({ component_brand: 'BRAND-A' }) })]) })
  expect(JSON.stringify(s.payload['candidates'])).not.toContain('"key":"sourceRow"')
  expect(f.valueRead.mock.calls[0][0]?.where).toEqual([expect.objectContaining({ rootId: id(22), nodeKey: 'library-bearing' })])
})
it('converts same-material replacement to reuse and never guesses a missing unit', async () => {
  const f = fixture(), s = await f.search({ featureKeys: ['bearing_brand'], search: 'BRAND-A', targetNodeKey: 'bearing' })
  const p = componentChangeInputSchema.parse({ id: 'auto-bearing', title: '汽车轴承核对', searchId: s.id, type: 'replace_component', targetNodeKey: 'bearing', candidateId: 'reference:bearing', materialName: '汽车轴承', quantity: 1, unit: 'EA', baseline: 'verified_present', rationale: '依据当前汽车驱动电机要求核对原组件。', unresolved: [], evidence })
  await expect(f.service.put(f.tx.actor, { ...f.input, proposal: p })).rejects.toMatchObject({ code: 'component_unit_mismatch' })
  await expect(f.service.put(f.tx.actor, { ...f.input, proposal: { ...p, unit: 'UNKNOWN' } })).resolves.toMatchObject({ status: 'component_reuse_recorded' })
  const record = componentChangeRecordSchema.parse(f.artifacts.at(-1)!.payload)
  expect(record.type).toBe('reuse_component')
  const plan = compileDocumentPlan(f.model, f.observations, [], f.match, [], [record])
  expect(plan.operations.filter(o => o.id.startsWith('component:'))).toEqual([])
  expect(plan.blockers).not.toContain('component_constraints_unverified:auto-bearing')
  expect(previewDocumentPlan(f.match.lines, plan).lines.find(n => n.key === 'bearing')?.change).toBe('unchanged')
  const legacy = { ...record, type: 'replace_component' as const, rationale: 'Historical decision', candidate: { ...record.candidate!, checks: [{ key: 'bearing_brand', expected: 'BRAND-A', actual: null, status: 'unknown' as const }], status: 'needs_verification' as const } }
  const repaired = compileDocumentPlan(f.model, f.observations, [], f.match, [], [legacy])
  expect(repaired.componentChanges?.[0]).toMatchObject({ type: 'reuse_component', candidate: { status: 'compatible' } })
  expect(repaired.operations.some(o => o.type === 'replace_component')).toBe(false)
  expect(legacy.type).toBe('replace_component')
  expect(repaired.componentChanges?.[0].rationale).not.toBe('Historical decision')
})
it('groups a sensor with its confirmed count and saves an uncoded, blocked addition after an empty search', async () => {
  const f = fixture(), s = await f.search({ featureKeys: ['stator_temperature_sensor'], search: 'RTD' })
  expect(s.payload).toMatchObject({ candidates: [], requirements: { stator_temperature_sensor: 'RTD', stator_temperature_count: 6 } })
  const p = componentChangeInputSchema.parse({ id: 'auto-sensor', title: '汽车电机测温', searchId: s.id, type: 'add_component', targetNodeKey: 'root', materialName: '汽车 RTD 传感器', quantity: 6, unit: 'EA', baseline: 'unknown', rationale: '已确认六个测温元件，安装接口仍需核实。', unresolved: ['安装位置待核实'], evidence })
  await expect(f.service.put(f.tx.actor, { ...f.input, proposal: { ...p, quantityFeatureKey: 'bearing_temperature_count' } })).rejects.toMatchObject({ code: 'component_quantity_feature_required' })
  await expect(f.service.put(f.tx.actor, { ...f.input, proposal: { ...p, quantity: 3 } })).rejects.toMatchObject({ code: 'component_quantity_mismatch' })
  await f.service.put(f.tx.actor, { ...f.input, proposal: p })
  const record = componentChangeRecordSchema.parse(f.artifacts.at(-1)!.payload)
  expect(record.quantityFeatureKey).toBe('stator_temperature_count')
  expect(p.quantityFeatureKey).toBeUndefined()
  const plan = compileDocumentPlan(f.model, f.observations, [], f.match, [], [record])
  expect(plan.blockers).toContain('component_material_unresolved:auto-sensor')
  expect(previewDocumentPlan(f.match.lines, plan).lines.find(n => n.key === 'change:component:auto-sensor')).toMatchObject({ materialNo: '', quantity: 6, materialStatus: 'placeholder', change: 'added' })
  expect(f.match.lines).toHaveLength(2)
})

it('merges semantic-only candidates, preserves occurrence identity and checks real node attributes', async () => {
  const capabilities: RuntimeCapabilityRegistry = { get: jest.fn(), require: jest.fn(), has: jest.fn(), register: jest.fn() }
  const recall = new PbomComponentRecallService(capabilities, { getStatus: jest.fn() })
  const node = Object.assign(new PbomNodeEntity(), { id: id(81), rootId: id(82), nodeKey: 'auto-sensor', parentNodeKey: 'root', itemNumber: 'AUTO-RTD', name: '汽车热电阻', unit: 'EA', attributes: {} })
  jest.spyOn(recall, 'search').mockResolvedValue({ nodes: [node], occurrences: new Map([[node.id, { rootId: node.rootId, nodeKey: node.nodeKey, parentNodeKey: 'root', revision: 2, contentHash: 'hash', knowledgebaseId: 'domain', chunkId: 'sensor-chunk', rank: 1 }]]),
    diagnostics: { status: 'available', hitCount: 1, acceptedCount: 1, rejectedCount: 0, truncated: false, warnings: [] } })
  const f = fixture(recall)
  f.valueRead.mockResolvedValue([Object.assign(new PbomNodeFeatureEntity(), { rootId: node.rootId, nodeKey: node.nodeKey, featureKey: 'component_specification', normalizedValue: 'WRONG-TYPE' })])
  const result = await f.search({ featureKeys: ['stator_temperature_sensor'], search: 'RTD', constraints: [{ key: 'component_specification', value: 'RTD' }] })
  expect(result.payload).toMatchObject({ semanticSearch: { status: 'available' }, candidates: [expect.objectContaining({ materialNo: 'AUTO-RTD', retrieval: ['semantic'], occurrence: { rootId: node.rootId, nodeKey: 'auto-sensor', parentNodeKey: 'root', revision: 2, contentHash: 'hash', knowledgebaseId: 'domain', chunkId: 'sensor-chunk', rank: 1 }, status: 'incompatible' })] })
})

it('rejects a library candidate whose revision has been retired since its saved search', async () => {
  const f = fixture()
  f.nodeRead.mockResolvedValue([Object.assign(new PbomNodeEntity(), { id: id(91), rootId: id(92), nodeKey: 'auto-bearing', parentNodeKey: 'root', itemNumber: 'AUTO-BEARING-B', name: '汽车轴承', unit: 'EA', attributes: { component_brand: 'BRAND-A' } })])
  const search = await f.search({ featureKeys: ['bearing_brand'], search: '汽车轴承' })
  const read = jest.spyOn(f.ds.getRepository(PbomRootEntity), 'findOneBy').mockResolvedValue(null)
  const proposal = componentChangeInputSchema.parse({ id: 'auto-bearing', title: '汽车轴承更换', searchId: search.id, type: 'replace_component', targetNodeKey: 'bearing', candidateId: id(91), materialName: '汽车轴承', quantity: 1, unit: 'EA', baseline: 'verified_present', rationale: '按本次已确认的品牌要求更换汽车轴承。', unresolved: [], evidence })
  await expect(f.service.put(f.tx.actor, { ...f.input, proposal })).rejects.toMatchObject({ code: 'component_candidate_stale' })
  expect(read).toHaveBeenCalledWith(expect.objectContaining({ id: id(92), status: 'active' }))
})
it('separates mapped positions that share a requirement and validates explicit investigation identity', async () => {
  const f = accuracyFixture(8)
  f.model.featureUsages.push({ ...f.model.featureUsages[0], key: 'rear-sizing', targetOwnerRef: 'rear' })
  Object.assign(f.artifacts[0].payload, { model: f.model })
  const front = await f.search({ featureKeys: ['front-request'], targetNodeKey: 'front', search: 'bearing' })
  expect(front.payload['investigations']).toMatchObject([{ id: 'structure_node:front', nodeKeys: ['front'] }])
  const rear = await f.search({ featureKeys: ['front-request'], investigationId: 'structure_node:rear', targetNodeKey: 'rear', search: 'bearing' })
  expect(rear.payload['investigations']).toMatchObject([{ id: 'structure_node:rear', nodeKeys: ['rear'] }])
  await expect(f.search({ featureKeys: ['front-request'], investigationId: 'structure_node:invented', search: 'bearing' })).rejects.toMatchObject({ code: 'component_investigation_unknown' })
})
it('does not use a compatible PBOM occurrence as an unverified formal replacement', async () => {
  const f = accuracyFixture(8)
  f.match.lines.find(n => n.key === 'rear')!.attributes.bore = 10
  f.artifacts[2].payload = documentPayload(f.match)
  const s = await f.search({ featureKeys: ['front-request'], targetNodeKey: 'front', search: 'bearing' })
  expect(s.payload['candidates']).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'reference:rear', status: 'needs_verification', checks: expect.arrayContaining([expect.objectContaining({ reason: 'catalog_identity_unverified' })]) }),
    expect.objectContaining({ id: `catalog:${id(80)}`, status: 'compatible' })
  ]))
})
it.each([['per_parent', 2], ['per_product', 6]] as const)('uses %s quantity without multiplying the order quantity', async (semantics, total) => {
  const f = accuracyFixture(10)
  f.model.featureDefinitions.push({ ...f.model.featureDefinitions[1], key: 'qty-def', name: 'Required quantity', unit: undefined })
  f.model.featureAssignments.push({ ...f.model.featureAssignments[1], key: 'front-count', definitionRef: 'qty-def' })
  f.model.featureUsages.push({ ...f.model.featureUsages[0], key: 'front-quantity', sourceAssignmentRef: 'front-count', targetParameterKey: undefined, quantitySemantics: semantics })
  f.observations.push({ featureKey: 'front-count', value: total, unit: '', confidence: 1, evidence })
  f.match.lines.push({ ...f.match.lines[0], key: 'subassembly', parentKey: 'root', quantity: 3 })
  f.match.lines.find(n => n.key === 'front')!.parentKey = 'subassembly'
  f.artifacts[0].payload = documentPayload({ ...f.artifacts[0].payload, model: f.model })
  f.artifacts[2].payload = documentPayload(f.match)
  const s = await f.search({ featureKeys: ['front-request', 'front-count'], targetNodeKey: 'front', search: 'bearing' })
  const proposal = componentChangeInputSchema.parse({ id: 'front-quantity', title: 'Quantity check', searchId: s.id, type: 'update_quantity', targetNodeKey: 'front', candidateId: 'reference:front', materialName: 'Front bearing', quantity: 2, unit: 'EA', baseline: 'verified_present', rationale: 'Explicit mapped parent assembly quantity requirement', unresolved: [], evidence })
  await expect(f.service.put(f.tx.actor, { ...f.input, proposal: { ...proposal, quantity: 10 } })).rejects.toMatchObject({ code: 'component_quantity_mismatch' })
  await f.service.put(f.tx.actor, { ...f.input, proposal })
  expect(f.artifacts.at(-1)!.payload).toMatchObject({ quantity: 2, quantityFeatureKey: 'front-count', structureDecision: { status: 'determined' } })
})
it('does not infer component absence when the frozen tree contains an unmapped occurrence', async () => {
  const f = accuracyFixture(null, 10, 10)
  f.match.lines.push({ ...f.match.lines[1], key: 'unmapped-bearing', attributes: { objectClassRef: 'bearing', bore: 10, bore_unit: 'mm' } })
  f.artifacts[2].payload = documentPayload(f.match)
  const search = await f.search({ featureKeys: ['front-request'], search: 'Catalog bearing', targetNodeKey: 'root' })
  expect(search.payload['baseline']).toBe('unknown')
})
