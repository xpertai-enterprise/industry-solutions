import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import { In, Like, Repository } from 'typeorm'
import * as XLSX from 'xlsx'
import {
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingSourceDocument
} from '../drawing-material/drawing-material.entities'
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
  resolveDrawingFeatureBinding,
  scopeWhere
} from './quick-quotation-project.helpers'
import type {
  ConfigurationFactDto,
  QuickQuotationFactValue,
  QuickQuotationScope,
  QuickQuotationSourceDocumentDto,
  QuickQuotationSourceDocumentStatus,
  QuickQuotationSourceDocumentType,
  SuperBomFeatureValueType
} from './quick-quotation.types'

export interface QuickQuotationSourceUploadInput {
  type: QuickQuotationSourceDocumentType
  name: string
  mimeType?: string
  file: WorkspacePortableFileReference
  buffer?: Buffer
  drawingDocumentId?: string
  drawingReady?: boolean
  understoodFileId?: string
  fileAssetId?: string
  extractionExecutionId?: string
  extractedText?: string
}

export interface QuickQuotationSourceIntakeResult {
  source: QuickQuotationSourceDocumentDto
  importedFacts: ConfigurationFactDto[]
  warnings: string[]
}

export interface QuickQuotationSourceAttributeObservation {
  attributeCode: string
  sourceCategoryCode?: string
  value: string | number | boolean | string[]
  locator: string
  evidenceText: string
  confidence?: number
  page?: number
  box?: { x: number; y: number; width: number; height: number }
}

export interface QuickQuotationSourceExtractionTarget {
  featureKey: string
  featureName: string
  featureDescription?: string
  valueType: SuperBomFeatureValueType
  required: boolean
  sourceCategoryCode?: string
  sourceAttributeCode: string
  options: Array<{ code: string; label: string; value: QuickQuotationFactValue }>
}

export interface QuickQuotationSourceExtractionContext {
  source: QuickQuotationSourceDocumentDto
  projectId: string
  targets: QuickQuotationSourceExtractionTarget[]
}

interface ResolvedSourceCandidate {
  featureKey: string
  value: QuickQuotationFactValue
  status: 'candidate' | 'confirmed'
  confidence: number
  locator: string
  evidenceText: string
  page?: number
  box?: { x: number; y: number; width: number; height: number }
}

const SQL_NULL = null as unknown as undefined
const MAX_IMAGE_EXTRACTION_TARGETS = 100

