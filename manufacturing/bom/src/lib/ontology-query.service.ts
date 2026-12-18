import { Inject, Injectable, Optional } from '@nestjs/common'
import { IPluginConfigResolver, PLUGIN_CONFIG_RESOLVER_TOKEN } from '@xpert-ai/plugin-sdk'
import { randomUUID } from 'crypto'
import { BomDocumentIntakePluginConfig, resolveBomDocumentIntakePluginConfig } from './bom-document-intake.config'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from './constants'
import {
  dataXpertRequestHeaders,
  resolveDataXpertAccessToken,
  type DataXpertRequestScope
} from './data-xpert-request-headers'
import { BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID } from './quick-quotation/quick-quotation-ontology.manifest'
import type { QuickCostingRevisionDto, QuickQuotationProjectDetailDto } from './quick-quotation/quick-quotation.types'
import type {
  OntologyEntityMatch,
  OntologyEntityQueryResult,
  OntologyJsonObject,
  OntologyJsonValue,
  OntologyNeighborhoodResult,
  OntologyPbomRecallCandidate,
  OntologyPbomRecallRequest,
  OntologyPbomRecallResponse,
  OntologyQualityGateCheck,
  OntologyQualityGateResult,
  OntologyResourceItem,
  SimilarQuotationProject
} from './ontology-query.types'

const MAX_RECALL_RESOURCES = 20

@Injectable()
export class OntologyQueryService {
  constructor(
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver
  ) {}

  isConfigured(scope?: DataXpertRequestScope): boolean {
    return Boolean(this.resolveApiBase(this.resolveConfig(scope)))
  }

  async queryEntities(
    scope: DataXpertRequestScope,
    input: {
      resourceId: string
      intent: string
      entityTypeCode?: string
      query?: string
      partitionKey?: string
      limit?: number
    }
  ): Promise<OntologyEntityQueryResult> {
    return this.post<OntologyEntityQueryResult>(scope, '/uose/agent-tools/query-entities', {
      taskId: randomUUID(),
      resourceId: input.resourceId,
      intent: input.intent,
      scope: {
        ...(input.entityTypeCode ? { entityTypeCode: input.entityTypeCode } : {}),
        ...(input.query?.trim() ? { query: input.query.trim() } : {}),
        ...(input.partitionKey ? { partitionKey: input.partitionKey } : {}),
        limit: Math.min(Math.max(Math.trunc(input.limit ?? 50), 1), 100)
      }
    })
  }

  async getEntityNeighborhood(
    scope: DataXpertRequestScope,
    input: {
      resourceId: string
      entityTypeCode: string
      externalKey: string
      partitionKey?: string
    }
  ): Promise<OntologyNeighborhoodResult> {
    return this.post<OntologyNeighborhoodResult>(scope, '/uose/agent-tools/get-entity-neighborhood', {
      taskId: randomUUID(),
      resourceId: input.resourceId,
      ...(input.partitionKey ? { partitionKey: input.partitionKey } : {}),
      target: {
        entityTypeCode: input.entityTypeCode,
        entityRef: input.externalKey
      }
    })
  }

  async listOntologyResources(
    scope: DataXpertRequestScope,
    input: {
      definitionResourceId?: string
      businessObjectType?: string
      healthStatuses?: OntologyResourceItem['healthStatus'][]
      limit?: number
    } = {}
  ): Promise<OntologyResourceItem[]> {
    const response = await this.post<{ items: OntologyResourceItem[] }>(
      scope,
      '/uose/agent-tools/list-ontology-resources',
      {
        taskId: randomUUID(),
        ...input,
        limit: Math.min(Math.max(Math.trunc(input.limit ?? 50), 1), 100)
      }
    )
    return Array.isArray(response.items) ? response.items : []
  }

