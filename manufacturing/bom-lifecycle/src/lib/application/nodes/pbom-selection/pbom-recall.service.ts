import { buildPbomGraphPublication } from './pbom-graph-publication'
import { PbomNodeFeatureEntity } from '../../../infrastructure/entities/pbom-document.entities'
import { buildPbomProjectionChunks, PBOM_SEARCH_PROJECTION_VERSION, projectionDocumentKey, projectionFolderIdentity, projectionWriteKeyPrefix } from './pbom-search-projection'
export { PBOM_SEARCH_PROJECTION_VERSION } from './pbom-search-projection'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { MaterialCatalogService } from '../../capabilities/master-data/material-catalog.service'
import type { CatalogMaterialRecord } from '../../../domain/material-catalog'
import { InjectDataSource } from '@nestjs/typeorm'
import {
  KnowledgebaseRuntimeCapability,
  KnowledgeGraphRuntimeCapability,
  KnowledgebaseDocumentsRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type KnowledgebaseApi,
  type KnowledgebaseDocument,
  type KnowledgebaseDocumentsApi,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { DataSource, In, MoreThan } from 'typeorm'
import { lifecycleArtifactName } from '../../../constants'
import {
  buildPbomExactTerms,
  scorePbomExactRecall,
  type PbomRecallHit,
  type PbomRecallProvider
} from '../../../domain/pbom-recall'
import type { JsonObject, JsonValue, LifecycleScope } from '../../../domain/types'
import {
  CaseFeatureItemEntity,
  LifecycleCaseEntity,
  PbomFeatureValueEntity,
  PbomNodeEntity,
  PbomRootEntity,
  PbomSearchProjectionEntity,
  RequirementItemEntity
} from '../../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../core/scope'

const LEGACY_PBOM_PROJECTION_PREFIX = 'pbom_revision_projection:v1:'

export interface PbomRecallRuntime {
  workspaceId?: string
  xpertId?: string
  agentKey?: string
  knowledgebaseIds?: string[]
  domainKnowledgebaseId?: string
  requestedRetrievalMode?: 'vector' | 'hybrid'
}

export interface PbomRecallResult {
  availableProviders: PbomRecallProvider[]
  exactHits: Map<string, PbomRecallHit>
  knowledgebaseHits: Map<string, PbomRecallHit>
  technicalNoticeIdentityHints: {
    itemNumbers: string[]
    versions: string[]
    productFamilies: string[]
  }
  retrievalMode?: 'vector' | 'hybrid'
  warnings: string[]
  trace: JsonObject
}

@Injectable()
export class PbomRecallService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    @Optional() private readonly catalog?: MaterialCatalogService
  ) {}

  /** Refresh durable job status without writing chunks or rebuilding a graph. */
  async refreshGraphStatus(scope: LifecycleScope, rootId: string, xpertId: string, agentKey: string) {
    const graph = this.capabilities.get(KnowledgeGraphRuntimeCapability)
    if (!graph?.status) return
    const repository = this.dataSource.getRepository(PbomSearchProjectionEntity)
    const rows = await repository.find({ where: scopedWhere<PbomSearchProjectionEntity>(scope, { rootId, indexVersion: PBOM_SEARCH_PROJECTION_VERSION }) })
    for (const row of rows) {
      if (!row.documentId) continue
      try {
        const status = await graph.status({ knowledgebaseId: row.knowledgebaseId, documentId: row.documentId, xpertId, agentKey })
        row.graphStatus = status && status.sourceVersion === row.graphSourceVersion ? status.status : 'unavailable'
      } catch { row.graphStatus = 'unavailable' }
      await repository.save(row)
    }
  }

  async indexLibrary(input: { scope: LifecycleScope; runtime?: PbomRecallRuntime; rootIds?: string[]; force?: boolean }) {
    const api = this.capabilities.get(KnowledgebaseRuntimeCapability)
    const documentsApi = this.capabilities.get(KnowledgebaseDocumentsRuntimeCapability)
    const knowledgebaseId = input.runtime?.domainKnowledgebaseId?.trim()
    if (!api || !documentsApi || !knowledgebaseId) {
      return {
        indexedRootCount: 0,
        unchangedCount: 0,
        warnings: [!api
          ? 'Xpert knowledgebase runtime capability is unavailable; PBOM search projection indexing was skipped.'
          : !documentsApi
            ? 'Xpert knowledgebase document runtime capability is unavailable; PBOM folder projection indexing was skipped.'
            : 'The managed Domain KB is not connected; PBOM search projection indexing was skipped.']
      }
    }
    const where = scopedWhere<PbomRootEntity>(input.scope, {
      status: 'active',
      ...(input.rootIds?.length ? { id: In(input.rootIds) } : {})
    })
    const result = { indexedRootCount: 0, unchangedCount: 0, warnings: [] as string[] }
    let cursor: string | undefined
    for (;;) {
      const roots = await this.dataSource.getRepository(PbomRootEntity).find({
        where: { ...where, ...(cursor ? { id: input.rootIds?.length ? In(input.rootIds.filter(id => id > cursor!)) : MoreThan(cursor) } : {}) },
        order: { id: 'ASC' }, take: 100
      })
      if (!roots.length) break
      const rootIds = roots.map(root => root.id)
      const [features, nodes] = await Promise.all([
        this.dataSource.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(input.scope, { rootId: In(rootIds) }) }),
        this.dataSource.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(input.scope, { rootId: In(rootIds) }), order: { rootId: 'ASC', sortIndex: 'ASC' } })
      ])
      const page = await this.ensureProjections({ roots, features, nodes, scope: input.scope, runtime: input.runtime, knowledgebaseId, api, documentsApi, force: input.force })
      result.indexedRootCount += page.indexedRootCount; result.unchangedCount += page.unchangedCount; result.warnings.push(...page.warnings)
      const last = roots[roots.length - 1].id
      if (cursor && last <= cursor) throw new Error('PBOM index cursor did not advance')
      cursor = last
      if (roots.length < 100) break
    }
    return result
  }

  async recall(input: {
    caseEntity: LifecycleCaseEntity
    roots: PbomRootEntity[]
    caseFeatures: CaseFeatureItemEntity[]
    candidateFeatures: PbomFeatureValueEntity[]
    nodes: PbomNodeEntity[]
    scope: LifecycleScope
    runtime?: PbomRecallRuntime
  }): Promise<PbomRecallResult> {
    const identityRequirements = input.caseEntity.flowTemplateKey === 'technical_notice_bom_change' && input.caseEntity.baselineId
      ? await this.dataSource.getRepository(RequirementItemEntity).find({
        where: scopedWhere<RequirementItemEntity>(input.scope, { caseId: input.caseEntity.id, baselineId: input.caseEntity.baselineId, status: 'confirmed' }),
        order: { requirementKey: 'ASC' }
      }).then((items) => items.filter((item) => ['pbom_item_number', 'pbom_version', 'product_family'].includes(item.requirementKey.trim().toLowerCase())))
      : []
    const technicalNoticeIdentityHints = {
      itemNumbers: identityValues(identityRequirements, 'pbom_item_number'),
      versions: identityValues(identityRequirements, 'pbom_version'),
      productFamilies: identityValues(identityRequirements, 'product_family')
    }
    const terms = buildPbomExactTerms({
      caseNo: input.caseEntity.caseNo,
      title: input.caseEntity.title,
      productFamily: input.caseEntity.productFamily,
      featureValues: input.caseFeatures
        .filter((item) => item.status === 'confirmed')
        .map((item) => item.normalizedValue)
        .concat(technicalNoticeIdentityHints.itemNumbers, technicalNoticeIdentityHints.versions, technicalNoticeIdentityHints.productFamilies)
    })
    const exactHits = rankExactHits(input.roots, input.candidateFeatures, terms)
    const warnings: string[] = []
    const availableProviders: PbomRecallProvider[] = ['feature', 'exact']
    const knowledgebaseHits = new Map<string, PbomRecallHit>()
    const api = this.capabilities.get(KnowledgebaseRuntimeCapability)
    const documentsApi = this.capabilities.get(KnowledgebaseDocumentsRuntimeCapability)
    const knowledgebaseId = input.runtime?.domainKnowledgebaseId?.trim()
    let retrievalMode: 'vector' | 'hybrid' | undefined
    let indexedRootCount = 0
    let unchangedProjectionCount = 0
    let recalledDocumentCount = 0
    let retrievalDiagnostics: JsonValue = []

    if (!api) {
      warnings.push('Xpert knowledgebase runtime capability is unavailable; Feature and exact recall were used.')
    } else if (!knowledgebaseId) {
      warnings.push('The managed Domain KB is not connected to this Agent; Feature and exact recall were used.')
    } else {
      retrievalMode = await resolveRetrievalMode(api, input.runtime, knowledgebaseId, warnings)
      // Recall is read-only. Administrators explicitly rebuild indexes; per-root receipts retain restart progress.
      const query = buildKnowledgeQuery(input.caseEntity, input.caseFeatures)
      try {
        const rawResult: unknown = await api.search({
          tenantId: input.scope.tenantId,
          organizationId: input.scope.organizationId,
          knowledgebaseIds: [knowledgebaseId],
          query,
          k: Math.min(80, Math.max(12, input.roots.length * 3)),
          filter: projectionFilter(),
          retrieval: { mode: retrievalMode },
          source: lifecycleArtifactName('pbom_multi_recall'),
          requestId: `${input.caseEntity.id}:${input.caseEntity.revision}:${PBOM_SEARCH_PROJECTION_VERSION}`
        })
        const result = normalizeKnowledgeSearchResult(rawResult)
        recalledDocumentCount = result.documents.length
        retrievalDiagnostics = { diagnosticCount: result.diagnosticCount }
        mergeKnowledgebaseHits(knowledgebaseHits, result.documents, new Set(input.roots.map((root) => root.id)))
        availableProviders.push('knowledgebase')
      } catch (error) {
        warnings.push(`Domain KB recall failed and was degraded to Feature + exact recall: ${errorMessage(error)}`)
      }
    }

    return {
      availableProviders,
      exactHits,
      knowledgebaseHits,
      technicalNoticeIdentityHints,
      retrievalMode,
      warnings,
      trace: {
        projectionVersion: PBOM_SEARCH_PROJECTION_VERSION,
        queryTerms: terms.slice(0, 40),
        technicalNoticeIdentityHintCount: technicalNoticeIdentityHints.itemNumbers.length
          + technicalNoticeIdentityHints.versions.length
          + technicalNoticeIdentityHints.productFamilies.length,
        domainKnowledgebaseId: knowledgebaseId ?? null,
        requestedRetrievalMode: input.runtime?.requestedRetrievalMode ?? 'hybrid',
        effectiveRetrievalMode: retrievalMode ?? null,
        indexedRootCount,
        unchangedProjectionCount,
        recalledDocumentCount,
        knowledgebaseHitCount: knowledgebaseHits.size,
        retrievalDiagnostics
      }
    }
  }

  private async ensureProjections(input: {
    roots: PbomRootEntity[]
    features: PbomFeatureValueEntity[]
    nodes: PbomNodeEntity[]
    scope: LifecycleScope
    runtime?: PbomRecallRuntime
    knowledgebaseId: string
    api: KnowledgebaseApi
    documentsApi: Pick<KnowledgebaseDocumentsApi, 'createFolder'>
    force?: boolean
  }) {
    const warnings: string[] = []
    const runtime = input.runtime
    if (!runtime?.xpertId || !runtime.agentKey) {
      warnings.push('PBOM projection indexing requires an Agent host identity; existing Domain KB projections were searched without reindexing.')
      return { indexedRootCount: 0, unchangedCount: 0, warnings }
    }
    const targetKnowledgebaseIds = uniqueStrings([...(runtime.knowledgebaseIds ?? []), input.knowledgebaseId])
    try {
      await input.api.deleteChunks({
        xpertId: runtime.xpertId,
        agentKey: runtime.agentKey,
        knowledgebaseIds: targetKnowledgebaseIds,
        knowledgebaseId: input.knowledgebaseId,
        writeKeyPrefix: LEGACY_PBOM_PROJECTION_PREFIX,
        deleteDocumentIfEmpty: true
      })
    } catch (error) {
      warnings.push(`Legacy PBOM projection cleanup failed and indexing continued: ${errorMessage(error)}`)
    }
    const repository = this.dataSource.getRepository(PbomSearchProjectionEntity)
    const existing = input.roots.length ? await repository.find({
      where: scopedWhere<PbomSearchProjectionEntity>(input.scope, {
        rootId: In(input.roots.map((root) => root.id)),
        knowledgebaseId: input.knowledgebaseId,
        indexVersion: PBOM_SEARCH_PROJECTION_VERSION
      })
    }) : []
    let indexedRootCount = 0
    let unchangedCount = 0
    for (const root of input.roots) {
      let projection = existing.find((item) => item.rootId === root.id)
      if (!input.force && projection?.status === 'indexed' && projection.rootContentHash === root.contentHash) {
        const graph = this.capabilities.get(KnowledgeGraphRuntimeCapability)
        if (projection.documentId && graph?.status) {
          try {
            const status = await graph.status({ knowledgebaseId: input.knowledgebaseId, documentId: projection.documentId, xpertId: runtime.xpertId, agentKey: runtime.agentKey })
            projection.graphStatus = status?.status ?? 'unavailable'
            projection.graphSourceVersion = status?.sourceVersion
            projection.graphPublicationId = status?.publicationId
            await repository.save(projection)
          } catch { projection.graphStatus = 'unavailable'; await repository.save(projection) }
        }
        unchangedCount += 1
        continue
      }
      const rootNodes = input.nodes.filter(n => n.rootId === root.id)
      const rootFeatures = input.features.filter(f => f.rootId === root.id)
      const rawImport = rootNodes.some(n => n.level === 0 && n.attributes?.['pbomImportMode'] === 'structure_only')
      if (rawImport && !input.force) {
        warnings.push(`PBOM ${root.itemNumber} 已设置为手动索引；请在 Agent 提取并复核特征后手动建立知识索引。`)
        continue
      }
      try {
        const nodeFeatures = await this.dataSource.getRepository(PbomNodeFeatureEntity).findBy(scopedWhere<PbomNodeFeatureEntity>(input.scope, { rootId: root.id }))
        if (rawImport && !rootFeatures.length && !nodeFeatures.length) {
          warnings.push(`PBOM ${root.itemNumber} 尚无已保存的特征值，本次跳过索引；请先提取并复核特征。`)
          continue
        }
        // Invalidate a previous receipt before rebuilding, so partial writes cannot be served as a complete index.
        projection = await repository.save(repository.create({ ...(projection ?? {}), ...scopedColumns(input.scope), rootId: root.id,
          knowledgebaseId: input.knowledgebaseId, indexVersion: PBOM_SEARCH_PROJECTION_VERSION, rootContentHash: root.contentHash,
          status: 'failed', vectorStatus: 'building', graphStatus: 'unavailable', chunkCount: 0, errorMessage: 'Index rebuild in progress' }))
        const folder = await ensureProjectionFolder(input.documentsApi, input.knowledgebaseId, root)
        const documentKey = projectionDocumentKey(root)
        await input.api.deleteChunks({
          xpertId: runtime.xpertId,
          agentKey: runtime.agentKey,
          knowledgebaseIds: targetKnowledgebaseIds,
          knowledgebaseId: input.knowledgebaseId,
          writeKeyPrefix: projectionWriteKeyPrefix(root.id),
          documentKey
        })
        const chunks = buildPbomProjectionChunks(root, rootFeatures, rootNodes, nodeFeatures)
        let documentId: string | undefined
        for (const chunk of chunks) {
          const result = await input.api.writeChunk({
            xpertId: runtime.xpertId, agentKey: runtime.agentKey,
            knowledgebaseIds: targetKnowledgebaseIds, knowledgebaseId: input.knowledgebaseId,
            ...chunk, metadata: { ...chunk.metadata, folder_path: folder.path },
            document: {
              key: documentKey, name: `${root.itemNumber} · R${root.revision}`, parentId: folder.id,
              metadata: {
                bom_layer: 'domain', domain_object_type: 'pbom_revision_projection',
                pbom_root_id: root.id, pbom_item_number: root.itemNumber, pbom_revision: root.revision,
                pbom_content_hash: root.contentHash, super_bom_version_id: root.superBomVersionId,
                super_bom_family_code: root.productFamily, folder_path: folder.path,
                index_version: PBOM_SEARCH_PROJECTION_VERSION, graphSource: { mode: 'structured' }
              }
            }
          })
          if (!result.documentId || (!result.chunkId && result.writeKey !== chunk.writeKey)) throw new Error('PBOM chunk write returned no durable chunk/document reference')
          documentId = result.documentId
        }
        projection = await repository.save(repository.create({ ...projection, documentId, status: 'indexed', vectorStatus: 'indexed', chunkCount: chunks.length }))
        const graph = this.capabilities.get(KnowledgeGraphRuntimeCapability)
        const identities = new Map<string, CatalogMaterialRecord>()
        for (const node of rootNodes) {
          const namespace = node.attributes?.['materialNamespace'], version = node.attributes?.['materialVersion']
          const plant = node.attributes?.['sourcePlant'] ?? rootNodes.find(n => n.level === 0)?.attributes?.['sourcePlant']
          if (!this.catalog || typeof namespace !== 'string' || typeof version !== 'string' || typeof plant !== 'string') continue
          const material = await this.catalog.exactIdentity(this.dataSource.manager, input.scope, { namespace, version, plant, materialNo: node.itemNumber })
          if (material) identities.set(node.nodeKey, material)
        }
        const publication = buildPbomGraphPublication(root, rootNodes, rootFeatures, nodeFeatures, chunks, identities)
        let graphStatus: PbomSearchProjectionEntity['graphStatus'] = 'unavailable'
        let graphPublicationId: string | undefined
        try {
          if (!graph || !documentId) throw new Error('Structured graph publication capability is unavailable')
          const published = await graph.publish({ knowledgebaseId: input.knowledgebaseId, documentId, xpertId: runtime.xpertId, agentKey: runtime.agentKey, ...publication })
          graphStatus = published.status; graphPublicationId = published.publicationId
        } catch (error) { graphStatus = 'failed'; warnings.push(`PBOM ${root.itemNumber} graph publication failed: ${errorMessage(error)}`) }
        await repository.save(repository.create({
          ...(projection ?? {}),
          ...scopedColumns(input.scope),
          rootId: root.id,
          knowledgebaseId: input.knowledgebaseId,
          indexVersion: PBOM_SEARCH_PROJECTION_VERSION,
          rootContentHash: root.contentHash,
          status: 'indexed', vectorStatus: 'indexed', graphStatus, graphSourceVersion: publication.sourceVersion, graphPublicationId,
          chunkCount: chunks.length,
          documentId,
          folderId: folder.id,
          folderPath: folder.path,
          errorMessage: null,
          indexedAt: new Date()
        }))
        indexedRootCount += 1
      } catch (error) {
        const message = errorMessage(error)
        warnings.push(`PBOM ${root.itemNumber} projection indexing failed: ${message}`)
        await repository.save(repository.create({
          ...(projection ?? {}),
          ...scopedColumns(input.scope),
          rootId: root.id,
          knowledgebaseId: input.knowledgebaseId,
          indexVersion: PBOM_SEARCH_PROJECTION_VERSION,
          rootContentHash: root.contentHash,
          status: 'failed', vectorStatus: 'failed', graphStatus: 'unavailable',
          chunkCount: 0,
          errorMessage: message,
          indexedAt: undefined
        }))
      }
    }
    return { indexedRootCount, unchangedCount, warnings }
  }
}