@Injectable()
export class QuickQuotationSourceIntakeService {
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
    private readonly drawingRunRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly drawingCharacteristicRepository: Repository<DrawingMaterialCharacteristic>,
    private readonly factService: QuickQuotationFactService
  ) {}

  async getSourceExtractionContext(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId?: string
  ): Promise<QuickQuotationSourceExtractionContext> {
    const source = await this.sourceRepository.findOne({ where: { ...scopeWhere(scope), id: sourceId } })
    if (!source) throw new Error('Quick quotation source document was not found')
    if (source.type !== 'image') throw new Error('Only image sources support visual source extraction')
    assertCurrentExtractionAttempt(source, executionId)
    const project = await this.projectRepository.findOne({
      where: { ...scopeWhere(scope), id: source.projectId }
    })
    if (!project) throw new Error('Quick quotation project was not found')
    const [features, bindings] = await Promise.all([
      this.featureRepository.find({
        where: { ...scopeWhere(scope), versionId: project.superBomVersionId, active: true },
        order: { position: 'ASC', key: 'ASC' }
      }),
      this.bindingRepository.find({
        where: {
          ...scopeWhere(scope),
          versionId: project.superBomVersionId,
          sourceKind: 'document_attribute',
          active: true
        },
        order: { priority: 'ASC', featureKey: 'ASC' }
      })
    ])
    const featureIds = features.flatMap((feature) => feature.id ? [feature.id] : [])
    const options = featureIds.length
      ? await this.optionRepository.find({
        where: { ...scopeWhere(scope), featureId: In(featureIds), active: true },
        order: { position: 'ASC', code: 'ASC' }
      })
      : []
    const featureByKey = new Map(features.map((feature) => [feature.key, feature]))
    const optionsByFeatureId = new Map<string, QuickQuoteFeatureOption[]>()
    for (const option of options) {
      const group = optionsByFeatureId.get(option.featureId) ?? []
      group.push(option)
      optionsByFeatureId.set(option.featureId, group)
    }
    const targets = bindings.flatMap((binding) => {
      const feature = featureByKey.get(binding.featureKey)
      if (!feature) return []
      return [{
        featureKey: feature.key,
        featureName: feature.name,
        featureDescription: feature.description,
        valueType: feature.valueType,
        required: feature.required,
        sourceCategoryCode: binding.sourceCategoryCode || undefined,
        sourceAttributeCode: binding.sourceAttributeCode,
        options: (feature.id ? optionsByFeatureId.get(feature.id) ?? [] : []).map((option) => ({
          code: option.code,
          label: option.label,
          value: option.value
        }))
      }]
    })
    if (targets.length > MAX_IMAGE_EXTRACTION_TARGETS) {
      throw new Error(`Image extraction supports at most ${MAX_IMAGE_EXTRACTION_TARGETS} active document_attribute bindings`)
    }
    return {
      source: toSourceDto(source),
      projectId: source.projectId,
      targets
    }
  }

  async upsertSourceObservations(
    scope: QuickQuotationScope,
    sourceId: string,
    observations: QuickQuotationSourceAttributeObservation[],
    executionId?: string
  ): Promise<{ importedFacts: ConfigurationFactDto[]; unmatchedAttributeCodes: string[] }> {
    const context = await this.getSourceExtractionContext(scope, sourceId, executionId)
    if (context.source.status !== 'processing') {
      throw new Error(`Image source observations can only be saved while processing; current status is ${context.source.status}`)
    }
    const project = await this.requireProject(scope, context.projectId)
    const features = await this.featureRepository.find({
      where: {
        ...scopeWhere(scope),
        versionId: project.superBomVersionId,
        active: true
      }
    })
    const bindings = await this.bindingRepository.find({
      where: {
        ...scopeWhere(scope),
        versionId: project.superBomVersionId,
        sourceKind: 'document_attribute',
        active: true
      },
      order: { priority: 'ASC', featureKey: 'ASC' }
    })
    const resolved = resolveBoundSourceCandidates(observations, bindings, features)
    const matchedLocators = new Set(resolved.map((candidate) => candidate.locator))
    const importedFacts: ConfigurationFactDto[] = []
    for (const candidate of resolved) {
      importedFacts.push(await this.factService.upsertFact(scope, context.projectId, {
        key: candidate.featureKey,
        value: candidate.value,
        sourceType: context.source.type === 'image' ? 'image' : 'technical_agreement',
        sourceReference: `${context.source.type}:${sourceId}:${candidate.locator}`,
        // VLM/OCR observations always remain review candidates. A trusted-source
        // policy is reserved for deterministic document/Excel adapters.
        status: 'candidate',
        confidence: candidate.confidence,
        evidence: {
          documentId: sourceId,
          evidenceText: candidate.evidenceText,
          page: candidate.page,
          box: candidate.box
        }
      }))
    }
    if (!importedFacts.length) await this.factService.invalidateProject(scope, context.projectId)
    return {
      importedFacts,
      unmatchedAttributeCodes: [...new Set(observations
        .filter((observation) => !matchedLocators.has(observation.locator))
        .map((observation) => observation.attributeCode))]
    }
  }

  async finalizeSourceExtraction(
    scope: QuickQuotationScope,
    sourceId: string,
    executionId?: string
  ): Promise<{ source: QuickQuotationSourceDocumentDto; candidateCount: number }> {
    const source = await this.sourceRepository.findOne({ where: { ...scopeWhere(scope), id: sourceId } })
    if (!source) throw new Error('Quick quotation source document was not found')
    if (source.type !== 'image') throw new Error('Only image sources support visual source extraction')
    assertCurrentExtractionAttempt(source, executionId)
    if (source.status === 'failed') throw new Error('Failed image sources cannot be finalized')
    if (source.status !== 'processing' && source.status !== 'ready') {
      throw new Error(`Image sources can only be finalized while processing; current status is ${source.status}`)
    }
    const candidateCount = await this.factService.countFactsBySourceReference(
      scope,
      source.projectId,
      Like(`${source.type}:${sourceId}:%`)
    )
    const wasReady = source.status === 'ready'
    if (!wasReady) {
      source.status = 'ready'
      source.errorCode = candidateCount ? SQL_NULL : 'no_bound_candidates'
      source.errorMessage = candidateCount
        ? SQL_NULL
        : 'No visually supported attribute matched an active FeatureBinding.'
    }
    const saved = wasReady ? source : await this.sourceRepository.save(source)
    return { source: toSourceDto(saved), candidateCount }
  }

  async reportSourceExtractionFailure(
    scope: QuickQuotationScope,
    sourceId: string,
    errorCode: string,
    errorMessage: string,
    executionId?: string
  ): Promise<QuickQuotationSourceDocumentDto> {
    return this.persistSourceExtractionFailure(scope, sourceId, errorCode, errorMessage, executionId, true)
  }

  async reportAutonomousSourceExtractionFailure(
    scope: QuickQuotationScope,
    sourceId: string,
    errorCode: string,
    errorMessage: string,
    executionId?: string
  ): Promise<QuickQuotationSourceDocumentDto> {
    return this.persistSourceExtractionFailure(scope, sourceId, errorCode, errorMessage, executionId, false)
  }

  private async persistSourceExtractionFailure(
    scope: QuickQuotationScope,
    sourceId: string,
    errorCode: string,
    errorMessage: string,
    executionId: string | undefined,
    imageOnly: boolean
  ): Promise<QuickQuotationSourceDocumentDto> {
    const source = await this.sourceRepository.findOne({ where: { ...scopeWhere(scope), id: sourceId } })
    if (!source) throw new Error('Quick quotation source document was not found')
    if (imageOnly && source.type !== 'image') throw new Error('Only image sources support visual source extraction')
    assertCurrentExtractionAttempt(source, executionId)
    if (source.status === 'ready' || source.status === 'failed') return toSourceDto(source)
    source.status = 'failed'
    source.errorCode = requiredText(errorCode, 'Source extraction error code').slice(0, 120)
    source.errorMessage = requiredText(errorMessage, 'Source extraction error message').slice(0, 2000)
    return toSourceDto(await this.sourceRepository.save(source))
  }

  async stopSourceExtraction(
    scope: QuickQuotationScope,
    sourceId: string,
    projectId?: string
  ): Promise<QuickQuotationSourceDocumentDto> {
    const source = await this.requireImageSource(scope, sourceId)
    if (projectId && source.projectId !== projectId) throw new Error('Quick quotation source document was not found')
    if (source.status === 'ready') throw new Error('Completed image sources cannot be stopped')
    if (source.status === 'failed') return toSourceDto(source)
    source.status = 'failed'
    source.errorCode = 'user_stopped'
    source.errorMessage = 'Image source extraction was stopped manually.'
    const saved = await this.sourceRepository.save(source)
    await this.factService.rejectFactsBySourceReference(
      scope,
      source.projectId,
      Like(`${source.type}:${sourceId}:%`)
    )
    return toSourceDto(saved)
  }

  async restartSourceExtraction(
    scope: QuickQuotationScope,
    sourceId: string,
    projectId?: string,
    executionId?: string
  ): Promise<QuickQuotationSourceDocumentDto> {
    const source = await this.requireImageSource(scope, sourceId)
    if (projectId && source.projectId !== projectId) throw new Error('Quick quotation source document was not found')
    if (source.status === 'processing') {
      throw new Error('Stop the current image extraction before starting it again')
    }
    if (!source.file || !source.understoodFileId || !source.fileAssetId) {
      throw new Error('The image source does not have a complete understood workspace file reference')
    }
    await this.factService.rejectFactsBySourceReference(
      scope,
      source.projectId,
      Like(`${source.type}:${sourceId}:%`)
    )
    source.status = 'processing'
    source.extractionExecutionId = executionId
    source.errorCode = SQL_NULL
    source.errorMessage = SQL_NULL
    return toSourceDto(await this.sourceRepository.save(source))
  }

  private async requireProject(scope: QuickQuotationScope, projectId: string): Promise<QuickQuotationProject> {
    const project = await this.projectRepository.findOne({ where: { ...scopeWhere(scope), id: projectId } })
    if (!project) throw new Error('Quick quotation project was not found')
    return project
  }

  private async requireImageSource(
    scope: QuickQuotationScope,
    sourceId: string
  ): Promise<QuickQuotationSourceDocument> {
    const source = await this.sourceRepository.findOne({ where: { ...scopeWhere(scope), id: sourceId } })
    if (!source) throw new Error('Quick quotation source document was not found')
    if (source.type !== 'image') throw new Error('Only image sources support visual source extraction')
    return source
  }

  async importDrawingFacts(
    scope: QuickQuotationScope,
    projectId: string,
    superBomVersionId: string,
    drawing: DrawingSourceDocument
  ): Promise<ConfigurationFactDto[]> {
    if (!drawing.latestRunId) return []
    const run = await this.drawingRunRepository.findOne({
      where: { ...scopeWhere(scope), id: drawing.latestRunId, documentId: drawing.id }
    })
    if (!run) return []
    const characteristics = await this.drawingCharacteristicRepository.find({
      where: {
        ...scopeWhere(scope),
        documentId: requireId(drawing.id, 'drawing document'),
        runId: requireId(run.id, 'drawing extraction run'),
        status: In(['validated', 'confirmed'])
      }
    })
    const bindings = await this.bindingRepository.find({
      where: {
        ...scopeWhere(scope),
        versionId: superBomVersionId,
        sourceKind: 'drawing_characteristic',
        active: true
      },
      order: { priority: 'ASC', featureKey: 'ASC' }
    })
    const imported: ConfigurationFactDto[] = []
    for (const characteristic of characteristics) {
      const binding = resolveDrawingFeatureBinding(bindings, characteristic)
      if (!binding) continue
      imported.push(await this.factService.upsertFact(scope, projectId, {
        key: binding.featureKey,
        value: drawingFactValue(characteristic),
        sourceType: 'drawing',
        sourceReference: `drawing-characteristic:${requireId(characteristic.id, 'drawing characteristic')}`,
        status: binding.confirmationPolicy === 'trusted_source' && characteristic.status === 'confirmed'
          ? 'confirmed'
          : 'candidate',
        confidence: characteristic.confidence,
        evidence: {
          documentId: characteristic.documentId,
          runId: characteristic.runId,
          characteristicId: characteristic.id,
          evidenceText: characteristic.displayValue
        }
      }))
    }
    return imported
  }

  async registerSource(
    scope: QuickQuotationScope,
    projectId: string,
    input: QuickQuotationSourceUploadInput
  ): Promise<QuickQuotationSourceIntakeResult> {
    const project = await this.projectRepository.findOne({ where: { ...scopeWhere(scope), id: projectId } })
    if (!project) throw new Error('Quick quotation project was not found')
    if (project.status === 'closed') throw new Error('Closed quick quotation projects cannot be edited')

    const sourceId = randomUUID()
    const extracted = extractSourceObservations(input)
    const sourceKind = input.type === 'excel' ? 'excel_attribute' : 'document_attribute'
    const [features, bindings] = await Promise.all([
      this.featureRepository.find({
        where: { ...scopeWhere(scope), versionId: project.superBomVersionId, active: true }
      }),
      this.bindingRepository.find({
        where: { ...scopeWhere(scope), versionId: project.superBomVersionId, sourceKind, active: true },
        order: { priority: 'ASC', featureKey: 'ASC' }
      })
    ])
    const resolved = resolveBoundSourceCandidates(extracted.observations, bindings, features)
    const status: QuickQuotationSourceDocumentStatus = input.drawingDocumentId
      ? input.drawingReady ? 'ready' : 'processing'
      : extracted.completed ? 'ready' : 'processing'
    const source = await this.sourceRepository.save(this.sourceRepository.create({
      id: sourceId,
      ...scopeEntity(scope),
      projectId,
      type: input.type,
      name: requiredText(input.name, 'Source document name'),
      drawingDocumentId: input.drawingDocumentId,
      file: input.file,
      understoodFileId: input.understoodFileId,
      fileAssetId: input.fileAssetId,
      extractionExecutionId: input.extractionExecutionId,
      status,
      errorCode: extracted.completed ? undefined : 'awaiting_document_extraction',
      errorMessage: extracted.completed
        ? undefined
        : 'The file is retained and awaits structured document-attribute extraction.'
    }))

    const importedFacts: ConfigurationFactDto[] = []
    for (const candidate of resolved) {
      importedFacts.push(await this.factService.upsertFact(scope, projectId, {
        key: candidate.featureKey,
        value: candidate.value,
        sourceType: input.type === 'excel' ? 'excel' : 'technical_agreement',
        sourceReference: `${input.type}:${sourceId}:${candidate.locator}`,
        status: candidate.status,
        confidence: candidate.confidence,
        evidence: {
          documentId: sourceId,
          evidenceText: candidate.evidenceText
        }
      }))
    }
    if (!importedFacts.length) await this.factService.invalidateProject(scope, projectId)
    return {
      source: toSourceDto(source),
      importedFacts,
      warnings: [
        ...extracted.warnings,
        ...(extracted.observations.length && !resolved.length
          ? ['No extracted source attributes matched an active FeatureBinding.']
          : [])
      ]
    }
  }
}

