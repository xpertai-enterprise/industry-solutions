jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AssistantTaskRuntimeCapability: { id: 'platform.assistant_task' },
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' },
  ViewExtensionProvider: () => (target: unknown) => target,
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'XPERT_RUNTIME_CAPABILITIES',
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html></html>')
}))

import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { ForbiddenException } from '@nestjs/common'
import { renderRemoteReactIframeHtml } from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_DRAWING_MATERIAL_PROVIDER_KEY,
  BOM_DRAWING_MATERIAL_REMOTE_ENTRY_KEY,
  BOM_DRAWING_MATERIAL_TOOL_NAMES,
  BOM_DRAWING_MATERIAL_VIEW_KEY,
  BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY,
  BOM_MATERIAL_PRICE_LIST_VIEW_KEY,
  BOM_QUICK_QUOTATION_FEATURE
} from '../constants'
import type { DrawingCharacteristicDeliveryService } from './drawing-characteristic-delivery.service'
import type { DrawingExtractionService } from './drawing-extraction.service'
import type { DrawingExtractionQueueService } from './drawing-extraction-queue.service'
import type { DrawingRecognitionBatchService } from './drawing-recognition-batch.service'
import { DrawingMaterialViewProvider } from './drawing-material-view.provider'
import type { DrawingRegistryService } from './drawing-registry.service'

function serviceDouble<T>(value: object): T {
  return value as T
}

const context: XpertResolvedViewHostContext = {
  tenantId: 'tenant-1',
  organizationId: 'org-1',
  userId: 'user-1',
  hostType: 'agent',
  hostId: 'assistant-1',
  slots: []
}

