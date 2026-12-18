import { createHash, randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { EntityManager, In, IsNull, Repository } from 'typeorm'
import * as XLSX from 'xlsx'
import {
  DrawingAttributeDefinition,
  DrawingAttributeObservation,
  DrawingBatchMaterialCharacteristic,
  DrawingBatchMaterialEditEvent,
  DrawingBatchSnapshot,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingReviewIssue,
  DrawingSourceDocument
} from './drawing-material.entities'
import type {
  DrawingBatchEditChange,
  DrawingBatchQuoteSnapshotV1,
  DrawingNormalizedValue,
  DrawingScope
} from './drawing-material.types'
import {
  normalizeDrawingMaterialLocale,
  type DrawingMaterialLocale
} from './drawing-material-i18n'
import { DrawingNormalizationService } from './drawing-normalization.service'

type BatchMatrixCandidate = {
  characteristicId: string
  documentId: string
  runId: string
  fileName: string
  displayValue: string
  unit?: string
  confidence?: number
  subjectKey: string
  subjectType: 'material' | 'component'
  componentType?: string
  componentOrdinal?: number
  evidence?: {
    observationId: string
    page: number
    locator: DrawingAttributeObservation['locator']
    text: string
  }
}

type BatchMatrixCell = {
  id?: string
  cellKey: string
  attributeCode: string
  attributeLabel: string
  subjectKey: string
  subjectType: 'material' | 'component'
  componentType?: string
  componentOrdinal?: number
  componentPath?: string
  displayValue?: string
  unit?: string
  status: 'missing' | DrawingBatchMaterialCharacteristic['status']
  confidence?: number
  revision?: number
  required: boolean
  valueType: DrawingNormalizedValue['kind']
  candidates: BatchMatrixCandidate[]
}

type BatchMatrixSubject = {
  subjectKey: string
  subjectType: 'material' | 'component'
  componentType?: string
  componentOrdinal?: number
  label: string
  propertyCount: number
  conflictCount: number
  missingRequiredCount: number
}

type BatchMatrixRow = {
  materialKey: string
  materialNo?: string
  categoryCode: string
  registryVersion: string
  sourceDocuments: {
    itemId: string
    documentId: string
    runId?: string
    fileName: string
    runStatus?: string
  }[]
  issueCount: number
  conflictCount: number
  status: 'processing' | 'conflict' | 'review' | 'confirmed'
  subjects: BatchMatrixSubject[]
  cells: { [cellKey: string]: BatchMatrixCell }
}

export interface DrawingBatchEditConflict {
  materialKey?: string
  cellKey?: string
  currentRevision: number
}

export class DrawingBatchEditConflictError extends Error {
  readonly errorCode: 'batch_revision_conflict' | 'cell_revision_conflict'
  readonly currentBatchRevision: number
  readonly conflicts: DrawingBatchEditConflict[]

  constructor(input: {
    errorCode: DrawingBatchEditConflictError['errorCode']
    message: string
    currentBatchRevision: number
    conflicts?: DrawingBatchEditConflict[]
  }) {
    super(input.message)
    this.name = 'DrawingBatchEditConflictError'
    this.errorCode = input.errorCode
    this.currentBatchRevision = input.currentBatchRevision
    this.conflicts = input.conflicts ?? []
  }
}

interface DrawingBatchContext {
  items: DrawingRecognitionBatchItem[]
  aggregates: DrawingBatchMaterialCharacteristic[]
  issues: DrawingReviewIssue[]
  documentById: Map<string, DrawingSourceDocument>
  runById: Map<string, DrawingExtractionRun>
}

export interface DrawingBatchMatrixResult {
  batch: DrawingRecognitionBatch
  partitions: { categoryCode: string; registryVersion: string; rowCount: number }[]
  selectedPartition?: { categoryCode: string; registryVersion: string }
  columns: {
    cellKey: string
    attributeCode: string
    label: string
    subjectKey: string
    subjectType: 'material' | 'component'
    componentType?: string
    componentOrdinal?: number
    componentPath?: string
    valueType: DrawingNormalizedValue['kind']
    unit?: string
    allowedUnits: string[]
    enumValues: { code: string; labels: string[] }[]
    required: boolean
  }[]
  rows: BatchMatrixRow[]
  summary: {
    processingCount: number
    conflictCount: number
    missingRequiredCount: number
    unconfirmedCount: number
    openIssueCount: number
    canSeal: boolean
  }
}

@Injectable()
export class DrawingRecognitionBatchService {
  constructor(
    @InjectRepository(DrawingRecognitionBatch)
    private readonly batchRepository: Repository<DrawingRecognitionBatch>,
    @InjectRepository(DrawingRecognitionBatchItem)
    private readonly itemRepository: Repository<DrawingRecognitionBatchItem>,
    @InjectRepository(DrawingBatchMaterialCharacteristic)
    private readonly aggregateRepository: Repository<DrawingBatchMaterialCharacteristic>,
    @InjectRepository(DrawingBatchMaterialEditEvent)
    private readonly editEventRepository: Repository<DrawingBatchMaterialEditEvent>,
    @InjectRepository(DrawingBatchSnapshot)
    private readonly snapshotRepository: Repository<DrawingBatchSnapshot>,
    @InjectRepository(DrawingSourceDocument)
    private readonly documentRepository: Repository<DrawingSourceDocument>,
    @InjectRepository(DrawingExtractionRun)
    private readonly runRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly sourceCharacteristicRepository: Repository<DrawingMaterialCharacteristic>,
    @InjectRepository(DrawingAttributeObservation)
    private readonly observationRepository: Repository<DrawingAttributeObservation>,
    @InjectRepository(DrawingAttributeDefinition)
    private readonly definitionRepository: Repository<DrawingAttributeDefinition>,
    @InjectRepository(DrawingReviewIssue)
    private readonly issueRepository: Repository<DrawingReviewIssue>,
    private readonly normalizationService: DrawingNormalizationService
  ) {}

  async createBatch(scope: DrawingScope, input: { name?: string } = {}): Promise<DrawingRecognitionBatch> {
    const now = new Date()
    return this.batchRepository.save(
      this.batchRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        name: input.name?.trim() || `Drawing batch ${now.toISOString().slice(0, 16).replace('T', ' ')}`,
        batchRevision: 1,
        revision: 1,
        status: 'draft'
      })
    )
  }

  async addDocuments(
    scope: DrawingScope,
    batchId: string,
    documentIds: string[]
  ): Promise<{ batch: DrawingRecognitionBatch; addedCount: number; skippedCount: number }> {
    const batch = await this.requireEditableBatch(scope, batchId)
    const uniqueIds = [...new Set(documentIds.map((id) => id.trim()).filter(Boolean))]
    if (!uniqueIds.length) throw new Error('Select at least one drawing document')
    const documents = await this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(uniqueIds) } })
    if (documents.length !== uniqueIds.length) throw new Error('One or more drawing documents were not found')
    const existing = await this.itemRepository.find({ where: { ...scopeWhere(scope), batchId } })
    const existingIds = new Set(existing.map((item) => item.documentId))
    const additions = documents.filter((document) => document.id && !existingIds.has(document.id))
    if (additions.length) {
      await this.itemRepository.save(
        additions.map((document) =>
          this.itemRepository.create({
            ...scopeEntity(scope),
            createdById: scope.userId,
            batchId,
            documentId: requireId(document.id, 'document'),
            trackedRunId: document.latestRunId
          })
        )
      )
      batch.revision += 1
      batch.status = 'processing'
      await this.batchRepository.save(batch)
    }
    await this.synchronizeBatch(scope, batchId)
    return { batch, addedCount: additions.length, skippedCount: documents.length - additions.length }
  }

  async attachUploadedDocument(
    scope: DrawingScope,
    batchId: string,
    documentId: string
  ): Promise<{ batch: DrawingRecognitionBatch; addedCount: number; skippedCount: number }> {
    return this.addDocuments(scope, batchId, [documentId])
  }

  async listBatches(
    scope: DrawingScope,
    input: { page?: number; pageSize?: number; search?: string; status?: string }
  ): Promise<{ items: object[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25))
    const qb = this.batchRepository.createQueryBuilder('item')
    applyScope(qb, scopeQueryParams(scope))
    if (input.status) qb.andWhere('item.status = :status', { status: input.status })
    if (input.search) qb.andWhere('item.name ILIKE :search', { search: `%${input.search}%` })
    const [batches, total] = await qb
      .orderBy('item.updatedAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    const ids = batches.map((batch) => batch.id).filter((id): id is string => Boolean(id))
    const items = ids.length
      ? await this.itemRepository.find({ where: { ...scopeWhere(scope), batchId: In(ids) } })
      : []
    const counts = new Map<string, number>()
    items.forEach((item) => counts.set(item.batchId, (counts.get(item.batchId) ?? 0) + 1))
    return {
      items: batches.map((batch) => ({ ...batch, documentCount: batch.id ? counts.get(batch.id) ?? 0 : 0 })),
      total,
      page,
      pageSize
    }
  }

  async getMatrix(
    scope: DrawingScope,
    batchId: string,
    input: { categoryCode?: string; registryVersion?: string } = {}
  ): Promise<DrawingBatchMatrixResult> {
    const batch = await this.synchronizeBatch(scope, batchId)
    const items = await this.itemRepository.find({ where: { ...scopeWhere(scope), batchId } })
    const documentIds = items.map((item) => item.documentId)
    const runIds = items.map((item) => item.trackedRunId).filter((id): id is string => Boolean(id))
    const [documents, runs, aggregates, issues] = await Promise.all([
      documentIds.length
        ? this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(documentIds) } })
        : [],
      runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : [],
      this.aggregateRepository.find({ where: { ...scopeWhere(scope), batchId } }),
      runIds.length
        ? this.issueRepository.find({ where: { ...scopeWhere(scope), runId: In(runIds), status: 'open' } })
        : []
    ])
    const documentById = new Map(
      documents.map((document) => [requireId(document.id, 'document'), document] as const)
    )
    const runById = new Map(runs.map((run) => [requireId(run.id, 'run'), run] as const))
    const partitionKeys = new Set<string>()
    runs.forEach((run) => {
      if (run.categoryCode && run.registryVersion) partitionKeys.add(partitionKey(run.categoryCode, run.registryVersion))
    })
    aggregates.forEach((item) => partitionKeys.add(partitionKey(item.categoryCode, item.registryVersion)))
    const selectedKey = input.categoryCode && input.registryVersion
      ? partitionKey(input.categoryCode, input.registryVersion)
      : [...partitionKeys].sort()[0]
    const selected = selectedKey ? readPartitionKey(selectedKey) : undefined
    const selectedAggregates = selected
      ? aggregates.filter(
          (item) => item.categoryCode === selected.categoryCode && item.registryVersion === selected.registryVersion
        )
      : []
    const definitions = selected
      ? await this.definitionRepository.find({
          where: {
            ...scopeWhere(scope),
            categoryCode: selected.categoryCode,
            version: selected.registryVersion,
            active: true
          },
          order: { code: 'ASC' }
        })
      : []
    const sourceIds = [...new Set(selectedAggregates.flatMap((item) => item.sourceCharacteristicIds))]
    const sourceCharacteristics = sourceIds.length
      ? await this.sourceCharacteristicRepository.find({ where: { ...scopeWhere(scope), id: In(sourceIds) } })
      : []
    const observationIds = [...new Set(sourceCharacteristics.flatMap((item) => item.sourceObservationIds))]
    const observations = observationIds.length
      ? await this.observationRepository.find({ where: { ...scopeWhere(scope), id: In(observationIds) } })
      : []
    const observationById = new Map(observations.map((item) => [item.id, item]))
    const itemByRun = new Map(items.map((item) => [item.trackedRunId, item]))
    const sourceById = new Map(sourceCharacteristics.map((item) => [item.id, item]))
    const definitionByCode = new Map(definitions.map((definition) => [definition.code, definition]))

    const dynamicColumnKeys = new Set(selectedAggregates.map((item) => item.cellKey))
    definitions
      .filter(
        (definition) =>
          !definition.componentType &&
          !selectedAggregates.some((aggregate) => aggregate.attributeCode === definition.code)
      )
      .forEach((definition) => dynamicColumnKeys.add(cellKey(definition.code)))
    const columns = [...dynamicColumnKeys]
      .map((key) => {
        const aggregate = selectedAggregates.find((item) => item.cellKey === key)
        const attributeCode = aggregate?.attributeCode ?? key
        const definition = definitionByCode.get(attributeCode)
        const subject = subjectDescriptor(aggregate?.componentPath, definition?.componentType)
        return {
          ...subject,
          cellKey: key,
          attributeCode,
          label: definition?.label ?? attributeCode,
          componentPath: aggregate?.componentPath,
          valueType: definition?.valueType ?? ('string' as const),
          unit: definition?.defaultUnit,
          allowedUnits: definition?.allowedUnits ?? [],
          enumValues: definition?.enumValues ?? [],
          required: definition?.required ?? false
        }
      })
      .sort((left, right) => left.label.localeCompare(right.label))

    const rowsByKey = new Map<string, BatchMatrixRow>()
    if (selected) {
      items.forEach((item) => {
        const run = item.trackedRunId ? runById.get(item.trackedRunId) : undefined
        if (run?.categoryCode !== selected.categoryCode || run.registryVersion !== selected.registryVersion) return
        const document = documentById.get(item.documentId)
        if (!document) return
        const materialNo = normalizeMaterialNo(item.materialNoOverride ?? document.materialNo)
        const key = materialKey(materialNo, item.documentId)
        const row = rowsByKey.get(key) ?? {
          materialKey: key,
          materialNo,
          categoryCode: selected.categoryCode,
          registryVersion: selected.registryVersion,
          sourceDocuments: [],
          issueCount: 0,
          conflictCount: 0,
          status: 'review',
          subjects: [],
          cells: {}
        }
        row.sourceDocuments.push({
          itemId: requireId(item.id, 'batch item'),
          documentId: item.documentId,
          runId: item.trackedRunId,
          fileName: document.fileName,
          runStatus: run?.status
        })
        row.issueCount += issues.filter((issue) => issue.runId === item.trackedRunId).length
        rowsByKey.set(key, row)
      })
    }
    selectedAggregates.forEach((aggregate) => {
      const row = rowsByKey.get(aggregate.materialKey)
      if (!row) return
      const definition = definitionByCode.get(aggregate.attributeCode)
      const candidates = aggregate.sourceCharacteristicIds.flatMap((id) => {
        const source = sourceById.get(id)
        if (!source) return []
        const item = itemByRun.get(source.runId)
        const document = item ? documentById.get(item.documentId) : undefined
        const observation = source.sourceObservationIds
          .map((observationId) => observationById.get(observationId))
          .find((value): value is DrawingAttributeObservation => Boolean(value))
        return [{
          characteristicId: id,
          documentId: source.documentId,
          runId: source.runId,
          fileName: document?.fileName ?? source.documentId,
          displayValue: source.displayValue,
          unit: source.unit,
          confidence: source.confidence,
          ...subjectDescriptor(source.componentPath, definition?.componentType),
          evidence: observation?.id
            ? {
                observationId: observation.id,
                page: observation.page,
                locator: observation.locator,
                text: observation.evidenceText
              }
            : undefined
        } satisfies BatchMatrixCandidate]
      })
      row.cells[aggregate.cellKey] = {
        id: aggregate.id,
        cellKey: aggregate.cellKey,
        attributeCode: aggregate.attributeCode,
        attributeLabel: definition?.label ?? aggregate.attributeCode,
        ...subjectDescriptor(aggregate.componentPath, definition?.componentType),
        componentPath: aggregate.componentPath,
        displayValue: aggregate.displayValue,
        unit: aggregate.unit,
        status: aggregate.status,
        confidence: aggregate.confidence,
        revision: aggregate.revision,
        required: definition?.required ?? false,
        valueType: definition?.valueType ?? 'string',
        candidates
      }
    })
    rowsByKey.forEach((row) => {
      columns.forEach((column) => {
        row.cells[column.cellKey] ??= {
          cellKey: column.cellKey,
          attributeCode: column.attributeCode,
          attributeLabel: column.label,
          subjectKey: column.subjectKey,
          subjectType: column.subjectType,
          componentType: column.componentType,
          componentOrdinal: column.componentOrdinal,
          componentPath: column.componentPath,
          status: 'missing',
          required: column.required,
          valueType: column.valueType,
          candidates: []
        }
      })
      const statuses = Object.values(row.cells).map((cell) => cell.status)
      row.conflictCount = statuses.filter((status) => status === 'conflict').length
      row.subjects = buildMatrixSubjects(row.cells)
      row.status = row.sourceDocuments.some((source) => !isRunReviewable(source.runStatus))
        ? 'processing'
        : statuses.includes('conflict')
          ? 'conflict'
          : statuses.length > 0 && statuses.every((status) => status === 'confirmed' || status === 'missing')
            ? 'confirmed'
            : 'review'
    })
    const rowCounts = new Map<string, Set<string>>()
    items.forEach((item) => {
      const run = item.trackedRunId ? runById.get(item.trackedRunId) : undefined
      const document = documentById.get(item.documentId)
      if (!run?.categoryCode || !run.registryVersion || !document) return
      const key = partitionKey(run.categoryCode, run.registryVersion)
      const values = rowCounts.get(key) ?? new Set<string>()
      values.add(materialKey(normalizeMaterialNo(item.materialNoOverride ?? document.materialNo), item.documentId))
      rowCounts.set(key, values)
    })
    const summary = await this.buildMatrixSummary(scope, batch, { items, aggregates, issues, documentById, runById })
    return {
      batch,
      partitions: [...partitionKeys].sort().map((key) => {
        const partition = readPartitionKey(key)
        return { ...partition, rowCount: rowCounts.get(key)?.size ?? 0 }
      }),
      selectedPartition: selected,
      columns,
      rows: [...rowsByKey.values()].sort((left, right) =>
        (left.materialNo ?? left.sourceDocuments[0]?.fileName ?? '').localeCompare(
          right.materialNo ?? right.sourceDocuments[0]?.fileName ?? ''
        )
      ),
      summary
    }
  }

  async saveEdits(
    scope: DrawingScope,
    batchId: string,
    expectedBatchRevision: number,
    changes: DrawingBatchEditChange[]
  ): Promise<{ batch: DrawingRecognitionBatch; savedCount: number }> {
    if (!changes.length) throw new Error('No batch changes were provided')
    await this.synchronizeBatch(scope, batchId)
    const manager = this.batchRepository.manager
    await manager.transaction(async (transaction) => {
      const batchRepository = transaction.getRepository(DrawingRecognitionBatch)
      const batch = await batchRepository.findOne({ where: { ...scopeWhere(scope), id: batchId } })
      if (!batch || batch.sealedAt) throw new Error('Drawing batch is not editable')
      if (batch.revision !== expectedBatchRevision) {
        throw new DrawingBatchEditConflictError({
          errorCode: 'batch_revision_conflict',
          message: `Drawing batch revision conflict: expected ${expectedBatchRevision}, received ${batch.revision}`,
          currentBatchRevision: batch.revision,
          conflicts: await this.describeCurrentEditRevisions(transaction, scope, batchId, changes, batch.revision)
        })
      }
      for (const change of changes) {
        if (change.kind === 'material_no') await this.saveMaterialNoChange(transaction, scope, batch, change)
        else await this.saveCharacteristicChange(transaction, scope, batch, change)
      }
      batch.revision += 1
      batch.status = 'review'
      await batchRepository.save(batch)
    })
    const batch = await this.synchronizeBatch(scope, batchId)
    return { batch, savedCount: changes.length }
  }

  async confirmMaterials(
    scope: DrawingScope,
    batchId: string,
    materialKeys: string[]
  ): Promise<{ batch: DrawingRecognitionBatch; confirmedCount: number }> {
    const batch = await this.synchronizeBatch(scope, batchId)
    if (batch.sealedAt) throw new Error('Sealed drawing batches cannot be changed')
    const keys = [...new Set(materialKeys)]
    if (!keys.length) throw new Error('Select at least one material')
    const context = await this.loadBatchContext(scope, batchId)
    for (const key of keys) await this.validateMaterialForConfirmation(scope, key, context)
    const aggregates = context.aggregates.filter((item) => keys.includes(item.materialKey))
    const now = new Date()
    aggregates.forEach((item) => {
      item.status = 'confirmed'
      item.reviewedById = scope.userId
      item.reviewedAt = now
      item.revision += 1
    })
    await this.aggregateRepository.save(aggregates)
    batch.revision += 1
    batch.status = 'review'
    await this.batchRepository.save(batch)
    return { batch, confirmedCount: keys.length }
  }

  async sealBatch(scope: DrawingScope, batchId: string): Promise<DrawingBatchQuoteSnapshotV1> {
    const batch = await this.synchronizeBatch(scope, batchId)
    if (batch.sealedAt && batch.snapshotId) return this.getConfirmedSnapshot(scope, batch.snapshotId)
    const context = await this.loadBatchContext(scope, batchId)
    const materialKeys = [...new Set(context.items.map((item) => {
      const document = context.documentById.get(item.documentId)
      return materialKey(normalizeMaterialNo(item.materialNoOverride ?? document?.materialNo), item.documentId)
    }))]
    for (const key of materialKeys) {
      if (key.startsWith('document:')) throw new Error('Every batch drawing must have a material number before sealing')
      await this.validateMaterialForConfirmation(scope, key, context)
      const cells = context.aggregates.filter((item) => item.materialKey === key)
      if (!cells.length || cells.some((item) => item.status !== 'confirmed'))
        throw new Error(`Material '${key.slice('material:'.length)}' is not confirmed`)
    }
    const confirmedAt = new Date()
    const snapshotId = randomUUID()
    const payload = await this.buildSnapshotPayload(scope, snapshotId, batch, confirmedAt, context)
    const contentHash = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
    await this.snapshotRepository.save(
      this.snapshotRepository.create({
        id: snapshotId,
        ...scopeEntity(scope),
        createdById: scope.userId,
        batchId,
        batchRevision: batch.batchRevision,
        schemaVersion: 1,
        contentHash,
        payload
      })
    )
    batch.snapshotId = snapshotId
    batch.sealedAt = confirmedAt
    batch.sealedById = scope.userId
    batch.status = 'confirmed'
    batch.revision += 1
    await this.batchRepository.save(batch)
    return payload
  }

  async createRevision(scope: DrawingScope, batchId: string): Promise<DrawingRecognitionBatch> {
    const parent = await this.requireBatch(scope, batchId)
    if (!parent.sealedAt) throw new Error('Only sealed drawing batches can create a new revision')
    const parentItems = await this.itemRepository.find({ where: { ...scopeWhere(scope), batchId } })
    const documents = parentItems.length
      ? await this.documentRepository.find({
          where: { ...scopeWhere(scope), id: In(parentItems.map((item) => item.documentId)) }
        })
      : []
    const documentById = new Map(documents.map((document) => [document.id, document]))
    const revision = await this.batchRepository.save(
      this.batchRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        name: parent.name,
        parentBatchId: requireId(parent.id, 'parent batch'),
        batchRevision: parent.batchRevision + 1,
        revision: 1,
        status: 'processing'
      })
    )
    const revisionId = requireId(revision.id, 'batch revision')
    if (parentItems.length) {
      await this.itemRepository.save(
        parentItems.map((item) =>
          this.itemRepository.create({
            ...scopeEntity(scope),
            createdById: scope.userId,
            batchId: revisionId,
            documentId: item.documentId,
            trackedRunId: documentById.get(item.documentId)?.latestRunId,
            materialNoOverride: item.materialNoOverride
          })
        )
      )
    }
    return this.synchronizeBatch(scope, revisionId)
  }

  async listEditHistory(
    scope: DrawingScope,
    batchId: string,
    input: { page?: number; pageSize?: number }
  ): Promise<{ items: DrawingBatchMaterialEditEvent[]; total: number; page: number; pageSize: number }> {
    await this.requireBatch(scope, batchId)
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25))
    const [items, total] = await this.editEventRepository.findAndCount({
      where: { ...scopeWhere(scope), batchId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items, total, page, pageSize }
  }

  async getConfirmedSnapshot(scope: DrawingScope, snapshotId: string): Promise<DrawingBatchQuoteSnapshotV1> {
    const snapshot = await this.snapshotRepository.findOne({ where: { ...scopeWhere(scope), id: snapshotId } })
    if (!snapshot) throw new Error('Drawing batch snapshot was not found')
    return snapshot.payload
  }

  async getConfirmedSnapshotForBatch(scope: DrawingScope, batchId: string): Promise<DrawingBatchQuoteSnapshotV1> {
    const batch = await this.requireBatch(scope, batchId)
    if (!batch.snapshotId || !batch.sealedAt) throw new Error('Seal the drawing batch before creating a quotation')
    return this.getConfirmedSnapshot(scope, batch.snapshotId)
  }

  async createMatrixExcel(
    scope: DrawingScope,
    batchId: string,
    input: { categoryCode?: string; registryVersion?: string; locale?: string | null } = {}
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const locale = normalizeDrawingMaterialLocale(input.locale)
    const labels = matrixExcelLabels(locale)
    const first = await this.getMatrix(scope, batchId, {
      categoryCode: input.categoryCode,
      registryVersion: input.registryVersion
    })
    const workbook = XLSX.utils.book_new()
    const partitions = first.partitions.length
      ? first.partitions
      : first.selectedPartition
        ? [{ ...first.selectedPartition, rowCount: first.rows.length }]
        : []
    const selectedKey = input.categoryCode && input.registryVersion
      ? partitionKey(input.categoryCode, input.registryVersion)
      : undefined
    const exportPartitions = selectedKey
      ? partitions.filter((partition) => partitionKey(partition.categoryCode, partition.registryVersion) === selectedKey)
      : partitions
    const effectivePartitions = exportPartitions.length ? exportPartitions : partitions
    if (!effectivePartitions.length) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([[labels.empty]]), labels.emptySheet)
    }
    for (const partition of effectivePartitions) {
      const matrix = samePartition(first.selectedPartition, partition)
        ? first
        : await this.getMatrix(scope, batchId, partition)
      const headers = [
        labels.materialNo,
        labels.sourceDrawings,
        labels.structure,
        labels.status,
        labels.issueCount,
        ...matrix.columns.map((column) => {
          const subject = column.subjectType === 'component' ? column.subjectKey : labels.materialSubject
          return `${subject} · ${column.label}${column.unit ? ` · ${column.unit}` : ''}`
        })
      ]
      const rows = matrix.rows.map((row) => [
        row.materialNo ?? '',
        row.sourceDocuments.map((source) => source.fileName).join('\n'),
        row.subjects.map((subject) => subject.subjectKey).join('\n'),
        labels.statuses[row.status] ?? row.status,
        row.issueCount + row.conflictCount,
        ...matrix.columns.map((column) => {
          const cell = row.cells[column.cellKey]
          return cell?.unit && cell.displayValue && !cell.displayValue.includes(cell.unit)
            ? `${cell.displayValue} ${cell.unit}`
            : cell?.displayValue ?? ''
        })
      ])
      const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows])
      sheet['!cols'] = [
        { wch: 22 },
        { wch: 36 },
        { wch: 34 },
        { wch: 14 },
        { wch: 10 },
        ...matrix.columns.map(() => ({ wch: 22 }))
      ]
      XLSX.utils.book_append_sheet(
        workbook,
        sheet,
        safeSheetName(`${partition.categoryCode}-${partition.registryVersion}`)
      )
    }
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const suffix = locale === 'en-US' ? 'material-library' : '物料库'
    return { buffer, fileName: `${safeFileName(first.batch.name)}-${suffix}.xlsx` }
  }

  private async synchronizeBatch(scope: DrawingScope, batchId: string): Promise<DrawingRecognitionBatch> {
    const batch = await this.requireBatch(scope, batchId)
    if (batch.sealedAt) return batch
    const items = await this.itemRepository.find({ where: { ...scopeWhere(scope), batchId } })
    const documents = items.length
      ? await this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(items.map((item) => item.documentId)) } })
      : []
    const documentById = new Map(documents.map((document) => [document.id, document]))
    let sourceChanged = false
    items.forEach((item) => {
      const latestRunId = documentById.get(item.documentId)?.latestRunId
      if (item.trackedRunId !== latestRunId) {
        item.trackedRunId = latestRunId
        sourceChanged = true
      }
    })
    if (sourceChanged) {
      await this.itemRepository.save(items)
      batch.revision += 1
    }
    await this.rebuildAggregates(scope, batch, items, documents)
    const runIds = items.map((item) => item.trackedRunId).filter((id): id is string => Boolean(id))
    const runs = runIds.length ? await this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : []
    const nextStatus = !items.length
      ? 'draft'
      : runs.length !== runIds.length || runs.some((run) => !isRunReviewable(run.status))
        ? 'processing'
        : 'review'
    if (batch.status !== nextStatus) batch.status = nextStatus
    return this.batchRepository.save(batch)
  }

  private async rebuildAggregates(
    scope: DrawingScope,
    batch: DrawingRecognitionBatch,
    items: DrawingRecognitionBatchItem[],
    documents: DrawingSourceDocument[]
  ): Promise<void> {
    const batchId = requireId(batch.id, 'batch')
    const runIds = items.map((item) => item.trackedRunId).filter((id): id is string => Boolean(id))
    const [runs, sourceCharacteristics, existing, definitions] = await Promise.all([
      runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : [],
      runIds.length
        ? this.sourceCharacteristicRepository.find({ where: { ...scopeWhere(scope), runId: In(runIds) } })
        : [],
      this.aggregateRepository.find({ where: { ...scopeWhere(scope), batchId } }),
      this.definitionRepository.find({ where: { ...scopeWhere(scope), active: true } })
    ])
    const itemByRunId = new Map(items.map((item) => [item.trackedRunId, item]))
    const documentById = new Map(documents.map((document) => [document.id, document]))
    const runById = new Map(runs.map((run) => [run.id, run]))
    const definitionByKey = new Map(
      definitions.map((definition) => [definitionKey(definition.categoryCode, definition.version, definition.code), definition])
    )
    const grouped = new Map<string, DrawingMaterialCharacteristic[]>()
    const groupMeta = new Map<string, {
      materialKey: string
      materialNo?: string
      categoryCode: string
      registryVersion: string
      attributeCode: string
      componentPath?: string
      cellKey: string
    }>()
    sourceCharacteristics
      .filter((source) => !['rejected', 'superseded'].includes(source.status))
      .forEach((source) => {
        const item = itemByRunId.get(source.runId)
        const document = item ? documentById.get(item.documentId) : undefined
        if (!item || !document) return
        const materialNo = normalizeMaterialNo(item.materialNoOverride ?? document.materialNo)
        const rowKey = materialKey(materialNo, item.documentId)
        const definition = definitionByKey.get(
          definitionKey(source.categoryCode, source.registryVersion, source.attributeCode)
        )
        const subject = subjectDescriptor(source.componentPath, definition?.componentType)
        const componentPath = subject.subjectType === 'component' ? subject.subjectKey : undefined
        const sourceCellKey = cellKey(source.attributeCode, componentPath)
        const key = aggregateKey(rowKey, source.categoryCode, source.registryVersion, sourceCellKey)
        const values = grouped.get(key) ?? []
        values.push(source)
        grouped.set(key, values)
        groupMeta.set(key, {
          materialKey: rowKey,
          materialNo,
          categoryCode: source.categoryCode,
          registryVersion: source.registryVersion,
          attributeCode: source.attributeCode,
          componentPath,
          cellKey: sourceCellKey
        })
      })
    const existingByKey = new Map(
      existing.map((item) => [aggregateKey(item.materialKey, item.categoryCode, item.registryVersion, item.cellKey), item])
    )
    const desiredKeys = new Set(grouped.keys())
    const changed: DrawingBatchMaterialCharacteristic[] = []
    grouped.forEach((sources, key) => {
      const meta = groupMeta.get(key)
      if (!meta) return
      const fingerprint = sourceFingerprint(sources)
      const aggregate = existingByKey.get(key)
      if (aggregate?.sourceFingerprint === fingerprint) return
      const distinctValues = new Map(sources.map((source) => [normalizedKey(source.normalizedValue), source]))
      const first = sources[0]
      const next = aggregate ?? this.aggregateRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        batchId,
        ...meta,
        revision: 0
      })
      next.materialNo = meta.materialNo
      next.sourceCharacteristicIds = sources.map((source) => requireId(source.id, 'source characteristic'))
      next.sourceFingerprint = fingerprint
      next.selectedSourceCharacteristicId = undefined
      next.revision += 1
      next.reviewedAt = undefined
      next.reviewedById = undefined
      if (distinctValues.size === 1) {
        next.normalizedValue = first.normalizedValue
        next.displayValue = first.displayValue
        next.unit = first.unit
        next.confidence = Math.max(...sources.map((source) => source.confidence ?? 0)) || undefined
        next.status = 'candidate'
      } else {
        next.normalizedValue = undefined
        next.displayValue = undefined
        next.unit = undefined
        next.confidence = undefined
        next.status = 'conflict'
      }
      next.origin = 'source'
      changed.push(next)
    })
    if (changed.length) await this.aggregateRepository.save(changed)
    const validManualKeys = new Set<string>()
    items.forEach((item) => {
      const document = documentById.get(item.documentId)
      const run = item.trackedRunId ? runById.get(item.trackedRunId) : undefined
      if (!document || !run?.categoryCode || !run.registryVersion) return
      const rowKey = materialKey(normalizeMaterialNo(item.materialNoOverride ?? document.materialNo), item.documentId)
      validManualKeys.add(`${rowKey}\u0000${partitionKey(run.categoryCode, run.registryVersion)}`)
    })
    const stale = existing.filter((item) => {
      const key = aggregateKey(item.materialKey, item.categoryCode, item.registryVersion, item.cellKey)
      if (desiredKeys.has(key)) return false
      if (!item.sourceFingerprint && item.origin === 'human')
        return !validManualKeys.has(`${item.materialKey}\u0000${partitionKey(item.categoryCode, item.registryVersion)}`)
      return true
    })
    if (stale.length) await this.aggregateRepository.remove(stale)
  }

  private async saveMaterialNoChange(
    manager: EntityManager,
    scope: DrawingScope,
    batch: DrawingRecognitionBatch,
    change: Extract<DrawingBatchEditChange, { kind: 'material_no' }>
  ): Promise<void> {
    const itemRepository = manager.getRepository(DrawingRecognitionBatchItem)
    const item = await itemRepository.findOne({
      where: { ...scopeWhere(scope), id: change.itemId, batchId: requireId(batch.id, 'batch') }
    })
    if (!item) throw new Error('Drawing batch item was not found')
    const materialNo = normalizeMaterialNo(change.materialNo)
    if (!materialNo) throw new Error('materialNo must not be empty')
    const document = await manager.getRepository(DrawingSourceDocument).findOne({
      where: { ...scopeWhere(scope), id: item.documentId }
    })
    const before = item.materialNoOverride ?? document?.materialNo ?? null
    item.materialNoOverride = materialNo
    await itemRepository.save(item)
    await manager.getRepository(DrawingBatchMaterialEditEvent).save(
      manager.getRepository(DrawingBatchMaterialEditEvent).create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        batchId: item.batchId,
        action: 'material_no_changed',
        subjectId: requireId(item.id, 'batch item'),
        before: { materialNo: before },
        after: { materialNo },
        sourceCharacteristicIds: [],
        revision: batch.revision + 1
      })
    )
  }

  private async saveCharacteristicChange(
    manager: EntityManager,
    scope: DrawingScope,
    batch: DrawingRecognitionBatch,
    change: Extract<DrawingBatchEditChange, { kind: 'characteristic' }>
  ): Promise<void> {
    const definition = await manager.getRepository(DrawingAttributeDefinition).findOne({
      where: {
        ...scopeWhere(scope),
        categoryCode: change.categoryCode,
        version: change.registryVersion,
        code: change.attributeCode,
        active: true
      }
    })
    if (!definition) throw new Error(`Registry attribute '${change.attributeCode}' was not found`)
    const aggregateRepository = manager.getRepository(DrawingBatchMaterialCharacteristic)
    const subject = subjectDescriptor(change.componentPath, definition.componentType)
    const componentPath = subject.subjectType === 'component' ? subject.subjectKey : undefined
    const key = cellKey(change.attributeCode, componentPath)
    let aggregate = await aggregateRepository.findOne({
      where: {
        ...scopeWhere(scope),
        batchId: requireId(batch.id, 'batch'),
        materialKey: change.materialKey,
        categoryCode: change.categoryCode,
        registryVersion: change.registryVersion,
        cellKey: key
      }
    })
    if (aggregate && change.expectedRevision !== undefined && aggregate.revision !== change.expectedRevision)
      throw new DrawingBatchEditConflictError({
        errorCode: 'cell_revision_conflict',
        message: `Characteristic revision conflict for '${key}'`,
        currentBatchRevision: batch.revision,
        conflicts: [{ materialKey: change.materialKey, cellKey: key, currentRevision: aggregate.revision }]
      })
    const before = aggregate
      ? { displayValue: aggregate.displayValue ?? null, unit: aggregate.unit ?? null, status: aggregate.status }
      : undefined
    let normalized: { value: DrawingNormalizedValue; displayValue: string; unit?: string }
    let selectedSourceCharacteristicId: string | undefined
    let action: DrawingBatchMaterialEditEvent['action'] = 'characteristic_changed'
    if (change.selectedSourceCharacteristicId) {
      if (!aggregate?.sourceCharacteristicIds.includes(change.selectedSourceCharacteristicId))
        throw new Error('Selected source characteristic is not a candidate for this batch cell')
      const source = await manager.getRepository(DrawingMaterialCharacteristic).findOne({
        where: { ...scopeWhere(scope), id: change.selectedSourceCharacteristicId }
      })
      if (!source) throw new Error('Selected source characteristic was not found')
      normalized = { value: source.normalizedValue, displayValue: source.displayValue, unit: source.unit }
      selectedSourceCharacteristicId = change.selectedSourceCharacteristicId
      action = 'source_selected'
    } else {
      const displayValue = change.displayValue?.trim()
      if (!displayValue) throw new Error(`A value is required for '${definition.label}'`)
      normalized = this.normalizationService.normalize(definition, displayValue, change.unit)
    }
    aggregate ??= aggregateRepository.create({
      ...scopeEntity(scope),
      createdById: scope.userId,
      batchId: requireId(batch.id, 'batch'),
      materialKey: change.materialKey,
      materialNo: change.materialKey.startsWith('material:') ? change.materialKey.slice('material:'.length) : undefined,
      categoryCode: change.categoryCode,
      registryVersion: change.registryVersion,
      attributeCode: change.attributeCode,
      componentPath,
      cellKey: key,
      sourceCharacteristicIds: [],
      sourceFingerprint: '',
      revision: 0
    })
    aggregate.normalizedValue = normalized.value
    aggregate.displayValue = normalized.displayValue
    aggregate.unit = normalized.unit
    aggregate.status = 'validated'
    aggregate.origin = change.selectedSourceCharacteristicId ? 'source' : 'human'
    aggregate.selectedSourceCharacteristicId = selectedSourceCharacteristicId
    aggregate.reviewedById = scope.userId
    aggregate.reviewedAt = new Date()
    aggregate.revision += 1
    const saved = await aggregateRepository.save(aggregate)
    await manager.getRepository(DrawingBatchMaterialEditEvent).save(
      manager.getRepository(DrawingBatchMaterialEditEvent).create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        batchId: requireId(batch.id, 'batch'),
        action,
        subjectId: requireId(saved.id, 'batch characteristic'),
        materialKey: change.materialKey,
        before,
        after: { displayValue: saved.displayValue ?? null, unit: saved.unit ?? null, status: saved.status },
        sourceCharacteristicIds: saved.sourceCharacteristicIds,
        comment: change.comment,
        revision: batch.revision + 1
      })
    )
  }

  private async validateMaterialForConfirmation(
    scope: DrawingScope,
    key: string,
    context: DrawingBatchContext
  ): Promise<void> {
    if (key.startsWith('document:')) throw new Error('A material number is required before confirmation')
    const materialItems = context.items.filter((item) => {
      const document = context.documentById.get(item.documentId)
      return materialKey(normalizeMaterialNo(item.materialNoOverride ?? document?.materialNo), item.documentId) === key
    })
    const runIds = materialItems.map((item) => item.trackedRunId).filter((id): id is string => Boolean(id))
    const runs = runIds.map((id) => context.runById.get(id)).filter((run): run is DrawingExtractionRun => Boolean(run))
    if (runs.length !== runIds.length || runs.some((run) => !isRunReviewable(run.status)))
      throw new Error(`Material '${key}' still has drawing runs in progress`)
    const blockingIssues = context.issues.filter(
      (issue) => runIds.includes(issue.runId) && issue.status === 'open' && issue.severity !== 'info'
    )
    if (blockingIssues.length) throw new Error(`Material '${key}' has unresolved review issues`)
    const aggregates = context.aggregates.filter((item) => item.materialKey === key)
    if (aggregates.some((item) => item.status === 'conflict')) throw new Error(`Material '${key}' has unresolved conflicts`)
    const partitions = new Map(
      runs
        .filter((run) => run.categoryCode && run.registryVersion)
        .map((run) => [partitionKey(run.categoryCode!, run.registryVersion!), run] as const)
    )
    for (const run of partitions.values()) {
      const requiredDefinitions = await this.definitionRepository.find({
        where: {
          ...scopeWhere(scope),
          categoryCode: run.categoryCode,
          version: run.registryVersion,
          active: true,
          required: true
        }
      })
      const partitionCells = aggregates.filter(
        (item) => item.categoryCode === run.categoryCode && item.registryVersion === run.registryVersion
      )
      const missing = requiredDefinitions.filter(
        (definition) => !partitionCells.some((cell) => cell.attributeCode === definition.code && cell.displayValue?.trim())
      )
      if (missing.length)
        throw new Error(`Material '${key}' is missing required attributes: ${missing.map((item) => item.label).join(', ')}`)
    }
  }

  private async buildMatrixSummary(
    scope: DrawingScope,
    batch: DrawingRecognitionBatch,
    context: DrawingBatchContext
  ): Promise<DrawingBatchMatrixResult['summary']> {
    const partitions = new Set<string>()
    context.runById.forEach((run) => {
      if (run.categoryCode && run.registryVersion) partitions.add(partitionKey(run.categoryCode, run.registryVersion))
    })
    const definitions = partitions.size
      ? await this.definitionRepository.find({ where: { ...scopeWhere(scope), active: true } })
      : []
    const requiredByPartition = new Map<string, DrawingAttributeDefinition[]>()
    definitions.filter((definition) => definition.required).forEach((definition) => {
      const key = partitionKey(definition.categoryCode, definition.version)
      if (!partitions.has(key)) return
      const values = requiredByPartition.get(key) ?? []
      values.push(definition)
      requiredByPartition.set(key, values)
    })
    const materialPartitions = new Map<string, { materialKey: string; partition: string }>()
    context.items.forEach((item) => {
      const document = context.documentById.get(item.documentId)
      const run = item.trackedRunId ? context.runById.get(item.trackedRunId) : undefined
      if (!document || !run?.categoryCode || !run.registryVersion) return
      const key = materialKey(normalizeMaterialNo(item.materialNoOverride ?? document.materialNo), item.documentId)
      const partition = partitionKey(run.categoryCode, run.registryVersion)
      materialPartitions.set(`${key}\u0000${partition}`, { materialKey: key, partition })
    })
    let missingRequiredCount = 0
    materialPartitions.forEach(({ materialKey: key, partition }) => {
      const selected = readPartitionKey(partition)
      const cells = context.aggregates.filter(
        (item) => item.materialKey === key && item.categoryCode === selected.categoryCode && item.registryVersion === selected.registryVersion
      )
      missingRequiredCount += (requiredByPartition.get(partition) ?? []).filter(
        (definition) => !cells.some((cell) => cell.attributeCode === definition.code && cell.displayValue?.trim())
      ).length
    })
    const materialKeys = new Set([...materialPartitions.values()].map((item) => item.materialKey))
    const blockingRunIds = new Set(
      context.issues.filter((issue) => issue.status === 'open' && issue.severity !== 'info').map((issue) => issue.runId)
    )
    const unconfirmedCount = [...materialKeys].filter((key) => {
      if (key.startsWith('document:')) return true
      const materialItems = context.items.filter((item) => {
        const document = context.documentById.get(item.documentId)
        return materialKey(normalizeMaterialNo(item.materialNoOverride ?? document?.materialNo), item.documentId) === key
      })
      const runsReady = materialItems.every((item) => {
        const run = item.trackedRunId ? context.runById.get(item.trackedRunId) : undefined
        return Boolean(run && isRunReviewable(run.status) && !blockingRunIds.has(requireId(run.id, 'run')))
      })
      const cells = context.aggregates.filter((item) => item.materialKey === key)
      return !runsReady || !cells.length || cells.some((cell) => cell.status !== 'confirmed')
    }).length
    const processingCount = context.items.filter((item) => {
      const run = item.trackedRunId ? context.runById.get(item.trackedRunId) : undefined
      return !run || !isRunReviewable(run.status)
    }).length
    const conflictCount = context.aggregates.filter((item) => item.status === 'conflict').length
    const openIssueCount = context.issues.filter((issue) => issue.status === 'open' && issue.severity !== 'info').length
    return {
      processingCount,
      conflictCount,
      missingRequiredCount,
      unconfirmedCount,
      openIssueCount,
      canSeal: Boolean(
        !batch.sealedAt && context.items.length && !processingCount && !conflictCount && !missingRequiredCount &&
        !unconfirmedCount && !openIssueCount
      )
    }
  }

  private async describeCurrentEditRevisions(
    manager: EntityManager,
    scope: DrawingScope,
    batchId: string,
    changes: DrawingBatchEditChange[],
    batchRevision: number
  ): Promise<DrawingBatchEditConflict[]> {
    const repository = manager.getRepository(DrawingBatchMaterialCharacteristic)
    return Promise.all(changes.map(async (change) => {
      if (change.kind === 'material_no') return { currentRevision: batchRevision }
      const definition = await manager.getRepository(DrawingAttributeDefinition).findOne({
        where: {
          ...scopeWhere(scope),
          categoryCode: change.categoryCode,
          version: change.registryVersion,
          code: change.attributeCode,
          active: true
        }
      })
      const subject = subjectDescriptor(change.componentPath, definition?.componentType)
      const key = cellKey(
        change.attributeCode,
        subject.subjectType === 'component' ? subject.subjectKey : undefined
      )
      const aggregate = await repository.findOne({
        where: {
          ...scopeWhere(scope),
          batchId,
          materialKey: change.materialKey,
          categoryCode: change.categoryCode,
          registryVersion: change.registryVersion,
          cellKey: key
        }
      })
      return { materialKey: change.materialKey, cellKey: key, currentRevision: aggregate?.revision ?? 0 }
    }))
  }

  private async loadBatchContext(scope: DrawingScope, batchId: string): Promise<DrawingBatchContext> {
    const items = await this.itemRepository.find({ where: { ...scopeWhere(scope), batchId } })
    const documentIds = items.map((item) => item.documentId)
    const runIds = items.map((item) => item.trackedRunId).filter((id): id is string => Boolean(id))
    const [documents, runs, aggregates, issues] = await Promise.all([
      documentIds.length
        ? this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(documentIds) } })
        : [],
      runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : [],
      this.aggregateRepository.find({ where: { ...scopeWhere(scope), batchId } }),
      runIds.length ? this.issueRepository.find({ where: { ...scopeWhere(scope), runId: In(runIds) } }) : []
    ])
    return {
      items,
      aggregates,
      issues,
      documentById: new Map(documents.map((document) => [requireId(document.id, 'document'), document])),
      runById: new Map(runs.map((run) => [requireId(run.id, 'run'), run]))
    }
  }

  private async buildSnapshotPayload(
    scope: DrawingScope,
    snapshotId: string,
    batch: DrawingRecognitionBatch,
    confirmedAt: Date,
    context: DrawingBatchContext
  ): Promise<DrawingBatchQuoteSnapshotV1> {
    const sourceIds = [...new Set(context.aggregates.flatMap((item) => item.sourceCharacteristicIds))]
    const sourceCharacteristics = sourceIds.length
      ? await this.sourceCharacteristicRepository.find({ where: { ...scopeWhere(scope), id: In(sourceIds) } })
      : []
    const sourceById = new Map(sourceCharacteristics.map((item) => [item.id, item]))
    const groups = new Map<string, DrawingBatchMaterialCharacteristic[]>()
    context.aggregates.forEach((item) => {
      const key = `${item.materialKey}\u0000${partitionKey(item.categoryCode, item.registryVersion)}`
      const values = groups.get(key) ?? []
      values.push(item)
      groups.set(key, values)
    })
    const materials = [...groups.values()].map((cells) => {
      const first = cells[0]
      const materialItems = context.items.filter((item) => {
        const document = context.documentById.get(item.documentId)
        return materialKey(normalizeMaterialNo(item.materialNoOverride ?? document?.materialNo), item.documentId) === first.materialKey
      })
      const partitionItems = materialItems.filter((item) => {
        const run = item.trackedRunId ? context.runById.get(item.trackedRunId) : undefined
        return run?.categoryCode === first.categoryCode && run.registryVersion === first.registryVersion
      })
      return {
        materialNo: first.materialNo ?? first.materialKey.slice('material:'.length),
        categoryCode: first.categoryCode,
        registryVersion: first.registryVersion,
        sourceDocumentIds: partitionItems.map((item) => item.documentId),
        sourceRunIds: partitionItems.map((item) => item.trackedRunId).filter((id): id is string => Boolean(id)),
        characteristics: cells
          .filter((cell) => cell.normalizedValue && cell.displayValue)
          .map((cell) => ({
            attributeCode: cell.attributeCode,
            componentPath: cell.componentPath,
            displayValue: cell.displayValue!,
            normalizedValue: cell.normalizedValue!,
            unit: cell.unit,
            sourceCharacteristicIds: cell.sourceCharacteristicIds,
            sourceObservationIds: [...new Set(cell.sourceCharacteristicIds.flatMap((id) => sourceById.get(id)?.sourceObservationIds ?? []))]
          }))
          .sort((left, right) => `${left.componentPath ?? ''}:${left.attributeCode}`.localeCompare(`${right.componentPath ?? ''}:${right.attributeCode}`))
      }
    })
    materials.sort((left, right) => `${left.materialNo}:${left.categoryCode}:${left.registryVersion}`.localeCompare(`${right.materialNo}:${right.categoryCode}:${right.registryVersion}`))
    return {
      schemaVersion: 1,
      snapshotId,
      batchId: requireId(batch.id, 'batch'),
      batchRevision: batch.batchRevision,
      batchName: batch.name,
      confirmedAt: confirmedAt.toISOString(),
      materials
    }
  }

  private async requireBatch(scope: DrawingScope, batchId: string): Promise<DrawingRecognitionBatch> {
    const batch = await this.batchRepository.findOne({ where: { ...scopeWhere(scope), id: batchId } })
    if (!batch) throw new Error('Drawing recognition batch was not found')
    return batch
  }

  private async requireEditableBatch(scope: DrawingScope, batchId: string): Promise<DrawingRecognitionBatch> {
    const batch = await this.requireBatch(scope, batchId)
    if (batch.sealedAt || batch.status === 'archived') throw new Error('Drawing batch is not editable')
    return batch
  }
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

