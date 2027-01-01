import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import type { GraphRagConfig } from '@xpert-ai/contracts'
import {
  KnowledgebaseProvisioningRuntimeCapability,
  KnowledgebaseRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type KnowledgebaseEnsureItem,
  type KnowledgebaseListItem,
  type KnowledgebaseProvisioningMetadataField,
  type KnowledgebaseProvisioningSpec,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'

import { FOUR_LAYER_NAMESPACE, hasManagedKnowledgeGuard } from './managed-knowledge-policy'

export type FourLayerKnowledgeKey = 'source' | 'requirement' | 'domain' | 'experience'
export type FourLayerKnowledgeState = 'unavailable' | 'not_initialized' | 'partial' | 'ready'

/**
 * @deprecated 已发布的 @xpert-ai/plugin-sdk@3.18.7 尚未包含 graphRag 初始化字段。
 * 宿主已支持此字段；SDK 发布对应契约后，删除此扩展并直接使用 KnowledgebaseProvisioningSpec。
 */
type ProvisioningSpec = KnowledgebaseProvisioningSpec & {
  graphRag?: Required<Pick<GraphRagConfig, 'enabled'>>
}

export interface FourLayerKnowledgeLayerStatus {
  key: FourLayerKnowledgeKey
  name: string
  scope: 'workspace' | 'organization'
  knowledgebaseId?: string
  provisioned: boolean
  connected: boolean
  documentNum: number
  chunkNum: number
  operation?: KnowledgebaseEnsureItem['operation']
  error?: string
}

export interface FourLayerKnowledgeStatus {
  state: FourLayerKnowledgeState
  connectionGuardReady?: boolean
  workspaceId?: string
  namespace: string
  provisionedCount: number
  connectedCount: number
  layers: FourLayerKnowledgeLayerStatus[]
  processorMode: 'platform_document_processor'
  recommendedProcessor: 'baidu_ocr'
}

@Injectable()
export class FourLayerKnowledgeService {
  private readonly initializing = new Map<string, Promise<FourLayerKnowledgeStatus>>()
  constructor(
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly capabilities: RuntimeCapabilityRegistry,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource
  ) {}

  async getStatus(
    workspaceId: string | null | undefined,
    connectedKnowledgebaseIds: string[],
    middlewareProviders?: readonly string[]
  ) {
    const normalizedWorkspaceId = workspaceId?.trim()
    if (!normalizedWorkspaceId) return unavailableStatus()
    const specs = fourLayerSpecs(normalizedWorkspaceId)
    const knowledgebases = await this.capabilities.require(KnowledgebaseRuntimeCapability).list({
      workspaceId: normalizedWorkspaceId,
      limit: 500
    })
    const status = buildStatus(normalizedWorkspaceId, specs, knowledgebases, connectedKnowledgebaseIds)
    if (middlewareProviders === undefined) return status
    if (!hasManagedKnowledgeGuard(middlewareProviders)) {
      return {
        ...status,
        state: 'partial' as const,
        connectionGuardReady: false,
        layers: status.layers.map((layer) => ({
          ...layer,
          error: 'knowledge_guard_required: Connect a BOM middleware with governed knowledge retrieval before initializing this Agent.'
        }))
      }
    }
    return { ...status, connectionGuardReady: true }
  }

  async initialize(input: {
    workspaceId: string
    xpertId: string
    agentKey: string
    connectedKnowledgebaseIds: string[]
    middlewareProviders?: string[]
  }): Promise<FourLayerKnowledgeStatus> {
    const key = `${input.workspaceId}:${input.xpertId}:${input.agentKey}`
    const running = this.initializing.get(key)
    if (running) return running
    const operation = this.dataSource ? this.dataSource.transaction(async manager => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`bom-four-layer:${input.workspaceId}`])
      return this.initializeMissing(input)
    }) : this.initializeMissing(input)
    this.initializing.set(key, operation)
    try { return await operation } finally { this.initializing.delete(key) }
  }

  private async initializeMissing(input: {
    workspaceId: string; xpertId: string; agentKey: string; connectedKnowledgebaseIds: string[]; middlewareProviders?: string[]
  }): Promise<FourLayerKnowledgeStatus> {
    const workspaceId = input.workspaceId.trim()
    const specs = fourLayerSpecs(workspaceId)
    const knowledgebases: Array<KnowledgebaseListItem & Partial<Pick<KnowledgebaseEnsureItem, 'key' | 'operation'>>> =
      await this.capabilities.require(KnowledgebaseRuntimeCapability).list({ workspaceId, limit: 500 })
    const before = buildStatus(workspaceId, specs, knowledgebases, input.connectedKnowledgebaseIds)
    if (!hasManagedKnowledgeGuard(input.middlewareProviders)) return { ...before, state: 'partial', connectionGuardReady: false,
      layers: before.layers.map(layer => ({ ...layer, error: 'knowledge_guard_required: Connect a BOM middleware with governed knowledge retrieval before initializing this Agent.' })) }
    if (before.state === 'ready') return { ...before, connectionGuardReady: true }
    const provisioning = this.capabilities.require(KnowledgebaseProvisioningRuntimeCapability)
    const errors = new Map<FourLayerKnowledgeKey, string>()
    for (const layer of before.layers.filter(layer => !layer.provisioned)) {
      const { scope: _scope, ...spec } = specs.find(spec => spec.key === layer.key)!
      try {
        const ensured = await provisioning.ensure({ workspaceId, namespace: FOUR_LAYER_NAMESPACE,
          inheritEmbeddingModel: true, knowledgebases: [spec] })
        knowledgebases.push(...ensured.knowledgebases)
      } catch (error) {
        errors.set(layer.key, error instanceof Error ? error.message : String(error))
      }
    }
    const provisioned = buildStatus(workspaceId, specs, knowledgebases, input.connectedKnowledgebaseIds)
    const missingConnections = provisioned.layers.filter(layer => layer.knowledgebaseId && !layer.connected)
    let connectedIds = input.connectedKnowledgebaseIds
    if (missingConnections.length) {
      try {
        const connected = await provisioning.connectAgent({ workspaceId, xpertId: input.xpertId, agentKey: input.agentKey,
          knowledgebaseIds: missingConnections.map(layer => layer.knowledgebaseId!) })
        connectedIds = [...new Set([...connectedIds, ...connected.knowledgebaseIds])]
      } catch (error) {
        for (const layer of missingConnections) errors.set(layer.key, error instanceof Error ? error.message : String(error))
      }
    }
    const status = buildStatus(workspaceId, specs, knowledgebases, connectedIds)
    return { ...status, connectionGuardReady: true, layers: status.layers.map(layer => errors.has(layer.key) ? { ...layer, error: errors.get(layer.key) } : layer) }
  }

  async ensureAgentConnected(input: {
    workspaceId: string
    xpertId: string
    agentKey: string
    connectedKnowledgebaseIds: string[]
    middlewareProviders?: string[]
  }): Promise<FourLayerKnowledgeStatus> {
    return this.initialize(input)
  }
}