  async recallPbomCandidates(input: OntologyPbomRecallRequest): Promise<OntologyPbomRecallResponse> {
    const scope = {
      tenantId: input.tenantId,
      organizationId: input.organizationId
    }
    const configuredResourceId = input.resourceId?.trim() || this.resolveConfig(scope).defaultOntologyResourceId
    const listedResources = await this.listOntologyResources(scope, {
      definitionResourceId: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
      healthStatuses: ['ready'],
      limit: MAX_RECALL_RESOURCES
    })
    const resources: Array<{
      resourceId: string
      partitionKey?: string
      snapshotId?: string | null
    }> = listedResources
      .filter((item) => !configuredResourceId || item.resourceId === configuredResourceId)
      .flatMap((item) =>
        item.partitions?.length
          ? item.partitions.map((partition) => ({
              resourceId: item.resourceId,
              partitionKey: partition.partitionKey,
              snapshotId: partition.snapshotId
            }))
          : [{ resourceId: item.resourceId, snapshotId: item.snapshotId }]
      )
    if (resources.length === 0) {
      return {
        candidates: [],
        warnings: [
          'No ready business ontology resource was found. Publish a BOM ontology snapshot before ontology recall.'
        ]
      }
    }

    const results = await Promise.all(
      resources.slice(0, MAX_RECALL_RESOURCES).map(async (resource) => {
        const [roots, projectFeatures] = await Promise.all([
          this.queryEntities(scope, {
            resourceId: resource.resourceId,
            intent: 'Recall PBOM roots for product matching',
            entityTypeCode: 'pbom_root',
            partitionKey: resource.partitionKey,
            limit: 100
          }),
          this.queryEntities(scope, {
            resourceId: resource.resourceId,
            intent: 'Read product features associated with the PBOM selection',
            entityTypeCode: 'product_feature',
            partitionKey: resource.partitionKey,
            limit: 100
          })
        ])
        const sharedFeatures = featureMapFromEntities(projectFeatures.items)
        return roots.items.map((root) =>
          scorePbomRoot(
            root,
            resource.resourceId,
            resource.partitionKey,
            roots.snapshotId ?? resource.snapshotId,
            input,
            sharedFeatures
          )
        )
      })
    )
    const topK = Math.min(Math.max(Math.trunc(input.topK ?? 5), 1), 50)
    return {
      candidates: results
        .flat()
        .filter((candidate) => candidate.score > 0)
        .sort((left, right) => right.score - left.score)
        .slice(0, topK),
      warnings: []
    }
  }

  async evaluateQuotationQualityGate(
    scope: DataXpertRequestScope,
    input: {
      resourceId: string
      partitionKey: string
      project: QuickQuotationProjectDetailDto
      costing: QuickCostingRevisionDto
    }
  ): Promise<OntologyQualityGateResult> {
    const technical = input.project.technicalBom
    const [projectResult, featureResult, technicalResult, costingResult] = await Promise.all([
      this.queryEntities(scope, {
        resourceId: input.resourceId,
        partitionKey: input.partitionKey,
        intent: 'Validate quotation project semantic snapshot',
        entityTypeCode: 'quotation_project',
        query: input.project.id,
        limit: 5
      }),
      this.queryEntities(scope, {
        resourceId: input.resourceId,
        partitionKey: input.partitionKey,
        intent: 'Validate product feature conflicts before quotation',
        entityTypeCode: 'product_feature',
        limit: 100
      }),
      technical
        ? this.queryEntities(scope, {
            resourceId: input.resourceId,
            partitionKey: input.partitionKey,
            intent: 'Validate locked technical BOM before quotation',
            entityTypeCode: 'technical_bom_revision',
            query: technical.id,
            limit: 5
          })
        : Promise.resolve(emptyQueryResult(input.resourceId)),
      this.queryEntities(scope, {
        resourceId: input.resourceId,
        partitionKey: input.partitionKey,
        intent: 'Validate locked costing before quotation',
        entityTypeCode: 'costing_revision',
        query: input.costing.id,
        limit: 5
      })
    ])
    const snapshotId =
      projectResult.snapshotId ?? featureResult.snapshotId ?? technicalResult.snapshotId ?? costingResult.snapshotId
    const graphVersion =
      projectResult.graphVersion ??
      featureResult.graphVersion ??
      technicalResult.graphVersion ??
      costingResult.graphVersion
    const checks: OntologyQualityGateCheck[] = []
    if (!snapshotId) {
      checks.push(blocked('snapshot_missing', '尚未发布当前项目的语义快照，请先发布本体快照。'))
    }

    const projectEntity = findExact(projectResult.items, 'quotation_project', input.project.id)
    if (!projectEntity) {
      checks.push(blocked('project_missing', '语义快照中缺少当前报价项目。', 'quotation_project', input.project.id))
    } else if (readNumber(projectEntity.attributes['revision']) !== input.project.revision) {
      checks.push(
        blocked('snapshot_stale', '语义快照不是项目当前修订，请重新发布。', 'quotation_project', input.project.id)
      )
    } else {
      checks.push(passed('project_current', '项目语义快照与当前修订一致。', 'quotation_project', input.project.id))
    }

    const conflicts = featureResult.items.filter((item) => readString(item.attributes['status']) === 'conflict')
    checks.push(
      conflicts.length === 0
        ? passed('features_consistent', '产品特征不存在语义冲突。')
        : blocked('feature_conflict', `存在 ${conflicts.length} 个冲突产品特征。`)
    )

    if (!technical) {
      checks.push(blocked('technical_bom_missing', '当前项目尚未生成技术 BOM。'))
    } else {
      const entity = findExact(technicalResult.items, 'technical_bom_revision', technical.id)
      const valid =
        entity &&
        readString(entity.attributes['status']) === 'locked' &&
        (readNumber(entity.attributes['validation_error_count']) ?? 0) === 0
      checks.push(
        valid
          ? passed('technical_bom_ready', '技术 BOM 已锁定且无校验错误。', 'technical_bom_revision', technical.id)
          : blocked(
              'technical_bom_not_ready',
              '技术 BOM 在语义快照中未锁定或仍有校验错误。',
              'technical_bom_revision',
              technical.id
            )
      )
    }

    const costingEntity = findExact(costingResult.items, 'costing_revision', input.costing.id)
    const costingReady =
      costingEntity &&
      readString(costingEntity.attributes['status']) === 'locked' &&
      (readNumber(costingEntity.attributes['unpriced_count']) ?? 0) === 0
    checks.push(
      costingReady
        ? passed('costing_ready', '成本版本已锁定且不存在未定价行。', 'costing_revision', input.costing.id)
        : blocked(
            'costing_not_ready',
            '成本版本在语义快照中未锁定或仍有未定价行。',
            'costing_revision',
            input.costing.id
          )
    )

    return {
      passed: checks.every((check) => check.status === 'passed'),
      resourceId: input.resourceId,
      partitionKey: input.partitionKey,
      snapshotId,
      graphVersion,
      checks
    }
  }

