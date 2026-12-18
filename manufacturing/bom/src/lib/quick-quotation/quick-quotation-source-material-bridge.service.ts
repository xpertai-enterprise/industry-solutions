import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import { In, Repository } from 'typeorm'
import {
  DrawingAttributeObservation,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingSourceDocument
} from '../drawing-material/drawing-material.entities'
import { DrawingExtractionService } from '../drawing-material/drawing-extraction.service'
import { DrawingRegistryService, type DrawingRegistryTarget } from '../drawing-material/drawing-registry.service'
import type {
  DrawingNormalizedBox,
  DrawingScope,
  SaveDrawingObservationInput
} from '../drawing-material/drawing-material.types'
import {
  QuickQuoteFeatureDefinition,
  QuickQuoteFeatureOption,
  QuickQuoteFeatureSourceBinding,
  QuickQuotationProject,
  QuickQuotationSourceDocument
} from './quick-quotation.entities'
import { QuickQuotationFactService } from './quick-quotation-fact.service'
import {
  drawingFactValue,
  requireId,
  scopeWhere,
  toSourceDto
} from './quick-quotation-project.helpers'
import type {
  ConfigurationFactDto,
  QuickQuotationFactValue,
  QuickQuotationMaterialExtractionSummary,
  QuickQuotationScope,
  QuickQuotationSourceDocumentDto,
  SuperBomFeatureValueType
} from './quick-quotation.types'

export interface QuickQuotationImageMaterialInput {
  name: string
  mimeType?: string
  size?: number
  file: WorkspacePortableFileReference
  sha256?: string
  understoodFileId?: string
  fileAssetId?: string
}

export interface QuickQuotationImageFeatureMapping {
  featureKey: string
  featureName: string
  featureDescription?: string
  valueType: SuperBomFeatureValueType
  required: boolean
  sourceKind: 'drawing_characteristic' | 'document_attribute'
  sourceCategoryCode?: string
  sourceAttributeCode: string
  options: Array<{ code: string; label: string; value: QuickQuotationFactValue }>
}

export interface QuickQuotationImageMaterialContext {
  source: QuickQuotationSourceDocumentDto
  projectId: string
  drawing: {
    documentId: string
    runId: string
    status: DrawingExtractionRun['status']
    categoryCode?: string
    registryVersion?: string
  }
  categories: Array<{ code: string; name: string; classificationHints: string[]; activeVersion: string }>
  featureMappings: QuickQuotationImageFeatureMapping[]
}

export interface QuickQuotationImageMaterialObservation {
  rawAttributeName: string
  attributeCode?: string
  rawValue: string
  rawUnit?: string
  evidenceText: string
  page?: number
  box: DrawingNormalizedBox
  region: string
  method: SaveDrawingObservationInput['method']
  confidence: number
  componentPath?: string
  occurrenceIndex: number
  polarity?: SaveDrawingObservationInput['polarity']
}

export interface QuickQuotationAssistantTaskReference {
  taskId?: string
  conversationId?: string
  threadId?: string
  executionId?: string
}

const SQL_NULL = null as unknown as undefined
const MAX_FEATURE_MAPPINGS = 200

/**
 * Keeps Drawing Material as the canonical owner of image observations and
 * normalized characteristics. Quick Quotation only receives a version-bound
 * projection of eligible characteristics as review candidates.
 */
@Injectable()
export class QuickQuotationSourceMaterialBridgeService {
  constructor(
    @InjectRepository(QuickQuotationProject)
    private readonly projectRepository: Repository<QuickQuotationProject>,
    @InjectRepository(QuickQuotationSourceDocument)
    private readonly sourceRepository: Repository<QuickQuotationSourceDocument>,
    @InjectRepository(QuickQuoteFeatureDefinition)
    private readonly featureRepository: Repository<QuickQuoteFeatureDefinition>,
    @InjectRepository(QuickQuoteFeatureSourceBinding)
    private readonly bindingRepository: Repository<QuickQuoteFeatureSourceBinding>,
    @InjectRepository(QuickQuoteFeatureOption)
    private readonly optionRepository: Repository<QuickQuoteFeatureOption>,
    @InjectRepository(DrawingExtractionRun)
    private readonly runRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly characteristicRepository: Repository<DrawingMaterialCharacteristic>,
    @InjectRepository(DrawingAttributeObservation)
    private readonly observationRepository: Repository<DrawingAttributeObservation>,
    private readonly drawingExtractionService: DrawingExtractionService,
    private readonly drawingRegistryService: DrawingRegistryService,
    private readonly factService: QuickQuotationFactService
  ) {}