function normalizeMaterialNo(value?: string): string | undefined {
  return value?.trim() || undefined
}

function materialKey(materialNo: string | undefined, documentId: string): string {
  return materialNo ? `material:${materialNo}` : `document:${documentId}`
}

function cellKey(attributeCode: string, componentPath?: string): string {
  return componentPath ? `${componentPath}::${attributeCode}` : attributeCode
}

function subjectDescriptor(
  componentPath?: string,
  componentType?: string
): Pick<BatchMatrixSubject, 'subjectKey' | 'subjectType' | 'componentType' | 'componentOrdinal' | 'label'> {
  if (!componentType) {
    return { subjectKey: 'root', subjectType: 'material', label: 'root' }
  }
  const escapedType = componentType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = componentPath?.trim().match(new RegExp(`^(${escapedType}\\[(\\d+)\\])`))
  const componentOrdinal = match ? Number(match[2]) : 1
  const subjectKey = match?.[1] ?? `${componentType}[${componentOrdinal}]`
  return {
    subjectKey,
    subjectType: 'component',
    componentType,
    componentOrdinal,
    label: subjectKey
  }
}

function buildMatrixSubjects(cells: { [cellKey: string]: BatchMatrixCell }): BatchMatrixSubject[] {
  const subjects = new Map<string, BatchMatrixSubject>()
  Object.values(cells).forEach((cell) => {
    const subject = subjects.get(cell.subjectKey) ?? {
      subjectKey: cell.subjectKey,
      subjectType: cell.subjectType,
      componentType: cell.componentType,
      componentOrdinal: cell.componentOrdinal,
      label: cell.subjectKey,
      propertyCount: 0,
      conflictCount: 0,
      missingRequiredCount: 0
    }
    subject.propertyCount += 1
    if (cell.status === 'conflict') subject.conflictCount += 1
    if (cell.status === 'missing' && cell.required) subject.missingRequiredCount += 1
    subjects.set(cell.subjectKey, subject)
  })
  return [...subjects.values()].sort((left, right) => {
    if (left.subjectType !== right.subjectType) return left.subjectType === 'material' ? -1 : 1
    if (left.componentType !== right.componentType)
      return (left.componentType ?? '').localeCompare(right.componentType ?? '')
    return (left.componentOrdinal ?? 0) - (right.componentOrdinal ?? 0)
  })
}