function rankExactHits(roots: PbomRootEntity[], features: PbomFeatureValueEntity[], terms: string[]) {
  const scored = roots.map((root) => {
    const rootFeatures = features.filter((item) => item.rootId === root.id)
    const result = scorePbomExactRecall(terms, [
      root.rootExternalKey, root.itemNumber, root.name, root.description, root.productFamily,
      ...rootFeatures.flatMap((item) => [item.featureKey, item.featureName, item.normalizedValue])
    ])
    return { rootId: root.id, ...result }
  }).filter((item) => item.score > 0).sort((left, right) => right.score - left.score || left.rootId.localeCompare(right.rootId))
  return new Map(scored.map((item, index) => [item.rootId, {
    provider: 'exact' as const,
    rank: index + 1,
    score: item.score,
    evidence: [{ type: 'exact_alias', matchedTerms: item.matchedTerms }]
  }]))
}

function identityValues(items: RequirementItemEntity[], requirementKey: string): string[] {
  return [...new Set(items
    .filter((item) => item.requirementKey.trim().toLowerCase() === requirementKey)
    .flatMap((item) => typeof item.normalizedValue === 'string' || typeof item.normalizedValue === 'number'
      ? [String(item.normalizedValue).trim()]
      : [])
    .filter(Boolean))]
}

