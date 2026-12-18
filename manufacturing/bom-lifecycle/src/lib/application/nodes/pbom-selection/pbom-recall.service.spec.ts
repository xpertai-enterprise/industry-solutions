jest.mock('@xpert-ai/plugin-sdk', () => ({
  KnowledgeGraphRuntimeCapability: { id: 'graph' },
  KnowledgebaseRuntimeCapability: { id: 'knowledge' }, KnowledgebaseDocumentsRuntimeCapability: { id: 'documents' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`
}))
import type { KnowledgebaseApi, RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DataSource } from 'typeorm'
import { PbomNodeFeatureEntity, PbomFeatureValueEntity, PbomNodeEntity, PbomRootEntity, PbomSearchProjectionEntity, LifecycleCaseEntity } from '../../../infrastructure/entities'
import { PBOM_SEARCH_PROJECTION_VERSION, PbomRecallService } from './pbom-recall.service'
import { buildPbomProjectionChunks, projectionDocumentKey } from './pbom-search-projection'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const root = Object.assign(new PbomRootEntity(), { id: id(1), rootExternalKey: 'AUTO-MOTOR-A', itemNumber: 'AUTO-MOTOR-A', name: '汽车驱动电机',
    productFamily: 'AUTO_MOTOR', version: 'TEST', revision: 1, contentHash: 'hash-a', superBomVersionId: id(2), superBomVersion: 'TEST-1', sourceSystem: 'workbook', status: 'active' })
  const nodes = [Object.assign(new PbomNodeEntity(), { id: id(3), rootId: root.id, nodeKey: 'root', level: 0, sortIndex: 0, itemNumber: root.itemNumber, name: root.name, quantity: 1, unit: 'SET' }),
    ...['front', 'rear'].map((key, i) => Object.assign(new PbomNodeEntity(), { id: id(4 + i), rootId: root.id, nodeKey: key, parentNodeKey: 'root', level: 1, sortIndex: i + 1, itemNumber: 'AUTO-SENSOR', name: '汽车电机热电阻', quantity: 1, unit: 'EA', attributes: {} }))]
  const features = [Object.assign(new PbomFeatureValueEntity(), { rootId: root.id, featureKey: 'product_series', featureName: '系列', normalizedValue: 'AUTO-A' })]
  const values = [Object.assign(new PbomNodeFeatureEntity(), { rootId: root.id, nodeKey: 'front', featureKey: 'sensor_type', featureName: '传感器类型', normalizedValue: 'PT100', valueSource: 'manual' })]
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds.getRepository(PbomRootEntity), 'find').mockResolvedValue([root])
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'find').mockResolvedValue(nodes)
  jest.spyOn(ds.getRepository(PbomFeatureValueEntity), 'find').mockResolvedValue(features)
  jest.spyOn(ds.getRepository(PbomNodeFeatureEntity), 'findBy').mockResolvedValue(values)
  const repo = ds.getRepository(PbomSearchProjectionEntity), records: PbomSearchProjectionEntity[] = []
  jest.spyOn(repo, 'find').mockImplementation(async () => records)
  jest.spyOn(repo, 'create').mockImplementation((v = {}) => Object.assign(new PbomSearchProjectionEntity(), v))
  const save = jest.spyOn(repo, 'save').mockImplementation(async v => {
    const row = Object.assign(new PbomSearchProjectionEntity(), v, { id: id(9) }); records.splice(0, records.length, row); return row
  })
  const write = jest.fn<ReturnType<KnowledgebaseApi['writeChunk']>, Parameters<KnowledgebaseApi['writeChunk']>>().mockImplementation(async input => ({ status: 'created', writeKey: input.writeKey, documentId: 'document' }))
  const api: KnowledgebaseApi = { writeChunk: write, deleteChunks: jest.fn(async () => ({ deletedCount: 0, knowledgebaseId: 'domain' })), list: jest.fn(async () => []), search: jest.fn(async () => ({ documents: [], diagnostics: [] })) }
  const createFolder = jest.fn(async ({ name }: { name: string; knowledgebaseId: string; parentId?: string | null }) => ({ knowledgebaseId: 'domain', folder: { id: `folder:${name}`, name } }))
  const publish = jest.fn(async () => ({ status: 'queued' }))
  const get = jest.fn(key => key.id === 'graph' ? { publish } : key.id === 'documents' ? { createFolder } : api)
  const capabilities: RuntimeCapabilityRegistry = { get, require: jest.fn(), register: jest.fn(), has: jest.fn() }
  const service = new PbomRecallService(ds, capabilities)
  const input = { scope: { tenantId: id(20), organizationId: id(21), userId: id(22) }, runtime: { xpertId: id(23), agentKey: 'Agent_Automotive', knowledgebaseIds: ['domain'], domainKnowledgebaseId: 'domain' }, rootIds: [root.id] }
  return { service, input, root, nodes, features, values, write, createFolder, save, records, api, publish, ds, capabilities }
}
it('indexes one summary and one chunk per component occurrence in a PBOM revision folder', async () => {
  const f = fixture()
  expect(await f.service.indexLibrary(f.input)).toEqual({ indexedRootCount: 1, unchangedCount: 0, warnings: [] })
  expect(f.write).toHaveBeenCalledTimes(3)
  expect(f.publish).toHaveBeenCalledTimes(1)
  expect(f.publish.mock.invocationCallOrder[0]).toBeGreaterThan(f.write.mock.invocationCallOrder[2])
  expect(f.createFolder.mock.calls.map(([v]) => v.name)).toEqual(['super-bom', 'AUTO_MOTOR', 'TEST-1', expect.stringMatching(/^AUTO-MOTOR-A-/), 'R1'])
  const chunks = f.write.mock.calls.map(([c]) => c)
  expect(chunks[0].metadata?.chunk_type).toBe('pbom')
  expect(chunks[0].text).not.toContain('PT100')
  expect(chunks[1]).toMatchObject({ metadata: { chunk_type: 'component', node_key: 'front', parent_node_key: 'root', pbom_revision: 1, index_version: PBOM_SEARCH_PROJECTION_VERSION } })
  expect(chunks[1].text).toContain('PT100')
  expect(chunks[2].text).not.toContain('PT100')
  expect(new Set(chunks.map(c => c.writeKey)).size).toBe(3)
  expect(new Set(chunks.map(c => c.document?.key)).size).toBe(1)
  expect(f.records[0]).toMatchObject({ status: 'indexed', vectorStatus: 'indexed', graphStatus: 'queued', graphSourceVersion: 'R1:hash-a', chunkCount: 3, folderId: 'folder:R1', errorMessage: null })
  expect(await f.service.indexLibrary(f.input)).toMatchObject({ unchangedCount: 1, indexedRootCount: 0 })
  expect(f.write).toHaveBeenCalledTimes(3)
})
it('defers raw structure indexing until features are saved and manual indexing is requested', async () => {
  const f = fixture()
  f.nodes[0].attributes = { pbomImportMode: 'structure_only' }
  const savedFeatures = f.features.splice(0), savedValues = f.values.splice(0)
  expect(await f.service.indexLibrary({ ...f.input, force: true })).toMatchObject({ indexedRootCount: 0, warnings: [expect.stringContaining('尚无已保存')] })
  expect(f.write).not.toHaveBeenCalled()
  expect(f.createFolder).not.toHaveBeenCalled()
  f.features.push(...savedFeatures); f.values.push(...savedValues)
  expect(await f.service.indexLibrary(f.input)).toMatchObject({ indexedRootCount: 0, warnings: [expect.stringContaining('手动索引')] })
  expect(await f.service.indexLibrary({ ...f.input, force: true })).toMatchObject({ indexedRootCount: 1 })
})
it('keeps revisions independent and never transfers root attributes into components', () => {
  const f = fixture(), next = Object.assign(new PbomRootEntity(), f.root, { id: id(100), revision: 2, contentHash: 'hash-b' })
  expect(projectionDocumentKey(next)).not.toBe(projectionDocumentKey(f.root))
  const chunks = buildPbomProjectionChunks(f.root, f.features, f.nodes, f.values)
  expect(chunks[1].text).not.toContain('product_series')
  expect(chunks[1].text).toContain('装配路径 汽车驱动电机 [root] / 汽车电机热电阻 [front]')
})
it('invalidates a prior receipt before a forced rebuild and rejects partial writes until retry succeeds', async () => {
  const f = fixture()
  await f.service.indexLibrary(f.input)
  f.write.mockResolvedValueOnce({ chunkId: 'summary', documentId: 'document' }).mockRejectedValueOnce(new Error('embedding unavailable'))
  expect(await f.service.indexLibrary({ ...f.input, force: true })).toMatchObject({ indexedRootCount: 0, warnings: [expect.stringContaining('embedding unavailable')] })
  expect(f.records[0]).toMatchObject({ status: 'failed', chunkCount: 0 })
  expect(await f.service.indexLibrary(f.input)).toMatchObject({ indexedRootCount: 1 })
  expect(f.records[0]).toMatchObject({ id: id(9), status: 'indexed', chunkCount: 3 })
})
it('does not mark a write without durable references as indexed', async () => {
  const f = fixture(); f.write.mockResolvedValue({})
  expect(await f.service.indexLibrary(f.input)).toMatchObject({ indexedRootCount: 0 })
  expect(f.records[0].status).toBe('failed')
})

it('keeps component chunks out of whole-BOM recall even if the provider ignores the filter', async () => {
  const f = fixture()
  jest.spyOn(f.api, 'search').mockResolvedValue({ documents: [{ id: 'component', pageContent: '汽车组件', metadata: { pbom_root_id: f.root.id, chunk_type: 'component' } }], diagnostics: [] })
  const result = await f.service.recall({ ...f.input, runtime: { ...f.input.runtime, requestedRetrievalMode: 'vector' }, roots: [f.root],
    candidateFeatures: f.features, caseFeatures: [], nodes: f.nodes, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(40), caseNo: 'AUTO-TEST', title: '汽车电机测试', productFamily: 'AUTO_MOTOR', revision: 1 }) })
  expect(result.knowledgebaseHits.size).toBe(0)
  expect(f.write).not.toHaveBeenCalled()
  expect(f.api.search).toHaveBeenCalledWith(expect.objectContaining({ filter: { kind: 'group', operator: 'and', children: expect.arrayContaining([
    expect.objectContaining({ field: 'chunk.metadata.chunk_type', value: { kind: 'literal', value: 'pbom' } })
  ]) } }))
})

it('paginates beyond 200 roots and retains per-root durable status', async () => {
  const f = fixture(), roots = Array.from({ length: 251 }, (_, i) => Object.assign(new PbomRootEntity(), f.root, { id: id(1000 + i), itemNumber: `AUTO-${i}` }))
  jest.spyOn(f.ds.getRepository(PbomNodeFeatureEntity), 'findBy').mockResolvedValue([])
  const read = jest.spyOn(f.ds.getRepository(PbomRootEntity), 'find').mockResolvedValueOnce(roots.slice(0, 100)).mockResolvedValueOnce(roots.slice(100, 200)).mockResolvedValueOnce(roots.slice(200))
  expect(await f.service.indexLibrary({ ...f.input, rootIds: undefined })).toMatchObject({ indexedRootCount: 251 })
  expect(read).toHaveBeenCalledTimes(3)
  expect(f.publish).toHaveBeenCalledTimes(251)
  expect(f.save.mock.calls.filter(([row]) => row.vectorStatus === 'indexed' && row.graphStatus === 'queued')).toHaveLength(251)
})
it('keeps vector indexing available when graph publication fails', async () => {
  const f = fixture(); f.publish.mockRejectedValue(new Error('graph worker unavailable'))
  expect(await f.service.indexLibrary(f.input)).toMatchObject({ indexedRootCount: 1, warnings: [expect.stringContaining('graph publication failed')] })
  expect(f.records[0]).toMatchObject({ status: 'indexed', vectorStatus: 'indexed', graphStatus: 'failed' })
})
it('refreshes graph status without indexing and rejects a different publication version', async () => {
  const f = fixture()
  await f.service.indexLibrary(f.input)
  const status = jest.fn().mockResolvedValue({ status: 'success', sourceVersion: 'R1:hash-a' })
  jest.spyOn(f.capabilities, 'get').mockReturnValue({ status } as never)
  f.write.mockClear(); f.publish.mockClear()
  await f.service.refreshGraphStatus(f.input.scope, f.root.id, f.input.runtime.xpertId, f.input.runtime.agentKey)
  expect(f.records[0].graphStatus).toBe('success')
  status.mockResolvedValue({ status: 'success', sourceVersion: 'R2:other' })
  await f.service.refreshGraphStatus(f.input.scope, f.root.id, f.input.runtime.xpertId, f.input.runtime.agentKey)
  expect(f.records[0].graphStatus).toBe('unavailable')
  expect(f.records[0].graphSourceVersion).toBe('R1:hash-a')
  expect(f.write).not.toHaveBeenCalled(); expect(f.publish).not.toHaveBeenCalled()
})
