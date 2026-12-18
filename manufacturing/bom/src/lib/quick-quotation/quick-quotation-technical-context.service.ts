import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  DrawingAttributeObservation,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingSourceDocument
} from '../drawing-material/drawing-material.entities'
import type { DrawingCharacteristicStatus } from '../drawing-material/drawing-material.types'
import {
  QuickQuoteFeatureSourceBinding,
  QuickQuotationSourceDocument
} from './quick-quotation.entities'
import { emptyTechnicalBomComponentContextSnapshot, requireId, scopeWhere } from './quick-quotation-project.helpers'
import type {
  QuickQuotationScope,
  TechnicalBomComponentContextSnapshotV1,
  TechnicalContextCharacteristic
} from './quick-quotation.types'

export interface TechnicalContextSourceInput {
  source: QuickQuotationSourceDocument
  drawing: DrawingSourceDocument
  run: DrawingExtractionRun
  characteristics: DrawingMaterialCharacteristic[]
  observations: Map<string, DrawingAttributeObservation>
}

@Injectable()
export class QuickQuotationTechnicalContextService {
  constructor(
    @InjectRepository(QuickQuotationSourceDocument)
    private readonly sourceRepository: Repository<QuickQuotationSourceDocument>,
    @InjectRepository(QuickQuoteFeatureSourceBinding)
    private readonly bindingRepository: Repository<QuickQuoteFeatureSourceBinding>,
    @InjectRepository(DrawingSourceDocument)
    private readonly drawingDocumentRepository: Repository<DrawingSourceDocument>,
    @InjectRepository(DrawingExtractionRun)
    private readonly extractionRunRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly characteristicRepository: Repository<DrawingMaterialCharacteristic>,
    @InjectRepository(DrawingAttributeObservation)
    private readonly observationRepository: Repository<DrawingAttributeObservation>
  ) {}

  async capture(
    scope: QuickQuotationScope,
    project: { id: string; superBomVersionId: string }
  ): Promise<TechnicalBomComponentContextSnapshotV1> {
    const sources = (await this.sourceRepository.find({
      where: { ...scopeWhere(scope), projectId: project.id },
      order: { createdAt: 'ASC' }
    })).filter((source) => source.drawingDocumentId)
    if (!sources.length) return emptyTechnicalBomComponentContextSnapshot()

    const drawingDocumentIds = [...new Set(sources.map((source) => source.drawingDocumentId).filter(isPresent))]
    const drawings = await this.drawingDocumentRepository.find({
      where: { ...scopeWhere(scope), id: In(drawingDocumentIds) }
    })
    const drawingById = new Map(drawings.map((drawing) => [requireId(drawing.id, 'drawing document'), drawing] as const))
    const runIds = [...new Set(drawings.map((drawing) => drawing.latestRunId).filter(isPresent))]
    if (!runIds.length) return emptyTechnicalBomComponentContextSnapshot()

    const [runs, characteristics, bindings] = await Promise.all([
      this.extractionRunRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }),
      this.characteristicRepository.find({ where: { ...scopeWhere(scope), runId: In(runIds) } }),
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
    const observationIds = [...new Set(characteristics.flatMap((characteristic) => characteristic.sourceObservationIds ?? []))]
    const observations = observationIds.length
      ? await this.observationRepository.find({
          where: { ...scopeWhere(scope), id: In(observationIds), runId: In(runIds) }
        })
      : []
    const observationById = new Map(observations.map((observation) => [
      requireId(observation.id, 'drawing observation'),
      observation
    ] as const))
    const runById = new Map(runs.map((run) => [requireId(run.id, 'drawing extraction run'), run] as const))

    return buildTechnicalBomComponentContextSnapshot(
      sources.flatMap((source) => {
        const drawingDocumentId = source.drawingDocumentId
        if (!drawingDocumentId) return []
        const drawing = drawingById.get(drawingDocumentId)
        const run = drawing?.latestRunId ? runById.get(drawing.latestRunId) : undefined
        if (!drawing || !run?.id) return []
        return [{
          source,
          drawing,
          run,
          characteristics: characteristics.filter((characteristic) => characteristic.runId === run.id),
          observations: observationById
        }]
      }),
      bindings
    )
  }
}