async function resolveRetrievalMode(
  api: KnowledgebaseApi,
  runtime: PbomRecallRuntime | undefined,
  knowledgebaseId: string,
  warnings: string[]
): Promise<'vector' | 'hybrid'> {
  const requested = runtime?.requestedRetrievalMode ?? 'hybrid'
  if (requested === 'vector') return 'vector'
  try {
    const knowledgebases = await api.list({ workspaceId: runtime?.workspaceId, limit: 500 })
    const selected = knowledgebases.find((item) => item.id === knowledgebaseId)
    if (selected?.graphRag?.enabled && selected.graphStatus === 'ready') return 'hybrid'
  } catch (error) {
    warnings.push(`Unable to inspect Domain KB GraphRAG state: ${errorMessage(error)}`)
  }
  warnings.push('Domain KB GraphRAG is not ready; hybrid retrieval was degraded to vector retrieval.')
  return 'vector'
}

function buildKnowledgeQuery(caseEntity: LifecycleCaseEntity, features: CaseFeatureItemEntity[]) {
  const featureLines = features
    .filter((item) => item.status === 'confirmed' && item.normalizedValue !== null)
    .map((item) => `${item.featureName || item.featureKey}: ${displayValue(item.normalizedValue)}${item.unit ? ` ${item.unit}` : ''}`)
  return [
    '标准 PBOM 需求匹配',
    `Case: ${caseEntity.caseNo} ${caseEntity.title}`,
    caseEntity.productFamily ? `产品族: ${caseEntity.productFamily}` : undefined,
    ...featureLines
  ].filter((item): item is string => Boolean(item)).join('\n').slice(0, 12_000)
}

