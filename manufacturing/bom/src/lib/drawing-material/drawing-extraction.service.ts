import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, In, IsNull, Repository } from 'typeorm'
import {
  DrawingAttributeProposal,
  DrawingAttributeObservation,
  DrawingBatchMaterialCharacteristic,
  DrawingBatchMaterialEditEvent,
  DrawingDeliveryRecord,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingReviewIssue,
  DrawingSimilaritySearchRun,
  DrawingSourceDocument
} from './drawing-material.entities'
import type {
  BeginDrawingExtractionInput,
  DrawingCharacteristicStatus,
  DrawingCropInspection,
  DrawingMaterialCategoryCode,
  DrawingNoObservationReason,
  DrawingNormalizedValue,
  DrawingPageCropName,
  DrawingReviewIssueType,
  DrawingScope,
  SaveDrawingClassificationInput,
  SaveDrawingPageOrientationInput,
  SaveDrawingObservationInput
} from './drawing-material.types'
import { canonicalizeRecognitionBox, validateNormalizedBox } from './drawing-coordinate'
import { DrawingNormalizationService } from './drawing-normalization.service'
import { DrawingRegistryService } from './drawing-registry.service'
import { DrawingRuleEngineService } from './drawing-rule-engine.service'
import {
  appendModelClassificationEvidence,
  buildHumanClassificationOverrideEvidence,
  isHumanClassificationOverride
} from './drawing-classification-override'

interface NormalizedObservation {
  observation: DrawingAttributeObservation
  value: DrawingNormalizedValue
  displayValue: string
  unit?: string
  warnings: string[]
}

function workspaceFileReferenceKey(fileRef: DrawingSourceDocument['fileRef']): string {
  return [
    fileRef.source,
    fileRef.catalog ?? '',
    fileRef.scopeId ?? '',
    fileRef.projectId ?? '',
    fileRef.knowledgeId ?? '',
    fileRef.rootId ?? '',
    fileRef.xpertId ?? '',
    fileRef.isolateByUser === true ? 'user' : 'shared',
    fileRef.userId ?? '',
    fileRef.filePath
  ].join('|')
}

function uniqueWorkspaceFileReferences(
  fileRefs: DrawingSourceDocument['fileRef'][]
): DrawingSourceDocument['fileRef'][] {
  return [...new Map(fileRefs.map((fileRef) => [workspaceFileReferenceKey(fileRef), fileRef])).values()]
}