  async beginImageDocument(
    scope: QuickQuotationScope,
    input: QuickQuotationImageMaterialInput
  ): Promise<{ document: DrawingSourceDocument; run: DrawingExtractionRun }> {
    const started = await this.drawingExtractionService.beginExtraction({
      fileName: input.name,
      mimeType: input.mimeType,
      size: input.size,
      fileRef: input.file,
      sha256: input.sha256 ?? portableFileDigest(input.file),
      understoodFileId: input.understoodFileId,
      fileAssetId: input.fileAssetId
    }, drawingScope(scope))
    await this.ensureImageOrientation(started.document, started.run, scope)
    return started
  }

  async getExtractionContext(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId?: string
  ): Promise<QuickQuotationImageMaterialContext> {
    const { source, document, run } = await this.ensureImageSource(scope, sourceId, executionId)
    const [categories, featureMappings] = await Promise.all([
      this.drawingRegistryService.listActiveCategories(drawingScope(scope)),
      this.listFeatureMappings(scope, source.projectId)
    ])
    return {
      source: toSourceDto(source),
      projectId: source.projectId,
      drawing: {
        documentId: requireId(document.id, 'drawing document'),
        runId: requireId(run.id, 'drawing extraction run'),
        status: run.status,
        categoryCode: run.categoryCode,
        registryVersion: run.registryVersion
      },
      categories,
      featureMappings
    }
  }

  async classify(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId: string,
    input: {
      categoryCode: string
      materialNo?: string
      confidence: number
      secondCandidateConfidence?: number
      evidenceText: string
      box: DrawingNormalizedBox
      candidates?: { categoryCode: string; confidence: number }[]
    }
  ): Promise<{ categoryCode: string; targets: DrawingRegistryTarget[] }> {
    const context = await this.getExtractionContext(scope, sourceId, executionId)
    if (context.source.status !== 'processing') {
      throw new Error(`Image material observations can only be classified while processing; current status is ${context.source.status}`)
    }
    if (context.drawing.status === 'extracting' && context.drawing.categoryCode === input.categoryCode) {
      const registry = await this.drawingRegistryService.getTargets(drawingScope(scope), input.categoryCode)
      return { categoryCode: input.categoryCode, targets: registry.targets }
    }
    const result = await this.drawingExtractionService.saveClassification({
      documentId: context.drawing.documentId,
      runId: context.drawing.runId,
      materialNo: input.materialNo,
      categoryCode: input.categoryCode,
      confidence: input.confidence,
      secondCandidateConfidence: input.secondCandidateConfidence,
      evidenceText: input.evidenceText,
      page: 1,
      box: input.box,
      candidates: input.candidates
    }, drawingScope(scope))
    return { categoryCode: input.categoryCode, targets: result.targets }
  }

  async upsertObservations(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId: string,
    observations: QuickQuotationImageMaterialObservation[]
  ): Promise<{ observationCount: number; unknownAttributeCodes: string[] }> {
    const context = await this.getExtractionContext(scope, sourceId, executionId)
    if (context.source.status !== 'processing') {
      throw new Error(`Image material observations can only be saved while processing; current status is ${context.source.status}`)
    }
    if (context.drawing.status !== 'extracting') {
      throw new Error('Classify the image against the material registry before saving observations')
    }
    const unknownAttributeCodes: string[] = []
    for (const observation of observations) {
      const saved = await this.drawingExtractionService.upsertObservation({
        documentId: context.drawing.documentId,
        runId: context.drawing.runId,
        rawAttributeName: observation.rawAttributeName,
        rawValue: observation.rawValue,
        rawUnit: observation.rawUnit,
        evidenceText: observation.evidenceText,
        page: observation.page ?? 1,
        box: observation.box,
        region: observation.region,
        method: observation.method,
        confidence: observation.confidence,
        attributeCode: observation.attributeCode,
        componentPath: observation.componentPath,
        occurrenceIndex: observation.occurrenceIndex,
        polarity: observation.polarity
      }, drawingScope(scope))
      if (saved.mappingStatus === 'unknown') {
        unknownAttributeCodes.push(saved.attributeCode ?? observation.attributeCode ?? observation.rawAttributeName)
      }
    }
    const run = await this.drawingExtractionService.getRun(
      context.drawing.documentId,
      context.drawing.runId,
      drawingScope(scope)
    )
    return {
      observationCount: run.observationCount,
      unknownAttributeCodes: [...new Set(unknownAttributeCodes)]
    }
  }