export function buildTechnicalBomComponentContextSnapshot(
  inputs: TechnicalContextSourceInput[],
  bindings: QuickQuoteFeatureSourceBinding[]
): TechnicalBomComponentContextSnapshotV1 {
  const snapshot = emptyTechnicalBomComponentContextSnapshot()

  for (const input of inputs) {
    const sourceDocumentId = requireId(input.source.id, 'quick quotation source document')
    const drawingDocumentId = requireId(input.drawing.id, 'drawing document')
    const extractionRunId = requireId(input.run.id, 'drawing extraction run')
    const categoryCode = input.run.categoryCode
      ?? input.characteristics.find((characteristic) => characteristic.categoryCode)?.categoryCode
      ?? ''
    const registryVersion = input.run.registryVersion
      ?? input.characteristics.find((characteristic) => characteristic.registryVersion)?.registryVersion
      ?? ''
    snapshot.sources.push({ sourceDocumentId, drawingDocumentId, extractionRunId, categoryCode, registryVersion })

    const componentGroups = new Map<string, TechnicalBomComponentContextSnapshotV1['components'][number]>()
    for (const characteristic of input.characteristics) {
      if (!isEffectiveCharacteristicStatus(characteristic.status)) {
        if (characteristic.status === 'candidate' || characteristic.status === 'needs_review') {
          snapshot.excludedCounts.unvalidated += 1
        } else if (characteristic.status === 'rejected' || characteristic.status === 'superseded') {
          snapshot.excludedCounts.rejected += 1
        }
        continue
      }

      const contextCharacteristic = toTechnicalContextCharacteristic(
        sourceDocumentId,
        characteristic,
        characteristic.status,
        input.observations
      )
      const componentPath = characteristic.componentPath?.trim()
      if (componentPath) {
        const existing = componentGroups.get(componentPath)
        const occurrenceIndex = minimumOccurrenceIndex(characteristic, input.observations)
        if (existing) {
          existing.attributes.push(contextCharacteristic)
          if (occurrenceIndex !== undefined) {
            existing.occurrenceIndex = existing.occurrenceIndex === undefined
              ? occurrenceIndex
              : Math.min(existing.occurrenceIndex, occurrenceIndex)
          }
        } else {
          componentGroups.set(componentPath, {
            sourceDocumentId,
            componentPath,
            occurrenceIndex,
            attributes: [contextCharacteristic]
          })
        }
        continue
      }

      if (!hasActiveRootBinding(bindings, characteristic)) {
        snapshot.supplementalAttributes.push(contextCharacteristic)
      }
    }

    for (const component of componentGroups.values()) {
      component.attributes.sort(compareTechnicalContextCharacteristic)
      snapshot.components.push(component)
    }
  }

  snapshot.sources.sort((left, right) => compareText(left.sourceDocumentId, right.sourceDocumentId))
  snapshot.components.sort((left, right) => {
    const sourceOrder = compareText(left.sourceDocumentId, right.sourceDocumentId)
    return sourceOrder || compareText(left.componentPath, right.componentPath)
  })
  snapshot.supplementalAttributes.sort(compareTechnicalContextCharacteristic)
  return snapshot
}

function toTechnicalContextCharacteristic(
  sourceDocumentId: string,
  characteristic: DrawingMaterialCharacteristic,
  status: Extract<DrawingCharacteristicStatus, 'validated' | 'confirmed'>,
  observations: Map<string, DrawingAttributeObservation>
): TechnicalContextCharacteristic {
  const evidence = (characteristic.sourceObservationIds ?? [])
    .map((observationId) => observations.get(observationId))
    .filter(isPresent)
    .map((observation) => ({
      observationId: requireId(observation.id, 'drawing observation'),
      page: observation.page,
      locator: observation.locator,
      evidenceText: observation.evidenceText,
      confidence: observation.confidence
    }))
    .sort((left, right) => left.page - right.page || compareText(left.observationId, right.observationId))
  return {
    sourceDocumentId,
    characteristicId: requireId(characteristic.id, 'drawing characteristic'),
    attributeCode: characteristic.attributeCode,
    normalizedValue: characteristic.normalizedValue,
    displayValue: characteristic.displayValue,
    unit: characteristic.unit,
    status,
    confidence: characteristic.confidence,
    origin: characteristic.origin,
    evidence
  }
}

function minimumOccurrenceIndex(
  characteristic: DrawingMaterialCharacteristic,
  observations: Map<string, DrawingAttributeObservation>
): number | undefined {
  const indexes = (characteristic.sourceObservationIds ?? [])
    .map((observationId) => observations.get(observationId)?.occurrenceIndex)
    .filter((value): value is number => value !== undefined)
  return indexes.length ? Math.min(...indexes) : undefined
}

function hasActiveRootBinding(
  bindings: QuickQuoteFeatureSourceBinding[],
  characteristic: DrawingMaterialCharacteristic
): boolean {
  return bindings.some((binding) => binding.active
    && (binding.sourceKind === 'drawing_characteristic' || binding.sourceKind === 'document_attribute')
    && normalizeSourceCode(binding.sourceAttributeCode) === normalizeSourceCode(characteristic.attributeCode)
    && (!binding.sourceCategoryCode
      || normalizeSourceCode(binding.sourceCategoryCode) === normalizeSourceCode(characteristic.categoryCode)))
}

function isEffectiveCharacteristicStatus(
  status: DrawingCharacteristicStatus
): status is Extract<DrawingCharacteristicStatus, 'validated' | 'confirmed'> {
  return status === 'validated' || status === 'confirmed'
}

function compareTechnicalContextCharacteristic(
  left: TechnicalContextCharacteristic,
  right: TechnicalContextCharacteristic
): number {
  return compareText(left.sourceDocumentId, right.sourceDocumentId)
    || compareText(left.attributeCode, right.attributeCode)
    || compareText(left.characteristicId, right.characteristicId)
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })
}

function normalizeSourceCode(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function isPresent<T>(value: T | null | undefined): value is T {
  return value !== undefined && value !== null
}