function projectionFilter(): NonNullable<Parameters<KnowledgebaseApi['search']>[0]['filter']> {
  return { kind: 'group', operator: 'and', children: [
    { kind: 'condition', field: 'metadata.domain_object_type', operator: 'eq', value: { kind: 'literal', value: 'pbom_revision_projection' } },
    { kind: 'condition', field: 'chunk.metadata.chunk_type', operator: 'eq', value: { kind: 'literal', value: 'pbom' } }
  ] }
}

function mergeKnowledgebaseHits(target: Map<string, PbomRecallHit>, documents: KnowledgebaseDocument[], allowedRootIds: Set<string>) {
  documents.forEach((document, index) => {
    if (document.metadata?.['chunk_type'] === 'component') return
    const rootId = metadataString(document.metadata, ['pbom_root_id', 'pbomRootId', 'rootId'])
    if (!rootId || !allowedRootIds.has(rootId)) return
    const rank = index + 1
    const score = knowledgeScore(document.metadata, rank, documents.length)
    const current = target.get(rootId)
    const evidence: JsonObject = {
      type: 'knowledgebase_chunk',
      chunkId: document.id ?? null,
      chunkType: metadataString(document.metadata, ['chunk_type', 'chunkType']) ?? null,
      score,
      excerpt: document.pageContent.slice(0, 800)
    }
    if (!current) {
      target.set(rootId, { provider: 'knowledgebase', rank, score, evidence: [evidence] })
      return
    }
    current.rank = Math.min(current.rank, rank)
    current.score = Math.max(current.score, score)
    current.evidence = [...(current.evidence ?? []), evidence].slice(0, 6)
  })
}