function extractSourceObservations(input: QuickQuotationSourceUploadInput): {
  observations: QuickQuotationSourceAttributeObservation[]
  completed: boolean
  warnings: string[]
} {
  if (!input.buffer || input.drawingDocumentId) {
    return { observations: [], completed: false, warnings: [] }
  }
  if (input.type === 'excel') {
    return { observations: extractExcelAttributeObservations(input.buffer), completed: true, warnings: [] }
  }
  if (isPlainTextDocument(input.name, input.mimeType)) {
    return {
      observations: extractDocumentAttributeObservations(input.buffer.toString('utf8')),
      completed: true,
      warnings: []
    }
  }
  if (input.extractedText?.trim()) {
    return {
      observations: extractDocumentAttributeObservations(input.extractedText),
      completed: true,
      warnings: []
    }
  }
  return {
    observations: [],
    completed: false,
    warnings: ['Binary document upload completed; structured attribute extraction remains pending.']
  }
}

export function extractExcelAttributeObservations(buffer: Buffer): QuickQuotationSourceAttributeObservation[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  const observations: QuickQuotationSourceAttributeObservation[] = []
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    const rows = XLSX.utils.sheet_to_json<Array<string | number | boolean>>(sheet, {
      header: 1,
      raw: true,
      defval: ''
    })
    const headerRowIndex = rows.findIndex((row) => row.some(isCellValue))
    const headers = headerRowIndex >= 0 ? rows[headerRowIndex] ?? [] : []
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex] ?? []
      const key = cellText(row[0])
      const value = cellFactValue(row[1])
      if (key && value !== undefined) {
        observations.push({
          attributeCode: key,
          sourceCategoryCode: sheetName,
          value,
          locator: `${sheetName}!${XLSX.utils.encode_cell({ r: rowIndex, c: 1 })}`,
          evidenceText: `${key}: ${displayFactValue(value)}`
        })
      }
      if (headerRowIndex < 0 || rowIndex <= headerRowIndex) continue
      for (let columnIndex = 0; columnIndex < headers.length; columnIndex += 1) {
        const header = cellText(headers[columnIndex])
        const tableValue = cellFactValue(row[columnIndex])
        if (!header || tableValue === undefined) continue
        observations.push({
          attributeCode: header,
          sourceCategoryCode: sheetName,
          value: tableValue,
          locator: `${sheetName}!${XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })}`,
          evidenceText: `${header}: ${displayFactValue(tableValue)}`
        })
      }
    }
  }
  return uniqueObservations(observations)
}