  async finalize(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId?: string
  ): Promise<{
    source: QuickQuotationSourceDocumentDto
    summary: QuickQuotationMaterialExtractionSummary
    importedFacts: ConfigurationFactDto[]
  }> {
    const context = await this.getExtractionContext(scope, sourceId, executionId)
    const finalized = await this.drawingExtractionService.finalize(
      context.drawing.documentId,
      context.drawing.runId,
      drawingScope(scope),
      'quick-quotation-image-material-extraction'
    )
    const importedFacts = await this.syncMappedFacts(scope, sourceId)
    const source = await this.requireImageSource(scope, sourceId)
    source.status = 'ready'
    source.errorCode = finalized.issueCount
      ? 'material_review_required'
      : importedFacts.length
        ? SQL_NULL
        : 'no_bound_candidates'
    source.errorMessage = finalized.issueCount
      ? `Material extraction produced ${finalized.characteristicCount} characteristics and ${finalized.issueCount} review issues. Review them in Drawing Material before delivery.`
      : importedFacts.length
        ? SQL_NULL
        : 'Material observations were retained, but no validated characteristic matched an active FeatureBinding.'
    const saved = await this.sourceRepository.save(source)
    const summary = await this.getMaterialSummary(scope, saved)
    if (!summary) throw new Error('Image material extraction summary was not found')
    return { source: { ...toSourceDto(saved), materialExtraction: summary }, summary, importedFacts }
  }

  async syncMappedFacts(
    scope: QuickQuotationScope,
    sourceId: string,
    expectedProjectId?: string
  ): Promise<ConfigurationFactDto[]> {
    const source = await this.requireImageSource(scope, sourceId)
    if (expectedProjectId && source.projectId !== expectedProjectId) {
      throw new Error('Quick quotation source document was not found')
    }
    if (!source.drawingDocumentId) return []
    const project = await this.requireProject(scope, source.projectId)
    const drawing = await this.drawingExtractionService.getDocument(source.drawingDocumentId, drawingScope(scope))
    if (!drawing.latestRunId) return []
    const [characteristics, bindings] = await Promise.all([
      this.characteristicRepository.find({
        where: {
          ...scopeWhere(scope),
          documentId: source.drawingDocumentId,
          runId: drawing.latestRunId,
          status: In(['validated', 'confirmed'])
        }
      }),
      this.bindingRepository.find({
        where: {
          ...scopeWhere(scope),
          versionId: project.superBomVersionId,
          sourceKind: In(['drawing_characteristic', 'document_attribute']),
          active: true
        },
        order: { priority: 'ASC', featureKey: 'ASC' }
      })
    ])
    const observationIds = [...new Set(characteristics.flatMap((item) => item.sourceObservationIds))]
    const observations = observationIds.length
      ? await this.observationRepository.find({
          where: {
            ...scopeWhere(scope),
            id: In(observationIds),
            documentId: source.drawingDocumentId,
            runId: drawing.latestRunId
          }
        })
      : []
    const observationById = new Map(
      observations.map((item) => [requireId(item.id, 'drawing observation'), item] as const)
    )
    const imported: ConfigurationFactDto[] = []
    for (const characteristic of characteristics) {
      if (!isRootScopedDrawingCharacteristic(characteristic)) continue
      const binding = resolveImageFeatureBinding(bindings, characteristic)
      if (!binding) continue
      const evidence = resolveCharacteristicEvidenceLocation(characteristic, observationById)
      imported.push(await this.factService.upsertFact(scope, source.projectId, {
        key: binding.featureKey,
        value: drawingFactValue(characteristic),
        sourceType: 'image',
        sourceReference: `image:${sourceId}:drawing-characteristic:${requireId(characteristic.id, 'drawing characteristic')}`,
        status: 'candidate',
        confidence: characteristic.confidence,
        evidence: {
          documentId: sourceId,
          runId: characteristic.runId,
          characteristicId: characteristic.id,
          evidenceText: evidence.evidenceText ?? characteristic.displayValue,
          page: evidence.page,
          box: evidence.box
        }
      }))
    }
    if (!imported.length) await this.factService.invalidateProject(scope, source.projectId)
    return imported
  }