async function ensureProjectionFolder(api: Pick<KnowledgebaseDocumentsApi, 'createFolder'>, knowledgebaseId: string, root: PbomRootEntity) {
  const rootFolder = await api.createFolder({ knowledgebaseId, name: 'super-bom', parentId: null })
  const familyName = safeFolderName(root.productFamily, 'unknown-family')
  const familyFolder = await api.createFolder({ knowledgebaseId, name: familyName, parentId: rootFolder.folder.id })
  const versionName = safeFolderName(root.superBomVersion, 'unknown-version')
  const versionFolder = await api.createFolder({ knowledgebaseId, name: versionName, parentId: familyFolder.folder.id })
  const bomName = safeFolderName(projectionFolderIdentity(root), root.id)
  const bomFolder = await api.createFolder({ knowledgebaseId, name: bomName, parentId: versionFolder.folder.id })
  const revisionName = `R${root.revision}`
  const revisionFolder = await api.createFolder({ knowledgebaseId, name: revisionName, parentId: bomFolder.folder.id })
  return { id: revisionFolder.folder.id, path: `super-bom/${familyName}/${versionName}/${bomName}/${revisionName}` }
}

function safeFolderName(value: string | undefined, fallback: string) {
  return value?.trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 160) || fallback
}

function displayValue(value: JsonValue): string {
  if (value === null) return '—'
  if (Array.isArray(value)) return value.map(displayValue).join(', ')
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}=${displayValue(item)}`).join(', ')
  return String(value)
}

function knowledgeScore(metadata: Record<string, unknown> | undefined, rank: number, total: number) {
  for (const key of ['relevanceScore', 'score', 'similarity']) {
    const value = metadata?.[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      if (value > 1 && value <= 100) return round(value / 100)
      if (value < 0 && value >= -1) return round(1 + value)
      return round(Math.max(0, Math.min(1, value)))
    }
  }
  return round(Math.max(0.55, 0.9 - ((rank - 1) / Math.max(1, total)) * 0.35))
}

function metadataString(metadata: Record<string, unknown> | undefined, keys: string[]) {
  for (const key of keys) {
    const value = metadata?.[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

function normalizeKnowledgeSearchResult(value: unknown): { documents: KnowledgebaseDocument[]; diagnosticCount: number } {
  if (Array.isArray(value)) return { documents: value.filter(isKnowledgeDocument), diagnosticCount: 0 }
  if (!value || typeof value !== 'object') return { documents: [], diagnosticCount: 0 }
  const record = value as Record<string, unknown>
  return {
    documents: Array.isArray(record['documents']) ? record['documents'].filter(isKnowledgeDocument) : [],
    diagnosticCount: Array.isArray(record['diagnostics']) ? record['diagnostics'].length : 0
  }
}

function isKnowledgeDocument(value: unknown): value is KnowledgebaseDocument {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && typeof (value as { pageContent?: unknown }).pageContent === 'string')
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function round(value: number) { return Math.round(value * 10_000) / 10_000 }
function errorMessage(error: unknown) { return error instanceof Error ? error.message.slice(0, 300) : 'unknown error' }