describe('DrawingMaterialViewProvider', () => {
  beforeEach(() => {
    jest.mocked(renderRemoteReactIframeHtml).mockClear()
  })

  it('declares the independent view, file upload, review actions, and tool host events', () => {
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({ reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) })
    )
    const manifest = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)[0]
    expect(manifest).toMatchObject({
      key: BOM_DRAWING_MATERIAL_VIEW_KEY,
      source: { provider: BOM_DRAWING_MATERIAL_PROVIDER_KEY },
      activation: { requiredFeatures: [BOM_DRAWING_MATERIAL_FEATURE] },
      fileAccess: { purposes: ['preview', 'download'] },
      view: { type: 'remote_component' }
    })
    expect(manifest.actions?.find((action) => action.key === 'upload_drawing_file')).toMatchObject({
      transport: 'file'
    })
    expect(manifest.actions?.map((action) => action.key)).toEqual(
      expect.arrayContaining([
        'bulk_confirm_drawing_characteristics',
        'create_drawing_batch',
        'add_drawing_batch_documents',
        'save_drawing_batch_edits',
        'confirm_drawing_batch_materials',
        'seal_drawing_batch',
        'create_drawing_batch_revision',
        'upload_drawing_similarity_query',
        'start_drawing_similarity_search',
        'reindex_drawing_library',
        'start_drawing_extraction',
        'correct_drawing_classification',
        'resolve_drawing_review_issue',
        'merge_drawing_attribute_proposal',
        'publish_drawing_attribute_proposal',
        'activate_drawing_registry_version',
        'create_drawing_registry_category',
        'download_drawing_registry_excel_template',
        'preview_drawing_registry_excel_import',
        'apply_drawing_registry_excel_import',
        'create_drawing_registry_draft',
        'upsert_drawing_registry_attribute',
        'validate_drawing_registry_draft',
        'publish_drawing_registry_version',
        'preview_drawing_registry_sync',
        'apply_drawing_registry_sync',
        'save_drawing_output_mapping_draft',
        'activate_drawing_output_mapping',
        'submit_drawing_batch_standardization',
        'export_drawing_characteristics_excel'
      ])
    )
    expect(manifest.hostEvents?.subscriptions?.[0]?.filter?.toolNames).toEqual([
      ...BOM_DRAWING_MATERIAL_TOOL_NAMES
    ])
    expect(manifest.actions?.find((action) => action.key === 'preview_drawing_registry_excel_import')).toMatchObject({
      transport: 'file'
    })
    expect(manifest.actions?.every((action) => !action.permissions?.length)).toBe(true)
  })

  it('queues a new extraction run after an audited manual category correction', async () => {
    const extraction = {
      correctClassification: jest.fn(async () => ({
        id: 'run-2',
        categoryCode: 'lead_wire_assembly',
        registryVersion: '1.2.0'
      }))
    }
    const queue = {
      enqueueDispatch: jest.fn(async () => ({ status: 'queued', queueJobId: 'dispatch-run-2' }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>(extraction),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>(queue)
    )

    const result = await provider.executeViewAction(
      context,
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      'correct_drawing_classification',
      {
        input: {
          documentId: 'document-1',
          categoryCode: 'lead_wire_assembly',
          comment: '标题栏名称和物料结构均为引出线组件'
        }
      }
    )

    expect(extraction.correctClassification).toHaveBeenCalledWith(
      'document-1',
      'lead_wire_assembly',
      '标题栏名称和物料结构均为引出线组件',
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' })
    )
    expect(queue.enqueueDispatch).toHaveBeenCalledWith(
      { documentId: 'document-1', runId: 'run-2', xpertId: 'assistant-1' },
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' })
    )
    expect(result).toMatchObject({
      success: true,
      data: {
        runId: 'run-2',
        categoryCode: 'lead_wire_assembly',
        status: 'queued',
        queueJobId: 'dispatch-run-2'
      }
    })
  })

  it('routes profile Excel preflight and draft application through the independent import service', async () => {
    const registryExcelImport = {
      preview: jest.fn(async () => ({
        code: 'drawing_registry_excel_previewed',
        previewId: 'preview-1',
        canApply: true
      })),
      apply: jest.fn(async () => ({
        code: 'drawing_registry_excel_draft_applied',
        previewId: 'preview-1',
        status: 'validated'
      }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({}),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      registryExcelImport as never
    )

    const preview = await provider.executeViewFileAction(
      context,
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      'preview_drawing_registry_excel_import',
      { input: {} },
      {
        buffer: Buffer.from('xlsx'),
        originalname: 'profiles.xlsx',
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: 4
      }
    )
    expect(registryExcelImport.preview).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      { buffer: Buffer.from('xlsx'), originalname: 'profiles.xlsx' },
      'workbench'
    )
    expect(preview).toMatchObject({ success: true, data: { previewId: 'preview-1', canApply: true } })

    const applied = await provider.executeViewAction(
      context,
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      'apply_drawing_registry_excel_import',
      { input: { previewId: 'preview-1', changeSummary: '批量维护画像' } }
    )
    expect(registryExcelImport.apply).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'preview-1',
      '批量维护画像'
    )
    expect(applied).toMatchObject({ success: true, data: { status: 'validated' } })
  })

  it('reconciles managed queue failures before returning drawing task rows', async () => {
    const queued = {
      id: 'document-1',
      latestRunId: 'run-1',
      runId: 'run-1',
      status: 'queued',
      queueJobId: 'dispatch-1'
    }
    const failed = {
      ...queued,
      status: 'failed',
      runErrorCode: 'drawing_queue_dispatch_failed',
      runErrorMessage: 'No managed queue handler registered'
    }
    const delivery = {
      listTable: jest.fn()
        .mockResolvedValueOnce({ items: [queued], total: 1, page: 1, pageSize: 25 })
        .mockResolvedValueOnce({ items: [failed], total: 1, page: 1, pageSize: 25 })
    }
    const queue = { reconcileRuns: jest.fn(async () => ({ changedCount: 1 })) }
    const registry = {
      ensureSeeded: jest.fn(async () => undefined),
      getConfig: jest.fn(() => ({ similarity: { enabled: true } }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>(delivery),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble<DrawingExtractionQueueService>(queue)
    )

    const result = await provider.getViewData(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      page: 1,
      pageSize: 25,
      parameters: { table: 'documents' }
    })

    expect(queue.reconcileRuns).toHaveBeenCalledWith(
      ['run-1'],
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' })
    )
    expect(delivery.listTable).toHaveBeenCalledTimes(2)
    expect(result.items).toEqual([expect.objectContaining({ status: 'failed', runErrorCode: 'drawing_queue_dispatch_failed' })])
  })

  it('publishes material prices as a standalone Remote View with a narrow action boundary', () => {
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({})
    )
    const manifests = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)
    const drawingManifest = manifests.find((manifest) => manifest.key === BOM_DRAWING_MATERIAL_VIEW_KEY)
    const priceManifest = manifests.find((manifest) => manifest.key === BOM_MATERIAL_PRICE_LIST_VIEW_KEY)

    expect(drawingManifest?.actions?.map((action) => action.key)).not.toEqual(
      expect.arrayContaining(['upload_material_price_list', 'create_simulated_material_prices'])
    )
    expect(priceManifest).toMatchObject({
      key: BOM_MATERIAL_PRICE_LIST_VIEW_KEY,
      activation: { requiredFeatures: [BOM_QUICK_QUOTATION_FEATURE] },
      source: { provider: BOM_DRAWING_MATERIAL_PROVIDER_KEY },
      fileAccess: { purposes: ['download'] },
      view: { component: { entry: BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY } }
    })
    expect(priceManifest?.actions?.map((action) => action.key)).toEqual([
      'refresh',
      'download_material_price_template',
      'upload_material_price_list',
      'create_simulated_material_prices'
    ])
  })

  it('embeds the generated shadcn stylesheet and host-themed application script', async () => {
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({})
    )

    await provider.getRemoteComponentEntry(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      isolation: 'iframe',
      entry: BOM_DRAWING_MATERIAL_REMOTE_ENTRY_KEY
    })

    expect(renderRemoteReactIframeHtml).toHaveBeenCalledWith(
      expect.objectContaining({
        appCss: expect.stringContaining('--background'),
        appScript: expect.stringContaining('XpertRemoteUI')
      })
    )
  })

  it('returns table-scoped remote pagination data', async () => {
    const delivery = {
      listTable: jest.fn(async () => ({ items: [{ id: 'd1' }], total: 1, page: 2, pageSize: 25 }))
    }
    const registry = {
      ensureSeeded: jest.fn(async () => undefined),
      getConfig: jest.fn(() => ({ similarity: { enabled: true, knowledgebaseId: 'knowledgebase-1' } }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>(delivery),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble<DrawingExtractionQueueService>({ reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) })
    )
    const result = await provider.getViewData(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      page: 2,
      pageSize: 25,
      parameters: { table: 'documents' }
    })
    expect(result.meta).toMatchObject({
      tableKey: 'documents',
      table: { total: 1, page: 2, pageSize: 25 }
    })
    expect(delivery.listTable).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'documents',
      expect.objectContaining({ page: 2 })
    )
  })

  it('routes registry resources with unrestricted management metadata', async () => {
    const registry = {
      ensureSeeded: jest.fn(async () => undefined),
      queryView: jest.fn(async () => ({
        items: [{ code: 'shock_absorbing_ring' }],
        total: 1,
        page: 1,
        pageSize: 25,
        summary: {
          categoryCount: 2,
          activeCategoryCount: 2,
          draftCount: 0,
          pendingProposalCount: 0,
          syncWarningCount: 0,
          recentSyncFailureCount: 0
        }
      }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble<DrawingExtractionQueueService>({})
    )
    const result = await provider.getViewData(
      { ...context, permissions: [] },
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      { page: 1, pageSize: 25, parameters: { table: 'registry', registryResource: 'categories' } }
    )
    expect(registry.queryView).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'categories',
      expect.objectContaining({ page: 1 })
    )
    expect(result.meta).toMatchObject({ registry: { canManageRegistry: true, categoryCount: 2 } })
  })

  it('routes batch matrix requests to the batch service', async () => {
    const registry = { ensureSeeded: jest.fn(async () => undefined) }
    const batch = {
      getMatrix: jest.fn(async () => ({
        batch: { id: 'batch-1', name: 'Batch 1', revision: 2 },
        partitions: [{ categoryCode: 'ring', registryVersion: '1.0.0', rowCount: 1 }],
        selectedPartition: { categoryCode: 'ring', registryVersion: '1.0.0' },
        columns: [{ cellKey: 'hardness', attributeCode: 'hardness', label: 'Hardness' }],
        rows: [{ materialKey: 'material:M-1', materialNo: 'M-1', cells: {} }]
      }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble<DrawingExtractionQueueService>({}),
      serviceDouble<DrawingRecognitionBatchService>(batch)
    )

    const result = await provider.getViewData(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      page: 1,
      pageSize: 25,
      parameters: {
        table: 'batch_matrix',
        batchId: 'batch-1',
        categoryCode: 'ring',
        registryVersion: '1.0.0'
      }
    })

    expect(batch.getMatrix).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'batch-1',
      { categoryCode: 'ring', registryVersion: '1.0.0' }
    )
    expect(result.meta).toMatchObject({ matrix: { batch: { id: 'batch-1' }, rows: [{ materialNo: 'M-1' }] } })
  })

  it('routes drawing library resources to the scoped library service', async () => {
    const registry = {
      ensureSeeded: jest.fn(async () => undefined),
      getConfig: jest.fn(() => ({ similarity: { enabled: true, knowledgebaseId: 'knowledgebase-1' } }))
    }
    const library = {
      listDocuments: jest.fn(async () => ({
        items: [{ id: 'drawing-1', fileName: 'drawing.pdf', indexStatus: 'indexed' }],
        total: 1,
        page: 1,
        pageSize: 25
      }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble<DrawingExtractionQueueService>({}),
      undefined,
      undefined,
      library as never
    )

    const result = await provider.getViewData(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      page: 1,
      pageSize: 25,
      search: 'drawing',
      parameters: {
        table: 'drawing_library',
        status: 'validated',
        filtersJson: JSON.stringify([{ attributeCode: 'diameter', operator: 'gte', value: '20', unit: 'mm' }])
      }
    })

    expect(library.listDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      expect.objectContaining({ search: 'drawing', status: 'validated', filters: [expect.objectContaining({ attributeCode: 'diameter' })] })
    )
    expect(result.meta).toMatchObject({
      tableKey: 'drawing_library',
      table: { total: 1 },
      knowledgebase: { enabled: true, id: 'knowledgebase-1' }
    })
  })

  it('submits a sealed drawing snapshot to ontology standardization without publishing material master directly', async () => {
    const standardization = {
      submit: jest.fn(async () => ({
        id: 'case-1',
        importBatchId: 'import-1',
        sourceRecordIds: ['source-1'],
        status: 'review_required',
        materialCount: 1,
        evidenceCount: 2
      }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({}),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      standardization as never
    )

    const result = await provider.executeViewAction(
      context,
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      'submit_drawing_batch_standardization',
      { input: { batchId: 'batch-1' } }
    )

    expect(standardization.submit).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }),
      'batch-1'
    )
    expect(result).toMatchObject({
      success: true,
      data: {
        standardizationCaseId: 'case-1',
        importBatchId: 'import-1',
        status: 'review_required',
        materialCount: 1,
        evidenceCount: 2
      }
    })
  })

  it('persists attribute-specific image lookup guidance from the material profile editor', async () => {
    const registry = {
      upsertAttribute: jest.fn(async () => ({
        definition: {
          id: 'attribute-1',
          categoryCode: 'lead_wire_assembly',
          version: '1.1.0'
        },
        revision: 3
      }))
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble<DrawingExtractionQueueService>({})
    )

    await provider.executeViewAction(
      context,
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      'upsert_drawing_registry_attribute',
      {
        input: {
          categoryCode: 'lead_wire_assembly',
          version: '1.1.0',
          expectedRevision: 2,
          code: 'wire.total_length',
          name: '引线总长',
          preciseLocation: 'geometry 裁剪中的总长尺寸线',
          imageLookupMethod: '沿尺寸界线确认起止端。',
          valueType: 'dimension',
          cardinality: 'single',
          defaultUnit: 'mm',
          allowedUnits: ['mm'],
          required: true,
          active: true,
          aliases: [],
          rules: []
        }
      }
    )

    expect(registry.upsertAttribute).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'lead_wire_assembly',
      '1.1.0',
      2,
      expect.objectContaining({
        preciseLocation: 'geometry 裁剪中的总长尺寸线',
        imageLookupMethod: '沿尺寸界线确认起止端。'
      })
    )
  })

  it('links uploaded drawings to the selected material-library batch', async () => {
    const extraction = {
      beginExtraction: jest.fn(async () => ({
        document: { id: 'document-1', fileName: 'drawing.pdf', format: 'pdf', materialNo: 'M-100' },
        run: { id: 'run-1', status: 'queued' }
      })),
      attachFileUnderstanding: jest.fn(async () => undefined)
    }
    const batch = {
      attachUploadedDocument: jest.fn(async () => ({
        batch: { id: 'batch-1', name: 'Motor batch', batchRevision: 5 },
        addedCount: 1,
        skippedCount: 0
      }))
    }
    const workspaceFiles = {
      uploadBuffer: jest.fn(async () => ({
        filePath: 'files/drawing-material/drawing.pdf',
        workspacePath: '/workspace/files/drawing-material/drawing.pdf',
        name: 'drawing.pdf',
        mimeType: 'application/pdf',
        size: 7
      })),
      understandFile: jest.fn(async () => ({ id: 'understood-1', fileAssetId: 'asset-1' }))
    }
    const runtimeCapabilities = { get: jest.fn(() => workspaceFiles) }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>(extraction),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({ getConfig: jest.fn(() => ({ autoDispatch: false })) }),
      serviceDouble<DrawingExtractionQueueService>({}),
      serviceDouble<DrawingRecognitionBatchService>(batch),
      runtimeCapabilities as never
    )

    const result = await provider.executeViewFileAction(
      context,
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      'upload_drawing_file',
      { input: { batchId: 'batch-1' } },
      {
        originalname: 'drawing.pdf',
        mimetype: 'application/pdf',
        size: 7,
        buffer: Buffer.from('drawing')
      }
    )

    expect(batch.attachUploadedDocument).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }),
      'batch-1',
      'document-1'
    )
    expect(workspaceFiles.uploadBuffer).toHaveBeenCalledWith(
      expect.objectContaining({
        folder: expect.stringMatching(/^files\/drawing-material\/[0-9a-f-]{36}$/)
      })
    )
    expect(workspaceFiles.understandFile).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: 'workspace',
        conversationId: null,
        threadId: null
      })
    )
    expect(result).toMatchObject({
      success: true,
      data: {
        documentId: 'document-1',
        runId: 'run-1',
        batchId: 'batch-1',
        batchName: 'Motor batch',
        batchRevision: 5,
        batchAddedCount: 1
      }
    })
  })

  it('resolves a persistent drawing through tenant-scoped Files Access without reading its bytes', async () => {
    const fileRef = {
      source: 'platform.workspace.files' as const,
      catalog: 'xperts' as const,
      xpertId: 'assistant-1',
      isolateByUser: false,
      filePath: 'files/drawing-material/document-1/drawing.pdf',
      workspacePath: 'files/drawing-material/document-1/drawing.pdf'
    }
    const delivery = {
      getDocumentFileReference: jest.fn(async () => ({
        documentId: 'document-1',
        fileName: 'drawing.pdf',
        mimeType: 'application/pdf',
        size: 128,
        fileRef
      }))
    }
    const workspaceFiles = {
      resolveFile: jest.fn(async () => ({
        name: 'drawing.pdf',
        filePath: fileRef.filePath,
        workspacePath: fileRef.workspacePath,
        size: 128,
        catalog: 'xperts'
      })),
      readBuffer: jest.fn()
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>(delivery),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({}),
      undefined,
      { get: jest.fn(() => workspaceFiles) } as never
    )

    const result = await provider.executeViewAction(
      context,
      BOM_DRAWING_MATERIAL_VIEW_KEY,
      'resolve_drawing_source_file',
      { input: { documentId: 'document-1' } }
    )

    expect(workspaceFiles.resolveFile).not.toHaveBeenCalled()
    expect(workspaceFiles.readBuffer).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      success: true,
      refresh: false,
      data: {
        file: {
          name: 'drawing.pdf',
          fileKey: 'drawing-source:document-1',
          targetId: 'document-1'
        }
      }
    })
    expect((result.data as { file: Record<string, unknown> }).file).not.toHaveProperty('url')

    const resource = await provider.resolveViewFile(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      fileKey: 'drawing-source:document-1',
      targetId: 'document-1',
      purpose: 'preview'
    })
    expect(workspaceFiles.resolveFile).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      userId: 'user-1',
      catalog: 'xperts',
      xpertId: 'assistant-1',
      filePath: fileRef.filePath
    }))
    expect(resource).toMatchObject({
      fileName: 'drawing.pdf',
      mimeType: 'application/pdf',
      reference: { tenantId: 'tenant-1', xpertId: 'assistant-1' }
    })
  })

  it('resolves generated drawing downloads inside the current tenant and rejects traversal', async () => {
    const resolveFile = jest.fn(async (reference: { filePath: string }) => ({ ...reference, size: 2048 }))
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({}),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({}),
      undefined,
      { get: jest.fn(() => ({ resolveFile })) } as never
    )

    const resource = await provider.resolveViewFile(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      fileKey: 'exports/drawing-material/drawing-1.xlsx',
      purpose: 'download'
    })

    expect(resolveFile).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      userId: 'user-1',
      catalog: 'xperts',
      xpertId: 'assistant-1',
      filePath: 'exports/drawing-material/drawing-1.xlsx'
    }))
    expect(resource).toMatchObject({
      fileName: 'drawing-1.xlsx',
      size: 2048,
      reference: { tenantId: 'tenant-1', xpertId: 'assistant-1' }
    })

    await expect(provider.resolveViewFile(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      fileKey: 'exports/drawing-material/../private.xlsx',
      purpose: 'download'
    })).rejects.toThrow('Workspace export file is not available for this view')
  })

  it('rejects a Files Access grant when the persistent drawing is missing', async () => {
    const fileRef = {
      source: 'platform.workspace.files' as const,
      catalog: 'xperts' as const,
      xpertId: 'assistant-1',
      isolateByUser: false,
      filePath: 'files/drawing-material/document-1/missing.pdf',
      workspacePath: 'files/drawing-material/document-1/missing.pdf'
    }
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({
        getDocumentFileReference: jest.fn(async () => ({ documentId: 'document-1', fileName: 'missing.pdf', fileRef }))
      }),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({}),
      undefined,
      {
        get: jest.fn(() => ({
          resolveFile: jest.fn(async () => {
            throw new Error('Workspace file not found')
          }),
          readBuffer: jest.fn()
        }))
      } as never
    )

    await expect(provider.resolveViewFile(context, BOM_DRAWING_MATERIAL_VIEW_KEY, {
      fileKey: 'drawing-source:document-1',
      targetId: 'document-1',
      purpose: 'preview'
    })).rejects.toThrow('Drawing source file is missing from workspace storage')
  })

  it.each([
    ['zh-Hans', 'Workspace 文件属于其他 Agent'],
    ['en-US', 'Workspace file belongs to another agent']
  ])('localizes the expected cross-agent source rejection for %s', async (locale, message) => {
    const provider = new DrawingMaterialViewProvider(
      serviceDouble<DrawingExtractionService>({}),
      serviceDouble<DrawingCharacteristicDeliveryService>({
        getDocumentFileReference: jest.fn(async () => ({
          documentId: 'document-1',
          fileName: 'drawing.pdf',
          fileRef: {
            source: 'platform.workspace.files',
            catalog: 'xperts',
            xpertId: 'assistant-other',
            isolateByUser: false,
            filePath: 'files/drawing-material/document-1/drawing.pdf'
          }
        }))
      }),
      serviceDouble<DrawingRegistryService>({}),
      serviceDouble<DrawingExtractionQueueService>({}),
      undefined,
      { get: jest.fn(() => ({ resolveFile: jest.fn() })) } as never
    )

    try {
      await provider.resolveViewFile(
        { ...context, locale },
        BOM_DRAWING_MATERIAL_VIEW_KEY,
        {
          fileKey: 'drawing-source:document-1',
          targetId: 'document-1',
          purpose: 'preview'
        }
      )
      throw new Error('Expected cross-agent file access to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException)
      if (error instanceof ForbiddenException) {
        expect(error.getStatus()).toBe(403)
        expect(error.message).toBe(message)
      }
    }
  })

})