  async restartMaterialRun(scope: QuickQuotationScope, sourceId: string): Promise<void> {
    const source = await this.requireImageSource(scope, sourceId)
    const { document } = await this.ensureImageSource(scope, sourceId, source.extractionExecutionId)
    const run = await this.drawingExtractionService.rerun(requireId(document.id, 'drawing document'), drawingScope(scope))
    await this.ensureImageOrientation(document, run, scope)
  }

  async recordAssistantTask(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId: string | undefined,
    task: {
      taskId?: string
      conversationId?: string
      threadId?: string
      executionId?: string
      status: string
      errorMessage?: string
    }
  ): Promise<void> {
    const { document, run } = await this.ensureImageSource(scope, sourceId, executionId)
    await this.drawingExtractionService.recordAssistantTask(
      requireId(document.id, 'drawing document'),
      requireId(run.id, 'drawing extraction run'),
      drawingScope(scope),
      task
    )
  }

  async reportMaterialFailure(scope: QuickQuotationScope, sourceId: string, code: string, message: string): Promise<void> {
    const source = await this.requireImageSource(scope, sourceId)
    if (!source.drawingDocumentId) return
    const document = await this.drawingExtractionService.getDocument(source.drawingDocumentId, drawingScope(scope))
    if (!document.latestRunId) return
    await this.drawingExtractionService.reportFailure(
      source.drawingDocumentId,
      document.latestRunId,
      drawingScope(scope),
      code,
      message
    )
  }

  async getAssistantTaskReference(
    scope: QuickQuotationScope,
    sourceId: string
  ): Promise<QuickQuotationAssistantTaskReference | undefined> {
    const source = await this.requireImageSource(scope, sourceId)
    if (!source.drawingDocumentId) return undefined
    const document = await this.drawingExtractionService.getDocument(source.drawingDocumentId, drawingScope(scope))
    if (!document.latestRunId) return undefined
    const run = await this.runRepository.findOne({
      where: { ...scopeWhere(scope), id: document.latestRunId, documentId: source.drawingDocumentId }
    })
    if (!run) return undefined
    return {
      taskId: run.assistantTaskId,
      conversationId: run.assistantConversationId,
      threadId: run.assistantThreadId,
      executionId: run.assistantExecutionId
    }
  }

  async enrichSourceDtos(
    scope: QuickQuotationScope,
    sources: QuickQuotationSourceDocument[]
  ): Promise<QuickQuotationSourceDocumentDto[]> {
    return Promise.all(sources.map(async (source) => {
      try {
        return {
          ...toSourceDto(source),
          materialExtraction: await this.getMaterialSummary(scope, source)
        }
      } catch {
        return toSourceDto(source)
      }
    }))
  }

  private async getMaterialSummary(
    scope: QuickQuotationScope,
    source: QuickQuotationSourceDocument
  ): Promise<QuickQuotationMaterialExtractionSummary | undefined> {
    if (!source.drawingDocumentId) return undefined
    const document = await this.drawingExtractionService.getDocument(source.drawingDocumentId, drawingScope(scope))
    if (!document.latestRunId) return undefined
    const run = await this.runRepository.findOne({
      where: { ...scopeWhere(scope), id: document.latestRunId, documentId: source.drawingDocumentId }
    })
    if (!run?.id) return undefined
    const confirmedCount = await this.characteristicRepository.count({
      where: { ...scopeWhere(scope), runId: run.id, status: 'confirmed' }
    })
    return {
      documentId: source.drawingDocumentId,
      runId: run.id,
      status: run.status,
      conversationId: run.assistantConversationId,
      threadId: run.assistantThreadId,
      executionId: run.assistantExecutionId,
      categoryCode: run.categoryCode,
      registryVersion: run.registryVersion,
      observationCount: run.observationCount,
      characteristicCount: run.characteristicCount,
      issueCount: run.issueCount,
      confirmedCount,
      startedAt: run.startedAt?.toISOString(),
      completedAt: run.completedAt?.toISOString()
    }
  }

