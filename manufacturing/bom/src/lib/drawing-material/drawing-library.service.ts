import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  KnowledgebaseRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type KnowledgebaseDocument
} from '@xpert-ai/plugin-sdk'
import { In, IsNull, Not, Repository, type SelectQueryBuilder } from 'typeorm'
import { BOM_DRAWING_LIBRARY_DOCUMENT_TYPE, bomArtifactTableName } from '../constants'
import {
  DrawingAttributeDefinition,
  DrawingAttributeObservation,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingReviewIssue,
  DrawingSimilaritySearchRun,
  DrawingSourceDocument
} from './drawing-material.entities'
import type {
  DrawingLibraryDocumentDto,
  DrawingMaterialAssociationDto,
  DrawingNormalizedValue,
  DrawingScope,
  DrawingSimilarityAttributeComparisonDto,
  DrawingSimilarityCandidateDto,
  DrawingSimilaritySearchDto
} from './drawing-material.types'
import { DrawingRegistryService } from './drawing-registry.service'

const TERMINAL_LIBRARY_STATUSES = ['validated', 'needs_review'] as const
const SEARCHABLE_CHARACTERISTIC_STATUSES = ['candidate', 'validated', 'needs_review', 'confirmed'] as const
const DRAWING_LIBRARY_DOCUMENT_TYPE = BOM_DRAWING_LIBRARY_DOCUMENT_TYPE
const DRAWING_LIBRARY_INDEX_VERSION = 1
export const DRAWING_LIBRARY_AGENT_KEY = 'Agent_DrawingCharacteristics'
const DRAWING_EXTRACTION_RUN_TABLE = bomArtifactTableName('drawing_extraction_run')
const DRAWING_RECOGNITION_BATCH_ITEM_TABLE = bomArtifactTableName('drawing_recognition_batch_item')
const DRAWING_MATERIAL_CHARACTERISTIC_TABLE = bomArtifactTableName('drawing_material_characteristic')

export type DrawingLibraryAttributeFilter = {
  attributeCode: string
  operator: 'eq' | 'contains' | 'gte' | 'lte'
  value: string
  unit?: string
}

export type DrawingLibraryListInput = {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  categoryCode?: string
  indexStatus?: string
  batchId?: string
  filters?: DrawingLibraryAttributeFilter[]
}

type LoadedProfile = {
  document: DrawingSourceDocument
  run: DrawingExtractionRun
  characteristics: DrawingMaterialCharacteristic[]
}

type DrawingLibraryDocumentDetail = {
  document: DrawingLibraryDocumentDto
  run?: {
    id: string
    documentId: string
    status: string
    sequence: number
    categoryCode?: string
    registryVersion?: string
    startedAt?: string
    completedAt?: string
  }
  characteristics: Array<{
    id: string
    documentId: string
    runId: string
    materialNo?: string
    categoryCode: string
    registryVersion: string
    attributeCode: string
    attributeLabel?: string
    componentPath?: string
    displayValue: string
    normalizedValue: DrawingNormalizedValue
    unit?: string
    status: string
    confidence?: number
    evidence: Array<{
      observationId: string
      page?: number
      locator?: DrawingAttributeObservation['locator']
      text?: string
      confidence?: number
    }>
  }>
  issues: Array<{
    id: string
    documentId: string
    runId: string
    type: string
    severity: string
    status: string
    attributeCode?: string
    componentPath?: string
    message: string
  }>
  batches: Array<{ id: string; name: string; status: string; batchRevision: number }>
  searches: DrawingSimilaritySearchDto[]
}

@Injectable()
export class DrawingLibraryService {
  constructor(
    @InjectRepository(DrawingSourceDocument)
    private readonly documentRepository: Repository<DrawingSourceDocument>,
    @InjectRepository(DrawingExtractionRun)
    private readonly runRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly characteristicRepository: Repository<DrawingMaterialCharacteristic>,
    @InjectRepository(DrawingAttributeObservation)
    private readonly observationRepository: Repository<DrawingAttributeObservation>,
    @InjectRepository(DrawingReviewIssue)
    private readonly issueRepository: Repository<DrawingReviewIssue>,
    @InjectRepository(DrawingAttributeDefinition)
    private readonly definitionRepository: Repository<DrawingAttributeDefinition>,
    @InjectRepository(DrawingRecognitionBatchItem)
    private readonly batchItemRepository: Repository<DrawingRecognitionBatchItem>,
    @InjectRepository(DrawingRecognitionBatch)
    private readonly batchRepository: Repository<DrawingRecognitionBatch>,
    @InjectRepository(DrawingSimilaritySearchRun)
    private readonly searchRepository: Repository<DrawingSimilaritySearchRun>,
    private readonly registryService: DrawingRegistryService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}

  async findExactDuplicate(scope: DrawingScope, sha256: string): Promise<DrawingSourceDocument | null> {
    return this.documentRepository.findOne({
      where: { ...scopeWhere(scope), sha256 },
      order: { updatedAt: 'DESC' }
    })
  }