@Injectable()
export class DrawingExtractionService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(DrawingSourceDocument)
    private readonly documentRepository: Repository<DrawingSourceDocument>,
    @InjectRepository(DrawingExtractionRun)
    private readonly runRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingAttributeObservation)
    private readonly observationRepository: Repository<DrawingAttributeObservation>,
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly characteristicRepository: Repository<DrawingMaterialCharacteristic>,
    @InjectRepository(DrawingReviewIssue)
    private readonly issueRepository: Repository<DrawingReviewIssue>,
    private readonly registryService: DrawingRegistryService,
    private readonly normalizationService: DrawingNormalizationService,
    private readonly ruleEngineService: DrawingRuleEngineService
  ) {}

  async listClassificationTargets(scope: DrawingScope) {
    return this.registryService.listActiveCategories(scope)
  }

  async beginExtraction(
    input: BeginDrawingExtractionInput,
    scope: DrawingScope
  ): Promise<{
    document: DrawingSourceDocument
    run: DrawingExtractionRun
  }> {
    const config = this.registryService.getConfig(scope)
    if (!config.enabled)
      throw new Error('Drawing material characteristics capability is disabled by plugin configuration')
    await this.registryService.ensureSeeded(scope)
    const format = inferFormat(input.fileName, input.mimeType)
    const document = await this.documentRepository.save(
      this.documentRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSize: input.size,
        sha256: input.sha256,
        format,
        fileRef: input.fileRef,
        understoodFileId: input.understoodFileId,
        fileAssetId: input.fileAssetId,
        materialNo: input.materialNo,
        status: format === 'pdf' || format === 'image' ? 'uploaded' : 'unsupported'
      })
    )
    const run = await this.runRepository.save(
      this.runRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        documentId: requireId(document.id, 'document'),
        sequence: 1,
        current: true,
        status: format === 'pdf' || format === 'image' ? 'queued' : 'unsupported'
      })
    )
    document.latestRunId = run.id
    document.status = run.status
    await this.documentRepository.save(document)
    if (format !== 'pdf' && format !== 'image') {
      await this.issueRepository.save(
        this.issueRepository.create({
          ...scopeEntity(scope),
          createdById: scope.userId,
          documentId: requireId(document.id, 'document'),
          runId: requireId(run.id, 'run'),
          type: 'unsupported_format',
          severity: 'error',
          status: 'open',
          observationIds: [],
          message: `${format.toUpperCase()} parsing is not supported in the first release; the source file was retained without guessed values.`,
          details: { format }
        })
      )
      run.issueCount = 1
      run.completedAt = new Date()
      await this.runRepository.save(run)
    }
    return { document, run }
  }

  async rerun(documentId: string, scope: DrawingScope): Promise<DrawingExtractionRun> {
    const document = await this.getDocument(documentId, scope)
    if (document.format !== 'pdf' && document.format !== 'image') {
      throw new Error('Only PDF drawings and image sources can be rerun')
    }
    return this.createReplacementRun(document, scope)
  }

  async correctClassification(
    documentId: string,
    categoryCode: string,
    comment: string,
    scope: DrawingScope
  ): Promise<DrawingExtractionRun> {
    const document = await this.getDocument(documentId, scope)
    if (document.format !== 'pdf' && document.format !== 'image') {
      throw new Error('Only PDF drawings and image sources can be reclassified')
    }
    const normalizedComment = comment.trim()
    if (normalizedComment.length < 4 || normalizedComment.length > 1_000) {
      throw new Error('Classification correction comment must contain 4 to 1000 characters')
    }
    const category = await this.registryService.getCategory(scope, categoryCode)
    if (category.status !== 'active' || !category.activeVersion) {
      throw new Error(`Drawing material category '${categoryCode}' is not active`)
    }
    const current = await this.runRepository.findOne({
      where: { ...scopeWhere(scope), documentId, current: true }
    })
    if (current?.categoryCode === category.code) {
      throw new Error('Select a different category; use Process Again when the category is already correct')
    }
    return this.createReplacementRun(document, scope, {
      categoryCode: category.code,
      registryVersion: category.activeVersion,
      ontologyResourceId: category.ontologyResourceId,
      ontologySnapshotId: category.ontologySnapshotId,
      ontologyGraphVersion: category.ontologyGraphVersion,
      classificationConfidence: 1,
      secondCandidateConfidence: 0,
      classificationCandidates: [{ categoryCode: category.code, confidence: 1 }],
      classificationEvidenceText: buildHumanClassificationOverrideEvidence(normalizedComment)
    }, current)
  }

  private async createReplacementRun(
    document: DrawingSourceDocument,
    scope: DrawingScope,
    classification?: Pick<
      DrawingExtractionRun,
      | 'categoryCode'
      | 'registryVersion'
      | 'ontologyResourceId'
      | 'ontologySnapshotId'
      | 'ontologyGraphVersion'
      | 'classificationConfidence'
      | 'secondCandidateConfidence'
      | 'classificationCandidates'
      | 'classificationEvidenceText'
    >,
    knownCurrent?: DrawingExtractionRun | null
  ): Promise<DrawingExtractionRun> {
    const documentId = requireId(document.id, 'document')
    const current = knownCurrent === undefined
      ? await this.runRepository.findOne({ where: { ...scopeWhere(scope), documentId, current: true } })
      : knownCurrent
    const sequence = (await this.runRepository.count({ where: { ...scopeWhere(scope), documentId } })) + 1
    if (current) {
      const supersededAt = new Date()
      current.current = false
      current.status = 'superseded'
      current.completedAt = current.completedAt ?? supersededAt
      await this.runRepository.save(current)
      await this.characteristicRepository.update({ ...scopeWhere(scope), runId: current.id }, { status: 'superseded' })
      await this.issueRepository.update(
        { ...scopeWhere(scope), runId: current.id, status: 'open' },
        {
          status: 'rejected',
          resolvedById: scope.userId,
          resolvedAt: supersededAt,
          resolutionComment: classification
            ? `Superseded by manual category correction to '${classification.categoryCode}'`
            : 'Superseded by drawing reprocessing'
        }
      )
    }
    const run = await this.runRepository.save(
      this.runRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        documentId,
        sequence,
        current: true,
        supersedesRunId: current?.id,
        status: 'queued',
        ...classification
      })
    )
    document.latestRunId = run.id
    document.status = 'queued'
    await this.documentRepository.save(document)
    return run
  }

  async deleteDocument(
    documentId: string,
    scope: DrawingScope
  ): Promise<{
    documentId: string
    deletedRunCount: number
    deletedCharacteristicCount: number
    affectedBatchIds: string[]
    stoppedExecutions: Array<{ conversationId?: string; threadId?: string; executionId?: string; taskId?: string }>
    fileRefs: DrawingSourceDocument['fileRef'][]
    retainedSharedFileCount: number
  }> {
    const document = await this.getDocument(documentId, scope)
    const runs = await this.runRepository.find({ where: { ...scopeWhere(scope), documentId } })
    const characteristics = await this.characteristicRepository.find({ where: { ...scopeWhere(scope), documentId } })
    const characteristicIds = characteristics.map((item) => item.id).filter((id): id is string => Boolean(id))
    const batchItems = await this.dataSource.getRepository(DrawingRecognitionBatchItem).find({
      where: { ...scopeWhere(scope), documentId }
    })
    const affectedBatchIds = [...new Set(batchItems.map((item) => item.batchId).filter(Boolean))]
    const deliveries = await this.dataSource.getRepository(DrawingDeliveryRecord).find({
      where: { ...scopeWhere(scope), documentId }
    })
    const deliveryFileRefs = deliveries.flatMap((delivery) => delivery.outputFileRef ? [delivery.outputFileRef] : [])
    const stoppedExecutions = runs
      .filter((run) => !isTerminalRunStatus(run.status))
      .map((run) => ({
        conversationId: run.assistantConversationId,
        threadId: run.assistantThreadId,
        executionId: run.assistantExecutionId,
        taskId: run.assistantTaskId
      }))

    await this.dataSource.transaction(async (manager) => {
      const scoped = scopeWhere(scope)
      const aggregateRepository = manager.getRepository(DrawingBatchMaterialCharacteristic)
      const editEventRepository = manager.getRepository(DrawingBatchMaterialEditEvent)

      const aggregates = characteristicIds.length
        ? await aggregateRepository.find({ where: scoped })
        : []
      const relatedAggregates = aggregates.filter((item) =>
        item.materialKey === `document:${documentId}` ||
        item.sourceCharacteristicIds.some((id) => characteristicIds.includes(id))
      )
      if (relatedAggregates.length) await aggregateRepository.remove(relatedAggregates)

      const editEvents = characteristicIds.length
        ? await editEventRepository.find({ where: scoped })
        : []
      const relatedEditEvents = editEvents.filter((item) =>
        item.sourceCharacteristicIds.some((id) => characteristicIds.includes(id))
      )
      if (relatedEditEvents.length) await editEventRepository.remove(relatedEditEvents)

      await manager.getRepository(DrawingAttributeProposal).delete({ ...scoped, sourceDocumentId: documentId })
      await manager.getRepository(DrawingReviewIssue).delete({ ...scoped, documentId })
      await manager.getRepository(DrawingMaterialCharacteristic).delete({ ...scoped, documentId })
      await manager.getRepository(DrawingAttributeObservation).delete({ ...scoped, documentId })
      await manager.getRepository(DrawingDeliveryRecord).delete({ ...scoped, documentId })
      await manager.getRepository(DrawingRecognitionBatchItem).delete({ ...scoped, documentId })
      await manager.getRepository(DrawingSimilaritySearchRun).delete({ ...scoped, queryDocumentId: documentId })
      await manager.getRepository(DrawingExtractionRun).delete({ ...scoped, documentId })
      await manager.getRepository(DrawingSourceDocument).delete({ ...scoped, id: documentId })

      if (affectedBatchIds.length) {
        const batchRepository = manager.getRepository(DrawingRecognitionBatch)
        const batches = await batchRepository.find({ where: { ...scoped, id: In(affectedBatchIds) } })
        batches
          .filter((batch) => !batch.sealedAt)
          .forEach((batch) => {
            batch.revision += 1
            batch.status = 'review'
          })
        if (batches.length) await batchRepository.save(batches)
      }
    })

    const candidateFileRefs = uniqueWorkspaceFileReferences([document.fileRef, ...deliveryFileRefs])
    const [remainingDocuments, remainingDeliveries] = await Promise.all([
      this.documentRepository.find({ where: scopeWhere(scope) }),
      this.dataSource.getRepository(DrawingDeliveryRecord).find({ where: scopeWhere(scope) })
    ])
    const remainingReferenceKeys = new Set([
      ...remainingDocuments.map((item) => workspaceFileReferenceKey(item.fileRef)),
      ...remainingDeliveries.flatMap((item) =>
        item.outputFileRef ? [workspaceFileReferenceKey(item.outputFileRef)] : []
      )
    ])
    const fileRefs = candidateFileRefs.filter((fileRef) => !remainingReferenceKeys.has(workspaceFileReferenceKey(fileRef)))

    return {
      documentId,
      deletedRunCount: runs.length,
      deletedCharacteristicCount: characteristics.length,
      affectedBatchIds,
      stoppedExecutions,
      fileRefs,
      retainedSharedFileCount: candidateFileRefs.length - fileRefs.length
    }
  }

  async saveClassification(
    input: SaveDrawingClassificationInput,
    scope: DrawingScope
  ): Promise<{
    run: DrawingExtractionRun
    targets: Awaited<ReturnType<DrawingRegistryService['getTargets']>>['targets']
  }> {
    validateNormalizedBox(input.box)
    const run = await this.getRun(input.documentId, input.runId, scope)
    const orientation = requirePageOrientation(run, input.page)
    const canonicalBox = canonicalizeRecognitionBox(input.box, orientation.recognitionRotation)
    validateNormalizedBox(canonicalBox)
    if (!run.current || run.status === 'superseded') throw new Error('Cannot classify a superseded drawing run')
    if (run.status === 'unsupported') throw new Error('Unsupported drawing formats cannot be classified')
    const document = await this.getDocument(input.documentId, scope)
    const materialNo = input.materialNo?.trim()
    if (document.format !== 'image' && !materialNo) {
      throw new Error('A clearly printed material number is required before drawing classification')
    }
    if (materialNo) {
      document.materialNo = materialNo
      await this.documentRepository.save(document)
    }
    const config = this.registryService.getConfig(scope)
    const humanOverride = isHumanClassificationOverride(run)
    const categoryCode = humanOverride ? requireCategoryCode(run.categoryCode) : input.categoryCode
    const category = await this.registryService.getCategory(scope, categoryCode)
    const margin =
      input.secondCandidateConfidence === undefined ? 1 : input.confidence - input.secondCandidateConfidence
    run.categoryCode = categoryCode
    run.classificationConfidence = humanOverride ? 1 : input.confidence
    run.secondCandidateConfidence = humanOverride ? 0 : input.secondCandidateConfidence
    run.classificationCandidates = humanOverride
      ? [{ categoryCode, confidence: 1 }]
      : input.candidates
    run.classificationEvidenceText = humanOverride
      ? appendModelClassificationEvidence(run.classificationEvidenceText, input.evidenceText)
      : input.evidenceText
    run.classificationEvidenceLocator = document.format === 'image'
      ? {
          sourceType: 'image',
          page: 1,
          coordinateSpace: 'image_normalized_0_1',
          box: canonicalBox
        }
      : {
          sourceType: 'pdf',
          page: input.page,
          coordinateSpace: 'canonical_page_normalized_0_1',
          box: canonicalBox,
          recognitionRotation: orientation.recognitionRotation,
          orientationConfidence: orientation.confidence
        }
    run.registryVersion = category.activeVersion
    run.ontologyResourceId = category.ontologyResourceId
    run.ontologySnapshotId = category.ontologySnapshotId
    run.ontologyGraphVersion = category.ontologyGraphVersion
    const ambiguous = !humanOverride &&
      (input.confidence < config.classificationThreshold || margin < config.classificationMargin)
    run.status = ambiguous ? 'needs_review' : 'extracting'
    await this.runRepository.save(run)
    await this.updateDocumentStatus(run, scope)
    if (ambiguous) {
      await this.createIssue(scope, {
        documentId: input.documentId,
        runId: input.runId,
        type: 'classification_ambiguous',
        severity: 'error',
        message: `Drawing classification requires review (confidence ${input.confidence.toFixed(3)}, margin ${margin.toFixed(3)}).`,
        details: { confidence: input.confidence, margin }
      })
      run.issueCount = await this.issueRepository.count({ where: { ...scopeWhere(scope), runId: input.runId } })
      await this.runRepository.save(run)
      return { run, targets: [] }
    }
    const registry = await this.registryService.getTargets(scope, categoryCode)
    return { run, targets: registry.targets }
  }

  async skipWithoutMaterialNumber(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    evidence: string
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(documentId, runId, scope)
    if (!run.current || run.status === 'superseded') throw new Error('Cannot skip a superseded drawing run')
    if (isProtectedTerminalStatus(run.status)) return run
    run.status = 'skipped'
    run.errorCode = 'material_number_missing'
    run.errorMessage = evidence.trim().slice(0, 2000) || 'No clearly printed material number was found in the title block.'
    run.observationCount = 0
    run.characteristicCount = 0
    run.issueCount = 0
    run.completedAt = new Date()
    await this.runRepository.save(run)
    await this.updateDocumentStatus(run, scope)
    return run
  }

  async savePageOrientation(
    input: SaveDrawingPageOrientationInput,
    scope: DrawingScope
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(input.documentId, input.runId, scope)
    if (!run.current || run.status === 'superseded') throw new Error('Cannot orient a superseded drawing run')
    if (run.status === 'unsupported') throw new Error('Unsupported drawing formats cannot be oriented')
    run.pageOrientations = {
      ...(run.pageOrientations ?? {}),
      [String(input.page)]: {
        page: input.page,
        recognitionRotation: input.recognitionRotation,
        confidence: input.confidence,
        source: input.source ?? 'vlm',
        coordinateSpace: 'recognition_page_normalized_0_1',
        evidence: input.evidence
      }
    }
    return this.runRepository.save(run)
  }

  async savePageAssemblyPartsLayout(
    documentId: string,
    runId: string,
    page: number,
    scope: DrawingScope,
    analysis: {
      layout: 'stacked_left' | 'single_right'
      confidence: number
      densities: {
        assembly_parts_top: number
        assembly_parts_bottom: number
        assembly_parts_right: number
      }
    }
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(documentId, runId, scope)
    const orientation = requirePageOrientation(run, page)
    run.pageOrientations = {
      ...(run.pageOrientations ?? {}),
      [String(page)]: {
        ...orientation,
        assemblyPartsLayout: analysis.layout,
        assemblyPartsLayoutConfidence: analysis.confidence,
        assemblyPartsLayoutDensities: analysis.densities
      }
    }
    return this.runRepository.save(run)
  }

  async upsertObservation(
    input: SaveDrawingObservationInput,
    scope: DrawingScope
  ): Promise<DrawingAttributeObservation> {
    validateNormalizedBox(input.box)
    const run = await this.getRun(input.documentId, input.runId, scope)
    const document = await this.getDocument(input.documentId, scope)
    const orientation = requirePageOrientation(run, input.page)
    const canonicalBox = canonicalizeRecognitionBox(input.box, orientation.recognitionRotation)
    validateNormalizedBox(canonicalBox)
    if (run.status !== 'extracting' || !run.categoryCode || !run.registryVersion) {
      throw new Error('Classify the drawing successfully before saving observations')
    }
    const resolution = await this.registryService.resolveAttribute(
      scope,
      run.categoryCode,
      run.registryVersion,
      input.rawAttributeName,
      input.attributeCode,
      input.componentPath
    )
    const existing = await this.observationRepository.findOne({
      where: {
        ...scopeWhere(scope),
        runId: input.runId,
        page: input.page,
        rawAttributeName: input.rawAttributeName,
        componentPath: input.componentPath ?? IsNull(),
        occurrenceIndex: input.occurrenceIndex
      }
    })
    const observation =
      existing ??
      this.observationRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        documentId: input.documentId,
        runId: input.runId
      })
    observation.rawAttributeName = input.rawAttributeName
    observation.rawValue = input.rawValue
    observation.rawUnit = input.rawUnit
    observation.evidenceText = input.evidenceText
    observation.attributeCode = resolution.definition?.code ?? input.attributeCode
    observation.componentPath = input.componentPath
    observation.occurrenceIndex = input.occurrenceIndex
    observation.region = input.region
    observation.method = input.method
    observation.confidence = input.confidence
    observation.polarity = input.polarity ?? 'positive'
    observation.page = input.page
    observation.locator = document.format === 'image'
      ? {
          sourceType: 'image',
          page: 1,
          coordinateSpace: 'image_normalized_0_1',
          box: canonicalBox
        }
      : {
          sourceType: 'pdf',
          page: input.page,
          coordinateSpace: 'canonical_page_normalized_0_1',
          box: canonicalBox,
          recognitionRotation: orientation.recognitionRotation,
          orientationConfidence: orientation.confidence
        }
    observation.mappingStatus = resolution.status
    const saved = await this.observationRepository.save(observation)
    run.observationCount = await this.observationRepository.count({
      where: { ...scopeWhere(scope), runId: input.runId }
    })
    await this.runRepository.save(run)
    if (resolution.status === 'unknown') {
      await this.registryService.createDrawingProposal(scope, {
        categoryCode: run.categoryCode,
        candidateCode: input.attributeCode ?? slugAttributeName(input.rawAttributeName),
        candidateLabel: input.rawAttributeName,
        documentId: input.documentId,
        runId: input.runId,
        evidenceText: input.evidenceText,
        rawValue: input.rawValue
      })
    }
    return saved
  }

  async recordCropInspection(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    input: {
      crop: DrawingPageCropName
      outcome: DrawingCropInspection['outcome']
      observationCount: number
      noObservationReason?: DrawingNoObservationReason
    }
  ): Promise<DrawingCropInspection> {
    const run = await this.getRun(documentId, runId, scope)
    if (run.status !== 'extracting') {
      throw new Error('A successfully classified, extracting drawing run is required before recording crop inspection')
    }
    if (input.outcome === 'no_clear_observations' && (input.observationCount !== 0 || !input.noObservationReason)) {
      throw new Error('A no_clear_observations crop inspection requires zero observations and noObservationReason')
    }
    if (input.outcome === 'observations_saved' && (input.observationCount < 1 || input.noObservationReason)) {
      throw new Error('An observations_saved crop inspection requires at least one observation and no empty-result reason')
    }
    const inspection: DrawingCropInspection = {
      ...input,
      inspectedAt: new Date().toISOString()
    }
    run.cropInspections = {
      ...(run.cropInspections ?? {}),
      [input.crop]: inspection
    }
    await this.runRepository.save(run)
    return inspection
  }

  async finalize(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    modelName?: string
  ): Promise<{ run: DrawingExtractionRun; characteristicCount: number; issueCount: number }> {
    const run = await this.getRun(documentId, runId, scope)
    if (run.status === 'validated' || (run.status === 'needs_review' && run.completedAt)) {
      return { run, characteristicCount: run.characteristicCount, issueCount: run.issueCount }
    }
    if (run.status !== 'extracting' || !run.categoryCode || !run.registryVersion) {
      throw new Error('A successful classification is required before finalization')
    }
    const observations = await this.observationRepository.find({
      where: { ...scopeWhere(scope), runId },
      order: { createdAt: 'ASC' }
    })
    const definitions = await this.registryService.listDefinitions(scope, run.categoryCode, run.registryVersion)
    const categoryCode = run.categoryCode
    const definitionByCode = new Map(definitions.map((definition) => [definition.code, definition]))
    const validationThreshold = this.registryService.getConfig(scope).validationThreshold
    run.status = 'finalizing'
    run.modelName = modelName
    await this.runRepository.save(run)

    const result = await this.dataSource.transaction(async (manager) => {
      const characteristicRepository = manager.getRepository(DrawingMaterialCharacteristic)
      const issueRepository = manager.getRepository(DrawingReviewIssue)
      const groups = new Map<string, DrawingAttributeObservation[]>()
      const unknown: DrawingAttributeObservation[] = []
      observations.forEach((observation) => {
        if (
          !observation.attributeCode ||
          !definitionByCode.has(observation.attributeCode) ||
          observation.mappingStatus === 'unknown'
        ) {
          unknown.push(observation)
          return
        }
        const key = characteristicGroupKey(observation.attributeCode, observation.componentPath)
        groups.set(key, [...(groups.get(key) ?? []), observation])
      })
      const characteristics: DrawingMaterialCharacteristic[] = []
      const issues: DrawingReviewIssue[] = []

      for (const observation of unknown) {
        issues.push(
          createIssueEntity(
            scope,
            {
              documentId,
              runId,
              type: 'unknown_attribute',
              severity: 'warning',
              attributeCode: observation.attributeCode,
              componentPath: observation.componentPath,
              observationIds: compactIds([observation.id]),
              message: `Unknown drawing attribute '${observation.rawAttributeName}' was saved as a proposal.`
            },
            issueRepository
          )
        )
      }

      for (const group of groups.values()) {
        const definition = definitionByCode.get(group[0].attributeCode ?? '')
        if (!definition) continue
        const normalized: NormalizedObservation[] = []
        for (const observation of group) {
          try {
            const value = this.normalizationService.normalize(definition, observation.rawValue, observation.rawUnit)
            normalized.push({ observation, ...value })
          } catch (error) {
            issues.push(
              createIssueEntity(
                scope,
                {
                  documentId,
                  runId,
                  type: 'validation_failed',
                  severity: 'error',
                  attributeCode: definition.code,
                  componentPath: observation.componentPath,
                  observationIds: compactIds([observation.id]),
                  message: safeErrorMessage(error)
                },
                issueRepository
              )
            )
          }
        }
        if (!normalized.length) continue
        const distinct = distinctNormalized(normalized, this.normalizationService)
        const confidence = Math.min(...normalized.map((item) => item.observation.confidence))
        const hasNegative = normalized.some((item) => item.observation.polarity !== 'positive')
        const warnings = normalized.flatMap((item) => item.warnings)
        let status: DrawingCharacteristicStatus = 'validated'
        if (distinct.length > 1 || confidence < validationThreshold || hasNegative || warnings.length) {
          status = 'needs_review'
        }
        const first = distinct[0]
        const characteristic = characteristicRepository.create({
          ...scopeEntity(scope),
          createdById: scope.userId,
          documentId,
          runId,
          materialNo: (await this.getDocument(documentId, scope)).materialNo,
          categoryCode: run.categoryCode,
          registryVersion: run.registryVersion,
          attributeCode: definition.code,
          componentPath: group[0].componentPath,
          normalizedValue: first.value,
          displayValue:
            distinct.length > 1 ? distinct.map((item) => item.displayValue).join(' | ') : first.displayValue,
          unit: first.unit,
          status,
          confidence,
          origin: 'direct',
          sourceObservationIds: compactIds(normalized.map((item) => item.observation.id))
        })
        const saved = await characteristicRepository.save(characteristic)
        characteristics.push(saved)
        if (distinct.length > 1) {
          issues.push(
            createIssueEntity(
              scope,
              {
                documentId,
                runId,
                type: 'conflict',
                severity: 'error',
                attributeCode: definition.code,
                componentPath: group[0].componentPath,
                characteristicId: saved.id,
                observationIds: saved.sourceObservationIds,
                message: `Conflicting evidence values were found for '${definition.code}'; no value was silently selected.`
              },
              issueRepository
            )
          )
        }
        if (confidence < validationThreshold) {
          issues.push(
            createIssueEntity(
              scope,
              {
                documentId,
                runId,
                type: 'low_confidence',
                severity: 'warning',
                attributeCode: definition.code,
                componentPath: group[0].componentPath,
                characteristicId: saved.id,
                observationIds: saved.sourceObservationIds,
                message: `Confidence ${confidence.toFixed(3)} is below validation threshold ${validationThreshold.toFixed(3)}.`
              },
              issueRepository
            )
          )
        }
        if (hasNegative) {
          issues.push(
            createIssueEntity(
              scope,
              {
                documentId,
                runId,
                type: 'negative_assertion',
                severity: 'warning',
                attributeCode: definition.code,
                componentPath: group[0].componentPath,
                characteristicId: saved.id,
                observationIds: saved.sourceObservationIds,
                message: `Negative or uncertain evidence for '${definition.code}' requires human review.`
              },
              issueRepository
            )
          )
        }
        warnings.forEach((warning) => {
          issues.push(
            createIssueEntity(
              scope,
              {
                documentId,
                runId,
                type: 'validation_failed',
                severity: 'warning',
                attributeCode: definition.code,
                componentPath: group[0].componentPath,
                characteristicId: saved.id,
                observationIds: saved.sourceObservationIds,
                message: warning
              },
              issueRepository
            )
          )
        })
      }

      const ruleResult = this.ruleEngineService.evaluate(definitions, characteristics)
      for (const derived of ruleResult.derived) {
        const definition = definitionByCode.get(derived.attributeCode)
        if (!definition) continue
        const saved = await characteristicRepository.save(
          characteristicRepository.create({
            ...scopeEntity(scope),
            createdById: scope.userId,
            documentId,
            runId,
            materialNo: (await this.getDocument(documentId, scope)).materialNo,
            categoryCode: run.categoryCode,
            registryVersion: run.registryVersion,
            attributeCode: derived.attributeCode,
            componentPath: derived.componentPath,
            normalizedValue: derived.value,
            displayValue: derived.displayValue,
            unit: derived.unit,
            status: 'needs_review',
            origin: 'derived',
            sourceObservationIds: derived.sourceObservationIds,
            derivationRule: derived.rule
          })
        )
        characteristics.push(saved)
        issues.push(
          createIssueEntity(
            scope,
            {
              documentId,
              runId,
              type: 'derived_value',
              severity: 'warning',
              attributeCode: saved.attributeCode,
              componentPath: saved.componentPath,
              characteristicId: saved.id,
              observationIds: saved.sourceObservationIds,
              message: `Derived value '${saved.attributeCode}' requires human review.`
            },
            issueRepository
          )
        )
      }
      ruleResult.violations.forEach((violation) => {
        const characteristic = characteristics.find((item) => violation.characteristicIds.includes(item.id ?? ''))
        issues.push(
          createIssueEntity(
            scope,
            {
              documentId,
              runId,
              type: 'validation_failed',
              severity: 'error',
              attributeCode: violation.attributeCode,
              componentPath: violation.componentPath,
              characteristicId: characteristic?.id,
              observationIds: characteristic?.sourceObservationIds ?? [],
              message: violation.message
            },
            issueRepository
          )
        )
      })

      const presentCodes = new Set(characteristics.map((item) => item.attributeCode))
      definitions
        .filter((definition) => definition.required && !presentCodes.has(definition.code))
        .forEach((definition) => {
          issues.push(
            createIssueEntity(
              scope,
              {
                documentId,
                runId,
                type: 'missing_required',
                severity: 'error',
                attributeCode: definition.code,
                observationIds: [],
                message: `Required drawing attribute '${definition.code}' is missing.`
              },
              issueRepository
            )
          )
        })

      issues.push(...crossValidate(scope, documentId, runId, categoryCode, characteristics, issueRepository))
      if (issues.length) await issueRepository.save(issues)
      const affectedIds = new Set(
        issues.map((issue) => issue.characteristicId).filter((id): id is string => Boolean(id))
      )
      for (const characteristic of characteristics) {
        if (affectedIds.has(requireId(characteristic.id, 'characteristic')) && characteristic.status === 'validated') {
          characteristic.status = 'needs_review'
          await characteristicRepository.save(characteristic)
        }
      }
      return { characteristicCount: characteristics.length, issueCount: issues.length }
    })

    run.characteristicCount = result.characteristicCount
    run.issueCount = result.issueCount
    run.status = result.issueCount ? 'needs_review' : 'validated'
    run.completedAt = new Date()
    await this.runRepository.save(run)
    await this.updateDocumentStatus(run, scope)
    return { run, ...result }
  }

  async reportFailure(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    errorCode: string,
    errorMessage: string
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(documentId, runId, scope)
    if (isProtectedTerminalStatus(run.status)) return run
    run.status = 'failed'
    run.errorCode = errorCode.slice(0, 120)
    run.errorMessage = errorMessage.slice(0, 2000)
    run.completedAt = new Date()
    await this.runRepository.save(run)
    await this.updateDocumentStatus(run, scope)
    return run
  }

  async recordAssistantTask(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    task: {
      taskId?: string
      conversationId?: string
      threadId?: string
      executionId?: string
      status: string
      errorMessage?: string
    }
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(documentId, runId, scope)
    run.assistantTaskId = task.taskId
    run.assistantConversationId = task.conversationId ?? run.assistantConversationId
    run.assistantThreadId = task.threadId ?? run.assistantThreadId
    run.assistantExecutionId = task.executionId
    if (task.status === 'queued' || task.status === 'running') {
      if (run.status === 'uploaded' || run.status === 'queued') run.status = 'classifying'
      run.startedAt = run.startedAt ?? new Date()
    }
    if (task.status === 'failed') {
      run.status = 'failed'
      run.errorCode = 'assistant_task_failed'
      run.errorMessage = task.errorMessage?.slice(0, 2000)
      run.completedAt = new Date()
    }
    const saved = await this.runRepository.save(run)
    await this.updateDocumentStatus(saved, scope)
    return saved
  }

  async prepareManagedQueue(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    input: {
      queueJobId: string
      assistantConversationId: string
      assistantExecutionId: string
    }
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(documentId, runId, scope)
    if (!run.current || run.status !== 'queued') throw new Error('Only the current queued drawing run can be started')
    run.queueJobId = run.queueJobId ?? input.queueJobId
    run.queuedAt = run.queuedAt ?? new Date()
    run.assistantConversationId = run.assistantConversationId ?? input.assistantConversationId
    run.assistantExecutionId = run.assistantExecutionId ?? input.assistantExecutionId
    return this.runRepository.save(run)
  }

  async markManagedQueueStarted(
    documentId: string,
    runId: string,
    scope: DrawingScope
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(documentId, runId, scope)
    if (!run.current || isTerminalRunStatus(run.status)) return run
    run.status = 'classifying'
    run.startedAt = run.startedAt ?? new Date()
    await this.runRepository.save(run)
    await this.updateDocumentStatus(run, scope)
    return run
  }

  async recordManagedQueueJob(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    queueJobId: string
  ): Promise<DrawingExtractionRun> {
    const run = await this.getRun(documentId, runId, scope)
    if (isTerminalRunStatus(run.status)) return run
    run.queueJobId = queueJobId
    return this.runRepository.save(run)
  }

  async attachFileUnderstanding(
    documentId: string,
    scope: DrawingScope,
    input: { understoodFileId?: string; fileAssetId?: string }
  ): Promise<DrawingSourceDocument> {
    const document = await this.getDocument(documentId, scope)
    document.understoodFileId = input.understoodFileId
    document.fileAssetId = input.fileAssetId
    return this.documentRepository.save(document)
  }

  async getDocument(documentId: string, scope: DrawingScope): Promise<DrawingSourceDocument> {
    const document = await this.documentRepository.findOne({ where: { ...scopeWhere(scope), id: documentId } })
    if (!document) throw new Error('Drawing source document was not found')
    return document
  }

  async getRun(documentId: string, runId: string, scope: DrawingScope): Promise<DrawingExtractionRun> {
    const run = await this.runRepository.findOne({
      where: { ...scopeWhere(scope), id: runId, documentId }
    })
    if (!run) throw new Error('Drawing extraction run was not found')
    return run
  }

  async getRunById(runId: string, scope: DrawingScope): Promise<DrawingExtractionRun> {
    const run = await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: runId } })
    if (!run) throw new Error('Drawing extraction run was not found')
    return run
  }

  async listRunsByIds(runIds: string[], scope: DrawingScope): Promise<DrawingExtractionRun[]> {
    const ids = [...new Set(runIds.filter(Boolean))].slice(0, 10)
    if (!ids.length) return []
    return this.runRepository.find({
      where: { ...scopeWhere(scope), id: In(ids) }
    })
  }

  private async createIssue(
    scope: DrawingScope,
    input: {
      documentId: string
      runId: string
      type: DrawingReviewIssueType
      severity: 'info' | 'warning' | 'error'
      message: string
      details?: { [key: string]: string | number | boolean | null | string[] }
    }
  ): Promise<DrawingReviewIssue> {
    return this.issueRepository.save(createIssueEntity(scope, { ...input, observationIds: [] }, this.issueRepository))
  }

  private async updateDocumentStatus(run: DrawingExtractionRun, scope: DrawingScope): Promise<void> {
    const document = await this.getDocument(run.documentId, scope)
    document.status = run.status
    document.latestRunId = run.id
    await this.documentRepository.save(document)
  }
}