  private async ensureImageSource(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId?: string
  ): Promise<{ source: QuickQuotationSourceDocument; document: DrawingSourceDocument; run: DrawingExtractionRun }> {
    const source = await this.requireImageSource(scope, sourceId)
    assertCurrentAttempt(source, executionId)
    let document: DrawingSourceDocument
    let run: DrawingExtractionRun
    if (!source.drawingDocumentId) {
      if (!source.file) throw new Error('The image source has no portable workspace file reference')
      const started = await this.beginImageDocument(scope, {
        name: source.name,
        mimeType: source.file.mimeType ?? undefined,
        size: source.file.size ?? undefined,
        file: source.file,
        understoodFileId: source.understoodFileId,
        fileAssetId: source.fileAssetId
      })
      document = started.document
      run = started.run
      source.drawingDocumentId = requireId(document.id, 'drawing document')
      await this.sourceRepository.save(source)
    } else {
      document = await this.drawingExtractionService.getDocument(source.drawingDocumentId, drawingScope(scope))
      if (!document.latestRunId) throw new Error('The image material source has no extraction run')
      run = await this.drawingExtractionService.getRun(
        source.drawingDocumentId,
        document.latestRunId,
        drawingScope(scope)
      )
      await this.ensureImageOrientation(document, run, scope)
    }
    return { source, document, run }
  }

  private async ensureImageOrientation(
    document: DrawingSourceDocument,
    run: DrawingExtractionRun,
    scope: QuickQuotationScope
  ): Promise<void> {
    if (run.pageOrientations?.['1']) return
    await this.drawingExtractionService.savePageOrientation({
      documentId: requireId(document.id, 'drawing document'),
      runId: requireId(run.id, 'drawing extraction run'),
      page: 1,
      recognitionRotation: 0,
      confidence: 1,
      source: 'layout_heuristic',
      evidence: 'Native raster image uses its original upright coordinate system.'
    }, drawingScope(scope))
  }

  private async listFeatureMappings(
    scope: QuickQuotationScope,
    projectId: string
  ): Promise<QuickQuotationImageFeatureMapping[]> {
    const project = await this.requireProject(scope, projectId)
    const [features, bindings] = await Promise.all([
      this.featureRepository.find({
        where: { ...scopeWhere(scope), versionId: project.superBomVersionId, active: true },
        order: { position: 'ASC', key: 'ASC' }
      }),
      this.bindingRepository.find({
        where: {
          ...scopeWhere(scope),
          versionId: project.superBomVersionId,
          sourceKind: In(['drawing_characteristic', 'document_attribute']),
          active: true
        },
        order: { priority: 'ASC', featureKey: 'ASC' }
      })
    ])
    if (bindings.length > MAX_FEATURE_MAPPINGS) {
      throw new Error(`Image material extraction supports at most ${MAX_FEATURE_MAPPINGS} active FeatureBindings`)
    }
    const featureIds = features.flatMap((feature) => feature.id ? [feature.id] : [])
    const options = featureIds.length ? await this.optionRepository.find({
      where: { ...scopeWhere(scope), featureId: In(featureIds), active: true },
      order: { position: 'ASC', code: 'ASC' }
    }) : []
    const featureByKey = new Map(features.map((feature) => [feature.key, feature]))
    const optionsByFeatureId = new Map<string, QuickQuoteFeatureOption[]>()
    for (const option of options) {
      const group = optionsByFeatureId.get(option.featureId) ?? []
      group.push(option)
      optionsByFeatureId.set(option.featureId, group)
    }
    return bindings.flatMap((binding) => {
      const feature = featureByKey.get(binding.featureKey)
      if (!feature || (binding.sourceKind !== 'drawing_characteristic' && binding.sourceKind !== 'document_attribute')) return []
      return [{
        featureKey: feature.key,
        featureName: feature.name,
        featureDescription: feature.description,
        valueType: feature.valueType,
        required: feature.required,
        sourceKind: binding.sourceKind,
        sourceCategoryCode: binding.sourceCategoryCode || undefined,
        sourceAttributeCode: binding.sourceAttributeCode,
        options: (feature.id ? optionsByFeatureId.get(feature.id) ?? [] : []).map((option) => ({
          code: option.code,
          label: option.label,
          value: option.value
        }))
      }]
    })
  }

  private async requireImageSource(
    scope: QuickQuotationScope,
    sourceId: string
  ): Promise<QuickQuotationSourceDocument> {
    const source = await this.sourceRepository.findOne({ where: { ...scopeWhere(scope), id: sourceId } })
    if (!source) throw new Error('Quick quotation source document was not found')
    if (source.type !== 'image') throw new Error('Only image sources support material extraction')
    return source
  }