function fourLayerSpecs(workspaceId: string): Array<ProvisioningSpec & {
  key: FourLayerKnowledgeKey
  scope: 'workspace' | 'organization'
}> {
  const suffix = workspaceId.slice(0, 8)
  return [
    {
      key: 'source',
      scope: 'workspace',
      name: `BOM 原始资料库 · ${suffix}`,
      description: '承载技术征询、技术协议、合同、图纸和供应商资料。文档继续使用 Xpert KnowledgeDocument 处理链，并可选择百度 OCR 文档处理器。',
      permission: 'private',
      language: 'Chinese',
      chunkSize: 1200,
      chunkOverlap: 160,
      delimiter: '\n',
      topK: 14,
      score: 0.32,
      incrementalSyncEnabled: true,
      metadataSchema: sourceMetadata()
    },
    {
      key: 'requirement',
      scope: 'workspace',
      name: `BOM 需求基线库 · ${suffix}`,
      description: '承载带证据、置信度、复核状态和版本信息的标准化需求事实，为技术 BOM 提供唯一受控输入。',
      permission: 'private',
      language: 'Chinese',
      chunkSize: 800,
      chunkOverlap: 100,
      delimiter: '\n',
      topK: 12,
      score: 0.42,
      incrementalSyncEnabled: true,
      metadataSchema: requirementMetadata()
    },
    {
      key: 'domain',
      scope: 'organization',
      graphRag: { enabled: true },
      name: `BOM 领域知识库 · ${suffix}`,
      description: '承载汽车电动机产品族、特征、标准、物料规则、参数约束和选型知识，供各角色 Agent 共享检索。',
      permission: 'organization',
      language: 'Chinese',
      chunkSize: 700,
      chunkOverlap: 80,
      delimiter: '\n',
      topK: 10,
      score: 0.48,
      incrementalSyncEnabled: true,
      metadataSchema: domainMetadata()
    },
    {
      key: 'experience',
      scope: 'organization',
      name: `BOM 经验知识库 · ${suffix}`,
      description: '承载人工修正、异常案例、映射经验和业务结果。只有审批后的学习事件才能进入可复用经验。',
      permission: 'organization',
      language: 'Chinese',
      chunkSize: 800,
      chunkOverlap: 100,
      delimiter: '\n',
      topK: 10,
      score: 0.42,
      incrementalSyncEnabled: true,
      metadataSchema: experienceMetadata()
    }
  ]
}

