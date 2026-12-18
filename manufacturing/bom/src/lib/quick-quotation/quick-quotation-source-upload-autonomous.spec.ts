import type { WorkspaceFilesApi } from '@xpert-ai/plugin-sdk'
import type { DrawingExtractionService } from '../drawing-material/drawing-extraction.service'
import type { DrawingExtractionQueueService } from '../drawing-material/drawing-extraction-queue.service'
import type { DrawingRegistryService } from '../drawing-material/drawing-registry.service'
import type { QuickQuotationSourceIntakeService } from './quick-quotation-source-intake.service'
import type { QuickQuotationSourceExtractionQueueService } from './quick-quotation-source-extraction-queue.service'
import type { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import { QuickQuotationSourceUploadService } from './quick-quotation-source-upload.service'

describe('QuickQuotationSourceUploadService autonomous policy', () => {
  it('runs binary document understanding inline and forwards the summary to generic FeatureBinding intake', async () => {
    const registerSource = jest.fn().mockResolvedValue({
      source: { id: 'source-1', type: 'technical_agreement', name: 'agreement.pdf', status: 'ready' },
      importedFacts: [{ id: 'fact-1', key: 'arbitrary_feature' }],
      warnings: []
    })
    const workspaceFiles = {
      uploadBuffer: jest.fn().mockResolvedValue({
        filePath: 'files/agreement.pdf', workspacePath: '/workspace/files/agreement.pdf',
        name: 'agreement.pdf', mimeType: 'application/pdf', size: 12, catalog: 'xperts'
      }),
      understandFile: jest.fn().mockResolvedValue({
        id: 'understood-1', fileId: 'file-1', fileAssetId: 'asset-1',
        filePath: 'files/agreement.pdf', workspacePath: '/workspace/files/agreement.pdf',
        name: 'agreement.pdf', mimeType: 'application/pdf', size: 12, catalog: 'xperts',
        status: 'ready', parseStatus: 'completed', summary: 'arbitrary_feature: custom-value'
      })
    } as unknown as WorkspaceFilesApi
    const service = new QuickQuotationSourceUploadService(
      { registerSource } as unknown as QuickQuotationSourceIntakeService,
      {} as QuickQuotationSourceExtractionQueueService,
      {} as QuickQuotationSourceMaterialBridgeService,
      {} as DrawingExtractionService,
      {} as DrawingExtractionQueueService,
      {} as DrawingRegistryService
    )

    await service.uploadAutonomous(
      workspaceFiles,
      {
        tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'xpert-1',
        conversationId: 'conversation-1'
      },
      'project-1',
      'technical_agreement',
      { buffer: Buffer.from('binary input'), originalname: 'agreement.pdf', mimetype: 'application/pdf' }
    )

    expect(workspaceFiles.understandFile).toHaveBeenCalledWith(expect.objectContaining({
      runInline: true,
      parseMode: 'deep',
      metadata: expect.objectContaining({ workflow: 'quick-quotation-feature-extraction', projectId: 'project-1' })
    }))
    expect(registerSource).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'project-1',
      expect.objectContaining({
        extractedText: 'arbitrary_feature: custom-value',
        understoodFileId: 'understood-1',
        fileAssetId: 'asset-1'
      })
    )
  })

  it('marks a binary document failed instead of leaving an unmonitored processing source', async () => {
    const registerSource = jest.fn().mockResolvedValue({
      source: { id: 'source-1', type: 'technical_agreement', name: 'agreement.pdf', status: 'processing' },
      importedFacts: [],
      warnings: ['Binary document upload completed; structured attribute extraction remains pending.']
    })
    const reportAutonomousSourceExtractionFailure = jest.fn().mockResolvedValue({
      id: 'source-1', type: 'technical_agreement', name: 'agreement.pdf', status: 'failed',
      errorCode: 'document_understanding_unavailable'
    })
    const workspaceFiles = {
      uploadBuffer: jest.fn().mockResolvedValue({
        filePath: 'files/agreement.pdf', workspacePath: '/workspace/files/agreement.pdf',
        name: 'agreement.pdf', mimeType: 'application/pdf', size: 12, catalog: 'xperts'
      }),
      understandFile: jest.fn().mockRejectedValue(new Error('parser unavailable'))
    } as unknown as WorkspaceFilesApi
    const service = new QuickQuotationSourceUploadService(
      { registerSource, reportAutonomousSourceExtractionFailure } as unknown as QuickQuotationSourceIntakeService,
      {} as QuickQuotationSourceExtractionQueueService,
      {} as QuickQuotationSourceMaterialBridgeService,
      {} as DrawingExtractionService,
      {} as DrawingExtractionQueueService,
      {} as DrawingRegistryService
    )

    const result = await service.uploadAutonomous(
      workspaceFiles,
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'xpert-1' },
      'project-1',
      'technical_agreement',
      { buffer: Buffer.from('binary input'), originalname: 'agreement.pdf', mimetype: 'application/pdf' }
    )

    expect(reportAutonomousSourceExtractionFailure).toHaveBeenCalledWith(
      expect.anything(),
      'source-1',
      'document_understanding_unavailable',
      expect.stringContaining('no evidence-backed attributes')
    )
    expect(result.source.status).toBe('failed')
  })

  it('keeps image sources processing and dispatches VLM extraction instead of parsing the metadata summary', async () => {
    const registerSource = jest.fn().mockResolvedValue({
      source: { id: '4bc05b94-fc67-487c-bac8-e169892198fe', type: 'image', name: 'case.jpg', status: 'processing' },
      importedFacts: [],
      warnings: []
    })
    const enqueueDispatch = jest.fn().mockResolvedValue({ queueJobId: 'image-job-1' })
    const beginImageDocument = jest.fn().mockResolvedValue({
      document: { id: 'drawing-document-1' },
      run: { id: 'drawing-run-1' }
    })
    const workspaceFiles = {
      uploadBuffer: jest.fn().mockResolvedValue({
        filePath: 'files/case.jpg', workspacePath: '/workspace/files/case.jpg',
        name: 'case.jpg', mimeType: 'image/jpeg', size: 12, catalog: 'xperts'
      }),
      understandFile: jest.fn().mockResolvedValue({
        id: 'understood-image-1', fileAssetId: 'asset-image-1',
        status: 'partial', parseStatus: 'completed', summary: 'Image case.jpg 1180x272 jpeg'
      })
    } as unknown as WorkspaceFilesApi
    const service = new QuickQuotationSourceUploadService(
      { registerSource } as unknown as QuickQuotationSourceIntakeService,
      { enqueueDispatch } as unknown as QuickQuotationSourceExtractionQueueService,
      { beginImageDocument, reportMaterialFailure: jest.fn(async () => undefined) } as unknown as QuickQuotationSourceMaterialBridgeService,
      {} as DrawingExtractionService,
      {} as DrawingExtractionQueueService,
      {} as DrawingRegistryService
    )

    const result = await service.uploadAutonomous(
      workspaceFiles,
      {
        tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'xpert-1',
        conversationId: 'conversation-1'
      },
      'project-1',
      'image',
      { buffer: Buffer.from('binary image'), originalname: 'case.jpg', mimetype: 'image/jpeg' }
    )

    expect(registerSource).toHaveBeenCalledWith(
      expect.anything(),
      'project-1',
      expect.objectContaining({
        extractedText: undefined,
        understoodFileId: 'understood-image-1',
        drawingDocumentId: 'drawing-document-1',
        extractionExecutionId: expect.any(String)
      })
    )
    expect(enqueueDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceId: '4bc05b94-fc67-487c-bac8-e169892198fe',
        xpertId: 'xpert-1',
        executionId: expect.any(String),
        conversationId: 'conversation-1',
        workflow: 'autonomous_quick_quotation',
        projectId: 'project-1'
      }),
      expect.objectContaining({ organizationId: 'org-1' })
    )
    expect(registerSource.mock.calls[0][2].extractionExecutionId)
      .toBe(enqueueDispatch.mock.calls[0][0].executionId)
    expect(result.queueJobId).toBe('image-job-1')
  })

  it('keeps PDF drawings in the originating conversation and schedules a quotation continuation', async () => {
    const registerSource = jest.fn().mockResolvedValue({
      source: { id: 'source-drawing-1', type: 'drawing', name: 'motor.pdf', status: 'processing' },
      importedFacts: [],
      warnings: []
    })
    const beginExtraction = jest.fn().mockResolvedValue({
      document: { id: 'drawing-document-1', format: 'pdf' },
      run: { id: 'drawing-run-1' }
    })
    const enqueueDispatch = jest.fn().mockResolvedValue({ queueJobId: 'drawing-job-1' })
    const workspaceFiles = {
      uploadBuffer: jest.fn().mockResolvedValue({
        filePath: 'files/motor.pdf', workspacePath: '/workspace/files/motor.pdf',
        name: 'motor.pdf', mimeType: 'application/pdf', size: 20, catalog: 'xperts'
      }),
      understandFile: jest.fn().mockResolvedValue({
        id: 'understood-drawing-1', fileAssetId: 'asset-drawing-1',
        status: 'processing', parseStatus: 'processing'
      })
    } as unknown as WorkspaceFilesApi
    const service = new QuickQuotationSourceUploadService(
      { registerSource } as unknown as QuickQuotationSourceIntakeService,
      {} as QuickQuotationSourceExtractionQueueService,
      {} as QuickQuotationSourceMaterialBridgeService,
      { beginExtraction } as unknown as DrawingExtractionService,
      { enqueueDispatch } as unknown as DrawingExtractionQueueService,
      {} as DrawingRegistryService
    )

    const result = await service.uploadAutonomous(
      workspaceFiles,
      {
        tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', workspaceId: 'workspace-1',
        xpertId: 'xpert-1', conversationId: 'conversation-1'
      },
      'project-1',
      'drawing',
      { buffer: Buffer.from('pdf drawing content'), originalname: 'motor.pdf', mimetype: 'application/pdf' }
    )

    expect(workspaceFiles.understandFile).toHaveBeenCalledWith(expect.objectContaining({ runInline: false }))
    expect(enqueueDispatch).toHaveBeenCalledWith(
      {
        documentId: 'drawing-document-1',
        runId: 'drawing-run-1',
        xpertId: 'xpert-1',
        conversationId: 'conversation-1',
        autonomousQuickQuotationProjectId: 'project-1'
      },
      expect.objectContaining({ xpertId: 'xpert-1', workspaceId: 'workspace-1' })
    )
    expect(registerSource).toHaveBeenCalledWith(
      expect.anything(),
      'project-1',
      expect.objectContaining({
        type: 'drawing',
        drawingDocumentId: 'drawing-document-1',
        drawingReady: false
      })
    )
    expect(result.queueJobId).toBe('drawing-job-1')
  })

  it('marks an image source failed when workspace understanding cannot create an assistant attachment', async () => {
    const registerSource = jest.fn().mockResolvedValue({
      source: { id: '4bc05b94-fc67-487c-bac8-e169892198fe', type: 'image', name: 'case.jpg', status: 'processing' },
      importedFacts: [],
      warnings: []
    })
    const reportAutonomousSourceExtractionFailure = jest.fn().mockResolvedValue({
      id: '4bc05b94-fc67-487c-bac8-e169892198fe',
      status: 'failed'
    })
    const workspaceFiles = {
      uploadBuffer: jest.fn().mockResolvedValue({
        filePath: 'files/case.jpg', workspacePath: '/workspace/files/case.jpg',
        name: 'case.jpg', mimeType: 'image/jpeg', size: 12, catalog: 'xperts'
      }),
      understandFile: jest.fn().mockRejectedValue(new Error('understanding service unavailable'))
    } as unknown as WorkspaceFilesApi
    const beginImageDocument = jest.fn().mockResolvedValue({
      document: { id: 'drawing-document-1' },
      run: { id: 'drawing-run-1' }
    })
    const service = new QuickQuotationSourceUploadService(
      { registerSource, reportAutonomousSourceExtractionFailure } as unknown as QuickQuotationSourceIntakeService,
      { enqueueDispatch: jest.fn() } as unknown as QuickQuotationSourceExtractionQueueService,
      { beginImageDocument, reportMaterialFailure: jest.fn(async () => undefined) } as unknown as QuickQuotationSourceMaterialBridgeService,
      {} as DrawingExtractionService,
      {} as DrawingExtractionQueueService,
      {} as DrawingRegistryService
    )

    const result = await service.uploadAutonomous(
      workspaceFiles,
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'xpert-1' },
      'project-1',
      'image',
      { buffer: Buffer.from('binary image'), originalname: 'case.jpg', mimetype: 'image/jpeg' }
    )

    expect(reportAutonomousSourceExtractionFailure).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1' }),
      '4bc05b94-fc67-487c-bac8-e169892198fe',
      'image_understanding_unavailable',
      expect.stringContaining('not queued')
    )
    expect(result.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('understanding service unavailable'),
      expect.stringContaining('not queued')
    ]))
    expect(result.source.status).toBe('failed')
  })
})
