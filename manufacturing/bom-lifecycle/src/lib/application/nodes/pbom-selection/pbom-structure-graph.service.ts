import { Inject, Injectable, Optional } from '@nestjs/common'
import { MaterialCatalogService } from '../../capabilities/master-data/material-catalog.service'
import { KnowledgeGraphRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry, type KnowledgeGraphReadResult } from '@xpert-ai/plugin-sdk'
import { type EntityManager } from 'typeorm'
import { componentGraphDiagnosticsSchema } from '../../../domain/component-selection-evidence'
import { PbomNodeEntity, PbomRootEntity, PbomSearchProjectionEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'
import { FourLayerKnowledgeService } from '../../capabilities/knowledge/four-layer-knowledge.service'
import { PBOM_SEARCH_PROJECTION_VERSION } from './pbom-search-projection'
import type { ComponentKnowledgeContext, ComponentOccurrence } from './pbom-component-recall.service'
import type { LifecycleScope } from '../../../domain/types'

export interface StructureGraphAnchor { rootId: string; nodeKey: string; materialNo: string; isRoot?: boolean }
/** Candidate discovery happens in PBOM structure recall. The graph supplies evidence only. */
@Injectable()
export class PbomStructureGraphService {
  constructor(@Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) readonly capabilities: RuntimeCapabilityRegistry,
    @Inject(FourLayerKnowledgeService) readonly knowledge: Pick<FourLayerKnowledgeService, 'getStatus'>,
    @Optional() readonly catalog?: MaterialCatalogService) {}

  async search(manager: EntityManager, scope: LifecycleScope, context: ComponentKnowledgeContext | undefined, agentKey: string, _query: string,
    target?: StructureGraphAnchor, candidates: StructureGraphAnchor[] = []) {
    const diagnostics = componentGraphDiagnosticsSchema.parse({ status: 'not_configured', truncated: false, warnings: [], sources: [], relations: [], entities: [], evidencePaths: [] })
    const result = { nodes: [] as PbomNodeEntity[], occurrences: new Map<string, ComponentOccurrence>(), diagnostics }
    const graph = this.capabilities.get(KnowledgeGraphRuntimeCapability)
    if (!graph?.queryEntities || !graph.readNeighborhood || !context?.workspaceId || !scope.xpertId || !agentKey) { diagnostics.warnings.push('graph_read_not_configured'); return result }
    try {
      const status = await this.knowledge.getStatus(context.workspaceId, context.knowledgebaseIds)
      const kb = status.layers.find(l => l.key === 'domain' && l.connected)?.knowledgebaseId
      if (!kb) { diagnostics.warnings.push('graph_knowledgebase_not_connected'); return result }
      diagnostics.status = 'available'
      const anchors = [...new Map([...(target ? [target] : []), ...candidates.slice(0, 20)].map(a => [`${a.rootId}:${a.nodeKey}`, a])).values()]
      if (!anchors.length) { diagnostics.status = 'degraded'; diagnostics.warnings.push('graph_no_located_candidates'); return result }
      const entities = new Map<string, KnowledgeGraphReadResult['entities'][number]>(), relations = new Map<string, KnowledgeGraphReadResult['relations'][number]>()
      const sources = new Map<string, KnowledgeGraphReadResult['sources'][number]>(), checkedCatalogs = new Map<string, boolean>()
      for (const anchor of anchors) {
        const path = { rootId: anchor.rootId, nodeKey: anchor.nodeKey, entityId: undefined as string | undefined, complete: true, relations: 0, warnings: [] as string[] }
        diagnostics.evidencePaths!.push(path)
        const projection = await manager.getRepository(PbomSearchProjectionEntity).findOneBy(scopedWhere<PbomSearchProjectionEntity>(scope, { rootId: anchor.rootId, knowledgebaseId: kb, indexVersion: PBOM_SEARCH_PROJECTION_VERSION, status: 'indexed' }))
        const root = await manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(scope, { id: anchor.rootId, status: 'active' }))
        if (!projection?.documentId || !root || projection.rootContentHash !== root.contentHash || projection.graphSourceVersion !== `R${root.revision}:${root.contentHash}`) {
          path.complete = false; path.warnings.push('graph_projection_not_ready'); diagnostics.status = 'degraded'; continue
        }
        const readScope = { knowledgebaseId: kb, xpertId: scope.xpertId, agentKey, sources: [{ documentId: projection.documentId, sourceVersion: projection.graphSourceVersion }] }
        const responses: KnowledgeGraphReadResult[] = []
        try {
          const found = await graph.queryEntities({ ...readScope, namespace: `PBOM:${root.id}:R${root.revision}:${anchor.isRoot ? 'Root' : `occurrence:${anchor.nodeKey}:组件`}:code`, nodeKey: anchor.materialNo, limit: 2 })
          responses.push(found)
          if (found.entities.length !== 1 || found.truncated) { path.complete = false; path.warnings.push('graph_anchor_not_unique_or_missing') }
          else {
            path.entityId = found.entities[0].id
            for (const [type, direction] of [['CONTAINS', 'incoming'], ['USES_MATERIAL', 'outgoing'], ['HAS_FEATURE', 'outgoing'], ['APPROVED_SUBSTITUTE', 'outgoing']] as const) {
              let cursor: string | undefined
              for (let page = 0; page < 2; page++) {
                const response = await graph.readNeighborhood({ ...readScope, entityIds: [path.entityId], relationTypes: [type], direction, depth: 1, limit: 10, ...(cursor ? { cursor } : {}) })
                responses.push(response); cursor = response.nextCursor
                if (!response.truncated) break
                if (!cursor || page === 1) { path.complete = false; path.warnings.push(`graph_evidence_budget:${type}`); diagnostics.truncated = true; break }
              }
            }
          }
        } catch { path.complete = false; path.warnings.push('graph_read_unavailable'); diagnostics.status = 'degraded' }
        const stale = new Set<string>()
        for (const entity of responses.flatMap(r => r.entities)) {
          const snapshotId = entity.properties['catalogSnapshotId'], contentHash = entity.properties['catalogContentHash']
          if (typeof snapshotId !== 'string' || typeof contentHash !== 'string') continue
          const key = `${snapshotId}:${contentHash}`
          if (!checkedCatalogs.has(key)) {
            try { if (!this.catalog) throw new Error('Unavailable'); await this.catalog.assertCurrent(manager, scope, [{ snapshotId, contentHash }]); checkedCatalogs.set(key, true) }
            catch { checkedCatalogs.set(key, false) }
          }
          if (!checkedCatalogs.get(key)) stale.add(entity.id)
        }
        if (stale.size) { path.complete = false; path.warnings.push('graph_material_catalog_stale') }
        const returnedSources = responses.flatMap(r => r.sources)
        for (const source of returnedSources) sources.set(source.documentId, source)
        if (returnedSources.some(s => s.status !== 'success')) { path.complete = false; path.warnings.push('graph_sources_not_current') }
        // Any source that changed during a paged read invalidates the entire evidence path.
        if (returnedSources.every(s => s.status === 'success') && !path.warnings.includes('graph_read_unavailable')) {
          for (const entity of responses.flatMap(r => r.entities)) if (!stale.has(entity.id)) entities.set(entity.id, entity)
          const unique = new Map(responses.flatMap(r => r.relations).map(r => [r.id, r]))
          for (const relation of unique.values()) if (entities.has(relation.source) && entities.has(relation.target)) { relations.set(relation.id, relation); path.relations++ }
          if (path.entityId && entities.has(path.entityId)) {
            const node = await manager.getRepository(PbomNodeEntity).findOneBy(scopedWhere<PbomNodeEntity>(scope, { rootId: root.id, nodeKey: anchor.nodeKey }))
            if (node?.parentNodeKey) { result.nodes.push(node); result.occurrences.set(node.id, { rootId: root.id, revision: root.revision, contentHash: root.contentHash, nodeKey: node.nodeKey, parentNodeKey: node.parentNodeKey, knowledgebaseId: kb, rank: result.nodes.length }) }
          }
        }
        if (!path.complete) diagnostics.status = 'degraded'
        const source = sources.get(projection.documentId)
        if (source) await manager.getRepository(PbomSearchProjectionEntity).update(scopedWhere<PbomSearchProjectionEntity>(scope, { id: projection.id }), { graphStatus: ['queued', 'running', 'success', 'failed', 'cancelled'].includes(source.status) ? source.status as PbomSearchProjectionEntity['graphStatus'] : 'unavailable' })
      }
      diagnostics.sources = [...sources.values()]
      diagnostics.entities = [...entities.values()].map(e => ({ id: e.id, name: e.name, type: e.type, ...(typeof e.properties['occurrenceNodeKey'] === 'string' ? { nodeKey: e.properties['occurrenceNodeKey'] } : {}) }))
      diagnostics.relations = [...relations.values()].map(({ source, target: end, type, documentId, documentIds }) => ({ source, target: end, type, documentId, documentIds }))
      diagnostics.warnings = [...new Set(diagnostics.evidencePaths!.flatMap(p => p.warnings))]
    } catch { diagnostics.status = 'degraded'; diagnostics.warnings.push('graph_read_unavailable') }
    return result
  }
}