  async findSimilarQuotationProjects(
    scope: DataXpertRequestScope,
    input: {
      currentProjectId: string
      currentFeatures: Record<string, string>
      topK?: number
    }
  ): Promise<SimilarQuotationProject[]> {
    const resources = await this.listOntologyResources(scope, {
      definitionResourceId: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
      businessObjectType: 'quotation_project',
      healthStatuses: ['ready'],
      limit: MAX_RECALL_RESOURCES
    })
    const candidates = resources
      .reduce<Array<{ resourceId: string; partitionKey?: string }>>((items, resource) => {
        if (resource.partitions?.length) {
          items.push(
            ...resource.partitions.map((partition) => ({
              resourceId: resource.resourceId,
              partitionKey: partition.partitionKey
            }))
          )
        } else {
          items.push({ resourceId: resource.resourceId })
        }
        return items
      }, [])
      .filter((candidate) => candidate.partitionKey !== input.currentProjectId)
      .slice(0, MAX_RECALL_RESOURCES)
    const projects = await Promise.all(
      candidates.map(async (resource): Promise<SimilarQuotationProject | undefined> => {
        const [projectResult, featureResult, pbomResult, quotationResult] = await Promise.all([
          this.queryEntities(scope, {
            resourceId: resource.resourceId,
            partitionKey: resource.partitionKey,
            intent: 'Read historical quotation project',
            entityTypeCode: 'quotation_project',
            limit: 5
          }),
          this.queryEntities(scope, {
            resourceId: resource.resourceId,
            partitionKey: resource.partitionKey,
            intent: 'Compare historical product features',
            entityTypeCode: 'product_feature',
            limit: 100
          }),
          this.queryEntities(scope, {
            resourceId: resource.resourceId,
            partitionKey: resource.partitionKey,
            intent: 'Read historically selected PBOM',
            entityTypeCode: 'pbom_root',
            limit: 5
          }),
          this.queryEntities(scope, {
            resourceId: resource.resourceId,
            partitionKey: resource.partitionKey,
            intent: 'Read historical quotation outcome',
            entityTypeCode: 'quotation_revision',
            limit: 5
          })
        ])
        const project = projectResult.items[0]
        if (!project || project.externalKey === input.currentProjectId) return undefined
        const historicalFeatures = featureMapFromEntities(featureResult.items)
        const comparison = compareFeatureMaps(input.currentFeatures, historicalFeatures)
        const pbom = pbomResult.items[0]
        const quotation = quotationResult.items[0]
        return {
          resourceId: resource.resourceId,
          partitionKey: resource.partitionKey,
          projectId: project.externalKey,
          projectNo: readString(project.attributes['project_no']),
          name: readString(project.attributes['name']) ?? project.label,
          customerName: readString(project.attributes['customer_name']),
          similarity: comparison.similarity,
          matchedFeatures: comparison.matched,
          differentFeatures: comparison.different,
          ...(pbom
            ? {
                selectedPbom: {
                  rootId: pbom.externalKey,
                  itemNumber: readString(pbom.attributes['item_number']),
                  name: readString(pbom.attributes['name'])
                }
              }
            : {}),
          ...(quotation
            ? {
                quotation: {
                  amount: readNumber(quotation.attributes['amount']),
                  total: readNumber(quotation.attributes['total']),
                  grossMarginRate: readNumber(quotation.attributes['gross_margin_rate']),
                  currency: readString(quotation.attributes['currency'])
                }
              }
            : {})
        }
      })
    )
    const topK = Math.min(Math.max(Math.trunc(input.topK ?? 5), 1), 10)
    return projects
      .filter((project): project is SimilarQuotationProject => Boolean(project))
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, topK)
  }

  private async post<T>(scope: DataXpertRequestScope, path: string, body: OntologyJsonObject): Promise<T> {
    const config = this.resolveConfig(scope)
    const apiBase = this.resolveApiBase(config)
    if (!apiBase) throw new Error('data-xpert API base URL is not configured')
    const token = resolveDataXpertAccessToken()
    const abortController = new AbortController()
    const timeout = setTimeout(() => abortController.abort(), config.timeoutMs)
    try {
      const response = await fetch(`${apiBase}${path}`, {
        method: 'POST',
        headers: dataXpertRequestHeaders(token, scope),
        signal: abortController.signal,
        body: JSON.stringify(body)
      })
      if (!response.ok) {
        const detail = await safeResponseText(response)
        throw new Error(
          `data-xpert ontology query '${path}' failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`
        )
      }
      return (await response.json()) as T
    } finally {
      clearTimeout(timeout)
    }
  }

  private resolveApiBase(config = this.resolveConfig()): string | undefined {
    const raw = config.apiBaseUrl
    if (!raw?.trim()) return undefined
    const normalized = raw.trim().replace(/\/+$/, '')
    return normalized.endsWith('/api') ? normalized : `${normalized}/api`
  }

  private resolveConfig(scope?: DataXpertRequestScope) {
    const pluginConfig =
      this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(BOM_DOCUMENT_INTAKE_PLUGIN_NAME, {
        organizationId: scope?.organizationId ?? undefined,
        defaults: {}
      }) ?? {}
    return resolveBomDocumentIntakePluginConfig(pluginConfig)
  }
}