export function isTerminalRunStatus(status: DrawingExtractionRun['status']) {
  return ['validated', 'needs_review', 'failed', 'skipped', 'unsupported', 'superseded'].includes(status)
}

function isProtectedTerminalStatus(status: DrawingExtractionRun['status']) {
  return ['validated', 'needs_review', 'failed', 'skipped', 'unsupported', 'superseded'].includes(status)
}

function crossValidate(
  scope: DrawingScope,
  documentId: string,
  runId: string,
  categoryCode: string,
  characteristics: DrawingMaterialCharacteristic[],
  repository: Repository<DrawingReviewIssue>
): DrawingReviewIssue[] {
  const issues: DrawingReviewIssue[] = []
  const byCode = new Map(
    characteristics.map((item) => [characteristicGroupKey(item.attributeCode, item.componentPath), item])
  )
  if (categoryCode === 'shock_absorbing_ring') {
    const inner = dimensionValue(byCode.get(characteristicGroupKey('inner_diameter'))?.normalizedValue)
    const outer = dimensionValue(byCode.get(characteristicGroupKey('outer_diameter'))?.normalizedValue)
    if (inner !== undefined && outer !== undefined && inner >= outer) {
      const characteristic = byCode.get(characteristicGroupKey('inner_diameter'))
      issues.push(
        createIssueEntity(
          scope,
          {
            documentId,
            runId,
            type: 'validation_failed',
            severity: 'error',
            attributeCode: 'inner_diameter',
            characteristicId: characteristic?.id,
            observationIds: characteristic?.sourceObservationIds ?? [],
            message: 'Shock absorbing ring inner diameter must be smaller than outer diameter.'
          },
          repository
        )
      )
    }
    const hardness = byCode.get(characteristicGroupKey('hardness'))
    const hardnessValue = nestedNumber(hardness?.normalizedValue, 'value')
    if (hardnessValue !== undefined && (hardnessValue < 0 || hardnessValue > 100)) {
      issues.push(
        createIssueEntity(
          scope,
          {
            documentId,
            runId,
            type: 'validation_failed',
            severity: 'error',
            attributeCode: 'hardness',
            characteristicId: hardness?.id,
            observationIds: hardness?.sourceObservationIds ?? [],
            message: 'Shore hardness must be between 0 and 100.'
          },
          repository
        )
      )
    }
  }
  if (categoryCode === 'lead_wire_assembly') {
    const connectors = new Map<
      string,
      { pin?: DrawingMaterialCharacteristic; wiring?: DrawingMaterialCharacteristic }
    >()
    characteristics
      .filter((item) => item.componentPath?.startsWith('connector['))
      .forEach((item) => {
        const current = connectors.get(item.componentPath ?? '') ?? {}
        if (item.attributeCode === 'connector.pin_count') current.pin = item
        if (item.attributeCode === 'connector.wiring_sequence') current.wiring = item
        connectors.set(item.componentPath ?? '', current)
      })
    connectors.forEach((connector, componentPath) => {
      const pinCount = numberValue(connector.pin?.normalizedValue)
      const wiringCount = listCount(connector.wiring?.normalizedValue)
      if (pinCount !== undefined && wiringCount !== undefined && pinCount !== wiringCount) {
        issues.push(
          createIssueEntity(
            scope,
            {
              documentId,
              runId,
              type: 'validation_failed',
              severity: 'error',
              attributeCode: 'connector.wiring_sequence',
              componentPath,
              characteristicId: connector.wiring?.id,
              observationIds: connector.wiring?.sourceObservationIds ?? [],
              message: `Connector pin count ${pinCount} does not match wiring sequence count ${wiringCount}.`
            },
            repository
          )
        )
      }
    })
  }
  return issues
}

