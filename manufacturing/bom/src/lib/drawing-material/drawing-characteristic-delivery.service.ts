import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import * as XLSX from 'xlsx'
import { bomArtifactTableName } from '../constants'
import {
  DrawingAttributeObservation,
  DrawingAttributeProposal,
  DrawingDeliveryRecord,
  DrawingExtractionRun,
  DrawingMaterialCategory,
  DrawingMaterialCharacteristic,
  DrawingOutputMappingProfile,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingReviewIssue,
  DrawingSourceDocument
} from './drawing-material.entities'
import type {
  DrawingCharacteristicStatus,
  DrawingNormalizedValue,
  DrawingScope
} from './drawing-material.types'
import { DrawingNormalizationService } from './drawing-normalization.service'
import { DrawingRegistryService } from './drawing-registry.service'
import {
  isHumanClassificationOverride,
  readHumanClassificationOverrideComment,
  readModelClassificationEvidence
} from './drawing-classification-override'

const DRAWING_RECOGNITION_BATCH_ITEM_TABLE = bomArtifactTableName('drawing_recognition_batch_item')

@Injectable()
export class DrawingCharacteristicDeliveryService {
  constructor(
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly characteristicRepository: Repository<DrawingMaterialCharacteristic>,
    @InjectRepository(DrawingReviewIssue)
    private readonly issueRepository: Repository<DrawingReviewIssue>,
    @InjectRepository(DrawingAttributeObservation)
    private readonly observationRepository: Repository<DrawingAttributeObservation>,
    @InjectRepository(DrawingDeliveryRecord)
    private readonly deliveryRepository: Repository<DrawingDeliveryRecord>,
    @InjectRepository(DrawingSourceDocument)
    private readonly documentRepository: Repository<DrawingSourceDocument>,
    @InjectRepository(DrawingExtractionRun)
    private readonly runRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingRecognitionBatch)
    private readonly batchRepository: Repository<DrawingRecognitionBatch>,
    @InjectRepository(DrawingRecognitionBatchItem)
    private readonly batchItemRepository: Repository<DrawingRecognitionBatchItem>,
    @InjectRepository(DrawingAttributeProposal)
    private readonly proposalRepository: Repository<DrawingAttributeProposal>,
    @InjectRepository(DrawingMaterialCategory)
    private readonly categoryRepository: Repository<DrawingMaterialCategory>,
    @InjectRepository(DrawingOutputMappingProfile)
    private readonly mappingRepository: Repository<DrawingOutputMappingProfile>,
    private readonly registryService: DrawingRegistryService,
    private readonly normalizationService: DrawingNormalizationService
  ) {}

  async reviewCharacteristic(
    scope: DrawingScope,
    input: {
      characteristicId: string
      decision: 'accept' | 'reject' | 'correct'
      displayValue?: string
      unit?: string
      comment?: string
    }
  ): Promise<DrawingMaterialCharacteristic> {
    const characteristic = await this.findCharacteristic(scope, input.characteristicId)
    if (characteristic.status === 'superseded') throw new Error('Superseded characteristics cannot be reviewed')
    if (input.decision === 'reject') {
      characteristic.status = 'rejected'
    } else if (input.decision === 'correct') {
      if (!input.displayValue?.trim()) throw new Error('displayValue is required for a manual correction')
      characteristic.displayValue = input.displayValue.trim()
      characteristic.normalizedValue = { kind: 'string', value: input.displayValue.trim() }
      characteristic.unit = input.unit?.trim() || undefined
      characteristic.origin = 'human'
      characteristic.status = 'validated'
    } else {
      characteristic.status = 'validated'
    }
    characteristic.reviewedById = scope.userId
    characteristic.reviewedAt = new Date()
    characteristic.reviewComment = input.comment
    const saved = await this.characteristicRepository.save(characteristic)
    await this.reconcileRunReviewStatus(scope, characteristic.documentId, characteristic.runId)
    return saved
  }

  async bulkConfirm(
    scope: DrawingScope,
    characteristicIds: string[]
  ): Promise<{ confirmedCount: number; affectedRuns: Array<{ documentId: string; runId: string }> }> {
    if (!characteristicIds.length) throw new Error('Select at least one characteristic to confirm')
    const characteristics = await this.characteristicRepository.find({
      where: { ...scopeWhere(scope), id: In(characteristicIds) }
    })
    if (characteristics.length !== new Set(characteristicIds).size)
      throw new Error('One or more characteristics were not found')
    const invalid = characteristics.filter(
      (item) => !['needs_review', 'validated', 'confirmed'].includes(item.status)
    )
    if (invalid.length) throw new Error('Only reviewable characteristics can be batch approved')
    const runIds = [...new Set(characteristics.map((item) => item.runId))]
    const openIssues = await this.issueRepository.find({
      where: { ...scopeWhere(scope), runId: In(runIds), status: 'open' }
    })
    const blocked = characteristics.filter((item) =>
      openIssues.some(
        (issue) =>
          issue.characteristicId === item.id ||
          (!issue.characteristicId &&
            issue.attributeCode === item.attributeCode &&
            issue.componentPath === item.componentPath)
      )
    )
    if (blocked.length)
      throw new Error('Resolve all blocking review issues for the selected characteristics before confirmation')
    const now = new Date()
    characteristics.forEach((item) => {
      item.status = 'confirmed'
      item.reviewedById = scope.userId
      item.reviewedAt = now
    })
    await this.characteristicRepository.save(characteristics)
    const affectedRuns = [
      ...new Map(
        characteristics.map((item) => [
          `${item.documentId}\u0000${item.runId}`,
          { documentId: item.documentId, runId: item.runId }
        ])
      ).values()
    ]
    await Promise.all(
      affectedRuns.map(({ documentId, runId }) => this.reconcileRunReviewStatus(scope, documentId, runId))
    )
    return {
      confirmedCount: characteristics.length,
      affectedRuns
    }
  }

  async resolveIssue(
    scope: DrawingScope,
    issueId: string,
    decision: 'resolved' | 'rejected',
    comment?: string,
    correction?: { displayValue?: string; unit?: string }
  ): Promise<DrawingReviewIssue> {
    const issue = await this.issueRepository.findOne({ where: { ...scopeWhere(scope), id: issueId } })
    if (!issue) throw new Error('Drawing review issue was not found')
    if (issue.status !== 'open') throw new Error('Only open drawing review issues can be resolved')
    const resolutionComment = comment?.trim()
    if (!resolutionComment) throw new Error('A resolution comment is required')
    if (decision === 'resolved' && issue.type === 'missing_required') {
      const displayValue = correction?.displayValue?.trim()
      if (!displayValue) throw new Error('A value is required to resolve a missing required attribute')
      await this.createHumanCorrectionForMissingRequired(scope, issue, displayValue, correction?.unit)
    }
    issue.status = decision
    issue.resolvedById = scope.userId
    issue.resolvedAt = new Date()
    issue.resolutionComment = resolutionComment
    const saved = await this.issueRepository.save(issue)
    await this.reconcileRunReviewStatus(scope, issue.documentId, issue.runId)
    return saved
  }

  private async createHumanCorrectionForMissingRequired(
    scope: DrawingScope,
    issue: DrawingReviewIssue,
    displayValue: string,
    unit?: string
  ): Promise<DrawingMaterialCharacteristic> {
    if (!issue.attributeCode) throw new Error('Missing required issue does not identify an attribute')
    const run = await this.runRepository.findOne({
      where: { ...scopeWhere(scope), id: issue.runId, documentId: issue.documentId }
    })
    if (!run?.categoryCode || !run.registryVersion)
      throw new Error('Drawing run does not have an active category and registry version')
    const definitions = await this.registryService.listDefinitions(scope, run.categoryCode, run.registryVersion)
    const definition = definitions.find((item) => item.code === issue.attributeCode)
    if (!definition) throw new Error(`Drawing attribute '${issue.attributeCode}' is not defined in the active registry`)
    const normalized = this.normalizationService.normalize(definition, displayValue, unit)
    const existing = await this.characteristicRepository.findOne({
      where: {
        ...scopeWhere(scope),
        documentId: issue.documentId,
        runId: issue.runId,
        attributeCode: issue.attributeCode,
        componentPath: issue.componentPath ?? IsNull()
      }
    })
    if (existing && existing.status !== 'superseded')
      throw new Error(`Drawing attribute '${issue.attributeCode}' already has an active characteristic`)
    const document = await this.documentRepository.findOne({
      where: { ...scopeWhere(scope), id: issue.documentId }
    })
    const characteristic = this.characteristicRepository.create({
      ...scopeEntity(scope),
      createdById: scope.userId,
      documentId: issue.documentId,
      runId: issue.runId,
      materialNo: document?.materialNo,
      categoryCode: run.categoryCode,
      registryVersion: run.registryVersion,
      attributeCode: issue.attributeCode,
      componentPath: issue.componentPath,
      normalizedValue: normalized.value,
      displayValue: normalized.displayValue,
      unit: normalized.unit,
      status: 'confirmed',
      confidence: 1,
      origin: 'human',
      sourceObservationIds: [],
      reviewedById: scope.userId,
      reviewedAt: new Date(),
      reviewComment: 'Created while resolving a missing required attribute'
    })
    const saved = await this.characteristicRepository.save(characteristic)
    issue.characteristicId = saved.id
    return saved
  }

  private async reconcileRunReviewStatus(
    scope: DrawingScope,
    documentId: string,
    runId: string
  ): Promise<void> {
    const [run, characteristics, openIssues] = await Promise.all([
      this.runRepository.findOne({ where: { ...scopeWhere(scope), id: runId, documentId } }),
      this.characteristicRepository.find({ where: { ...scopeWhere(scope), documentId, runId } }),
      this.issueRepository.find({ where: { ...scopeWhere(scope), documentId, runId, status: 'open' } })
    ])
    if (!run || !run.current || run.status !== 'needs_review') return

    const activeCharacteristics = characteristics.filter((item) => item.status !== 'superseded')
    const allReviewed = activeCharacteristics.length > 0 && activeCharacteristics.every((item) =>
      ['validated', 'confirmed', 'rejected'].includes(item.status)
    )
    run.issueCount = openIssues.length
    if (openIssues.length || !allReviewed) {
      await this.runRepository.save(run)
      return
    }

    run.status = 'validated'
    await this.runRepository.save(run)
    const document = await this.documentRepository.findOne({ where: { ...scopeWhere(scope), id: documentId } })
    if (document?.latestRunId === runId) {
      document.status = 'validated'
      await this.documentRepository.save(document)
    }
  }

  async createExcelExport(
    scope: DrawingScope,
    documentId: string,
    runId: string,
    context: { [key: string]: string | number | boolean | null } = {}
  ): Promise<{ delivery: DrawingDeliveryRecord; buffer: Buffer; fileName: string }> {
    const { document, run, characteristics } = await this.getPublicationContext(scope, documentId, runId)
    if (!characteristics.length) throw new Error('No confirmed characteristics are available for export')
    if (!run.categoryCode) throw new Error('The drawing run does not have a category')
    const mapping = await this.registryService.getExcelMapping(scope, run.categoryCode)
    const workbook = XLSX.utils.book_new()
    const mainSheet = buildMainSheet(mapping, characteristics, context)
    XLSX.utils.book_append_sheet(
      workbook,
      mainSheet,
      run.categoryCode === 'shock_absorbing_ring' ? '减震圈' : '引出线组件'
    )
    const mappedKeys = new Set(
      mapping.columns
        .filter((column) => column.attributeCode)
        .map((column) => mappingKey(column.attributeCode ?? '', column.componentPath))
    )
    const unmapped = characteristics.filter(
      (item) => !mappedKeys.has(mappingKey(item.attributeCode, item.componentPath))
    )
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        unmapped.map((item) => ({
          物料号: item.materialNo ?? document.materialNo ?? '',
          属性代码: item.attributeCode,
          组件路径: item.componentPath ?? '',
          特性值: item.displayValue,
          单位: item.unit ?? '',
          状态: item.status,
          特性ID: item.id ?? ''
        }))
      ),
      '未映射特性'
    )
    if (this.registryService.getConfig(scope).includeEvidenceSheet) {
      const observationIds = [...new Set(characteristics.flatMap((item) => item.sourceObservationIds))]
      const observations = observationIds.length
        ? await this.observationRepository.find({ where: { ...scopeWhere(scope), id: In(observationIds) } })
        : []
      const characteristicByObservation = new Map<string, DrawingMaterialCharacteristic>()
      characteristics.forEach((item) =>
        item.sourceObservationIds.forEach((id) => characteristicByObservation.set(id, item))
      )
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          observations.map((observation) => {
            const characteristic = characteristicByObservation.get(observation.id ?? '')
            const locator = observation.locator.sourceType === 'pdf' ? observation.locator : undefined
            return {
              特性ID: characteristic?.id ?? '',
              观察值ID: observation.id ?? '',
              文件名: document.fileName,
              页码: observation.page,
              坐标: locator ? JSON.stringify(locator.box) : '',
              区域: observation.region,
              方法: observation.method,
              置信度: observation.confidence,
              证据原文: observation.evidenceText
            }
          })
        ),
        '证据索引'
      )
    }
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const fileName = `${document.materialNo ?? stripExtension(document.fileName)}-drawing-characteristics.xlsx`
    const delivery = await this.deliveryRepository.save(
      this.deliveryRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        documentId,
        runId,
        materialNo: document.materialNo,
        target: 'excel',
        status: 'pending',
        requestSummary: { confirmedCount: characteristics.length, unmappedCount: unmapped.length }
      })
    )
    return { delivery, buffer, fileName }
  }

  async completeExcelDelivery(
    scope: DrawingScope,
    deliveryId: string,
    input: { status: 'succeeded' | 'failed'; fileRef?: DrawingDeliveryRecord['outputFileRef']; errorMessage?: string }
  ): Promise<DrawingDeliveryRecord> {
    const delivery = await this.deliveryRepository.findOne({ where: { ...scopeWhere(scope), id: deliveryId } })
    if (!delivery || delivery.target !== 'excel') throw new Error('Excel delivery record was not found')
    delivery.status = input.status
    delivery.outputFileRef = input.fileRef
    delivery.targetReference = input.fileRef?.filePath
    delivery.errorCode = input.status === 'failed' ? 'excel_workspace_write_failed' : undefined
    delivery.errorMessage = input.errorMessage?.slice(0, 2000)
    delivery.publishedAt = input.status === 'succeeded' ? new Date() : undefined
    return this.deliveryRepository.save(delivery)
  }

  async listTable(
    scope: DrawingScope,
    table: 'documents' | 'characteristics' | 'issues' | 'registry' | 'proposals' | 'deliveries',
    input: { page?: number; pageSize?: number; search?: string; status?: string; documentId?: string; runId?: string; batchId?: string }
  ): Promise<{ items: object[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25))
    const skip = (page - 1) * pageSize
    const scopeParams = scopeQueryParams(scope)
    if (table === 'documents') {
      const qb = this.documentRepository.createQueryBuilder('item')
      applyScope(qb, scopeParams)
      if (input.status) qb.andWhere('item.status = :status', { status: input.status })
      if (input.search)
        qb.andWhere('(item.fileName ILIKE :search OR item.materialNo ILIKE :search)', { search: `%${input.search}%` })
      applyBatchDocumentFilter(qb, scopeParams, input.batchId, 'item.id')
      const [items, total] = await qb.orderBy('item.updatedAt', 'DESC').skip(skip).take(pageSize).getManyAndCount()
      const runIds = items.map((item) => item.latestRunId).filter((id): id is string => Boolean(id))
      const runs = runIds.length
        ? await this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } })
        : []
      const runById = new Map(runs.map((run) => [run.id, run]))
      const categoryCodes = [...new Set(
        runs.flatMap((run) => [
          run.categoryCode,
          ...(run.classificationCandidates?.map((candidate) => candidate.categoryCode) ?? [])
        ]).filter((code): code is string => Boolean(code))
      )]
      const categories = categoryCodes.length
        ? await this.categoryRepository.find({ where: { ...scopeWhere(scope), code: In(categoryCodes) } })
        : []
      const categoryByCode = new Map(categories.map((category) => [category.code, category]))
      const documentIds = items.map((item) => item.id).filter((id): id is string => Boolean(id))
      const batchItems = documentIds.length
        ? await this.batchItemRepository.find({ where: { ...scopeWhere(scope), documentId: In(documentIds) } })
        : []
      const batchIds = [...new Set(batchItems.map((item) => item.batchId).filter(Boolean))]
      const batches = batchIds.length
        ? await this.batchRepository.find({ where: { ...scopeWhere(scope), id: In(batchIds) } })
        : []
      const batchById = new Map(batches.map((batch) => [batch.id, batch]))
      const batchesByDocument = new Map<string, object[]>()
      batchItems.forEach((batchItem) => {
        const batch = batchById.get(batchItem.batchId)
        const current = batchesByDocument.get(batchItem.documentId) ?? []
        current.push({
          id: batchItem.batchId,
          itemId: batchItem.id,
          name: batch?.name ?? batchItem.batchId,
          batchRevision: batch?.batchRevision ?? 1,
          status: batch?.status,
          trackedRunId: batchItem.trackedRunId
        })
        batchesByDocument.set(batchItem.documentId, current)
      })
      const enriched = items.map((item) => {
        const run = item.latestRunId ? runById.get(item.latestRunId) : undefined
        const category = run?.categoryCode ? categoryByCode.get(run.categoryCode) : undefined
        const classificationSource = run?.categoryCode
          ? isHumanClassificationOverride(run) ? 'human' : 'agent'
          : undefined
        const documentBatches = item.id ? batchesByDocument.get(item.id) ?? [] : []
        const primaryBatch = documentBatches[0] as
          | { id?: string; name?: string; batchRevision?: number; status?: string; trackedRunId?: string }
          | undefined
        return {
          ...item,
          runId: run?.id,
          queueJobId: run?.queueJobId,
          queuedAt: run?.queuedAt,
          runErrorCode: run?.errorCode,
          runErrorMessage: run?.errorMessage,
          conversationId: run?.assistantConversationId,
          threadId: run?.assistantThreadId,
          executionId: run?.assistantExecutionId,
          executionStatus: run ? executionStatusFromRun(run.status) : 'unknown',
          categoryCode: run?.categoryCode,
          categoryName: category?.name,
          registryVersion: run?.registryVersion,
          classificationSource,
          classificationConfidence: run?.classificationConfidence,
          secondCandidateConfidence: run?.secondCandidateConfidence,
          classificationCandidates: run?.classificationCandidates?.map((candidate) => ({
            ...candidate,
            categoryName: categoryByCode.get(candidate.categoryCode)?.name
          })),
          classificationEvidenceText: readModelClassificationEvidence(run?.classificationEvidenceText),
          classificationEvidenceLocator: run?.classificationEvidenceLocator,
          classificationCorrectionComment: readHumanClassificationOverrideComment(run?.classificationEvidenceText),
          batchId: primaryBatch?.id,
          batchName: primaryBatch?.name,
          batchRevision: primaryBatch?.batchRevision,
          batchStatus: primaryBatch?.status,
          batches: documentBatches
        }
      })
      return { items: enriched, total, page, pageSize }
    }
    if (table === 'characteristics') {
      const qb = this.characteristicRepository.createQueryBuilder('item')
      applyScope(qb, scopeParams)
      if (input.status) qb.andWhere('item.status = :status', { status: input.status })
      if (input.documentId) qb.andWhere('item.documentId = :documentId', { documentId: input.documentId })
      if (input.runId) qb.andWhere('item.runId = :runId', { runId: input.runId })
      if (input.search)
        qb.andWhere('(item.attributeCode ILIKE :search OR item.displayValue ILIKE :search)', {
          search: `%${input.search}%`
        })
      applyBatchDocumentFilter(qb, scopeParams, input.batchId, 'item."documentId"')
      const [items, total] = await qb.orderBy('item.updatedAt', 'DESC').skip(skip).take(pageSize).getManyAndCount()
      const observationIds = [...new Set(items.flatMap((item) => item.sourceObservationIds))]
      const observations = observationIds.length
        ? await this.observationRepository.find({ where: { ...scopeWhere(scope), id: In(observationIds) } })
        : []
      const documentIds = [...new Set(items.map((item) => item.documentId))]
      const runIds = [...new Set(items.map((item) => item.runId))]
      const [documents, runs] = await Promise.all([
        documentIds.length
          ? this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(documentIds) } })
          : [],
        runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : []
      ])
      const documentById = new Map(documents.map((item) => [item.id, item]))
      const runById = new Map(runs.map((item) => [item.id, item]))
      const observationById = new Map(observations.map((item) => [item.id, item]))
      const registryScopes = new Map(
        items.map((item) => [`${item.categoryCode}:${item.registryVersion}`, item] as const)
      )
      const definitionsByScope = new Map(
        await Promise.all(
          [...registryScopes.entries()].map(async ([key, item]) => [
            key,
            await this.registryService.listDefinitions(scope, item.categoryCode, item.registryVersion)
          ] as const)
        )
      )
      const enriched = items.map((item) => {
        const evidence = item.sourceObservationIds
          .map((id) => observationById.get(id))
          .filter((value): value is DrawingAttributeObservation => Boolean(value))
        const attributeLabel = definitionsByScope
          .get(`${item.categoryCode}:${item.registryVersion}`)
          ?.find((definition) => definition.code === item.attributeCode)?.label
        return {
          ...item,
          fileName: documentById.get(item.documentId)?.fileName,
          documentMaterialNo: documentById.get(item.documentId)?.materialNo,
          runStatus: runById.get(item.runId)?.status,
          attributeLabel,
          evidence: evidence.map((value) => ({
            observationId: value.id,
            page: value.page,
            locator: value.locator,
            region: value.region,
            method: value.method,
            confidence: value.confidence,
            text: value.evidenceText
          }))
        }
      })
      return { items: enriched, total, page, pageSize }
    }
    if (table === 'issues') {
      const result = await pagedQuery(this.issueRepository, scopeParams, input, skip, page, pageSize)
      return { ...result, items: await this.enrichDocumentRows(scope, result.items as DrawingReviewIssue[]) }
    }
    if (table === 'proposals')
      return pagedQuery(this.proposalRepository, scopeParams, { ...input, batchId: undefined }, skip, page, pageSize)
    if (table === 'deliveries') {
      const result = await pagedQuery(
        this.deliveryRepository,
        scopeParams,
        { ...input, batchId: undefined },
        skip,
        page,
        pageSize
      )
      return { ...result, items: await this.enrichDeliveryRows(scope, result.items as DrawingDeliveryRecord[]) }
    }
    const qb = this.categoryRepository.createQueryBuilder('item')
    applyScope(qb, scopeParams)
    if (input.search)
      qb.andWhere('(item.code ILIKE :search OR item.name ILIKE :search)', { search: `%${input.search}%` })
    const [items, total] = await qb.orderBy('item.code', 'ASC').skip(skip).take(pageSize).getManyAndCount()
    return { items, total, page, pageSize }
  }

  async getDocumentFileReference(scope: DrawingScope, documentId: string) {
    const document = await this.documentRepository.findOne({ where: { ...scopeWhere(scope), id: documentId } })
    if (!document) throw new Error('Drawing source document was not found')
    return {
      documentId,
      fileName: document.fileName,
      mimeType: document.mimeType,
      size: document.fileSize,
      fileRef: document.fileRef
    }
  }

  private async findCharacteristic(scope: DrawingScope, id: string): Promise<DrawingMaterialCharacteristic> {
    const characteristic = await this.characteristicRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!characteristic) throw new Error('Drawing material characteristic was not found')
    return characteristic
  }

  private async getPublicationContext(scope: DrawingScope, documentId: string, runId: string) {
    const document = await this.documentRepository.findOne({ where: { ...scopeWhere(scope), id: documentId } })
    const run = await this.runRepository.findOne({
      where: { ...scopeWhere(scope), id: runId, documentId, current: true }
    })
    if (!document || !run) throw new Error('Current drawing document/run was not found')
    const characteristics = await this.characteristicRepository.find({
      where: { ...scopeWhere(scope), documentId, runId, status: 'confirmed' }
    })
    return { document, run, characteristics }
  }

  private async enrichDocumentRows<T extends { documentId: string; runId?: string }>(
    scope: DrawingScope,
    items: T[]
  ): Promise<object[]> {
    const documentIds = [...new Set(items.map((item) => item.documentId))]
    const runIds = [...new Set(items.map((item) => item.runId).filter((id): id is string => Boolean(id)))]
    const [documents, runs] = await Promise.all([
      documentIds.length
        ? this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(documentIds) } })
        : [],
      runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : []
    ])
    const documentById = new Map(documents.map((item) => [item.id, item]))
    const runById = new Map(runs.map((item) => [item.id, item]))
    return items.map((item) => ({
      ...item,
      fileName: documentById.get(item.documentId)?.fileName,
      documentMaterialNo: documentById.get(item.documentId)?.materialNo,
      runStatus: item.runId ? runById.get(item.runId)?.status : undefined
    }))
  }

  private async enrichDeliveryRows(scope: DrawingScope, items: DrawingDeliveryRecord[]): Promise<object[]> {
    const documentIds = [...new Set(items.map((item) => item.documentId).filter((id): id is string => Boolean(id)))]
    const runIds = [...new Set(items.map((item) => item.runId).filter((id): id is string => Boolean(id)))]
    const batchIds = [...new Set(items.map((item) => item.batchId).filter((id): id is string => Boolean(id)))]
    const [documents, runs, batches] = await Promise.all([
      documentIds.length
        ? this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(documentIds) } })
        : [],
      runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : [],
      batchIds.length ? this.batchRepository.find({ where: { ...scopeWhere(scope), id: In(batchIds) } }) : []
    ])
    const documentById = new Map(documents.map((item) => [item.id, item]))
    const runById = new Map(runs.map((item) => [item.id, item]))
    const batchById = new Map(batches.map((item) => [item.id, item]))
    return items.map((item) => {
      const document = item.documentId ? documentById.get(item.documentId) : undefined
      const batch = item.batchId ? batchById.get(item.batchId) : undefined
      return {
        ...item,
        sourceType: batch ? 'batch' : 'drawing',
        sourceName: batch?.name ?? document?.fileName ?? item.batchId ?? item.documentId,
        fileName: document?.fileName,
        batchName: batch?.name,
        documentMaterialNo: document?.materialNo,
        runStatus: item.runId ? runById.get(item.runId)?.status : undefined
      }
    })
  }
}