export function extractDocumentAttributeObservations(text: string): QuickQuotationSourceAttributeObservation[] {
  const observations: QuickQuotationSourceAttributeObservation[] = []
  for (const [index, line] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const match = /^([^:=：\t,，]{1,160})\s*[:=：\t,，]\s*(.+)$/.exec(trimmed)
    if (!match) continue
    const attributeCode = match[1]?.trim()
    const rawValue = match[2]?.trim()
    if (!attributeCode || !rawValue) continue
    const value = inferScalarValue(rawValue)
    observations.push({
      attributeCode,
      value,
      locator: `line:${index + 1}`,
      evidenceText: trimmed
    })
  }
  return uniqueObservations(observations)
}

export function resolveBoundSourceCandidates(
  observations: QuickQuotationSourceAttributeObservation[],
  bindings: QuickQuoteFeatureSourceBinding[],
  features: QuickQuoteFeatureDefinition[]
): ResolvedSourceCandidate[] {
  const featureByKey = new Map(features.map((feature) => [feature.key, feature]))
  return observations.flatMap((observation) => {
    const binding = bindings
      .filter((item) => bindingMatchesObservation(item, observation))
      .sort((left, right) => {
        const categorySpecificity = Number(Boolean(right.sourceCategoryCode)) - Number(Boolean(left.sourceCategoryCode))
        return categorySpecificity || left.priority - right.priority || left.featureKey.localeCompare(right.featureKey)
      })[0]
    if (!binding) return []
    const feature = featureByKey.get(binding.featureKey)
    if (!feature) return []
    const value = coerceFeatureValue(observation.value, feature.valueType)
    if (value === undefined) return []
    return [{
      featureKey: binding.featureKey,
      value,
      status: binding.confirmationPolicy === 'trusted_source' ? 'confirmed' as const : 'candidate' as const,
      confidence: binding.confirmationPolicy === 'trusted_source'
        ? 1
        : normalizeObservationConfidence(observation.confidence),
      locator: observation.locator,
      evidenceText: observation.evidenceText,
      page: observation.page,
      box: observation.box
    }]
  })
}

