import { Inject, Injectable } from '@nestjs/common'
import { KnowledgebaseRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { In, type EntityManager } from 'typeorm'
import { z } from 'zod/v3'
import type { LifecycleScope } from '../../../domain/types'
import { PbomNodeEntity, PbomRootEntity, PbomSearchProjectionEntity } from '../../../infrastructure/entities'
import { FourLayerKnowledgeService } from '../../capabilities/knowledge/four-layer-knowledge.service'
import { scopedWhere } from '../../core/scope'
import { PBOM_SEARCH_PROJECTION_VERSION } from './pbom-search-projection'

export interface ComponentKnowledgeContext { workspaceId?: string | null; knowledgebaseIds: string[] }
export interface ComponentOccurrence {
  rootId: string; revision: number; contentHash: string; nodeKey: string; parentNodeKey?: string;
  knowledgebaseId: string; chunkId?: string; rank: number
}
export interface ComponentRecallResult {
  nodes: PbomNodeEntity[];
  occurrences: Map<string, ComponentOccurrence>;
  diagnostics: { status: 'not_configured' | 'available' | 'unavailable'; hitCount: number; acceptedCount: number; rejectedCount: number; truncated: boolean; warnings: string[] }
}
const anchorSchema = z.object({
  pbom_root_id: z.string().uuid(), pbom_revision: z.number().int().positive(), pbom_content_hash: z.string().min(1),
  node_key: z.string().min(1).max(180), chunk_type: z.literal('component'), index_version: z.literal(PBOM_SEARCH_PROJECTION_VERSION)
})

/** Read-only recall. Knowledge text locates candidates; scoped PBOM records remain authoritative. */
@Injectable()
export class PbomComponentRecallService {
  constructor(
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    @Inject(FourLayerKnowledgeService) private readonly knowledge: Pick<FourLayerKnowledgeService, 'getStatus'>
  ) {}

  async search(manager: EntityManager, scope: LifecycleScope, context: ComponentKnowledgeContext | undefined, query: string): Promise<ComponentRecallResult> {
    const result: ComponentRecallResult = { nodes: [], occurrences: new Map(), diagnostics: {
      status: 'not_configured', hitCount: 0, acceptedCount: 0, rejectedCount: 0, truncated: false, warnings: []
    } }
    const api = this.capabilities.get(KnowledgebaseRuntimeCapability)
    if (!api || !context?.workspaceId) {
      result.diagnostics.warnings.push('未连接组件语义索引；本次仍检索参考 BOM 和本地物料名称、编码及节点特征。')
      return result
    }
    try {
      const status = await this.knowledge.getStatus(context.workspaceId, context.knowledgebaseIds)
      const knowledgebaseId = status.layers.find(l => l.key === 'domain' && l.connected)?.knowledgebaseId
      if (!knowledgebaseId) {
        result.diagnostics.warnings.push('当前 Agent 未连接受控 Domain 知识库。')
        return result
      }
      const response = await api.search({
        tenantId: scope.tenantId, organizationId: scope.organizationId,
        knowledgebaseIds: [knowledgebaseId], query: query.slice(0, 4000), k: 60,
        retrieval: { mode: 'vector' }, source: 'bom_lifecycle_component_candidates',
        filter: { kind: 'group', operator: 'and', children: [
          { kind: 'condition', field: 'chunk.metadata.chunk_type', operator: 'eq', value: { kind: 'literal', value: 'component' } },
          { kind: 'condition', field: 'metadata.index_version', operator: 'eq', value: { kind: 'literal', value: PBOM_SEARCH_PROJECTION_VERSION } }
        ] }
      })
      result.diagnostics.status = 'available'
      result.diagnostics.hitCount = response.documents.length
      result.diagnostics.truncated = response.documents.length >= 60
      if (response.diagnostics.length) result.diagnostics.warnings.push('知识检索返回诊断信息；候选仍须回查 PBOM，有效性以节点记录为准。')
      const hits = response.documents.slice(0, 60).flatMap((document, index) => {
        const anchor = anchorSchema.safeParse(document.metadata)
        if (!anchor.success) { result.diagnostics.rejectedCount++; return [] }
        return [{ ...anchor.data, chunkId: document.id, rank: index + 1 }]
      })
      if (!hits.length) {
        result.diagnostics.warnings.push('本次组件索引未命中；请检查 PBOM 是否已完成组件索引重建，不能据此认定物料不存在。')
        return result
      }
      const ids = [...new Set(hits.map(h => h.pbom_root_id))]
      const roots = await manager.getRepository(PbomRootEntity).findBy(scopedWhere<PbomRootEntity>(scope, { id: In(ids), status: 'active' }))
      const projections = await manager.getRepository(PbomSearchProjectionEntity).findBy(scopedWhere<PbomSearchProjectionEntity>(scope, {
        rootId: In(ids), knowledgebaseId, indexVersion: PBOM_SEARCH_PROJECTION_VERSION, status: 'indexed'
      }))
      const current = hits.filter(h => {
        const root = roots.find(r => r.id === h.pbom_root_id)
        const valid = root?.revision === h.pbom_revision && root.contentHash === h.pbom_content_hash &&
          projections.some(p => p.rootId === root.id && p.rootContentHash === root.contentHash)
        if (!valid) result.diagnostics.rejectedCount++
        return valid
      })
      const nodes = current.length ? await manager.getRepository(PbomNodeEntity).findBy(current.map(h => scopedWhere<PbomNodeEntity>(scope, { rootId: h.pbom_root_id, nodeKey: h.node_key }))) : []
      for (const h of current) {
        const node = nodes.find(n => n.rootId === h.pbom_root_id && n.nodeKey === h.node_key && n.parentNodeKey)
        if (!node) { result.diagnostics.rejectedCount++; continue }
        if (result.occurrences.has(node.id)) continue
        result.nodes.push(node)
        result.occurrences.set(node.id, { rootId: node.rootId, revision: h.pbom_revision, contentHash: h.pbom_content_hash,
          nodeKey: node.nodeKey, parentNodeKey: node.parentNodeKey, knowledgebaseId, chunkId: h.chunkId, rank: h.rank })
      }
      result.diagnostics.acceptedCount = result.nodes.length
      if (result.diagnostics.rejectedCount) result.diagnostics.warnings.push('已排除失效修订、不完整索引或无法回查的节点；可重建 PBOM 索引后再检索。')
      return result
    } catch {
      result.diagnostics.status = 'unavailable'
      result.diagnostics.warnings.push('组件语义检索暂不可用，本次使用本地检索结果；不能认定全库无可用物料。')
      return result
    }
  }
}