  async listDocuments(scope: DrawingScope, input: DrawingLibraryListInput = {}) {
    const page = clampInteger(input.page, 1, 100_000, 1)
    const pageSize = clampInteger(input.pageSize, 1, 100, 25)
    const qb = this.documentRepository.createQueryBuilder('document')
    applyScope(qb, scope, 'document')
    if (input.search?.trim()) {
      qb.andWhere('(document.fileName ILIKE :librarySearch OR document.materialNo ILIKE :librarySearch)', {
        librarySearch: `%${input.search.trim()}%`
      })
    }
    if (input.status) qb.andWhere('document.status = :libraryStatus', { libraryStatus: input.status })
    if (input.indexStatus) {
      qb.andWhere('document.similarityIndexStatus = :libraryIndexStatus', { libraryIndexStatus: input.indexStatus })
    }
    if (input.categoryCode) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM ${DRAWING_EXTRACTION_RUN_TABLE} library_run WHERE library_run.id::text = document."latestRunId" AND library_run."categoryCode" = :libraryCategory)`,
        { libraryCategory: input.categoryCode }
      )
    }
    if (input.batchId) {
      qb.andWhere(
        `EXISTS (
          SELECT 1
          FROM ${DRAWING_RECOGNITION_BATCH_ITEM_TABLE} library_batch_filter
          WHERE library_batch_filter."tenantId" IS NOT DISTINCT FROM :tenantId
            AND library_batch_filter."organizationId" IS NOT DISTINCT FROM :organizationId
            AND library_batch_filter."batchId" = :libraryBatchId
            AND library_batch_filter."documentId" = document.id::text
        )`,
        {
          tenantId: scope.tenantId ?? null,
          organizationId: scope.organizationId ?? null,
          libraryBatchId: input.batchId
        }
      )
    }
    for (const [index, filter] of (input.filters ?? []).entries()) {
      applyAttributeFilter(qb, scope, filter, index)
    }
    const [documents, total] = await qb
      .orderBy('document.updatedAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    return {
      items: await this.enrichDocuments(scope, documents),
      total,
      page,
      pageSize
    }
  }

  async getDocumentDetail(scope: DrawingScope, documentId: string): Promise<DrawingLibraryDocumentDetail> {
    const document = await this.requireDocument(scope, documentId)
    const run = document.latestRunId
      ? await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: document.latestRunId } })
      : null
    const characteristics = run?.id
      ? await this.characteristicRepository.find({
          where: { ...scopeWhere(scope), documentId, runId: run.id },
          order: { attributeCode: 'ASC', componentPath: 'ASC' }
        })
      : []
    const observationIds = uniqueStrings(characteristics.flatMap((item) => item.sourceObservationIds))
    const observations = observationIds.length
      ? await this.observationRepository.find({ where: { ...scopeWhere(scope), id: In(observationIds) } })
      : []
    const observationById = new Map(
      observations.map((item) => [requireId(item.id, 'observation'), item] as const)
    )
    const definitions = run?.categoryCode && run.registryVersion
      ? await this.definitionRepository.find({
          where: {
            ...scopeWhere(scope),
            categoryCode: run.categoryCode,
            version: run.registryVersion,
            active: true
          }
        })
      : []
    const definitionByCode = new Map(definitions.map((item) => [item.code, item]))
    const issues = run?.id
      ? await this.issueRepository.find({
          where: { ...scopeWhere(scope), documentId, runId: run.id },
          order: { createdAt: 'DESC' }
        })
      : []
    const batchItems = await this.batchItemRepository.find({ where: { ...scopeWhere(scope), documentId } })
    const batchIds = uniqueStrings(batchItems.map((item) => item.batchId))
    const batches = batchIds.length
      ? await this.batchRepository.find({ where: { ...scopeWhere(scope), id: In(batchIds) } })
      : []
    const searches = await this.searchRepository.find({
      where: { ...scopeWhere(scope), queryDocumentId: documentId },
      order: { createdAt: 'DESC' },
      take: 20
    })
    const [libraryDocument] = await this.enrichDocuments(scope, [document])
    if (!libraryDocument) throw new Error('Drawing library document could not be rendered')
    return {
      document: libraryDocument,
      run: run?.id ? {
        id: run.id,
        documentId: run.documentId,
        status: run.status,
        sequence: run.sequence,
        categoryCode: run.categoryCode,
        registryVersion: run.registryVersion,
        startedAt: run.startedAt?.toISOString(),
        completedAt: run.completedAt?.toISOString()
      } : undefined,
      characteristics: characteristics.map((item) => ({
        id: requireId(item.id, 'characteristic'),
        documentId: item.documentId,
        runId: item.runId,
        materialNo: item.materialNo,
        categoryCode: item.categoryCode,
        registryVersion: item.registryVersion,
        attributeCode: item.attributeCode,
        attributeLabel: definitionByCode.get(item.attributeCode)?.label,
        componentPath: item.componentPath,
        displayValue: item.displayValue,
        normalizedValue: item.normalizedValue,
        unit: item.unit,
        status: item.status,
        confidence: item.confidence,
        evidence: item.sourceObservationIds.flatMap((id) => {
          const observation = observationById.get(id)
          return observation
            ? [{
                observationId: requireId(observation.id, 'observation'),
                page: observation.page,
                locator: observation.locator,
                text: observation.evidenceText,
                confidence: observation.confidence
              }]
            : []
        })
      })),
      issues: issues.map((issue) => ({
        id: requireId(issue.id, 'issue'),
        documentId: issue.documentId,
        runId: issue.runId,
        type: issue.type,
        severity: issue.severity,
        status: issue.status,
        attributeCode: issue.attributeCode,
        componentPath: issue.componentPath,
        message: issue.message
      })),
      batches: batches.map((batch) => ({
        id: requireId(batch.id, 'batch'),
        name: batch.name,
        status: batch.status,
        batchRevision: batch.batchRevision
      })),
      searches: searches.map((item) => toSearchDto(item))
    }
  }

  async createSearch(scope: DrawingScope, documentId: string, runId?: string): Promise<DrawingSimilaritySearchDto> {
    const document = await this.requireDocument(scope, documentId)
    const selectedRunId = runId ?? document.latestRunId
    const config = this.registryService.getConfig(scope).similarity
    const run = selectedRunId
      ? await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: selectedRunId, documentId } })
      : null
    const ready = Boolean(run && isLibraryTerminal(run.status))
    const search = await this.searchRepository.save(
      this.searchRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        queryDocumentId: documentId,
        queryRunId: selectedRunId,
        status: ready ? 'queued' : 'waiting_for_extraction',
        topK: config.topK,
        minScore: config.minScore,
        configSnapshot: {
          knowledgebaseId: config.knowledgebaseId,
          structuredWeight: config.structuredWeight,
          semanticWeight: config.semanticWeight,
          needsReviewPenalty: config.needsReviewPenalty
        },
        candidates: [],
        warnings: [],
        requestedAt: new Date()
      })
    )
    return toSearchDto(search)
  }

  async createExactDuplicateSearch(
    scope: DrawingScope,
    document: DrawingSourceDocument
  ): Promise<DrawingSimilaritySearchDto> {
    const config = this.registryService.getConfig(scope).similarity
    const run = document.latestRunId
      ? await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: document.latestRunId } })
      : null
    const candidate: DrawingSimilarityCandidateDto = {
      documentId: requireId(document.id, 'document'),
      runId: run?.id ?? document.latestRunId ?? '',
      fileName: document.fileName,
      materialNo: document.materialNo,
      categoryCode: run?.categoryCode,
      registryVersion: run?.registryVersion,
      status: run?.status ?? document.status,
      score: 1,
      structuredScore: 1,
      semanticScore: 1,
      exactDuplicate: true,
      matches: [],
      differences: [],
      missing: [],
      riskFlags: ['exact_duplicate']
    }
    const search = await this.searchRepository.save(
      this.searchRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        queryDocumentId: requireId(document.id, 'document'),
        queryRunId: run?.id,
        status: 'succeeded',
        topK: config.topK,
        minScore: config.minScore,
        configSnapshot: {
          knowledgebaseId: config.knowledgebaseId,
          structuredWeight: config.structuredWeight,
          semanticWeight: config.semanticWeight,
          needsReviewPenalty: config.needsReviewPenalty
        },
        candidates: [candidate],
        warnings: [],
        requestedAt: new Date(),
        startedAt: new Date(),
        completedAt: new Date()
      })
    )
    return toSearchDto(search)
  }

  async listSearches(scope: DrawingScope, input: { page?: number; pageSize?: number; documentId?: string } = {}) {
    const page = clampInteger(input.page, 1, 100_000, 1)
    const pageSize = clampInteger(input.pageSize, 1, 100, 25)
    const [items, total] = await this.searchRepository.findAndCount({
      where: {
        ...scopeWhere(scope),
        ...(input.documentId ? { queryDocumentId: input.documentId } : {})
      },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items: items.map((item) => toSearchDto(item)), total, page, pageSize }
  }

  async getSearch(scope: DrawingScope, searchId: string): Promise<DrawingSimilaritySearchDto> {
    const item = await this.searchRepository.findOne({ where: { ...scopeWhere(scope), id: searchId } })
    if (!item) throw new Error('Drawing similarity search was not found')
    return toSearchDto(item)
  }

  async listWaitingSearchIds(scope: DrawingScope, documentId: string): Promise<string[]> {
    const items = await this.searchRepository.find({
      where: { ...scopeWhere(scope), queryDocumentId: documentId, status: 'waiting_for_extraction' },
      order: { createdAt: 'ASC' }
    })
    return items.map((item) => item.id).filter((id): id is string => Boolean(id))
  }

  async markSearchQueued(scope: DrawingScope, searchId: string, queueJobId: string): Promise<void> {
    const search = await this.requireSearch(scope, searchId)
    if (search.status === 'succeeded') return
    search.status = 'queued'
    search.queueJobId = queueJobId
    search.errorCode = undefined
    search.errorMessage = undefined
    await this.searchRepository.save(search)
  }

  async runSearch(scope: DrawingScope, searchId: string): Promise<'waiting' | 'completed'> {
    const search = await this.requireSearch(scope, searchId)
    if (search.status === 'succeeded') return 'completed'
    const document = await this.requireDocument(scope, search.queryDocumentId)
    const runId = search.queryRunId ?? document.latestRunId
    if (!runId) return 'waiting'
    const run = await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: runId, documentId: document.id } })
    if (!run) return 'waiting'
    search.queryRunId = runId
    if (!isLibraryTerminal(run.status)) {
      if (['failed', 'skipped', 'unsupported', 'superseded'].includes(run.status)) {
        await this.failSearch(scope, searchId, 'query_extraction_failed', `Query drawing ended with status ${run.status}.`)
        return 'completed'
      }
      return 'waiting'
    }
    search.status = 'running'
    search.startedAt = search.startedAt ?? new Date()
    await this.searchRepository.save(search)

    const queryCharacteristics = await this.loadCharacteristics(scope, requireId(document.id, 'document'), runId)
    const candidates = await this.loadCandidateProfiles(scope, requireId(document.id, 'document'))
    const definitions = await this.loadDefinitions(scope, run.categoryCode, run.registryVersion)
    const warnings: string[] = []
    const semanticScores = await this.loadSemanticScores(scope, document, run, queryCharacteristics, search.topK, warnings)
    const config = search.configSnapshot
    const effectiveSemanticWeight = warnings.length ? 0 : config.semanticWeight
    const denominator = Math.max(0.0001, config.structuredWeight + effectiveSemanticWeight)
    const ranked = candidates
      .map((candidate) => {
        const comparison = compareProfiles(queryCharacteristics, candidate.characteristics, definitions,
          run.categoryCode === candidate.run.categoryCode)
        const semanticScore = semanticScores.get(requireId(candidate.document.id, 'candidate document')) ?? 0
        const exactDuplicate = document.sha256 === candidate.document.sha256
        const baseScore = exactDuplicate
          ? 1
          : (comparison.score * config.structuredWeight + semanticScore * effectiveSemanticWeight) / denominator
        const riskFlags: string[] = []
        if (candidate.run.status === 'needs_review') {
          riskFlags.push('needs_review')
        }
        if (run.categoryCode !== candidate.run.categoryCode) riskFlags.push('category_mismatch')
        if (exactDuplicate) riskFlags.push('exact_duplicate')
        const score = applyDrawingCandidateRiskScore(
          baseScore,
          candidate.run.status,
          exactDuplicate,
          config.needsReviewPenalty
        )
        return {
          documentId: requireId(candidate.document.id, 'candidate document'),
          runId: requireId(candidate.run.id, 'candidate run'),
          fileName: candidate.document.fileName,
          materialNo: candidate.document.materialNo,
          categoryCode: candidate.run.categoryCode,
          registryVersion: candidate.run.registryVersion,
          status: candidate.run.status,
          score: roundScore(score),
          structuredScore: roundScore(comparison.score),
          semanticScore: roundScore(semanticScore),
          exactDuplicate,
          matches: comparison.matches,
          differences: comparison.differences,
          missing: comparison.missing,
          riskFlags
        } satisfies DrawingSimilarityCandidateDto
      })
      .filter((candidate) => candidate.exactDuplicate || candidate.score >= search.minScore)
      .sort((left, right) => right.score - left.score)
      .slice(0, search.topK)

    search.status = 'succeeded'
    search.candidates = ranked
    search.warnings = uniqueStrings(warnings)
    search.completedAt = new Date()
    search.errorCode = undefined
    search.errorMessage = undefined
    await this.searchRepository.save(search)
    return 'completed'
  }

  async failSearch(scope: DrawingScope, searchId: string, errorCode: string, errorMessage: string): Promise<void> {
    const search = await this.requireSearch(scope, searchId)
    search.status = 'failed'
    search.errorCode = errorCode
    search.errorMessage = errorMessage.slice(0, 1000)
    search.completedAt = new Date()
    await this.searchRepository.save(search)
  }

  async markIndexQueued(scope: DrawingScope, documentId: string): Promise<void> {
    const document = await this.requireDocument(scope, documentId)
    document.similarityIndexStatus = 'queued'
    document.similarityIndexError = undefined
    await this.documentRepository.save(document)
  }

  async settleUnconfiguredIndex(scope: DrawingScope, documentId: string): Promise<boolean> {
    const config = this.registryService.getConfig(scope).similarity
    if (config.enabled && config.knowledgebaseId) return false
    const document = await this.requireDocument(scope, documentId)
    document.similarityIndexStatus = 'not_configured'
    document.similarityKnowledgebaseId = config.knowledgebaseId
    document.similarityIndexError = undefined
    await this.documentRepository.save(document)
    return true
  }

  async indexDocument(scope: DrawingScope, documentId: string, runId: string, xpertId: string): Promise<void> {
    const document = await this.requireDocument(scope, documentId)
    if (document.latestRunId !== runId) return
    const config = this.registryService.getConfig(scope).similarity
    if (!config.enabled || !config.knowledgebaseId) {
      document.similarityIndexStatus = 'not_configured'
      document.similarityKnowledgebaseId = config.knowledgebaseId
      document.similarityIndexError = undefined
      await this.documentRepository.save(document)
      return
    }
    const run = await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: runId, documentId } })
    if (!run || !isLibraryTerminal(run.status)) return
    const knowledgebase = this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
    if (!knowledgebase) throw new Error('Knowledgebase runtime capability is unavailable')
    document.similarityIndexStatus = 'indexing'
    document.similarityKnowledgebaseId = config.knowledgebaseId
    await this.documentRepository.save(document)
    const characteristics = await this.loadCharacteristics(scope, documentId, runId)
    const definitions = await this.loadDefinitions(scope, run.categoryCode, run.registryVersion)
    const definitionByCode = new Map(definitions.map((item) => [item.code, item]))
    const prefix = buildIndexWriteKeyPrefix(documentId)
    await knowledgebase.deleteChunks({
      xpertId,
      agentKey: DRAWING_LIBRARY_AGENT_KEY,
      knowledgebaseIds: [config.knowledgebaseId],
      knowledgebaseId: config.knowledgebaseId,
      writeKeyPrefix: prefix
    })
    await knowledgebase.writeChunk({
      xpertId,
      agentKey: DRAWING_LIBRARY_AGENT_KEY,
      knowledgebaseIds: [config.knowledgebaseId],
      knowledgebaseId: config.knowledgebaseId,
      title: document.materialNo ? `${document.materialNo} · ${document.fileName}` : document.fileName,
      text: buildIndexText(document, run, characteristics, definitionByCode),
      metadata: {
        documentType: DRAWING_LIBRARY_DOCUMENT_TYPE,
        indexVersion: DRAWING_LIBRARY_INDEX_VERSION,
        documentId,
        runId,
        materialNo: document.materialNo ?? null,
        categoryCode: run.categoryCode ?? null,
        registryVersion: run.registryVersion ?? null,
        status: run.status
      },
      writeKey: `${prefix}latest`
    })
    document.similarityIndexStatus = 'indexed'
    document.similarityIndexedRunId = runId
    document.similarityIndexedAt = new Date()
    document.similarityIndexError = undefined
    await this.documentRepository.save(document)
  }

  async failIndex(scope: DrawingScope, documentId: string, message: string): Promise<void> {
    const document = await this.requireDocument(scope, documentId)
    document.similarityIndexStatus = 'failed'
    document.similarityIndexError = message.slice(0, 1000)
    await this.documentRepository.save(document)
  }

  async listIndexableDocuments(scope: DrawingScope, limit = 2000): Promise<Array<{ documentId: string; runId: string }>> {
    const items = await this.documentRepository.find({
      where: { ...scopeWhere(scope), status: In([...TERMINAL_LIBRARY_STATUSES]) },
      order: { updatedAt: 'DESC' },
      take: Math.min(5000, Math.max(1, limit))
    })
    return items.flatMap((item) => item.id && item.latestRunId ? [{ documentId: item.id, runId: item.latestRunId }] : [])
  }

  private async enrichDocuments(scope: DrawingScope, documents: DrawingSourceDocument[]): Promise<DrawingLibraryDocumentDto[]> {
    const runIds = uniqueStrings(documents.map((item) => item.latestRunId))
    const documentIds = uniqueStrings(documents.map((item) => item.id))
    const [runs, characteristics, issues, batchItems] = await Promise.all([
      runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : [],
      runIds.length
        ? this.characteristicRepository.find({
            where: { ...scopeWhere(scope), runId: In(runIds), status: In([...SEARCHABLE_CHARACTERISTIC_STATUSES]) }
          })
        : [],
      runIds.length ? this.issueRepository.find({ where: { ...scopeWhere(scope), runId: In(runIds), status: 'open' } }) : [],
      documentIds.length ? this.batchItemRepository.find({ where: { ...scopeWhere(scope), documentId: In(documentIds) } }) : []
    ])
    const runById = new Map(runs.map((item) => [item.id, item]))
    const characteristicsByDocument = groupBy(characteristics, (item) => item.documentId)
    const issueCountByDocument = countBy(issues, (item) => item.documentId)
    const batchCountByDocument = countDistinctBy(batchItems, (item) => item.documentId, (item) => item.batchId)
    return documents.map((document) => {
      const run = document.latestRunId ? runById.get(document.latestRunId) : undefined
      const values = characteristicsByDocument.get(requireId(document.id, 'document')) ?? []
      return {
        id: requireId(document.id, 'document'),
        fileName: document.fileName,
        mimeType: document.mimeType,
        format: document.format,
        fileSize: document.fileSize,
        sha256: document.sha256,
        materialNo: document.materialNo,
        status: document.status,
        latestRunId: document.latestRunId,
        runStatus: run?.status,
        categoryCode: run?.categoryCode,
        registryVersion: run?.registryVersion,
        characteristicCount: values.length,
        confirmedCount: values.filter((item) => item.status === 'confirmed').length,
        issueCount: issueCountByDocument.get(requireId(document.id, 'document')) ?? 0,
        materials: buildMaterialAssociations(values, run),
        indexStatus: document.similarityIndexStatus ?? 'not_indexed',
        indexedRunId: document.similarityIndexedRunId,
        indexedAt: document.similarityIndexedAt?.toISOString(),
        batchCount: batchCountByDocument.get(requireId(document.id, 'document')) ?? 0,
        updatedAt: document.updatedAt?.toISOString()
      }
    })
  }

  private async loadCandidateProfiles(scope: DrawingScope, queryDocumentId: string): Promise<LoadedProfile[]> {
    const documents = await this.documentRepository.find({
      where: {
        ...scopeWhere(scope),
        id: Not(queryDocumentId),
        status: In([...TERMINAL_LIBRARY_STATUSES])
      },
      order: { updatedAt: 'DESC' },
      take: 2000
    })
    const runIds = uniqueStrings(documents.map((item) => item.latestRunId))
    const runs = runIds.length
      ? await this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds), status: In([...TERMINAL_LIBRARY_STATUSES]) } })
      : []
    const runById = new Map(runs.map((item) => [item.id, item]))
    const characteristics = runIds.length
      ? await this.characteristicRepository.find({
          where: { ...scopeWhere(scope), runId: In(runIds), status: In([...SEARCHABLE_CHARACTERISTIC_STATUSES]) }
        })
      : []
    const characteristicsByRun = groupBy(characteristics, (item) => item.runId)
    return documents.flatMap((document) => {
      const run = document.latestRunId ? runById.get(document.latestRunId) : undefined
      return run ? [{ document, run, characteristics: characteristicsByRun.get(requireId(run.id, 'run')) ?? [] }] : []
    })
  }

  private async loadCharacteristics(scope: DrawingScope, documentId: string, runId: string) {
    return this.characteristicRepository.find({
      where: {
        ...scopeWhere(scope),
        documentId,
        runId,
        status: In([...SEARCHABLE_CHARACTERISTIC_STATUSES])
      }
    })
  }

  private async loadDefinitions(scope: DrawingScope, categoryCode?: string, version?: string) {
    if (!categoryCode || !version) return []
    return this.definitionRepository.find({
      where: { ...scopeWhere(scope), categoryCode, version, active: true }
    })
  }

  private async loadSemanticScores(
    scope: DrawingScope,
    document: DrawingSourceDocument,
    run: DrawingExtractionRun,
    characteristics: DrawingMaterialCharacteristic[],
    topK: number,
    warnings: string[]
  ): Promise<Map<string, number>> {
    const config = this.registryService.getConfig(scope).similarity
    if (!config.enabled || !config.knowledgebaseId) {
      warnings.push('semantic_search_not_configured')
      return new Map()
    }
    const knowledgebase = this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
    if (!knowledgebase) {
      warnings.push('semantic_search_unavailable')
      return new Map()
    }
    try {
      const documents = await knowledgebase.search({
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        knowledgebaseIds: [config.knowledgebaseId],
        query: buildQueryText(document, run, characteristics),
        k: Math.min(100, Math.max(topK * 5, 20)),
        score: 0,
        filter: { documentType: DRAWING_LIBRARY_DOCUMENT_TYPE },
        source: `${DRAWING_LIBRARY_DOCUMENT_TYPE}:similarity`
      })
      return new Map(
        documents.flatMap((item, index) => {
          const documentId = readMetadataString(item, 'documentId')
          return documentId ? [[documentId, semanticScore(item, index)] as const] : []
        })
      )
    } catch {
      warnings.push('semantic_search_failed')
      return new Map()
    }
  }

  private async requireDocument(scope: DrawingScope, documentId: string): Promise<DrawingSourceDocument> {
    const document = await this.documentRepository.findOne({ where: { ...scopeWhere(scope), id: documentId } })
    if (!document) throw new Error('Drawing source document was not found')
    return document
  }

  private async requireSearch(scope: DrawingScope, searchId: string): Promise<DrawingSimilaritySearchRun> {
    const search = await this.searchRepository.findOne({ where: { ...scopeWhere(scope), id: searchId } })
    if (!search) throw new Error('Drawing similarity search was not found')
    return search
  }
}

export function applyDrawingCandidateRiskScore(
  score: number,
  status: string,
  exactDuplicate: boolean,
  needsReviewPenalty: number
): number {
  if (exactDuplicate) return 1
  return status === 'needs_review' ? score * needsReviewPenalty : score
}

function compareProfiles(
  query: DrawingMaterialCharacteristic[],
  candidate: DrawingMaterialCharacteristic[],
  definitions: DrawingAttributeDefinition[],
  sameCategory: boolean
) {
  const definitionByCode = new Map(definitions.map((item) => [item.code, item]))
  const queryByKey = selectBestCharacteristics(query)
  const candidateByKey = selectBestCharacteristics(candidate)
  const matches: DrawingSimilarityAttributeComparisonDto[] = []
  const differences: DrawingSimilarityAttributeComparisonDto[] = []
  const missing: DrawingSimilarityAttributeComparisonDto[] = []
  let weightedScore = 0
  let totalWeight = 0
  for (const [key, queryValue] of queryByKey) {
    const definition = definitionByCode.get(queryValue.attributeCode)
    const weight = definition?.required ? 2 : 1
    totalWeight += weight
    const candidateValue = candidateByKey.get(key)
    if (!candidateValue) {
      missing.push(toComparison(queryValue, undefined, definition?.label, 0))
      continue
    }
    const score = sameCategory ? drawingNormalizedValueSimilarity(queryValue.normalizedValue, candidateValue.normalizedValue) : 0
    weightedScore += weight * score * characteristicConfidence(queryValue) * characteristicConfidence(candidateValue)
    const comparison = toComparison(queryValue, candidateValue, definition?.label, roundScore(score))
    if (score >= 0.85) matches.push(comparison)
    else differences.push(comparison)
  }
  return {
    score: totalWeight ? weightedScore / totalWeight : 0,
    matches,
    differences,
    missing
  }
}

export function drawingNormalizedValueSimilarity(left: DrawingNormalizedValue, right: DrawingNormalizedValue): number {
  if (left.kind !== right.kind) return 0
  switch (left.kind) {
    case 'boolean':
      return left.value === (right as Extract<DrawingNormalizedValue, { kind: 'boolean' }>).value ? 1 : 0
    case 'enum':
      return normalizeText(left.code) === normalizeText((right as Extract<DrawingNormalizedValue, { kind: 'enum' }>).code) ? 1 : 0
    case 'number':
      return numericSimilarity(left.value, (right as Extract<DrawingNormalizedValue, { kind: 'number' }>).value)
    case 'dimension': {
      const other = right as Extract<DrawingNormalizedValue, { kind: 'dimension' }>
      const converted = convertUnit(other.value, other.unit, left.unit)
      return converted == null ? 0 : numericSimilarity(left.value, converted)
    }
    case 'tolerance': {
      const other = right as Extract<DrawingNormalizedValue, { kind: 'tolerance' }>
      const factor = unitFactor(other.unit, left.unit)
      if (factor == null) return 0
      const leftLow = (left.nominal ?? 0) + left.lower
      const leftHigh = (left.nominal ?? 0) + left.upper
      const rightLow = ((other.nominal ?? 0) + other.lower) * factor
      const rightHigh = ((other.nominal ?? 0) + other.upper) * factor
      const overlap = Math.max(0, Math.min(leftHigh, rightHigh) - Math.max(leftLow, rightLow))
      const union = Math.max(leftHigh, rightHigh) - Math.min(leftLow, rightLow)
      return union <= 0 ? (leftLow === rightLow ? 1 : 0) : overlap / union
    }
    case 'object': {
      const other = right as Extract<DrawingNormalizedValue, { kind: 'object' }>
      const keys = Object.keys(left.value)
      if (!keys.length) return Object.keys(other.value).length ? 0 : 1
      return keys.reduce((sum, key) => sum + (other.value[key] ? drawingNormalizedValueSimilarity(left.value[key], other.value[key]) : 0), 0) / keys.length
    }
    case 'list': {
      const other = right as Extract<DrawingNormalizedValue, { kind: 'list' }>
      if (!left.items.length) return other.items.length ? 0 : 1
      return left.items.reduce((sum, item) => {
        const best = other.items.reduce((score, candidate) => Math.max(score, drawingNormalizedValueSimilarity(item, candidate)), 0)
        return sum + best
      }, 0) / left.items.length
    }
    case 'string':
      return tokenSimilarity(left.value, (right as Extract<DrawingNormalizedValue, { kind: 'string' }>).value)
  }
}

function numericSimilarity(left: number, right: number): number {
  const denominator = Math.max(Math.abs(left), Math.abs(right), 1)
  return Math.max(0, 1 - Math.abs(left - right) / denominator)
}

function unitFactor(from?: string, to?: string): number | undefined {
  const source = normalizeUnit(from)
  const target = normalizeUnit(to)
  if (!source && !target) return 1
  if (source === target) return 1
  const lengths: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, inch: 25.4 }
  return lengths[source] && lengths[target] ? lengths[source] / lengths[target] : undefined
}

function convertUnit(value: number, from?: string, to?: string): number | undefined {
  const factor = unitFactor(from, to)
  return factor == null ? undefined : value * factor
}

function selectBestCharacteristics(items: DrawingMaterialCharacteristic[]) {
  const result = new Map<string, DrawingMaterialCharacteristic>()
  for (const item of items) {
    const key = `${item.attributeCode}\u0000${item.componentPath ?? ''}`
    const current = result.get(key)
    if (!current || characteristicRank(item) > characteristicRank(current)) result.set(key, item)
  }
  return result
}

function characteristicRank(item: DrawingMaterialCharacteristic) {
  const status = item.status === 'confirmed' ? 4 : item.status === 'validated' ? 3 : item.status === 'needs_review' ? 2 : 1
  return status * 10 + (item.confidence ?? 0)
}

function characteristicConfidence(item: DrawingMaterialCharacteristic) {
  return item.status === 'confirmed' || item.status === 'validated' ? 1 : Math.max(0.35, item.confidence ?? 0.7)
}

function toComparison(
  query: DrawingMaterialCharacteristic,
  candidate: DrawingMaterialCharacteristic | undefined,
  label: string | undefined,
  score: number
): DrawingSimilarityAttributeComparisonDto {
  return {
    attributeCode: query.attributeCode,
    componentPath: query.componentPath,
    label,
    queryValue: query.displayValue,
    candidateValue: candidate?.displayValue,
    score
  }
}

function buildIndexText(
  document: DrawingSourceDocument,
  run: DrawingExtractionRun,
  characteristics: DrawingMaterialCharacteristic[],
  definitions: Map<string, DrawingAttributeDefinition>
) {
  const rows = characteristics
    .map((item) => `${definitions.get(item.attributeCode)?.label ?? item.attributeCode}: ${characteristicIndexValue(item)}`)
    .sort()
  return [
    `Drawing: ${document.fileName}`,
    `Material: ${document.materialNo ?? '-'}`,
    `Category: ${run.categoryCode ?? '-'}`,
    `Registry version: ${run.registryVersion ?? '-'}`,
    `Status: ${run.status}`,
    ...rows
  ].join('\n')
}

function characteristicIndexValue(item: DrawingMaterialCharacteristic): string {
  const normalized = normalizedValueText(item.normalizedValue)
  return item.unit && !normalized.toLowerCase().endsWith(item.unit.toLowerCase())
    ? `${normalized} ${item.unit}`
    : normalized
}

function buildQueryText(
  document: DrawingSourceDocument,
  run: DrawingExtractionRun,
  characteristics: DrawingMaterialCharacteristic[]
) {
  return [
    document.fileName,
    document.materialNo,
    run.categoryCode,
    ...characteristics.flatMap((item) => [item.attributeCode, normalizedValueText(item.normalizedValue), item.unit])
  ].filter((item): item is string => Boolean(item)).join(' ')
}

function buildIndexWriteKeyPrefix(documentId: string) {
  return `${DRAWING_LIBRARY_DOCUMENT_TYPE}:v${DRAWING_LIBRARY_INDEX_VERSION}:${documentId}:`
}

function normalizedValueText(value: DrawingNormalizedValue): string {
  switch (value.kind) {
    case 'string': return value.value
    case 'number': return String(value.value)
    case 'boolean': return value.value ? 'true' : 'false'
    case 'enum': return value.code
    case 'dimension': return `${value.value} ${value.unit}`
    case 'tolerance': return `${value.nominal ?? 0} ${value.lower >= 0 ? '+' : ''}${value.lower}/${value.upper >= 0 ? '+' : ''}${value.upper}${value.unit ? ` ${value.unit}` : ''}`
    case 'object': return Object.entries(value.value).map(([key, item]) => `${key}=${normalizedValueText(item)}`).join('; ')
    case 'list': return value.items.map(normalizedValueText).join(', ')
  }
}

function semanticScore(document: KnowledgebaseDocument, index: number) {
  const metadata = document.metadata ?? {}
  const score = [metadata['relevanceScore'], metadata['score'], metadata['similarity']].find(
    (value) => typeof value === 'number' && Number.isFinite(value)
  )
  return typeof score === 'number' ? Math.max(0, Math.min(1, score > 1 ? score / 100 : score)) : Math.max(0.2, 0.82 - index * 0.03)
}

function readMetadataString(document: KnowledgebaseDocument, key: string) {
  const value = document.metadata?.[key]
  return typeof value === 'string' && value.trim() ? value : undefined
}

function buildMaterialAssociations(
  characteristics: DrawingMaterialCharacteristic[],
  run?: DrawingExtractionRun
): DrawingMaterialAssociationDto[] {
  const groups = new Map<string, DrawingMaterialAssociationDto>()
  for (const item of characteristics) {
    const key = `${item.materialNo ?? ''}\u0000${item.categoryCode}\u0000${item.registryVersion}`
    const current = groups.get(key) ?? {
      materialNo: item.materialNo,
      categoryCode: item.categoryCode,
      registryVersion: item.registryVersion,
      characteristicCount: 0,
      confirmedCount: 0
    }
    current.characteristicCount += 1
    if (item.status === 'confirmed') current.confirmedCount += 1
    groups.set(key, current)
  }
  if (!groups.size && run?.categoryCode && run.registryVersion) {
    groups.set(`${run.categoryCode}:${run.registryVersion}`, {
      categoryCode: run.categoryCode,
      registryVersion: run.registryVersion,
      characteristicCount: 0,
      confirmedCount: 0
    })
  }
  return [...groups.values()]
}

function toSearchDto(item: DrawingSimilaritySearchRun): DrawingSimilaritySearchDto {
  return {
    id: requireId(item.id, 'search'),
    queryDocumentId: item.queryDocumentId,
    queryRunId: item.queryRunId,
    status: item.status,
    topK: item.topK,
    minScore: item.minScore,
    candidates: item.candidates ?? [],
    warnings: item.warnings ?? [],
    queueJobId: item.queueJobId,
    errorCode: item.errorCode,
    errorMessage: item.errorMessage,
    requestedAt: item.requestedAt?.toISOString(),
    startedAt: item.startedAt?.toISOString(),
    completedAt: item.completedAt?.toISOString()
  }
}

function applyAttributeFilter(
  qb: SelectQueryBuilder<DrawingSourceDocument>,
  scope: DrawingScope,
  filter: DrawingLibraryAttributeFilter,
  index: number
) {
  const alias = `library_characteristic_${index}`
  const attributeKey = `libraryAttribute${index}`
  const valueKey = `libraryValue${index}`
  const unitKey = `libraryUnit${index}`
  const clauses = [
    `${alias}."documentId" = document.id::text`,
    `${alias}."runId" = document."latestRunId"`,
    `${alias}."attributeCode" = :${attributeKey}`,
    `${alias}.status IN ('candidate', 'validated', 'needs_review', 'confirmed')`
  ]
  if (scope.tenantId) clauses.push(`${alias}."tenantId" = :libraryTenantId`)
  else clauses.push(`${alias}."tenantId" IS NULL`)
  if (scope.organizationId) clauses.push(`${alias}."organizationId" = :libraryOrganizationId`)
  else clauses.push(`${alias}."organizationId" IS NULL`)
  if (filter.operator === 'contains') clauses.push(`${alias}."displayValue" ILIKE :${valueKey}`)
  else if (filter.operator === 'gte') clauses.push(`NULLIF(${alias}."normalizedValue"->>'value', '')::numeric >= :${valueKey}`)
  else if (filter.operator === 'lte') clauses.push(`NULLIF(${alias}."normalizedValue"->>'value', '')::numeric <= :${valueKey}`)
  else clauses.push(`${alias}."displayValue" = :${valueKey}`)
  if (filter.unit) clauses.push(`${alias}.unit = :${unitKey}`)
  qb.andWhere(`EXISTS (SELECT 1 FROM ${DRAWING_MATERIAL_CHARACTERISTIC_TABLE} ${alias} WHERE ${clauses.join(' AND ')})`, {
    [attributeKey]: filter.attributeCode,
    [valueKey]: filter.operator === 'contains' ? `%${filter.value}%` : filter.value,
    ...(filter.unit ? { [unitKey]: filter.unit } : {}),
    ...(scope.tenantId ? { libraryTenantId: scope.tenantId } : {}),
    ...(scope.organizationId ? { libraryOrganizationId: scope.organizationId } : {})
  })
}

function applyScope(qb: SelectQueryBuilder<DrawingSourceDocument>, scope: DrawingScope, alias: string) {
  if (scope.tenantId) qb.andWhere(`${alias}.tenantId = :libraryTenantId`, { libraryTenantId: scope.tenantId })
  else qb.andWhere(`${alias}.tenantId IS NULL`)
  if (scope.organizationId) qb.andWhere(`${alias}.organizationId = :libraryOrganizationId`, { libraryOrganizationId: scope.organizationId })
  else qb.andWhere(`${alias}.organizationId IS NULL`)
}

function scopeWhere(scope: DrawingScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function scopeEntity(scope: DrawingScope) {
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId
  }
}

function isLibraryTerminal(status: string): status is (typeof TERMINAL_LIBRARY_STATUSES)[number] {
  return (TERMINAL_LIBRARY_STATUSES as readonly string[]).includes(status)
}

function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is required`)
  return value
}