function emptyQueryResult(resourceId: string): OntologyEntityQueryResult {
  return {
    resourceId,
    snapshotId: null,
    graphVersion: null,
    items: [],
    resolution: { status: 'not_found', scoreGap: null }
  }
}

function findExact(
  items: OntologyEntityMatch[],
  entityTypeCode: string,
  externalKey: string
): OntologyEntityMatch | undefined {
  return items.find((item) => item.entityTypeCode === entityTypeCode && item.externalKey === externalKey)
}

function featureMapFromEntities(items: OntologyEntityMatch[]): Record<string, string> {
  const features: Record<string, string> = {}
  for (const item of items) {
    const key = readString(item.attributes['feature_key'])
    const value = readString(item.attributes['normalized_value']) ?? scalarText(item.attributes['feature_value'])
    if (key && value && readString(item.attributes['status']) !== 'rejected') {
      features[normalizeToken(key)] = value
    }
  }
  return features
}

function scorePbomRoot(
  root: OntologyEntityMatch,
  resourceId: string,
  partitionKey: string | undefined,
  snapshotId: string | null | undefined,
  input: OntologyPbomRecallRequest,
  sharedFeatures: Record<string, string>
): OntologyPbomRecallCandidate {
  const rootFeatures = {
    ...sharedFeatures,
    ...readStringMap(root.attributes['product_features'])
  }
  const requested = Object.entries(input.features ?? {})
    .map(([key, value]) => [normalizeToken(key), scalarText(value)] as const)
    .filter((entry): entry is readonly [string, string] => Boolean(entry[0] && entry[1]))
  const matchedFeatures: OntologyPbomRecallCandidate['matchedFeatures'] = []
  const missingFeatures: string[] = []
  for (const [key, value] of requested) {
    const candidateValue = rootFeatures[key]
    if (!candidateValue) {
      missingFeatures.push(key)
      continue
    }
    const score = textSimilarity(value, candidateValue)
    if (score > 0) {
      matchedFeatures.push({
        key,
        requested: value,
        candidate: candidateValue,
        score
      })
    } else {
      missingFeatures.push(key)
    }
  }
  const candidateGroups = readStringArray(root.attributes['component_groups']).map(normalizeToken)
  const requestedGroups = (input.componentGroups ?? []).map(normalizeToken).filter(Boolean)
  const matchedComponentGroups = requestedGroups.filter((group) => candidateGroups.includes(group))
  const missingComponentGroups = requestedGroups.filter((group) => !candidateGroups.includes(group))
  const featureScore =
    requested.length > 0 ? matchedFeatures.reduce((total, item) => total + item.score, 0) / requested.length : 0
  const componentScore = requestedGroups.length > 0 ? matchedComponentGroups.length / requestedGroups.length : 0
  const rootText = [
    root.label,
    readString(root.attributes['item_number']),
    readString(root.attributes['name']),
    readString(root.attributes['chinese_description']),
    readString(root.attributes['product_code'])
  ]
    .filter((value): value is string => Boolean(value))
    .join(' ')
  const textScore = textSimilarity(input.productText ?? '', rootText)
  const score = roundScore(featureScore * 0.65 + componentScore * 0.2 + textScore * 0.15)
  return {
    rootId: root.externalKey,
    itemNumber: readString(root.attributes['item_number']),
    name: readString(root.attributes['name']) ?? root.label,
    chineseDescription: readString(root.attributes['chinese_description']),
    version: readString(root.attributes['version']),
    productCode: readString(root.attributes['product_code']),
    score,
    matchedFeatures,
    matchedComponentGroups,
    missingFeatures,
    missingComponentGroups,
    structureSignals: {
      nodeCount: readNumber(root.attributes['node_count']),
      componentGroupCount: candidateGroups.length
    },
    evidence: [
      {
        label: '业务本体',
        text: `${root.label} · resource=${resourceId}`,
        source: 'business_ontology'
      }
    ],
    resourceId,
    partitionKey: partitionKey ?? null,
    snapshotId
  }
}

