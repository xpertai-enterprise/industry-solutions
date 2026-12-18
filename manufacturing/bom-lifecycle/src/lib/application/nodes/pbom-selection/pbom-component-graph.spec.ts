jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, KnowledgeGraphRuntimeCapability: 'graph', XPERT_RUNTIME_CAPABILITIES_TOKEN: 'runtime' }))
import { DataSource } from 'typeorm'
import type { RuntimeCapabilityRegistry, KnowledgeGraphReadResult, KnowledgeGraphEntityQuery, KnowledgeGraphNeighborhoodQuery } from '@xpert-ai/plugin-sdk'
import { PbomComponentGraphService } from './pbom-component-graph.service'
import { PbomNodeEntity, PbomRootEntity, PbomSearchProjectionEntity } from '../../../infrastructure/entities'
import type { FourLayerKnowledgeService } from '../../capabilities/knowledge/four-layer-knowledge.service'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), root = Object.assign(new PbomRootEntity(), { id: id(1), revision: 2, contentHash: 'hash' })
  const projection = Object.assign(new PbomSearchProjectionEntity(), { id: id(2), rootId: root.id, documentId: id(3), knowledgebaseId: id(4), rootContentHash: 'hash', graphSourceVersion: 'R2:hash' })
  jest.spyOn(ds.getRepository(PbomSearchProjectionEntity), 'findOneBy').mockResolvedValue(projection)
  jest.spyOn(ds.getRepository(PbomSearchProjectionEntity), 'find').mockRejectedValue(new Error('Global projection pages must not seed graph retrieval'))
  jest.spyOn(ds.getRepository(PbomSearchProjectionEntity), 'update').mockResolvedValue({ affected: 1, raw: [], generatedMaps: [] })
  jest.spyOn(ds.getRepository(PbomRootEntity), 'findOneBy').mockResolvedValue(root)
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'findOneBy').mockResolvedValue(Object.assign(new PbomNodeEntity(), { id: id(7), rootId: root.id, nodeKey: 'front', parentNodeKey: 'root' }))
  const entity = { id: id(5), name: 'Front bearing', type: 'component', documentId: id(3), properties: { occurrenceNodeKey: 'front' } }
  const source = { documentId: id(3), sourceVersion: 'R2:hash', status: 'success' as const }
  const queryEntities = jest.fn<Promise<KnowledgeGraphReadResult>, [KnowledgeGraphEntityQuery]>().mockResolvedValue({ entities: [entity], relations: [], truncated: false, sources: [source] })
  const readNeighborhood = jest.fn<Promise<KnowledgeGraphReadResult>, [KnowledgeGraphNeighborhoodQuery]>().mockResolvedValue({ entities: [entity], relations: [], truncated: false, sources: [source] })
  const registry: RuntimeCapabilityRegistry = { register() { return this }, has: () => true, get<T>(): T | undefined { return undefined }, require<T>(): T { throw new Error('Not used') } }
  jest.spyOn(registry, 'get').mockReturnValue({ queryEntities, readNeighborhood })
  const getStatus = jest.fn<ReturnType<FourLayerKnowledgeService['getStatus']>, Parameters<FourLayerKnowledgeService['getStatus']>>().mockResolvedValue({ state: 'ready', namespace: 'neutral', provisionedCount: 1, connectedCount: 1, layers: [{ key: 'domain', name: 'Domain', scope: 'organization', connected: true, provisioned: true, knowledgebaseId: id(4), documentNum: 1, chunkNum: 1 }], processorMode: 'platform_document_processor', recommendedProcessor: 'baidu_ocr' })
  const service = new PbomComponentGraphService(registry, { getStatus })
  const run = (nodeKey = 'front', isRoot = false) => service.search(ds.manager, { tenantId: id(8), organizationId: id(9), xpertId: id(10) }, { workspaceId: id(11), knowledgebaseIds: [id(4)] }, 'engineer', 'Natural requirement', { rootId: root.id, nodeKey, materialNo: 'AUTO-B', isRoot })
  return { ds, root, projection, entity, source, queryEntities, readNeighborhood, service, run }
}
it.each([['front', false, 'occurrence:front:组件'], ['rear', false, 'occurrence:rear:组件'], ['root', true, 'Root']] as const)('pins the exact %s occurrence without a global 50-root gate or hub expansion', async (nodeKey, isRoot, namespace) => {
  const f = fixture(), result = await f.run(nodeKey, isRoot)
  expect(f.queryEntities).toHaveBeenCalledTimes(1)
  expect(f.queryEntities.mock.calls[0][0]).toMatchObject({ namespace: `PBOM:${f.root.id}:R2:${namespace}:code`, nodeKey: 'AUTO-B' })
  expect(f.readNeighborhood).toHaveBeenCalledWith(expect.objectContaining({ depth: 1, entityIds: [id(5)], relationTypes: ['CONTAINS'], direction: 'incoming' }))
  expect(f.readNeighborhood).toHaveBeenCalledWith(expect.objectContaining({ depth: 1, entityIds: [id(5)], relationTypes: ['USES_MATERIAL'], direction: 'outgoing' }))
  expect(result.diagnostics.status).toBe('available')
})
it('follows feature evidence continuations without letting that route consume parent/material quotas', async () => {
  const f = fixture()
  f.readNeighborhood.mockImplementation(async input => ({ entities: [f.entity], relations: [], sources: [f.source], truncated: input.relationTypes[0] === 'HAS_FEATURE' && !input.cursor, ...(input.relationTypes[0] === 'HAS_FEATURE' && !input.cursor ? { nextCursor: 'next' } : {}) }))
  const result = await f.run()
  expect(f.readNeighborhood.mock.calls.filter(([i]) => i.relationTypes[0] === 'HAS_FEATURE')).toHaveLength(2)
  expect(f.readNeighborhood.mock.calls.some(([i]) => i.cursor === 'next')).toBe(true)
  expect(result.diagnostics.truncated).toBe(false)
  expect(result.diagnostics.evidencePaths?.[0].complete).toBe(true)
})
it('reports exhausted evidence budgets, and discards a path when its source becomes stale', async () => {
  const f = fixture()
  f.readNeighborhood.mockResolvedValue({ entities: [f.entity], relations: [], truncated: true, nextCursor: 'next', sources: [f.source] })
  expect((await f.run()).diagnostics).toMatchObject({ status: 'degraded', truncated: true })
  f.readNeighborhood.mockResolvedValue({ entities: [f.entity], relations: [], truncated: false, sources: [{ ...f.source, status: 'stale' }] })
  const stale = await f.run()
  expect(stale.diagnostics.entities).toEqual([])
  expect(stale.diagnostics.evidencePaths?.[0].warnings).toContain('graph_sources_not_current')
})
