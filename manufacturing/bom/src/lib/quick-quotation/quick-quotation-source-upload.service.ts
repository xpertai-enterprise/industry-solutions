import { createHash, randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type {
  WorkspaceFilesApi,
  WorkspacePortableFileReference
} from '@xpert-ai/plugin-sdk'
import { DrawingExtractionService } from '../drawing-material/drawing-extraction.service'
import { DrawingExtractionQueueService } from '../drawing-material/drawing-extraction-queue.service'
import { DrawingRegistryService } from '../drawing-material/drawing-registry.service'
import type { DrawingScope } from '../drawing-material/drawing-material.types'
import {
  QuickQuotationSourceIntakeService,
  type QuickQuotationSourceIntakeResult
} from './quick-quotation-source-intake.service'
import { QuickQuotationSourceExtractionQueueService } from './quick-quotation-source-extraction-queue.service'
import { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import type {
  QuickQuotationScope,
  QuickQuotationSourceDocumentType
} from './quick-quotation.types'

export interface QuickQuotationSourceUploadContext extends QuickQuotationScope {
  workspaceId?: string
  xpertId: string
  conversationId?: string
}

export interface QuickQuotationSourceUploadFile {
  buffer: Buffer
  originalname?: string
  mimetype?: string
  size?: number
}

export interface QuickQuotationSourceUploadResult extends QuickQuotationSourceIntakeResult {
  drawingDocumentId?: string
  drawingRunId?: string
  queueJobId?: string
}

@Injectable()
export class QuickQuotationSourceUploadService {
  constructor(
    private readonly intakeService: QuickQuotationSourceIntakeService,
    private readonly sourceExtractionQueue: QuickQuotationSourceExtractionQueueService,
    private readonly sourceMaterialBridge: QuickQuotationSourceMaterialBridgeService,
    private readonly drawingExtractionService: DrawingExtractionService,
    private readonly drawingExtractionQueue: DrawingExtractionQueueService,
    private readonly drawingRegistryService: DrawingRegistryService
  ) {}

  async upload(
    workspaceFiles: WorkspaceFilesApi,
    context: QuickQuotationSourceUploadContext,
    projectId: string,
    type: QuickQuotationSourceDocumentType,
    file: QuickQuotationSourceUploadFile
  ): Promise<QuickQuotationSourceUploadResult> {
    return this.uploadWithMode(workspaceFiles, context, projectId, type, file, 'legacy')
  }

  async uploadAutonomous(
    workspaceFiles: WorkspaceFilesApi,
    context: QuickQuotationSourceUploadContext,
    projectId: string,
    type: QuickQuotationSourceDocumentType,
    file: QuickQuotationSourceUploadFile
  ): Promise<QuickQuotationSourceUploadResult> {
    return this.uploadWithMode(workspaceFiles, context, projectId, type, file, 'autonomous')
  }

  private async uploadWithMode(
    workspaceFiles: WorkspaceFilesApi,
    context: QuickQuotationSourceUploadContext,
    projectId: string,
    type: QuickQuotationSourceDocumentType,
    file: QuickQuotationSourceUploadFile,
    mode: 'legacy' | 'autonomous'
  ): Promise<QuickQuotationSourceUploadResult> {
    const fileName = file.originalname?.trim() || defaultSourceName(type)
    const mimeType = file.mimetype?.trim() || inferMimeType(fileName)
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.xpertId,
      isolateByUser: false,
      buffer: file.buffer,
      originalName: fileName,
      mimeType,
      size: file.size ?? file.buffer.length,
      folder: `files/quick-quotation/${randomUUID()}`
    })
    const fileRef: WorkspacePortableFileReference = {
      source: 'platform.workspace.files',
      filePath: uploaded.filePath,
      workspacePath: uploaded.workspacePath,
      catalog: 'xperts',
      xpertId: context.xpertId,
      tenantId: context.tenantId,
      userId: context.userId,
      isolateByUser: false,
      originalName: fileName,
      name: uploaded.name,
      mimeType: uploaded.mimeType ?? mimeType,
      size: uploaded.size ?? file.buffer.length
    }
    let understood: { id: string; fileAssetId: string; summary?: string; status: string; parseStatus: string } | undefined
    let understandingWarning: string | undefined
    if (type !== 'excel') {
      try {
        const result = await workspaceFiles.understandFile({
          tenantId: context.tenantId,
          userId: context.userId,
          catalog: 'xperts',
          xpertId: context.xpertId,
          isolateByUser: false,
          filePath: uploaded.filePath,
          originalName: fileName,
          mimeType,
          size: uploaded.size ?? file.buffer.length,
          purpose: 'workspace',
          parseMode: 'deep',
          runInline: type !== 'drawing',
          conversationId: null,
          threadId: null,
          metadata: {
            workflow: 'quick-quotation-feature-extraction',
            projectId,
            sourceDocumentType: type
          }
        })
        understood = {
          id: result.id,
          fileAssetId: result.fileAssetId,
          summary: result.summary,
          status: result.status,
          parseStatus: result.parseStatus
        }
      } catch (error) {
        understandingWarning = error instanceof Error
          ? `File understanding is pending: ${error.message}`
          : 'File understanding is pending.'
      }
    }

    if (type !== 'drawing') {
      const extractionExecutionId = type === 'image' && understood ? randomUUID() : undefined
      const imageDrawing = type === 'image'
        ? await this.sourceMaterialBridge.beginImageDocument(context, {
            name: fileName,
            mimeType,
            size: file.size ?? file.buffer.length,
            file: fileRef,
            sha256: createHash('sha256').update(file.buffer).digest('hex'),
            understoodFileId: understood?.id,
            fileAssetId: understood?.fileAssetId
          })
        : undefined
      const result = await this.intakeService.registerSource(context, projectId, {
        type,
        name: fileName,
        mimeType,
        file: fileRef,
        buffer: file.buffer,
        understoodFileId: understood?.id,
        fileAssetId: understood?.fileAssetId,
        drawingDocumentId: imageDrawing?.document.id,
        drawingReady: false,
        extractionExecutionId,
        // Image understanding currently returns file metadata, not OCR/VLM
        // business attributes. Keep the source processing and dispatch the
        // dedicated evidence-backed extraction task below.
        extractedText: type === 'image' ? undefined : understood?.summary
      })
      let queueJobId: string | undefined
      let extractionWarning: string | undefined
      let source = result.source
      if (type === 'image') {
        if (!understood) {
          extractionWarning = 'Image understanding is unavailable; visual FeatureBinding extraction was not queued.'
          source = await this.reportExtractionFailure(
            mode,
            context,
            result.source.id,
            'image_understanding_unavailable',
            extractionWarning
          )
          await this.sourceMaterialBridge.reportMaterialFailure(
            context,
            result.source.id,
            'image_understanding_unavailable',
            extractionWarning
          )
        } else {
          try {
            const queued = await this.sourceExtractionQueue.enqueueDispatch({
              sourceId: result.source.id,
              xpertId: context.xpertId,
              executionId: extractionExecutionId,
              ...(mode === 'autonomous' ? {
                conversationId: context.conversationId,
                workflow: 'autonomous_quick_quotation' as const,
                projectId
              } : {})
            }, context)
            queueJobId = queued.queueJobId
          } catch (error) {
            extractionWarning = error instanceof Error
              ? `Image extraction was not queued: ${error.message}`
              : 'Image extraction was not queued.'
            source = await this.reportExtractionFailure(
              mode,
              context,
              result.source.id,
              'image_extraction_not_queued',
              extractionWarning,
              extractionExecutionId
            )
            await this.sourceMaterialBridge.reportMaterialFailure(
              context,
              result.source.id,
              'image_extraction_not_queued',
              extractionWarning
            )
          }
        }
      } else if (mode === 'autonomous' && source.status === 'processing') {
        extractionWarning = understandingWarning
          ? 'Document understanding failed, so no evidence-backed attributes can be extracted.'
          : 'Document understanding completed without extractable structured content.'
        source = await this.reportExtractionFailure(
          mode,
          context,
          result.source.id,
          'document_understanding_unavailable',
          extractionWarning
        )
      }
      return {
        ...result,
        source,
        drawingDocumentId: imageDrawing?.document.id,
        drawingRunId: imageDrawing?.run.id,
        queueJobId,
        warnings: [
          ...result.warnings,
          ...(understandingWarning ? [understandingWarning] : []),
          ...(extractionWarning ? [extractionWarning] : []),
          ...(!understandingWarning && understood && !understood.summary?.trim()
            && (mode === 'autonomous' ? type === 'image' : type !== 'excel')
            ? [`File understanding ${understood.parseStatus || understood.status} without an extractable summary; ${mode === 'autonomous' ? 'managed visual extraction remains pending' : 'the source remains pending'}.`]
            : [])
        ]
      }
    }

    const drawingScope: DrawingScope = {
      tenantId: context.tenantId,
      organizationId: context.organizationId,
      userId: context.userId,
      workspaceId: context.workspaceId,
      xpertId: context.xpertId
    }
    const started = await this.drawingExtractionService.beginExtraction({
      fileName,
      mimeType,
      size: file.size ?? file.buffer.length,
      fileRef,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
      understoodFileId: understood?.id,
      fileAssetId: understood?.fileAssetId
    }, drawingScope)
    if (!started.document.id || !started.run.id) throw new Error('Drawing extraction did not return document and run ids')
    let queueJobId: string | undefined
    if (
      mode === 'legacy'
      && started.document.format === 'pdf'
      && understood
      && this.drawingRegistryService.getConfig(drawingScope).autoDispatch
    ) {
      const queued = await this.drawingExtractionQueue.enqueueDispatch({
        documentId: started.document.id,
        runId: started.run.id,
        xpertId: context.xpertId
      }, drawingScope)
      queueJobId = queued.queueJobId
    }
    const result = await this.intakeService.registerSource(context, projectId, {
      type,
      name: fileName,
      mimeType,
      file: fileRef,
      drawingDocumentId: started.document.id,
      drawingReady: false,
      understoodFileId: understood?.id,
      fileAssetId: understood?.fileAssetId
    })
    let source = result.source
    let extractionWarning: string | undefined
    if (mode === 'autonomous') {
      if (started.document.format !== 'pdf') {
        extractionWarning = `Drawing format ${started.document.format} is not supported by the managed PDF extraction workflow.`
        source = await this.reportExtractionFailure(
          mode,
          context,
          result.source.id,
          'drawing_format_unsupported',
          extractionWarning
        )
      } else if (!understood) {
        extractionWarning = 'Drawing understanding is unavailable, so the managed extraction task has no portable assistant attachment.'
        source = await this.reportExtractionFailure(
          mode,
          context,
          result.source.id,
          'drawing_understanding_unavailable',
          extractionWarning
        )
      } else {
        try {
          const queued = await this.drawingExtractionQueue.enqueueDispatch({
            documentId: started.document.id,
            runId: started.run.id,
            xpertId: context.xpertId,
            conversationId: context.conversationId,
            autonomousQuickQuotationProjectId: projectId
          }, drawingScope)
          queueJobId = queued.queueJobId
        } catch (error) {
          extractionWarning = error instanceof Error
            ? `Drawing extraction was not queued: ${error.message}`
            : 'Drawing extraction was not queued.'
          source = await this.reportExtractionFailure(
            mode,
            context,
            result.source.id,
            'drawing_extraction_not_queued',
            extractionWarning
          )
        }
      }
    }
    return {
      ...result,
      source,
      drawingDocumentId: started.document.id,
      drawingRunId: started.run.id,
      queueJobId,
      warnings: [
        ...result.warnings,
        ...(understandingWarning ? [understandingWarning] : []),
        ...(extractionWarning ? [extractionWarning] : [])
      ]
    }
  }

  private reportExtractionFailure(
    mode: 'legacy' | 'autonomous',
    context: QuickQuotationSourceUploadContext,
    sourceId: string,
    errorCode: string,
    errorMessage: string,
    executionId?: string
  ) {
    const args: Parameters<QuickQuotationSourceIntakeService['reportSourceExtractionFailure']> = [
      context,
      sourceId,
      errorCode,
      errorMessage
    ]
    if (executionId !== undefined) args.push(executionId)
    return mode === 'autonomous'
      ? this.intakeService.reportAutonomousSourceExtractionFailure(...args)
      : this.intakeService.reportSourceExtractionFailure(...args)
  }
}

function defaultSourceName(type: QuickQuotationSourceDocumentType): string {
  if (type === 'drawing') return 'drawing.pdf'
  if (type === 'image') return 'source-image.png'
  if (type === 'excel') return 'configuration.xlsx'
  if (type === 'technical_agreement') return 'technical-agreement.pdf'
  return 'source-document.bin'
}

function inferMimeType(fileName: string): string {
  const extension = fileName.split('.').pop()?.toLocaleLowerCase()
  if (extension === 'pdf') return 'application/pdf'
  if (extension === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  if (extension === 'xls') return 'application/vnd.ms-excel'
  if (extension === 'csv') return 'text/csv'
  if (extension === 'txt' || extension === 'md') return 'text/plain'
  if (extension === 'png') return 'image/png'
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg'
  if (extension === 'webp') return 'image/webp'
  if (extension === 'dxf') return 'application/dxf'
  if (extension === 'dwg') return 'application/acad'
  return 'application/octet-stream'
}
