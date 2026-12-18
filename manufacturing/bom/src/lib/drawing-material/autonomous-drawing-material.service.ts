import { createHash, randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { Injectable } from '@nestjs/common'
import type { WorkspaceFilesApi } from '@xpert-ai/plugin-sdk'
import {
  AutonomousDrawingRequestService,
  type AutonomousDrawingRequestItemDto,
  type AutonomousDrawingRequestSummary
} from './autonomous-drawing-request.service'
import type { AutonomousDrawingObservationInput } from './autonomous-drawing-material-tool-schemas'
import { DrawingCharacteristicDeliveryService } from './drawing-characteristic-delivery.service'
import { mapDrawingCropBoxToUpright } from './drawing-coordinate'
import { DrawingExtractionQueueService } from './drawing-extraction-queue.service'
import { resolveDrawingCropPlan } from './drawing-extraction-plan'
import { DrawingExtractionService } from './drawing-extraction.service'
import type { DrawingExtractionRun } from './drawing-material.entities'
import {
  analyzeDrawingAssemblyPartsLayout,
  analyzeDrawingPageOrientation,
  createDrawingOrientationContactSheet,
  createDrawingUprightArtifacts
} from './drawing-page-artifacts'
import type {
  DrawingNoObservationReason,
  DrawingNormalizedBox,
  DrawingPageCropName,
  DrawingScope
} from './drawing-material.types'
import { DrawingRegistryService } from './drawing-registry.service'

export type AutonomousDrawingRuntimeContext = DrawingScope & {
  xpertId: string
  conversationId: string
}

export type AutonomousDrawingLocation = readonly [
  page: number,
  x: number,
  y: number,
  width: number,
  height: number,
  occurrenceIndex: number
]

export type AutonomousDrawingRequestSection = 'summary' | 'items'

export const AUTONOMOUS_DRAWING_WAIT_TIMEOUT_MS = 45_000
export const AUTONOMOUS_DRAWING_WAIT_POLL_INTERVAL_MS = 2_000

type AutonomousDrawingProgressSnapshot = {
  summary: AutonomousDrawingRequestSummary
  itemDtos: AutonomousDrawingRequestItemDto[]
  runs: DrawingExtractionRun[]
  cursor: string
  stages: {
    queued: number
    classifying: number
    extracting: number
    finalizing: number
  }
}

@Injectable()
export class AutonomousDrawingMaterialService {
  constructor(
    private readonly extractionService: DrawingExtractionService,
    private readonly registryService: DrawingRegistryService,
    private readonly deliveryService: DrawingCharacteristicDeliveryService,
    private readonly extractionQueue: DrawingExtractionQueueService,
    private readonly requestService: AutonomousDrawingRequestService
  ) {}

  async submit(
    filePaths: string[],
    scope: DrawingScope,
    context: AutonomousDrawingRuntimeContext,
    workspaceFiles: WorkspaceFilesApi
  ) {
    const created = await this.requestService.createRequest(scope, {
      xpertId: context.xpertId,
      conversationId: context.conversationId,
      workspaceId: context.workspaceId,
      projectId: context.projectId,
      fileNames: filePaths.map((path) => basename(path)),
      completionMode: 'agent_poll'
    })
    const requestId = requireId(created.request.id, 'request')
    await Promise.all(created.items.map(async (item, index) => {
      const itemId = requireId(item.id, 'request item')
      const sourcePath = filePaths[index]!
      let runId: string | undefined
      try {
        const source = await workspaceFiles.readRuntimeBuffer(sourcePath)
        const fileName = source.reference.originalName || source.name || basename(sourcePath)
        const mimeType = source.mimeType || source.reference.mimeType || inferMimeType(fileName)
        const stored = await workspaceFiles.writeRuntimeBuffer({
          buffer: source.buffer,
          originalName: fileName,
          fileName,
          mimeType,
          size: source.size ?? source.buffer.length,
          folder: `files/drawing-material/${randomUUID()}`,
          metadata: { workflow: 'autonomous-drawing-material', requestId, itemId }
        })
        const started = await this.extractionService.beginExtraction({
          fileName,
          mimeType,
          size: source.size ?? source.buffer.length,
          fileRef: stored.reference,
          sha256: createHash('sha256').update(source.buffer).digest('hex')
        }, scope)
        const documentId = requireId(started.document.id, 'document')
        runId = requireId(started.run.id, 'run')
        await this.requestService.bindRun(scope, itemId, {
          documentId,
          runId,
          fileName,
          status: started.run.status === 'unsupported' ? 'unsupported' : 'queued'
        })
        if (started.run.status === 'unsupported') {
          await this.requestService.completeRun(scope, started.run)
          return
        }
        const understood = await workspaceFiles.understandFile({
          tenantId: scope.tenantId,
          userId: scope.userId,
          catalog: 'xperts',
          xpertId: context.xpertId,
          isolateByUser: false,
          filePath: stored.filePath,
          originalName: fileName,
          mimeType,
          size: stored.size ?? source.buffer.length,
          purpose: 'workspace',
          parseMode: 'deep',
          runInline: false,
          conversationId: context.conversationId,
          threadId: null,
          metadata: { workflow: 'autonomous-drawing-material', requestId, itemId, runId }
        })
        await this.extractionService.attachFileUnderstanding(documentId, scope, {
          understoodFileId: understood.id,
          fileAssetId: understood.fileAssetId
        })
        await this.extractionQueue.enqueueDispatch({
          documentId,
          runId,
          xpertId: context.xpertId,
          mode: 'autonomous_drawing_material',
          autonomousRequestId: requestId,
          autonomousRequestItemId: itemId
        }, scope)
      } catch (error) {
        const message = safeError(error)
        if (runId) {
          const run = await this.extractionService.getRunById(runId, scope)
          const failed = await this.extractionService.reportFailure(
            run.documentId,
            runId,
            scope,
            'autonomous_intake_failed',
            message
          )
          const completed = await this.requestService.completeRun(scope, failed)
          if (!completed) {
            await this.requestService.failItem(scope, itemId, {
              runId,
              errorCode: 'autonomous_intake_failed',
              errorMessage: message
            })
          }
        } else {
          await this.requestService.failItem(scope, itemId, {
            errorCode: 'autonomous_intake_failed',
            errorMessage: message
          })
        }
      }
    }))
    const progress = await this.loadRequestProgress(requestId, scope, false)
    return { ...progress.summary, cursor: progress.cursor }
  }

  async getRun(
    runId: string,
    section: 'summary' | 'characteristics' | 'issues',
    page: number,
    pageSize: number,
    scope: DrawingScope
  ) {
    let run: Awaited<ReturnType<DrawingExtractionService['getRunById']>>
    try {
      run = await this.extractionService.getRunById(runId, scope)
    } catch (error) {
      if (await this.requestService.requestExists(scope, runId)) {
        throw new Error(
          'This identifier is a requestId, not a runId. Use bom_auto_drawing_material_get_request with requestId.'
        )
      }
      throw error
    }
    const document = await this.extractionService.getDocument(run.documentId, scope)
    if (section === 'summary') {
      return {
        runId,
        status: run.status,
        fileName: document.fileName,
        materialNo: document.materialNo,
        categoryCode: run.categoryCode,
        counts: {
          observations: run.observationCount,
          characteristics: run.characteristicCount,
          issues: run.issueCount
        },
        error: run.errorCode ? { code: run.errorCode, message: run.errorMessage } : undefined,
        nextAction: runNextAction(run.status)
      }
    }
    const table = section === 'characteristics' ? 'characteristics' : 'issues'
    const result = await this.deliveryService.listTable(scope, table, { runId, page, pageSize })
    return {
      runId,
      status: run.status,
      section,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      items: result.items.map((item) => compactTableItem(section, item)).slice(0, pageSize)
    }
  }

  async getRequest(
    requestId: string,
    section: AutonomousDrawingRequestSection,
    page: number,
    pageSize: number,
    scope: DrawingScope
  ) {
    const progress = await this.loadRequestProgress(requestId, scope, true)
    const summary = progress.summary
    const base = {
      code: 'autonomous_drawing_material_request_status',
      requestId,
      cursor: progress.cursor,
      status: summary.status,
      progress: `${summary.completedCount}/${summary.totalCount}`,
      counts: {
        queued: summary.queuedCount,
        processing: summary.processingCount,
        validated: summary.validatedCount,
        needsReview: summary.needsReviewCount,
        skipped: summary.skippedCount + summary.unsupportedCount,
        failed: summary.failedCount
      },
      nextAction: requestNextAction(summary)
    }
    if (section === 'summary') return base
    const total = progress.itemDtos.length
    const start = (page - 1) * pageSize
    return {
      ...base,
      section,
      pagination: { page, pageSize, total },
      items: progress.itemDtos.slice(start, start + pageSize)
    }
  }

  async waitRequest(
    requestId: string,
    cursor: string,
    scope: DrawingScope,
    signal?: AbortSignal
  ) {
    throwIfAborted(signal)
    const startedAt = Date.now()
    let progress = await this.loadRequestProgress(requestId, scope, true)
    let result = compactWaitResult(requestId, cursor, progress)
    if (result.changed || result.terminal) return result

    while (Date.now() - startedAt < AUTONOMOUS_DRAWING_WAIT_TIMEOUT_MS) {
      const remaining = AUTONOMOUS_DRAWING_WAIT_TIMEOUT_MS - (Date.now() - startedAt)
      await waitForProgress(Math.min(AUTONOMOUS_DRAWING_WAIT_POLL_INTERVAL_MS, remaining), signal)
      throwIfAborted(signal)
      progress = await this.loadRequestProgress(requestId, scope, false)
      result = compactWaitResult(requestId, cursor, progress)
      if (result.changed || result.terminal) return result
    }

    progress = await this.loadRequestProgress(requestId, scope, true)
    return compactWaitResult(requestId, cursor, progress)
  }

  async preparePage(
    runId: string,
    page: number,
    sourcePath: string,
    scope: DrawingScope,
    workspaceFiles: WorkspaceFilesApi
  ) {
    const run = await this.extractionService.getRunById(runId, scope)
    const source = await workspaceFiles.readRuntimeBuffer(sourcePath)
    const analysis = await analyzeDrawingPageOrientation(source.buffer)
    await this.extractionService.savePageOrientation({
      documentId: run.documentId,
      runId,
      page,
      recognitionRotation: analysis.recognitionRotation,
      confidence: analysis.confidence,
      source: 'layout_heuristic',
      evidence: `Deterministic landscape-page analysis scores: ${JSON.stringify(analysis.scores)}`
    }, scope)
    const [contactSheet, artifacts] = await Promise.all([
      createDrawingOrientationContactSheet(source.buffer),
      createDrawingUprightArtifacts(source.buffer, analysis.recognitionRotation)
    ])
    const layout = await analyzeDrawingAssemblyPartsLayout(artifacts.upright)
    await this.extractionService.savePageAssemblyPartsLayout(run.documentId, runId, page, scope, layout)
    const folder = `drawing-material/${runId}/page-${String(page).padStart(4, '0')}`
    const prefix = `page-${String(page).padStart(4, '0')}`
    const [audit, upright] = await Promise.all([
      workspaceFiles.writeRuntimeBuffer({
        buffer: contactSheet,
        originalName: `${prefix}-orientation-audit.png`,
        fileName: `${prefix}-orientation-audit.png`,
        folder,
        mimeType: 'image/png',
        metadata: { runId, page, kind: 'orientation_audit' }
      }),
      workspaceFiles.writeRuntimeBuffer({
        buffer: artifacts.upright,
        originalName: `${prefix}-upright.png`,
        fileName: `${prefix}-upright.png`,
        folder,
        mimeType: 'image/png',
        metadata: { runId, page, kind: 'upright', recognitionRotation: analysis.recognitionRotation }
      })
    ])
    const crops = await Promise.all(Object.entries(artifacts.crops).map(async ([name, crop]) => {
      const fileName = `${prefix}-${name}.png`
      const saved = await workspaceFiles.writeRuntimeBuffer({
        buffer: crop.buffer,
        originalName: fileName,
        fileName,
        folder,
        mimeType: 'image/png',
        metadata: { runId, page, kind: `${name}_crop`, recognitionRotation: analysis.recognitionRotation }
      })
      return { name: name as DrawingPageCropName, path: saved.workspacePath }
    }))
    return {
      runId,
      page,
      status: 'prepared',
      rotation: analysis.recognitionRotation,
      uprightPath: upright.workspacePath,
      auditPath: audit.workspacePath,
      layout: layout.layout,
      crops
    }
  }

  async skip(runId: string, page: number, evidence: string, scope: DrawingScope) {
    const run = await this.extractionService.getRunById(runId, scope)
    const completed = await this.extractionService.skipWithoutMaterialNumber(run.documentId, runId, scope, evidence)
    await this.requestService.completeRun(scope, completed)
    return { runId, page, status: completed.status, reason: 'material_number_missing' }
  }

  async classify(
    runId: string,
    materialNo: string,
    categoryCode: string,
    evidenceText: string,
    location: AutonomousDrawingLocation,
    confidence: number,
    scope: DrawingScope
  ) {
    const run = await this.extractionService.getRunById(runId, scope)
    const [page, x, y, width, height] = location
    const result = await this.extractionService.saveClassification({
      documentId: run.documentId,
      runId,
      materialNo,
      categoryCode,
      confidence,
      evidenceText,
      page,
      box: { x, y, width, height }
    }, scope)
    const layout = result.run.pageOrientations?.[String(page)]?.assemblyPartsLayout
    const cropPlan = resolveDrawingCropPlan(result.run.categoryCode, layout)
    const targets = autonomousTargets(result.run.categoryCode, result.targets)
    if (result.run.status === 'needs_review') await this.requestService.completeRun(scope, result.run)
    return {
      runId,
      status: result.run.status,
      categoryCode: result.run.categoryCode,
      cropPlan,
      targets: targets.slice(0, 60).map((target) => ({
        code: target.code,
        label: target.label,
        required: target.required,
        valueType: target.valueType,
        componentType: target.componentType,
        unit: target.defaultUnit,
        location: target.preciseLocation,
        method: target.imageLookupMethod
      })),
      targetCount: targets.length,
      blockingIssues: result.run.status === 'needs_review' ? ['classification_ambiguous'] : []
    }
  }

  async saveObservation(
    runId: string,
    crop: DrawingPageCropName,
    input: AutonomousDrawingObservationInput,
    location: AutonomousDrawingLocation,
    scope: DrawingScope
  ) {
    const run = await this.extractionService.getRunById(runId, scope)
    if (!run.categoryCode) throw new Error('Drawing category must be classified before observations are saved.')
    const registry = await this.registryService.getTargets(scope, run.categoryCode)
    const target = autonomousTargets(run.categoryCode, registry.targets)
      .find((candidate) => candidate.code === input.attributeCode)
    if (!target) {
      throw new Error(
        `Drawing attribute '${input.attributeCode}' is not an allowed autonomous target for ${run.categoryCode}. Save only fields returned by classification and skip unregistered or excluded fields.`
      )
    }
    assertEvidenceSafeLeadWireObservation(run.categoryCode, crop, input)
    const [page, x, y, width, height, occurrenceIndex] = location
    const box = mapDrawingCropBoxToUpright({ x, y, width, height }, crop)
    const observation = await this.extractionService.upsertObservation({
      documentId: run.documentId,
      runId,
      rawAttributeName: input.attributeCode,
      attributeCode: input.attributeCode,
      rawValue: input.rawValue,
      rawUnit: input.rawUnit ?? undefined,
      evidenceText: input.evidenceText,
      page,
      box,
      region: crop.startsWith('geometry') ? 'geometry' : crop,
      method: 'vlm_transcription',
      confidence: input.confidence,
      componentPath: input.componentPath ?? undefined,
      occurrenceIndex,
      polarity: 'positive'
    }, scope)
    const previousCount = run.cropInspections?.[crop]?.observationCount ?? 0
    await this.extractionService.recordCropInspection(run.documentId, runId, scope, {
      crop,
      outcome: 'observations_saved',
      observationCount: previousCount + 1
    })
    return {
      runId,
      status: 'extracting',
      crop,
      attributeCode: observation.attributeCode,
      mappingStatus: observation.mappingStatus,
      savedCount: previousCount + 1
    }
  }

  async recordEmptyCrop(
    runId: string,
    crop: DrawingPageCropName,
    reason: DrawingNoObservationReason,
    scope: DrawingScope
  ) {
    const run = await this.extractionService.getRunById(runId, scope)
    const existing = run.cropInspections?.[crop]
    if (existing?.outcome === 'observations_saved' && existing.observationCount > 0) {
      return {
        runId,
        status: 'extracting',
        crop,
        outcome: 'observations_saved',
        savedCount: existing.observationCount,
        emptyInspectionIgnored: true
      }
    }
    await this.extractionService.recordCropInspection(run.documentId, runId, scope, {
      crop,
      outcome: 'no_clear_observations',
      observationCount: 0,
      noObservationReason: reason
    })
    return { runId, status: 'extracting', crop, outcome: 'no_clear_observations' }
  }

  async finalize(runId: string, scope: DrawingScope) {
    const run = await this.extractionService.getRunById(runId, scope)
    const page = firstPreparedPage(run)
    const layout = page ? run.pageOrientations?.[String(page)]?.assemblyPartsLayout : undefined
    const requiredCrops = resolveDrawingCropPlan(run.categoryCode, layout)
    const missingCrops = requiredCrops.filter((crop) => !run.cropInspections?.[crop])
    if (missingCrops.length) {
      throw new Error(JSON.stringify({
        code: 'autonomous_drawing_crops_incomplete',
        message: 'Inspect every planned crop before finalization.',
        missingCrops
      }))
    }
    const result = await this.extractionService.finalize(run.documentId, runId, scope)
    await this.requestService.completeRun(scope, result.run)
    return {
      runId,
      status: result.run.status,
      categoryCode: result.run.categoryCode,
      characteristicCount: result.characteristicCount,
      issueCount: result.issueCount,
      blockingIssues: result.run.status === 'needs_review' ? ['human_review_required'] : []
    }
  }

  async reportFailure(runId: string, errorCode: string, errorMessage: string, scope: DrawingScope) {
    const run = await this.extractionService.getRunById(runId, scope)
    const failed = await this.extractionService.reportFailure(
      run.documentId,
      runId,
      scope,
      errorCode,
      errorMessage
    )
    await this.requestService.completeRun(scope, failed)
    return { runId, status: failed.status, errorCode: failed.errorCode }
  }

  async listClassificationTargets(scope: DrawingScope) {
    return (await this.registryService.listActiveCategories(scope)).map((target) => ({
      categoryCode: target.code,
      name: target.name,
      hints: target.classificationHints.slice(0, 3)
    }))
  }

  private async loadRequestProgress(
    requestId: string,
    scope: DrawingScope,
    reconcileQueue: boolean
  ): Promise<AutonomousDrawingProgressSnapshot> {
    let requestItems = await this.requestService.getRequestItems(scope, requestId)
    if (reconcileQueue) {
      const reconciliation = await this.extractionQueue.reconcileRuns(
        requestItems.items.flatMap((item) => item.runId ? [item.runId] : []),
        scope
      )
      if (reconciliation.changedCount) {
        requestItems = await this.requestService.getRequestItems(scope, requestId)
      }
    }
    const runIds = requestItems.items.flatMap((item) => item.runId ? [item.runId] : [])
    const runs = await this.extractionService.listRunsByIds(runIds, scope)
    const stages = summarizeStages(requestItems.itemDtos, runs)
    return {
      summary: requestItems.summary,
      itemDtos: requestItems.itemDtos,
      runs,
      stages,
      cursor: createProgressCursor(requestItems.summary, requestItems.itemDtos, runs)
    }
  }
}

function autonomousTargets<T extends { code: string }>(categoryCode: string | undefined | null, targets: T[]): T[] {
  if (categoryCode !== 'lead_wire_assembly') return targets
  // The current general-purpose VLM is reliable on title fields, the wire row,
  // wiring table and large requirement/dimension callouts, but not on the dense
  // multi-row component table. Keep autonomous output evidence-safe until a
  // structured table/OCR verifier can bind every Description/QTY/Material/Remark
  // cell. Optional component fields remain available for human entry/review.
  const safeLeadWireCodes = new Set([
    'material_no',
    'material_name',
    'material_description',
    'drawing_revision',
    'wire.specification',
    'wiring_sequence',
    'rohs_compliant',
    'tolerance_standard',
    'wire.total_length'
  ])
  return targets.filter((target) => safeLeadWireCodes.has(target.code))
}

function assertEvidenceSafeLeadWireObservation(
  categoryCode: string | undefined | null,
  crop: DrawingPageCropName,
  input: AutonomousDrawingObservationInput
): void {
  if (categoryCode !== 'lead_wire_assembly') return

  const rootOnlyCodes = new Set([
    'material_no',
    'material_name',
    'material_description',
    'drawing_revision',
    'wiring_sequence',
    'rohs_compliant',
    'tolerance_standard',
    'wire.total_length'
  ])
  if (rootOnlyCodes.has(input.attributeCode) && input.componentPath) {
    throw new Error(
      `Drawing attribute '${input.attributeCode}' is a root-only autonomous lead-wire target; componentPath must be null.`
    )
  }

  const expectedCrop = input.attributeCode === 'wire.specification'
    ? 'lead_parts_rows_1_3'
    : input.attributeCode === 'wiring_sequence'
      ? 'lead_wiring'
      : input.attributeCode === 'rohs_compliant' || input.attributeCode === 'tolerance_standard'
        ? 'requirements'
        : input.attributeCode === 'wire.total_length'
          ? 'geometry'
          : 'title'
  if (crop !== expectedCrop) {
    throw new Error(
      `Drawing attribute '${input.attributeCode}' must be read from crop '${expectedCrop}', not '${crop}'.`
    )
  }

  if (input.attributeCode === 'wire.specification') {
    if (input.componentPath !== 'segment[1]') {
      throw new Error('Lead-wire wire.specification must bind only to the printed No.1 wire row as segment[1].')
    }
    if (!/\bUL\s*\d{3,5}\s+AWG\s*\d{1,3}\b/i.test(input.rawValue)) {
      throw new Error(
        `Lead-wire wire.specification must contain a printed UL wire style and AWG size; rejected '${input.rawValue}'.`
      )
    }
  }
  if (input.attributeCode === 'rohs_compliant' && !/rohs/i.test(input.rawValue)) {
    throw new Error(`Lead-wire rohs_compliant must contain printed RoHS evidence; rejected '${input.rawValue}'.`)
  }
  if (input.attributeCode === 'tolerance_standard' && !/(?:GB|ISO)\s*(?:\/\s*)?T?/i.test(input.rawValue)) {
    throw new Error(
      `Lead-wire tolerance_standard must contain a printed GB or ISO standard number; rejected '${input.rawValue}'.`
    )
  }
  if (
    input.attributeCode === 'wire.total_length'
    && !/(?:总长|总长度|全长|整体长度|不带插件长度|overall\s+length|total\s+length)/i.test(input.evidenceText)
  ) {
    throw new Error(
      `Lead-wire wire.total_length evidence must explicitly identify an overall or total length; rejected '${input.rawValue}'.`
    )
  }
}

function compactWaitResult(
  requestId: string,
  previousCursor: string,
  progress: AutonomousDrawingProgressSnapshot
) {
  const terminal = progress.summary.status === 'completed'
    || progress.summary.completedCount >= progress.summary.totalCount
  const changed = progress.cursor !== previousCursor
  const attention = [
    ...progress.summary.reviewItems.map((item) => ({
      fileName: item.fileName,
      status: 'needs_review' as const,
      summary: item.summary.slice(0, 300)
    })),
    ...progress.summary.failedFiles.map((item) => ({
      fileName: item.fileName,
      status: 'failed' as const,
      summary: (item.errorMessage ?? item.errorCode ?? '处理失败').slice(0, 300)
    }))
  ].slice(0, 5)
  return {
    code: terminal
      ? 'drawing_request_terminal'
      : changed
        ? 'drawing_request_changed'
        : 'drawing_request_wait_timeout',
    requestId,
    cursor: progress.cursor,
    changed,
    terminal,
    progress: `${progress.summary.completedCount}/${progress.summary.totalCount}`,
    stages: progress.stages,
    results: {
      validated: progress.summary.validatedCount,
      needsReview: progress.summary.needsReviewCount,
      skipped: progress.summary.skippedCount + progress.summary.unsupportedCount,
      failed: progress.summary.failedCount
    },
    ...(terminal ? {
      totals: {
        characteristics: progress.summary.characteristicCount,
        issues: progress.summary.issueCount
      },
      attention
    } : {}),
    nextAction: terminal ? 'reply_summary' : 'wait_again'
  }
}

function createProgressCursor(
  summary: AutonomousDrawingRequestSummary,
  items: AutonomousDrawingRequestItemDto[],
  runs: DrawingExtractionRun[]
) {
  const runStates = runs
    .map((run) => [
      run.id ?? '',
      run.status,
      run.observationCount ?? 0,
      run.characteristicCount ?? 0,
      run.issueCount ?? 0,
      run.errorCode ?? ''
    ])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])))
  const itemStates = items.map((item) => [
    item.ordinal,
    item.status,
    item.runId ?? '',
    item.characteristicCount,
    item.issueCount,
    item.errorCode ?? ''
  ])
  return createHash('sha256').update(JSON.stringify({
    request: [summary.status, summary.totalCount, summary.completedCount],
    items: itemStates,
    runs: runStates
  })).digest('hex').slice(0, 24)
}