function createIssueEntity(
  scope: DrawingScope,
  input: {
    documentId: string
    runId: string
    type: DrawingReviewIssueType
    severity: 'info' | 'warning' | 'error'
    message: string
    attributeCode?: string
    componentPath?: string
    characteristicId?: string
    observationIds: string[]
    details?: { [key: string]: string | number | boolean | null | string[] }
  },
  repository: Repository<DrawingReviewIssue>
): DrawingReviewIssue {
  return repository.create({
    ...scopeEntity(scope),
    createdById: scope.userId,
    documentId: input.documentId,
    runId: input.runId,
    type: input.type,
    severity: input.severity,
    status: 'open',
    attributeCode: input.attributeCode,
    componentPath: input.componentPath,
    characteristicId: input.characteristicId,
    observationIds: input.observationIds,
    message: input.message,
    details: input.details
  })
}

function distinctNormalized(
  values: NormalizedObservation[],
  normalizer: DrawingNormalizationService
): NormalizedObservation[] {
  const result: NormalizedObservation[] = []
  values.forEach((value) => {
    if (!result.some((existing) => normalizer.valuesEqual(existing.value, value.value))) result.push(value)
  })
  return result
}

function inferFormat(fileName: string, mimeType?: string): 'pdf' | 'image' | 'dxf' | 'dwg' {
  const extension = fileName.split('.').pop()?.toLowerCase()
  const normalizedMime = mimeType?.toLowerCase()
  if (extension === 'pdf' || normalizedMime === 'application/pdf') return 'pdf'
  if (
    ['png', 'jpg', 'jpeg', 'webp'].includes(extension ?? '') ||
    ['image/png', 'image/jpeg', 'image/webp'].includes(normalizedMime ?? '')
  ) return 'image'
  if (extension === 'dxf') return 'dxf'
  if (extension === 'dwg') return 'dwg'
  throw new Error('Only PDF, image, DXF, and DWG drawing files are accepted')
}

