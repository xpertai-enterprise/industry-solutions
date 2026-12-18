jest.mock('@xpert-ai/plugin-sdk', () => ({
  KnowledgebaseRuntimeCapability: { id: 'knowledge' }, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities',
  pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`
}))
import type { KnowledgebaseApi, KnowledgebaseDocument, RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DataSource } from 'typeorm'
import { FourLayerKnowledgeService, type FourLayerKnowledgeStatus } from '../../capabilities/knowledge/four-layer-knowledge.service'
import { PbomNodeEntity, PbomRootEntity, PbomSearchProjectionEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'
import { PbomComponentRecallService } from './pbom-component-recall.service'
import { PBOM_SEARCH_PROJECTION_VERSION } from './pbom-search-projection'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const root = Object.assign(new PbomRootEntity(), { id: id(1), revision: 3, status: 'active', contentHash: 'current' })
  const node = Object.assign(new PbomNodeEntity(), { id: id(2), rootId: root.id, nodeKey: 'front-sensor', parentNodeKey: 'root', itemNumber: 'AUTO-TEMP-01', name: '汽车电机热电阻', unit: 'EA', attributes: { sensor_type: 'RTD-A' } })
  const rootRead = jest.spyOn(ds.getRepository(PbomRootEntity), 'findBy').mockResolvedValue([root])
  const projectionRead = jest.spyOn(ds.getRepository(PbomSearchProjectionEntity), 'findBy').mockResolvedValue([Object.assign(new PbomSearchProjectionEntity(), { rootId: root.id, rootContentHash: 'current', status: 'indexed' })])
  const nodeRead = jest.spyOn(ds.getRepository(PbomNodeEntity), 'findBy').mockResolvedValue([node])
  const document: KnowledgebaseDocument = { id: 'chunk-front', pageContent: 'This is only a retrieval hint, not authoritative specifications', metadata: {
    pbom_root_id: root.id, pbom_revision: 3, pbom_content_hash: 'current', node_key: node.nodeKey,
    chunk_type: 'component', index_version: PBOM_SEARCH_PROJECTION_VERSION, attributes: { sensor_type: 'INVENTED' }
  } }
  const search = jest.fn<ReturnType<KnowledgebaseApi['search']>, Parameters<KnowledgebaseApi['search']>>().mockResolvedValue({ documents: [document], diagnostics: [] })
  const api: KnowledgebaseApi = { search, list: jest.fn(), writeChunk: jest.fn(), deleteChunks: jest.fn() }
  const capabilities: RuntimeCapabilityRegistry = { get: jest.fn().mockReturnValue(api), require: jest.fn(), has: jest.fn(), register: jest.fn() }
  const status: FourLayerKnowledgeStatus = { state: 'ready', workspaceId: 'workspace', namespace: 'test', provisionedCount: 1, connectedCount: 1,
    processorMode: 'platform_document_processor', recommendedProcessor: 'baidu_ocr',
    layers: [{ key: 'domain', name: '汽车领域库', scope: 'organization', knowledgebaseId: 'domain', provisioned: true, connected: true, documentNum: 1, chunkNum: 3 }] }
  const knowledge: Pick<FourLayerKnowledgeService, 'getStatus'> = { getStatus: jest.fn(async () => status) }
  const service = new PbomComponentRecallService(capabilities, knowledge)
  const scope = { tenantId: id(10), organizationId: id(11), userId: id(12) }
  const run = () => service.search(ds.manager, scope, { workspaceId: 'workspace', knowledgebaseIds: ['domain'] }, '汽车电机温度传感器 RTD-A')
  return { ds, service, scope, root, node, document, rootRead, projectionRead, nodeRead, search, api, status, run }
}
it('uses only the connected Domain KB and rehydrates semantic hits from scoped current PBOM records', async () => {
  const f = fixture(), result = await f.run()
  expect(result.nodes).toEqual([f.node])
  expect(result.nodes[0].attributes.sensor_type).toBe('RTD-A')
  expect(result.occurrences.get(f.node.id)).toMatchObject({ rootId: f.root.id, revision: 3, nodeKey: 'front-sensor', chunkId: 'chunk-front', knowledgebaseId: 'domain' })
  expect(result.diagnostics).toMatchObject({ status: 'available', acceptedCount: 1 })
  expect(f.search).toHaveBeenCalledWith(expect.objectContaining({ tenantId: f.scope.tenantId, organizationId: f.scope.organizationId, knowledgebaseIds: ['domain'], retrieval: { mode: 'vector' },
    filter: { kind: 'group', operator: 'and', children: expect.arrayContaining([expect.objectContaining({ field: 'chunk.metadata.chunk_type', value: { kind: 'literal', value: 'component' } })]) } }))
  expect(f.nodeRead).toHaveBeenCalledWith([scopedWhere<PbomNodeEntity>(f.scope, { rootId: f.root.id, nodeKey: 'front-sensor' })])
  expect(f.api.writeChunk).not.toHaveBeenCalled()
})
it.each(['stale_revision', 'stale_hash', 'not_indexed', 'inactive_or_other_scope', 'missing_node', 'root_chunk'])(
  'excludes %s evidence without promoting it to a candidate', async kind => {
    const f = fixture()
    if (kind === 'stale_revision') f.document.metadata!.pbom_revision = 2
    if (kind === 'stale_hash') f.document.metadata!.pbom_content_hash = 'old'
    if (kind === 'not_indexed') f.projectionRead.mockResolvedValue([])
    if (kind === 'inactive_or_other_scope') f.rootRead.mockResolvedValue([])
    if (kind === 'missing_node') f.nodeRead.mockResolvedValue([])
    if (kind === 'root_chunk') f.document.metadata!.chunk_type = 'pbom'
    const result = await f.run()
    expect(result.nodes).toEqual([])
    expect(result.diagnostics.rejectedCount).toBe(1)
  }
)
it('reports unavailable and unconnected retrieval without claiming global absence', async () => {
  const f = fixture(); f.search.mockRejectedValue(new Error('embedding service unavailable'))
  expect((await f.run()).diagnostics).toMatchObject({ status: 'unavailable', warnings: [expect.stringContaining('不能认定全库')] })
  f.status.layers[0].connected = false; f.search.mockClear()
  expect((await f.run()).diagnostics.status).toBe('not_configured')
  expect(f.search).not.toHaveBeenCalled()
})
it('preserves separate occurrences of the same material', async () => {
  const f = fixture(), rear = Object.assign(new PbomNodeEntity(), f.node, { id: id(3), nodeKey: 'rear-sensor' })
  f.search.mockResolvedValue({ documents: [f.document, { ...f.document, id: 'chunk-rear', metadata: { ...f.document.metadata, node_key: 'rear-sensor' } }], diagnostics: [] })
  f.nodeRead.mockResolvedValue([f.node, rear])
  expect((await f.run()).nodes.map(n => n.nodeKey)).toEqual(['front-sensor', 'rear-sensor'])
})