function summarizeStages(
  items: AutonomousDrawingRequestItemDto[],
  runs: DrawingExtractionRun[]
): AutonomousDrawingProgressSnapshot['stages'] {
  const stages = { queued: 0, classifying: 0, extracting: 0, finalizing: 0 }
  const runsById = new Map(runs.flatMap((run) => run.id ? [[run.id, run] as const] : []))
  for (const item of items) {
    if (isTerminalItemStatus(item.status)) continue
    const runStatus = item.runId ? runsById.get(item.runId)?.status : undefined
    if (runStatus === 'uploaded' || runStatus === 'queued') stages.queued += 1
    else if (runStatus === 'extracting') stages.extracting += 1
    else if (runStatus === 'finalizing') stages.finalizing += 1
    else if (runStatus === 'classifying' || item.status === 'processing') stages.classifying += 1
    else stages.queued += 1
  }
  return stages
}

function isTerminalItemStatus(status: AutonomousDrawingRequestItemDto['status']) {
  return ['validated', 'needs_review', 'skipped', 'unsupported', 'failed'].includes(status)
}

function throwIfAborted(signal?: AbortSignal) {
  if (!signal?.aborted) return
  const error = new Error('Autonomous drawing request wait was cancelled')
  error.name = 'AbortError'
  throw error
}

