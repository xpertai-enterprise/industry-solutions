jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, RequestContext: {}, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DocumentEvidenceService } from './document-evidence.service'
import { DocumentBomArtifactEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { planEvidenceGroups, DOCUMENT_EVIDENCE_AGENT } from './evidence-groups'
import { evidenceRefs } from './evidence-refs'
import type { DocumentActor } from './contracts'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor: DocumentActor = { scope: { tenantId: id(1), organizationId: id(2), userId: id(3) }, agentKey: DOCUMENT_EVIDENCE_AGENT, surface: 'agent', features: [], execution: { caseId: id(4), productLineId: id(5), operationId: id(6), nodeKey: 'product-features' } }
const group = planEvidenceGroups({ contextId: id(7), operationId: id(6), manualKeys: [], sources: [{ sourceId: id(8), revision: 'r1' }], features: [{ revision: 1, definitionRef: 'power', definitionRevision: 1, categoryKey: 'identity', requirementCategoryCode: 'identity', purposes: ['display'], key: 'power', name: 'Rated power', valueType: 'number', unit: 'kW', required: true, description: '', aliases: [], options: [], optionValidation: 'warn', ownerKind: 'root', ownerRef: 'root' }] })[0]

it('persists a compact worker citation as complete evidence with inherited feature identity', async () => {
  const text = 'All products: Automotive motor power "150 kW"; tag C:\\motor'
  const source = { id: id(8), revision: 'r1', chunks: [{ id: 'motor', text, page: 2 }] }
  const product = { id: id(5), artifacts: { context: id(7) }, input: { lineNo: '1', sourceReferences: [{ sourceId: id(8), sourceRevision: 'r1' }] } }
  const manager = { getRepository: (entity: Function) => ({
    findOneByOrFail: async () => entity === DocumentBomSourceSnapshotEntity ? { snapshot: { chunks: source.chunks } } : product,
    find: async () => [],
    findOne: async () => entity === LifecycleSourceDocumentEntity ? { id: id(8), status: 'recognized', snapshotRevision: 'r1' } : { snapshot: { chunks: source.chunks } }
  }) }
  const save = jest.fn(async () => ({ id: id(10) }))
  const store = { dataSource: { transaction: async (work: (m: unknown) => unknown) => work(manager) }, requireCase: async () => ({ caseEntity: { id: id(4) }, documentCase: {} }), artifact: save }
  const service = new DocumentEvidenceService(store as never, {} as never, {} as never)
  jest.spyOn(service, 'group').mockResolvedValue({ artifact: {} as never, group })
  const result = await service.submit(actor, id(9), [{ featureKey: 'power', status: 'identified', observations: [{ value: 150, confidence: 1,
    evidence: [{ refId: evidenceRefs([source])[0].refId, applicability: 'all_products' }] }] }], new Map())
  expect(result.results?.[0].status).toBe('identified')
  expect(save.mock.calls[0][2]).toMatchObject({ results: [{ observations: [{ featureKey: 'power', evidence: [{ sourceId: id(8), sourceRevision: 'r1', page: 2, quote: text, clauseRecord: { policy: 'record_only' } }] }] }] })
})
function setup() {
  const records = new Map<Function, Record<string, unknown>>([
    [DocumentBomArtifactEntity, { id: id(9), caseId: id(4), productLineId: id(5), kind: 'evidence_group', payload: group }],
    [LifecycleCaseProductEntity, { id: id(5), caseId: id(4), artifacts: { context: id(7) }, phase: 'features_draft', input: { sourceReferences: [{ sourceId: id(8), sourceRevision: 'r1' }] } }],
    [LifecycleSourceDocumentEntity, { id: id(8), caseId: id(4), snapshotRevision: 'r1' }]
  ])
  const get = (type: Function, where: Record<string, unknown>) => {
    const value = records.get(type)
    return value && Object.entries(where).every(([key, wanted]) => !(key in value) || value[key] === wanted) ? value : null
  }
  const store = { requireCase: jest.fn(async () => ({})), dataSource: { manager: {}, getRepository: (type: Function) => ({ findOne: async ({ where }: { where: Record<string, unknown> }) => get(type, where), findOneByOrFail: async (where: Record<string, unknown>) => get(type, where) }) } }
  return { records, service: new DocumentEvidenceService(store as never, {} as never, {} as never) }
}
describe('Product evidence task boundary', () => {
  it('opens only a group bound to the current product execution', async () => {
    const { service } = setup()
    expect((await service.group(actor, id(9))).group).toEqual(group)
    await expect(service.group({ ...actor, execution: { ...actor.execution!, productLineId: id(55) } }, id(9))).rejects.toMatchObject({ code: 'document_evidence_group_not_found' })
    await expect(service.group({ ...actor, execution: { ...actor.execution!, operationId: id(66) } }, id(9))).rejects.toMatchObject({ code: 'document_evidence_group_stale' })
  })
  it('rejects changed source, frozen model and completed product', async () => {
    for (const update of [
      (records: ReturnType<typeof setup>['records']) => { records.get(LifecycleSourceDocumentEntity)!.snapshotRevision = 'r2' },
      (records: ReturnType<typeof setup>['records']) => { records.get(LifecycleCaseProductEntity)!.artifacts = { context: id(77) } },
      (records: ReturnType<typeof setup>['records']) => { records.get(LifecycleCaseProductEntity)!.phase = 'locked' }
    ]) {
      const { service, records } = setup(); update(records)
      await expect(service.group(actor, id(9))).rejects.toThrow()
    }
  })
  it('refuses another source before searching or issuing images', async () => {
    const { service } = setup(); const api = { issueCandidates: jest.fn() }
    await expect(service.search(actor, { groupId: id(9), sourceId: id(99), query: 'power', offset: 0 })).rejects.toMatchObject({ code: 'document_evidence_source_forbidden' })
    await expect(service.visual(actor, { groupId: id(9), sourceId: id(99), query: 'power' }, api)).rejects.toMatchObject({ code: 'document_evidence_source_forbidden' })
    expect(api.issueCandidates).not.toHaveBeenCalled()
  })
  it('does not give workers planning or engineering approval authority', async () => {
    const { service } = setup()
    await expect(service.plan(actor)).rejects.toMatchObject({ code: 'document_evidence_coordinator_required' })
    await expect(service.group({ ...actor, agentKey: 'Agent_Other' }, id(9))).rejects.toMatchObject({ code: 'document_evidence_scope_invalid' })
    await expect(service.group({ ...actor, execution: { ...actor.execution!, nodeKey: 'product-bom-lock' } }, id(9))).rejects.toMatchObject({ code: 'document_evidence_scope_invalid' })
  })
})

it('searches the product corpus without returning unrelated remaining chunks', async () => {
  const { records, service } = setup()
  records.set(DocumentBomSourceSnapshotEntity, { snapshot: { chunks: [
    { id: id(20), text: 'Automotive motor rated power 150 kW' },
    ...Array.from({ length: 100 }, (_, n) => ({ id: id(100 + n), text: 'Administrative delivery and payment information' }))
  ] } })
  const result = await service.search(actor, { groupId: id(9), query: 'power', offset: 0 })
  expect(result.retrievalMode).toBe('product_corpus')
  expect(result.chunks.map(chunk => chunk.id)).toEqual([id(20)])
  expect(result.chunks[0].evidenceReference.sourceId).toBe(id(8))
  expect((await service.search(actor, { groupId: id(9), query: 'coolant', offset: 0 })).chunks).toEqual([])
})

it('persists server-computed clause matching in worker candidates, not only in a temporary validation copy', async () => {
  const text = 'All products: Automotive motor rated power 150 kW'
  const product = { id: id(5), artifacts: { context: id(7) }, input: { lineNo: '1', sourceReferences: [{ sourceId: id(8), sourceRevision: 'r1' }] } }
  const manager = { getRepository: (entity: Function) => ({
    findOneByOrFail: async () => product,
    find: async () => [],
    findOne: async () => entity === LifecycleSourceDocumentEntity ? { id: id(8), status: 'recognized', snapshotRevision: 'r1' }
      : { snapshot: { chunks: [{ id: 'motor', text }] } }
  }) }
  const save = jest.fn(async () => ({ id: id(10) }))
  const store = { dataSource: { transaction: async (work: (m: unknown) => unknown) => work(manager) },
    requireCase: async () => ({ caseEntity: { id: id(4) }, documentCase: {} }), artifact: save }
  const service = new DocumentEvidenceService(store as never, {} as never, {} as never)
  jest.spyOn(service, 'group').mockResolvedValue({ artifact: {} as never, group })
  const result = await service.submit(actor, id(9), [{ featureKey: 'power', status: 'identified', observations: [{ featureKey: 'power', value: 150, confidence: 1,
    evidence: [{ sourceId: id(8), sourceRevision: 'r1', chunkId: 'motor', quote: '150 / rated power / kW',
      productScope: { kind: 'clause', scopeChunkId: 'motor', scopeQuote: 'All products / rated power / 150 kW', applicability: 'all_products', rationale: 'Shared automotive product clause' } }] }] }], new Map())
  expect(result.results?.[0].status).toBe('identified')
  expect(save.mock.calls[0][2]).toMatchObject({ results: [{ observations: [{ evidence: [{ quote: '150 / rated power / kW', clauseRecord: { policy: 'record_only', value: { status: 'keywords' } } }] }] }] })
})

function workerFixture(keys: string[]) {
  const assigned = { ...group, features: keys.map(key => ({ ...group.features[0], key })) }
  const records: DocumentBomArtifactEntity[] = []
  const product = { id: id(5), artifacts: { context: id(7) }, input: { sourceReferences: [] } }
  const repository = { find: async () => records, findOne: async ({ where }: { where: { id: string } }) => records.find(r => r.id === where.id), findOneByOrFail: async () => product }
  const manager = { getRepository: () => repository }
  const store = { dataSource: { manager, getRepository: () => repository, transaction: async (work: (m: unknown) => unknown) => work(manager) },
    requireCase: async () => ({ caseEntity: {}, documentCase: {} }),
    artifact: async (_tx: unknown, kind: DocumentBomArtifactEntity['kind'], payload: DocumentBomArtifactEntity['payload']) => {
      const record = Object.assign(new DocumentBomArtifactEntity(), { id: id(100 + records.length), kind, payload, revision: records.length + 1, createdAt: new Date(1_000 + records.length * 1_000) })
      records.push(record); return record
    } }
  const service = new DocumentEvidenceService(store as never, {} as never, {} as never)
  jest.spyOn(service, 'group').mockResolvedValue({ artifact: {} as never, group: assigned })
  const markReset = () => {
    records.push(Object.assign(new DocumentBomArtifactEntity(), { id: id(90), kind: 'feature_reset', payload: {}, revision: records.length + 1, createdAt: new Date(1_000 + records.length * 1_000) }))
  }
  return { service, records, markReset }
}

it('keeps assigned results when a worker also submits fields belonging to another group', async () => {
  const f = workerFixture(['power', 'cooling'])
  const receipt = await f.service.submit(actor, id(9), [
    { featureKey: 'power', status: 'no_result', reason: '汽车电机合同没有功率条款' },
    { featureKey: 'insulation', status: 'no_result', reason: '该字段属于另外一个任务组' }
  ], new Map())
  expect(receipt).toMatchObject({ pendingFeatureKeys: ['cooling'], rejectedFeatureKeys: ['insulation'] })
  expect(f.records[0].payload.results).toEqual([{ featureKey: 'power', status: 'no_result', reason: '汽车电机合同没有功率条款', observations: [] }])
})

it('reports omitted fields and applies the accumulated results after a worker repairs only the remaining field', async () => {
  const f = workerFixture(['power', 'cooling'])
  const first = await f.service.submit(actor, id(9), [{ featureKey: 'power', status: 'no_result', reason: '汽车电机合同没有功率条款' }], new Map())
  expect(first).toMatchObject({ pendingFeatureKeys: ['cooling'] })
  const repaired = await f.service.submit(actor, id(9), [{ featureKey: 'cooling', status: 'no_result', reason: '汽车电机合同没有冷却条款' }], new Map())
  expect(repaired).toMatchObject({ pendingFeatureKeys: [] })
  expect((await f.service.candidates({ ...actor, agentKey: 'Agent_BomEngineer' }, repaired.candidateId)).results.map(r => r.featureKey)).toEqual(['power', 'cooling'])
  expect((await f.service.candidates({ ...actor, agentKey: 'Agent_BomEngineer' }, first.candidateId)).results.map(r => r.featureKey)).toEqual(['power'])
})

it('does not restore field results saved before a feature reset', async () => {
  const f = workerFixture(['power', 'cooling'])
  const first = await f.service.submit(actor, id(9), [{ featureKey: 'power', status: 'no_result', reason: '汽车电机合同没有功率条款' }], new Map())
  f.markReset()
  const repaired = await f.service.submit(actor, id(9), [{ featureKey: 'cooling', status: 'no_result', reason: '汽车电机合同没有冷却条款' }], new Map())
  expect((await f.service.candidates({ ...actor, agentKey: 'Agent_BomEngineer' }, repaired.candidateId)).results.map(r => r.featureKey)).toEqual(['cooling'])
  expect((await f.service.candidates({ ...actor, agentKey: 'Agent_BomEngineer' }, first.candidateId)).results).toEqual([])
  expect(repaired.pendingFeatureKeys).toEqual(['power'])
})

it('rejects an entirely foreign field list without persisting unauthorized candidates', async () => {
  const f = workerFixture(['power'])
  await expect(f.service.submit(actor, id(9), [{ featureKey: 'insulation', status: 'no_result', reason: '该字段属于另外一个任务组' }], new Map())).rejects.toMatchObject({ code: 'document_evidence_keys_invalid', targets: ['insulation'] })
  expect(f.records).toEqual([])
})