function definitionKey(categoryCode: string, registryVersion: string, attributeCode: string): string {
  return `${categoryCode}\u0000${registryVersion}\u0000${attributeCode}`
}

function partitionKey(categoryCode: string, registryVersion: string): string {
  return `${categoryCode}\u0000${registryVersion}`
}

function readPartitionKey(key: string): { categoryCode: string; registryVersion: string } {
  const [categoryCode, registryVersion] = key.split('\u0000')
  return { categoryCode, registryVersion }
}

function samePartition(
  left: { categoryCode: string; registryVersion: string } | undefined,
  right: { categoryCode: string; registryVersion: string }
): boolean {
  return left?.categoryCode === right.categoryCode && left.registryVersion === right.registryVersion
}

function aggregateKey(materialKeyValue: string, categoryCode: string, registryVersion: string, cellKeyValue: string): string {
  return `${materialKeyValue}\u0000${categoryCode}\u0000${registryVersion}\u0000${cellKeyValue}`
}

function matrixExcelLabels(locale: DrawingMaterialLocale) {
  return locale === 'en-US'
    ? {
        materialNo: 'Material No.',
        sourceDrawings: 'Source drawings',
        structure: 'Material structure',
        materialSubject: 'Material subject',
        status: 'Status',
        issueCount: 'Problems',
        empty: 'No material library rows',
        emptySheet: 'Empty',
        statuses: {
          processing: 'Processing',
          conflict: 'Conflict',
          review: 'Review',
          confirmed: 'Confirmed'
        }
      }
    : {
        materialNo: '物料号',
        sourceDrawings: '所属图纸',
        structure: '物料结构',
        materialSubject: '物料主体',
        status: '状态',
        issueCount: '问题数',
        empty: '暂无物料库数据',
        emptySheet: '空表',
        statuses: {
          processing: '处理中',
          conflict: '冲突',
          review: '待审核',
          confirmed: '已确认'
        }
      }
}