function executionStatusFromRun(status: DrawingExtractionRun['status']) {
  if (status === 'queued') return 'queued'
  if (['classifying', 'extracting', 'finalizing'].includes(status)) return 'running'
  if (status === 'validated' || status === 'needs_review') return 'succeeded'
  if (status === 'failed') return 'failed'
  return 'unknown'
}

function buildMainSheet(
  mapping: DrawingOutputMappingProfile,
  characteristics: DrawingMaterialCharacteristic[],
  context: { [key: string]: string | number | boolean | null }
) {
  const headers = mapping.columns.map((column) => column.header)
  const values = mapping.columns.map((column) => {
    if (column.externalContextKey) return context[column.externalContextKey] ?? ''
    const characteristic = characteristics.find(
      (item) =>
        item.attributeCode === column.attributeCode &&
        (column.componentPath ? item.componentPath === column.componentPath : !item.componentPath)
    )
    return characteristic ? formatForExcel(characteristic, column.formatter) : ''
  })
  return XLSX.utils.aoa_to_sheet([headers, values])
}

function formatForExcel(
  characteristic: DrawingMaterialCharacteristic,
  formatter: DrawingOutputMappingProfile['columns'][number]['formatter']
): string | number | boolean {
  if (formatter === 'boolean_cn' && characteristic.normalizedValue.kind === 'boolean') {
    return characteristic.normalizedValue.value ? '有' : '无'
  }
  if (formatter === 'dimension' && characteristic.normalizedValue.kind === 'dimension') {
    return characteristic.normalizedValue.value
  }
  if (characteristic.normalizedValue.kind === 'number') return characteristic.normalizedValue.value
  return characteristic.displayValue
}