  private async requireProject(scope: QuickQuotationScope, projectId: string): Promise<QuickQuotationProject> {
    const project = await this.projectRepository.findOne({ where: { ...scopeWhere(scope), id: projectId } })
    if (!project) throw new Error('Quick quotation project was not found')
    return project
  }
}

export function isRootScopedDrawingCharacteristic(
  characteristic: Pick<DrawingMaterialCharacteristic, 'componentPath'>
): boolean {
  return !characteristic.componentPath?.trim()
}

export function resolveImageFeatureBinding(
  bindings: QuickQuoteFeatureSourceBinding[],
  characteristic: Pick<DrawingMaterialCharacteristic, 'categoryCode' | 'attributeCode'>
): QuickQuoteFeatureSourceBinding | undefined {
  const categoryCode = normalizeCode(characteristic.categoryCode)
  const attributeCode = normalizeCode(characteristic.attributeCode)
  return bindings
    .filter((binding) =>
      binding.active &&
      (binding.sourceKind === 'drawing_characteristic' || binding.sourceKind === 'document_attribute') &&
      normalizeCode(binding.sourceAttributeCode) === attributeCode &&
      (!binding.sourceCategoryCode || normalizeCode(binding.sourceCategoryCode) === categoryCode)
    )
    .sort((left, right) => {
      const canonicalPriority = Number(right.sourceKind === 'drawing_characteristic') - Number(left.sourceKind === 'drawing_characteristic')
      const specificity = Number(Boolean(right.sourceCategoryCode)) - Number(Boolean(left.sourceCategoryCode))
      return canonicalPriority || specificity || left.priority - right.priority || left.featureKey.localeCompare(right.featureKey)
    })[0]
}

export function resolveCharacteristicEvidenceLocation(
  characteristic: Pick<DrawingMaterialCharacteristic, 'sourceObservationIds'>,
  observationById: ReadonlyMap<
    string,
    Pick<DrawingAttributeObservation, 'page' | 'locator' | 'evidenceText'>
  >
): { page?: number; box?: DrawingNormalizedBox; evidenceText?: string } {
  const observations = characteristic.sourceObservationIds
    .map((id) => observationById.get(id))
    .filter((item): item is Pick<DrawingAttributeObservation, 'page' | 'locator' | 'evidenceText'> => Boolean(item))
  const evidenceText = [...new Set(observations.map((item) => item.evidenceText.trim()).filter(Boolean))].join('\n') || undefined
  const anchor = observations.find((item) => 'box' in item.locator)
  if (!anchor || !('box' in anchor.locator)) return { evidenceText }

  const page = anchor.locator.page ?? anchor.page
  const boxes = observations.flatMap((item) => {
    if (!('box' in item.locator)) return []
    const itemPage = item.locator.page ?? item.page
    return itemPage === page &&
      item.locator.sourceType === anchor.locator.sourceType &&
      item.locator.coordinateSpace === anchor.locator.coordinateSpace
      ? [item.locator.box]
      : []
  })
  if (!boxes.length) return { page, evidenceText }
  if (boxes.length === 1) {
    const [box] = boxes
    const x = clamp01(box.x)
    const y = clamp01(box.y)
    return {
      page,
      evidenceText,
      box: {
        x,
        y,
        width: Math.min(clamp01(box.width), 1 - x),
        height: Math.min(clamp01(box.height), 1 - y)
      }
    }
  }

  const left = Math.min(...boxes.map((box) => box.x))
  const top = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return {
    page,
    evidenceText,
    box: {
      x: clamp01(left),
      y: clamp01(top),
      width: clamp01(right) - clamp01(left),
      height: clamp01(bottom) - clamp01(top)
    }
  }
}

function assertCurrentAttempt(source: QuickQuotationSourceDocument, executionId?: string): void {
  if (source.extractionExecutionId && source.extractionExecutionId !== executionId) {
    throw new Error('The image source extraction attempt is stale')
  }
}

function portableFileDigest(file: WorkspacePortableFileReference): string {
  return createHash('sha256').update(JSON.stringify({
    source: file.source,
    catalog: file.catalog,
    xpertId: file.xpertId,
    filePath: file.filePath,
    size: file.size,
    originalName: file.originalName
  })).digest('hex')
}

function drawingScope(scope: QuickQuotationScope): DrawingScope {
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    userId: scope.userId
  }
}

function normalizeCode(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '')
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}