function buildStatus(
  workspaceId: string,
  specs: ReturnType<typeof fourLayerSpecs>,
  knowledgebases: Array<KnowledgebaseListItem & Partial<Pick<KnowledgebaseEnsureItem, 'key' | 'operation'>>>,
  connectedKnowledgebaseIds: string[]
): FourLayerKnowledgeStatus {
  const connected = new Set(connectedKnowledgebaseIds)
  const layers = specs.map((spec) => {
    const marker = managedMarker(workspaceId, spec.key)
    const item = knowledgebases.find((knowledgebase) =>
      knowledgebase.key === spec.key || knowledgebase.description?.includes(marker)
    )
    return {
      key: spec.key,
      name: item?.name || spec.name,
      scope: spec.scope,
      ...(item?.id ? { knowledgebaseId: item.id } : {}),
      provisioned: Boolean(item?.id),
      connected: Boolean(item?.id && connected.has(item.id)),
      documentNum: item?.documentNum ?? 0,
      chunkNum: item?.chunkNum ?? 0,
      ...(item?.operation ? { operation: item.operation } : {})
    }
  })
  const provisionedCount = layers.filter((layer) => layer.provisioned).length
  const connectedCount = layers.filter((layer) => layer.connected).length
  return {
    state: provisionedCount === 0
      ? 'not_initialized'
      : provisionedCount === layers.length && connectedCount === layers.length
        ? 'ready'
        : 'partial',
    workspaceId,
    namespace: FOUR_LAYER_NAMESPACE,
    provisionedCount,
    connectedCount,
    layers,
    processorMode: 'platform_document_processor',
    recommendedProcessor: 'baidu_ocr'
  }
}

function unavailableStatus(): FourLayerKnowledgeStatus {
  return {
    state: 'unavailable',
    namespace: FOUR_LAYER_NAMESPACE,
    provisionedCount: 0,
    connectedCount: 0,
    layers: [],
    processorMode: 'platform_document_processor',
    recommendedProcessor: 'baidu_ocr'
  }
}

function managedMarker(workspaceId: string, key: FourLayerKnowledgeKey) {
  return `[xpert-managed:${FOUR_LAYER_NAMESPACE};workspace:${workspaceId};key:${key}]`
}

function field(key: string, zh_Hans: string, type: KnowledgebaseProvisioningMetadataField['type'] = 'string', scope: KnowledgebaseProvisioningMetadataField['scope'] = 'document'): KnowledgebaseProvisioningMetadataField {
  return { key, label: { en_US: key, zh_Hans }, type, scope }
}

function sourceMetadata(): KnowledgebaseProvisioningMetadataField[] {
  return [
    field('bom_layer', '知识层'), field('case_no', 'Case 编号'), field('project_code', '项目编码'),
    field('customer_code', '客户编码'), field('applicability_scope', '适用范围'), field('document_type', '文档类型'), field('document_revision', '文档修订'),
    field('effective_date', '生效日期', 'datetime'), field('processor_provider', '文档处理器'),
    field('snapshot_revision', '解析快照版本')
  ]
}

function requirementMetadata(): KnowledgebaseProvisioningMetadataField[] {
  return [
    field('bom_layer', '知识层'), field('case_no', 'Case 编号'), field('requirement_key', '需求键', 'string', 'chunk'),
    field('product_family', '产品族'), field('category', '需求类别', 'string', 'chunk'), field('unit', '单位', 'string', 'chunk'),
    field('risk_level', '风险等级', 'string', 'chunk'), field('confidence', '置信度', 'number', 'chunk'),
    field('confidence_band', '置信分级', 'string', 'chunk'), field('baseline_revision', '基线版本', 'number')
  ]
}

function domainMetadata(): KnowledgebaseProvisioningMetadataField[] {
  return [
    field('bom_layer', '知识层'), field('domain_object_type', '领域对象类型'), field('product_family', '产品族'),
    field('material_category', '物料类别'), field('feature_code', '特征编码', 'string', 'chunk'),
    field('standard_no', '标准号'), field('version', '版本'), field('effective_date', '生效日期', 'datetime'),
    field('pbom_root_id', 'PBOM 根标识'), field('pbom_item_number', 'PBOM 物料号'),
    field('pbom_revision', 'PBOM 修订', 'number'), field('pbom_content_hash', 'PBOM 内容哈希'),
    field('super_bom_version_id', '超级 BOM 版本标识'), field('chunk_type', '投影块类型', 'string', 'chunk'),
    field('node_key', '组件节点键', 'string', 'chunk'), field('parent_node_key', '父装配节点键', 'string', 'chunk'),
    field('material_no', '组件物料号', 'string', 'chunk'), field('node_path', '装配路径', 'string', 'chunk'),
    field('quantity', '父装配内用量', 'number', 'chunk'), field('unit', '用量单位', 'string', 'chunk'),
    field('graph_schema', 'BOM 图谱事实规范', 'string', 'chunk'),
    field('status', '状态'), field('index_version', '检索投影版本')
  ]
}

function experienceMetadata(): KnowledgebaseProvisioningMetadataField[] {
  return [
    field('bom_layer', '知识层'), field('case_no', 'Case 编号'), field('event_type', '学习事件类型'),
    field('product_family', '产品族'), field('requirement_key', '需求键', 'string', 'chunk'),
    field('outcome', '业务结果', 'string', 'chunk'), field('training_status', '训练状态'), field('approved_by', '审批人')
  ]
}