function requirePageOrientation(run: DrawingExtractionRun, page: number) {
  const orientation = run.pageOrientations?.[String(page)]
  if (!orientation) {
    throw new Error(
      `Page ${page} orientation is missing. Call bom_set_drawing_page_orientation before classification or observations.`
    )
  }
  return orientation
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

function requireId(id: string | undefined, label: string): string {
  if (!id) throw new Error(`Saved ${label} does not have an id`)
  return id
}

function requireCategoryCode(categoryCode: string | undefined): string {
  if (!categoryCode) throw new Error('Human classification override is missing its category code')
  return categoryCode
}

function compactIds(ids: (string | undefined)[]): string[] {
  return ids.filter((id): id is string => Boolean(id))
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 1000) : 'Drawing value normalization failed'
}

function characteristicGroupKey(attributeCode: string, componentPath?: string): string {
  return `${componentPath ?? '$root'}::${attributeCode}`
}

function slugAttributeName(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return slug || 'unregistered_attribute'
}

function dimensionValue(value?: DrawingNormalizedValue): number | undefined {
  return value?.kind === 'dimension' ? value.value : undefined
}

function numberValue(value?: DrawingNormalizedValue): number | undefined {
  return value?.kind === 'number' ? value.value : undefined
}

function listCount(value?: DrawingNormalizedValue): number | undefined {
  return value?.kind === 'list' ? value.items.length : undefined
}

function nestedNumber(value: DrawingNormalizedValue | undefined, key: string): number | undefined {
  if (value?.kind !== 'object') return undefined
  const nested = value.value[key]
  return nested?.kind === 'number' ? nested.value : undefined
}