function waitForProgress(milliseconds: number, signal?: AbortSignal) {
  throwIfAborted(signal)
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      const error = new Error('Autonomous drawing request wait was cancelled')
      error.name = 'AbortError'
      reject(error)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, milliseconds)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function firstPreparedPage(run: Awaited<ReturnType<DrawingExtractionService['getRunById']>>) {
  return Object.values(run.pageOrientations ?? {})
    .map((orientation) => orientation.page)
    .sort((left, right) => left - right)[0]
}

function compactTableItem(section: 'characteristics' | 'issues', item: object) {
  const row = item as Record<string, unknown>
  return section === 'characteristics'
    ? {
        attributeCode: row['attributeCode'],
        componentPath: row['componentPath'],
        value: row['displayValue'],
        unit: row['unit'],
        status: row['status'],
        confidence: row['confidence']
      }
    : {
        type: row['type'],
        severity: row['severity'],
        status: row['status'],
        message: row['message'],
        attributeCode: row['attributeCode']
      }
}

function inferMimeType(fileName: string) {
  const normalized = fileName.toLowerCase()
  if (normalized.endsWith('.pdf')) return 'application/pdf'
  if (normalized.endsWith('.png')) return 'image/png'
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg'
  if (normalized.endsWith('.webp')) return 'image/webp'
  if (normalized.endsWith('.tif') || normalized.endsWith('.tiff')) return 'image/tiff'
  if (normalized.endsWith('.dxf')) return 'application/dxf'
  if (normalized.endsWith('.dwg')) return 'application/acad'
  return 'application/octet-stream'
}

function runNextAction(status: Awaited<ReturnType<DrawingExtractionService['getRunById']>>['status']) {
  if (status === 'validated') return 'complete'
  if (status === 'needs_review') return 'review_in_drawing_material_workbench'
  if (status === 'skipped' || status === 'unsupported' || status === 'failed') return 'closed'
  if (status === 'extracting' || status === 'finalizing') return 'continue_planned_extraction'
  return 'wait_for_background_task'
}

function requestNextAction(summary: Awaited<ReturnType<AutonomousDrawingRequestService['getRequestSummary']>>) {
  if (summary.status !== 'completed') return 'wait_for_automatic_completion'
  if (summary.needsReviewCount) return 'review_in_drawing_material_workbench'
  if (summary.failedCount) return 'retry_failed_drawings'
  return 'complete'
}

function safeError(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function requireId(value: string | undefined, label: string) {
  if (!value) throw new Error(`${label} id is missing`)
  return value
}