function safeSheetName(value: string): string {
  const cleaned = value.replace(/[:\\/?*\[\]]/g, '-').trim() || 'Sheet'
  return cleaned.slice(0, 31)
}

function safeFileName(value: string): string {
  return (value.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'drawing-batch').slice(0, 120)
}

function sourceFingerprint(sources: DrawingMaterialCharacteristic[]): string {
  // Only value-bearing fields belong in the aggregate fingerprint. Review actions
  // update `updatedAt`, but they do not change the candidate value and must not
  // reopen an aggregate conflict that a user already resolved in Material Library.
  const value = sources
    .map((source) => JSON.stringify([
      source.id,
      normalizedKey(source.normalizedValue),
      source.displayValue,
      source.unit ?? '',
      source.componentPath ?? ''
    ]))
    .sort()
    .join('|')
  return createHash('sha256').update(value).digest('hex')
}

function normalizedKey(value: DrawingNormalizedValue): string {
  switch (value.kind) {
    case 'string':
      return `string:${value.value}`
    case 'number':
      return `number:${value.value}`
    case 'boolean':
      return `boolean:${value.value}`
    case 'enum':
      return `enum:${value.code}`
    case 'dimension':
      return `dimension:${value.value}:${value.unit}`
    case 'tolerance':
      return `tolerance:${value.nominal ?? ''}:${value.lower}:${value.upper}:${value.unit ?? ''}`
    case 'list':
      return `list:[${value.items.map(normalizedKey).join(',')}]`
    case 'object':
      return `object:{${Object.entries(value.value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => `${key}:${normalizedKey(nested)}`)
        .join(',')}}`
  }
}

function isRunReviewable(status?: string): boolean {
  return status === 'validated' || status === 'needs_review'
}

function requireId(id: string | undefined, label: string): string {
  if (!id) throw new Error(`Saved ${label} does not have an id`)
  return id
}