function mappingKey(attributeCode: string, componentPath?: string): string {
  return `${componentPath ?? '$root'}::${attributeCode}`
}

function scopeWhere(scope: DrawingScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function scopeEntity(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function scopeQueryParams(scope: DrawingScope) {
  return { tenantId: scope.tenantId ?? null, organizationId: scope.organizationId ?? null }
}

function applyScope<T extends object>(
  qb: import('typeorm').SelectQueryBuilder<T>,
  scope: { tenantId: string | null; organizationId: string | null }
): void {
  qb.where('item.tenantId IS NOT DISTINCT FROM :tenantId', { tenantId: scope.tenantId }).andWhere(
    'item.organizationId IS NOT DISTINCT FROM :organizationId',
    { organizationId: scope.organizationId }
  )
}

function applyBatchDocumentFilter<T extends object>(
  qb: import('typeorm').SelectQueryBuilder<T>,
  scope: { tenantId: string | null; organizationId: string | null },
  batchId: string | undefined,
  documentExpression: string
): void {
  if (!batchId) return
  qb.andWhere(
    `EXISTS (
      SELECT 1
      FROM ${DRAWING_RECOGNITION_BATCH_ITEM_TABLE} batch_filter
      WHERE batch_filter."tenantId" IS NOT DISTINCT FROM :tenantId
        AND batch_filter."organizationId" IS NOT DISTINCT FROM :organizationId
        AND batch_filter."batchId" = :batchId
        AND batch_filter."documentId" = (${documentExpression})::text
    )`,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, batchId }
  )
}

async function pagedQuery<T extends object>(
  repository: Repository<T>,
  scope: { tenantId: string | null; organizationId: string | null },
  input: { search?: string; status?: string; documentId?: string; runId?: string; batchId?: string },
  skip: number,
  page: number,
  pageSize: number
): Promise<{ items: object[]; total: number; page: number; pageSize: number }> {
  const qb = repository.createQueryBuilder('item')
  applyScope(qb, scope)
  if (input.status) qb.andWhere('item.status = :status', { status: input.status })
  if (input.documentId) qb.andWhere('item.documentId = :documentId', { documentId: input.documentId })
  if (input.runId) qb.andWhere('item.runId = :runId', { runId: input.runId })
  applyBatchDocumentFilter(qb, scope, input.batchId, 'item."documentId"')
  const [items, total] = await qb.orderBy('item.updatedAt', 'DESC').skip(skip).take(pageSize).getManyAndCount()
  return { items, total, page, pageSize }
}

function requireId(id: string | undefined, label: string): string {
  if (!id) throw new Error(`Saved ${label} does not have an id`)
  return id
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '')
}