function normalizeObservationConfidence(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0.9
  return Math.max(0, Math.min(1, value))
}

function bindingMatchesObservation(
  binding: QuickQuoteFeatureSourceBinding,
  observation: QuickQuotationSourceAttributeObservation
): boolean {
  if (!binding.active) return false
  if (normalizeSourceCode(binding.sourceAttributeCode) !== normalizeSourceCode(observation.attributeCode)) return false
  return !binding.sourceCategoryCode ||
    normalizeSourceCode(binding.sourceCategoryCode) === normalizeSourceCode(observation.sourceCategoryCode ?? '')
}

function coerceFeatureValue(
  value: string | number | boolean | string[],
  valueType: SuperBomFeatureValueType
): QuickQuotationFactValue | undefined {
  if (valueType === 'string' || valueType === 'enum') return Array.isArray(value) ? value.join(', ') : String(value)
  if (valueType === 'number') {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    const parsed = Number(Array.isArray(value) ? value[0] : value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  if (valueType === 'boolean') {
    if (typeof value === 'boolean') return value
    const normalized = String(Array.isArray(value) ? value[0] : value).trim().toLocaleLowerCase()
    if (['true', 'yes', 'y', '1', '是'].includes(normalized)) return true
    if (['false', 'no', 'n', '0', '否'].includes(normalized)) return false
    return undefined
  }
  if (Array.isArray(value)) return value.map(String).filter(Boolean)
  return String(value).split(/[,，;；]/).map((item) => item.trim()).filter(Boolean)
}

function inferScalarValue(value: string): string | number | boolean {
  const normalized = value.trim().toLocaleLowerCase()
  if (['true', 'yes', '是'].includes(normalized)) return true
  if (['false', 'no', '否'].includes(normalized)) return false
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return Number(normalized)
  return value.trim()
}

function uniqueObservations(
  observations: QuickQuotationSourceAttributeObservation[]
): QuickQuotationSourceAttributeObservation[] {
  return [...new Map(observations.map((item) => [
    `${normalizeSourceCode(item.sourceCategoryCode ?? '')}|${normalizeSourceCode(item.attributeCode)}|${item.locator}`,
    item
  ])).values()]
}

function isPlainTextDocument(name: string, mimeType?: string): boolean {
  if (mimeType?.toLocaleLowerCase().startsWith('text/')) return true
  return /\.(?:txt|md|csv|tsv|ini|properties)$/i.test(name)
}

function isCellValue(value: string | number | boolean | undefined): boolean {
  return value !== undefined && String(value).trim().length > 0
}

function cellText(value: string | number | boolean | undefined): string | undefined {
  const text = value === undefined ? '' : String(value).trim()
  return text || undefined
}

function cellFactValue(value: string | number | boolean | undefined): string | number | boolean | undefined {
  if (value === undefined || String(value).trim() === '') return undefined
  return value
}

function displayFactValue(value: string | number | boolean | string[]): string {
  return Array.isArray(value) ? value.join(', ') : String(value)
}

function normalizeSourceCode(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '')
}

function requiredText(value: string, label: string): string {
  const text = value.trim()
  if (!text) throw new Error(`${label} is required`)
  return text
}

function scopeEntity(scope: QuickQuotationScope): {
  tenantId?: string
  organizationId?: string
  createdById?: string
} {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, createdById: scope.userId }
}

function toSourceDto(item: QuickQuotationSourceDocument): QuickQuotationSourceDocumentDto {
  if (!item.id) throw new Error('quick quotation source id is missing')
  return {
    id: item.id,
    projectId: item.projectId,
    type: item.type,
    name: item.name,
    drawingDocumentId: item.drawingDocumentId,
    file: item.file,
    understoodFileId: item.understoodFileId,
    fileAssetId: item.fileAssetId,
    extractionExecutionId: item.extractionExecutionId,
    status: item.status,
    errorCode: item.errorCode,
    errorMessage: item.errorMessage,
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

function assertCurrentExtractionAttempt(source: QuickQuotationSourceDocument, executionId?: string) {
  if (source.extractionExecutionId && source.extractionExecutionId !== executionId) {
    throw new Error('The image source extraction attempt is stale')
  }
}