function compareFeatureMaps(
  current: Record<string, string>,
  historical: Record<string, string>
): { similarity: number; matched: string[]; different: string[] } {
  const currentEntries = Object.entries(current)
  if (currentEntries.length === 0) {
    return { similarity: 0, matched: [], different: [] }
  }
  const matched: string[] = []
  const different: string[] = []
  let score = 0
  for (const [rawKey, value] of currentEntries) {
    const key = normalizeToken(rawKey)
    const historicalValue = historical[key]
    const itemScore = historicalValue ? textSimilarity(value, historicalValue) : 0
    score += itemScore
    if (itemScore >= 0.8) matched.push(rawKey)
    else different.push(rawKey)
  }
  return {
    similarity: roundScore(score / currentEntries.length),
    matched,
    different
  }
}

function readStringMap(value: OntologyJsonValue | undefined): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    const text = scalarText(item)
    if (text) result[normalizeToken(key)] = text
  }
  return result
}

function readStringArray(value: OntologyJsonValue | undefined): string[] {
  return Array.isArray(value) ? value.map(scalarText).filter((item): item is string => Boolean(item)) : []
}

function scalarText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function readString(value: OntologyJsonValue | undefined): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readNumber(value: OntologyJsonValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizeToken(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '')
}

function textSimilarity(left: string, right: string): number {
  const a = normalizeToken(left)
  const b = normalizeToken(right)
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.includes(b) || b.includes(a)) return 0.8
  const aTokens = new Set(a.split(/[^a-z0-9\u4e00-\u9fff]+/).filter(Boolean))
  const bTokens = new Set(b.split(/[^a-z0-9\u4e00-\u9fff]+/).filter(Boolean))
  const union = new Set([...aTokens, ...bTokens])
  if (union.size === 0) return 0
  const intersection = [...aTokens].filter((token) => bTokens.has(token)).length
  return intersection / union.size
}

function roundScore(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000
}

function blocked(
  code: string,
  message: string,
  entityTypeCode?: string,
  externalKey?: string
): OntologyQualityGateCheck {
  return { code, status: 'blocked', message, entityTypeCode, externalKey }
}

function passed(
  code: string,
  message: string,
  entityTypeCode?: string,
  externalKey?: string
): OntologyQualityGateCheck {
  return { code, status: 'passed', message, entityTypeCode, externalKey }
}

async function safeResponseText(response: Response): Promise<string> {
  try {
    return (await response.text()).trim().slice(0, 500)
  } catch {
    return ''
  }
}