function clampInteger(value: number | undefined, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.trunc(value)))
    : fallback
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))]
}

function groupBy<T>(items: T[], key: (item: T) => string) {
  const result = new Map<string, T[]>()
  items.forEach((item) => result.set(key(item), [...(result.get(key(item)) ?? []), item]))
  return result
}

function countBy<T>(items: T[], key: (item: T) => string) {
  const result = new Map<string, number>()
  items.forEach((item) => result.set(key(item), (result.get(key(item)) ?? 0) + 1))
  return result
}

function countDistinctBy<T>(items: T[], key: (item: T) => string, value: (item: T) => string) {
  const groups = new Map<string, Set<string>>()
  items.forEach((item) => {
    const group = key(item)
    const values = groups.get(group) ?? new Set<string>()
    values.add(value(item))
    groups.set(group, values)
  })
  return new Map([...groups.entries()].map(([keyValue, values]) => [keyValue, values.size]))
}

function normalizeText(value: string) {
  return value.trim().toLowerCase()
}

function normalizeUnit(value?: string) {
  return value?.trim().toLowerCase() ?? ''
}

function tokenSimilarity(left: string, right: string) {
  const leftTokens = new Set(tokenize(left))
  const rightTokens = new Set(tokenize(right))
  if (!leftTokens.size) return rightTokens.size ? 0 : 1
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length
  const union = new Set([...leftTokens, ...rightTokens]).size
  return union ? intersection / union : 0
}

function tokenize(value: string) {
  return normalizeText(value).split(/[\s,，;；/|()（）\[\]【】:_-]+/).filter(Boolean)
}

function roundScore(value: number) {
  return Math.round(Math.max(0, Math.min(1, value)) * 10_000) / 10_000
}
