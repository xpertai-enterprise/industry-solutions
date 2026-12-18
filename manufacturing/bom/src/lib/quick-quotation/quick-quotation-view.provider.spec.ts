import {
  ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
  ASSISTANT_CONTEXT_SET_COMMAND,
  WORKBENCH_FILE_OPEN_COMMAND,
  type XpertResolvedViewHostContext,
  type XpertViewActionRequest,
  type XpertViewQuery
} from '@xpert-ai/contracts'
import { ForbiddenException } from '@nestjs/common'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_PRICE_REVIEW_TOOL_NAMES,
  BOM_QUICK_QUOTATION_REMOTE_ENTRY_KEY,
  BOM_QUICK_QUOTATION_VIEW_KEY,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_TOOL_NAMES,
  BOM_SUPER_BOM_LIBRARY_REMOTE_ENTRY_KEY,
  BOM_SUPER_BOM_LIBRARY_VIEW_KEY
} from '../constants'
import type { QuickQuotationCostingService } from './quick-quotation-costing.service'
import type { QuickQuotationExcelService } from './quick-quotation-excel.service'
import type { QuickQuotationOntologyService } from './quick-quotation-ontology.service'
import type { QuickQuotationProjectService } from './quick-quotation-project.service'
import type { QuickQuotationSourceUploadService } from './quick-quotation-source-upload.service'
import type { QuickQuotationSourceExtractionQueueService } from './quick-quotation-source-extraction-queue.service'
import type { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import { QuickQuotationViewProvider } from './quick-quotation-view.provider'
import type { SuperBomService } from './super-bom.service'

describe('QuickQuotationViewProvider Super BOM library and product configuration', () => {
  const context = {
    hostType: 'agent',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1',
    hostId: 'xpert-1',
    locale: 'zh-Hans'
  } as unknown as XpertResolvedViewHostContext

  it('publishes Quick Quotation and Super BOM Library as independent Remote Views', () => {
    const provider = createProvider({} as SuperBomService)
    const manifests = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)
    const quotation = manifests.find((item) => item.key === BOM_QUICK_QUOTATION_VIEW_KEY)
    const library = manifests.find((item) => item.key === BOM_SUPER_BOM_LIBRARY_VIEW_KEY)

    expect(quotation?.view).toMatchObject({ component: { entry: BOM_QUICK_QUOTATION_REMOTE_ENTRY_KEY } })
    expect(library?.view).toMatchObject({ component: { entry: BOM_SUPER_BOM_LIBRARY_REMOTE_ENTRY_KEY } })
    expect(quotation?.activation?.requiredFeatures).toEqual([BOM_QUICK_QUOTATION_FEATURE])
    expect(library?.activation?.requiredFeatures).toEqual([BOM_SUPER_BOM_LIBRARY_FEATURE])
    expect(quotation?.fileAccess?.purposes).toEqual(['preview', 'download'])
    expect(library?.fileAccess?.purposes).toEqual(['download'])
    expect(quotation?.clientCommands).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: ASSISTANT_CHAT_SEND_MESSAGE_COMMAND }),
      expect.objectContaining({ key: ASSISTANT_CONTEXT_SET_COMMAND }),
      expect.objectContaining({ key: WORKBENCH_FILE_OPEN_COMMAND })
    ]))
    expect(quotation?.hostEvents?.subscriptions).toEqual([
      expect.objectContaining({
        event: 'assistant.tool.completed',
        filter: expect.objectContaining({ toolNames: [...BOM_QUICK_QUOTATION_PRICE_REVIEW_TOOL_NAMES] }),
        action: expect.objectContaining({ type: 'forward' })
      })
    ])
    expect(quotation?.actions?.some((action) => action.key === 'save_super_bom_model')).toBe(false)
    expect(library?.actions?.some((action) => action.key === 'save_super_bom_model')).toBe(true)
    expect(library?.actions?.some((action) => action.key === 'download_super_bom_template')).toBe(true)
    expect(library?.hostEvents?.subscriptions).toEqual([
      expect.objectContaining({
        event: 'assistant.tool.completed',
        filter: expect.objectContaining({ toolNames: [...BOM_SUPER_BOM_LIBRARY_TOOL_NAMES] }),
        action: expect.objectContaining({ type: 'forward' })
      })
    ])
    expect(quotation?.actions?.map((action) => action.key)).toEqual(expect.arrayContaining([
      'copy_quick_quotation_project',
      'create_quick_quotation_project_revision',
      'add_technical_bom_line',
      'update_technical_bom_line',
      'delete_technical_bom_line',
      'reorder_technical_bom_lines',
      'create_technical_bom_adjustment_revision',
      'preview_costing_revision',
      'review_configuration_fact',
      'review_configuration_facts',
      'upload_quick_quotation_source',
      'resolve_quick_quotation_source_file',
      'sync_quick_quotation_source_material_features',
      'stop_quick_quotation_source_extraction',
      'restart_quick_quotation_source_extraction',
      'publish_quick_quotation_ontology'
    ]))
    expect(quotation?.actions?.some((action) => action.key === 'export_quick_quotation_ontology_template')).toBe(false)
    expect(quotation?.actions?.find((action) => action.key === 'upload_quick_quotation_source')?.transport).toBe('file')
    expect(quotation?.actions?.every((action) => action.permissions === undefined)).toBe(true)
    expect(library?.actions?.every((action) => action.permissions === undefined)).toBe(true)
  })

  it('returns the independent Super BOM library data source', async () => {
    const mojibakeName = Buffer.from('超级BOM导入示例.xlsx', 'utf8').toString('latin1')
    const listLibrary = jest.fn().mockResolvedValue([{ id: 'family-1', description: `Imported from ${mojibakeName}`, versions: [] }])
    const provider = createProvider({ listLibrary } as unknown as SuperBomService)

    const result = await provider.getViewData(
      context,
      BOM_SUPER_BOM_LIBRARY_VIEW_KEY,
      { page: 1, pageSize: 100, parameters: { table: 'super_bom_library' } } as XpertViewQuery
    )

    expect(listLibrary).toHaveBeenCalledWith({ tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' })
    expect(result.items).toEqual([{ id: 'family-1', description: '导入自 超级BOM导入示例.xlsx', versions: [] }])
  })

  it('parses one native typed product configuration payload and forwards its project revision', async () => {
    const saveProductConfiguration = jest.fn().mockResolvedValue([])
    const provider = createProvider({} as SuperBomService, { saveProductConfiguration } as unknown as QuickQuotationProjectService)

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'save_product_configuration',
      {
        input: {
          projectId: 'project-1',
          configurationJson: JSON.stringify({ voltage: 300, outdoor: true, platform: 'P1', accessories: ['brake', 'encoder'] }),
          expectedRevision: 7
        }
      } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(saveProductConfiguration).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      { voltage: 300, outdoor: true, platform: 'P1', accessories: ['brake', 'encoder'] },
      7
    )
  })

  it('forwards independent project copies and same-project quotation revisions as distinct actions', async () => {
    const copyProject = jest.fn().mockResolvedValue({ id: 'project-copy' })
    const createProjectRevision = jest.fn().mockResolvedValue({ id: 'technical-2' })
    const provider = createProvider(
      {} as SuperBomService,
      { copyProject, createProjectRevision } as unknown as QuickQuotationProjectService
    )

    const copied = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'copy_quick_quotation_project',
      {
        input: {
          sourceProjectId: 'project-1',
          projectName: 'Copied quotation',
          customerName: '',
          quantity: 4
        }
      } as XpertViewActionRequest
    )
    const revised = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'create_quick_quotation_project_revision',
      { input: { projectId: 'project-1' } } as XpertViewActionRequest
    )

    expect(copied.success).toBe(true)
    expect(revised.success).toBe(true)
    expect(copyProject).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      { name: 'Copied quotation', customerName: '', quantity: 4 }
    )
    expect(createProjectRevision).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1'
    )
  })

  it('publishes the current locked-cost snapshot before creating a quotation revision', async () => {
    const publish = jest.fn().mockResolvedValue({
      resourceId: 'bom-quick-quotation-dataset',
      partitionKey: 'project-1',
      snapshotId: 'snapshot-1'
    })
    const createQuotationRevision = jest.fn().mockResolvedValue({
      id: 'quotation-1',
      status: 'priced'
    })
    const provider = createProvider(
      {} as SuperBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      undefined,
      { createQuotationRevision } as unknown as QuickQuotationCostingService,
      {} as QuickQuotationSourceExtractionQueueService,
      {} as QuickQuotationSourceMaterialBridgeService,
      { publish } as unknown as QuickQuotationOntologyService
    )

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'create_quotation_revision',
      {
        input: {
          projectId: 'project-1',
          validDays: 45,
          customerName: 'Acceptance Customer'
        }
      } as XpertViewActionRequest
    )

    const scope = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1'
    }
    expect(result.success).toBe(true)
    expect(publish).toHaveBeenCalledWith(scope, 'project-1')
    expect(createQuotationRevision).toHaveBeenCalledWith(scope, 'project-1', {
      validDays: 45,
      customerName: 'Acceptance Customer'
    })
    expect(publish.mock.invocationCallOrder[0]).toBeLessThan(
      createQuotationRevision.mock.invocationCallOrder[0]
    )
  })

  it('automatically publishes and creates the quotation when costing is locked', async () => {
    const lockCostingRevision = jest.fn().mockResolvedValue({
      id: 'costing-1', projectId: 'project-1', status: 'locked'
    })
    const publish = jest.fn().mockResolvedValue({
      resourceId: 'bom-quick-quotation-dataset', partitionKey: 'project-1', snapshotId: 'snapshot-1'
    })
    const createQuotationRevision = jest.fn().mockResolvedValue({
      id: 'quotation-1', projectId: 'project-1', status: 'priced'
    })
    const provider = createProvider(
      {} as SuperBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      undefined,
      { lockCostingRevision, createQuotationRevision } as unknown as QuickQuotationCostingService,
      {} as QuickQuotationSourceExtractionQueueService,
      {} as QuickQuotationSourceMaterialBridgeService,
      { publish } as unknown as QuickQuotationOntologyService
    )

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'lock_costing_revision',
      { input: { costingRevisionId: 'costing-1' } } as XpertViewActionRequest
    )

    const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
    expect(result).toMatchObject({
      success: true,
      data: {
        costing: { id: 'costing-1', status: 'locked' },
        quotation: { id: 'quotation-1', status: 'priced' }
      }
    })
    expect(lockCostingRevision).toHaveBeenCalledWith(scope, 'costing-1')
    expect(publish).toHaveBeenCalledWith(scope, 'project-1')
    expect(createQuotationRevision).toHaveBeenCalledWith(scope, 'project-1')
    expect(lockCostingRevision.mock.invocationCallOrder[0]).toBeLessThan(publish.mock.invocationCallOrder[0])
    expect(publish.mock.invocationCallOrder[0]).toBeLessThan(createQuotationRevision.mock.invocationCallOrder[0])
  })

  it('forwards stop and reparse source actions with project ownership context', async () => {
    const stopSourceExtraction = jest.fn().mockResolvedValue({ source: { id: 'source-1', status: 'failed' } })
    const restartSourceExtraction = jest.fn().mockResolvedValue({ source: { id: 'source-1', status: 'processing' } })
    const provider = createProvider(
      {} as SuperBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      undefined,
      {} as QuickQuotationCostingService,
      { stopSourceExtraction, restartSourceExtraction } as unknown as QuickQuotationSourceExtractionQueueService
    )

    const request = { input: { projectId: 'project-1', sourceId: 'source-1' } } as XpertViewActionRequest
    const stopped = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'stop_quick_quotation_source_extraction',
      request
    )
    const restarted = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'restart_quick_quotation_source_extraction',
      request
    )

    expect(stopped.success).toBe(true)
    expect(restarted.success).toBe(true)
    expect(stopSourceExtraction).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      'source-1'
    )
    expect(restartSourceExtraction).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      'source-1',
      'xpert-1'
    )
  })

  it('returns a scoped source file key instead of a public evidence preview URL', async () => {
    const fileRef = {
      source: 'platform.workspace.files',
      filePath: 'files/quick-quotation/source-1/case.jpg',
      mimeType: 'image/jpeg',
      size: 128
    }
    const getSourceFileReference = jest.fn().mockResolvedValue({
      sourceId: 'source-1',
      projectId: 'project-1',
      name: 'case.jpg',
      type: 'image',
      file: fileRef
    })
    const provider = createProvider(
      {} as SuperBomService,
      { getSourceFileReference } as unknown as QuickQuotationProjectService,
      {} as QuickQuotationExcelService
    )

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'resolve_quick_quotation_source_file',
      { input: { projectId: 'project-1', sourceId: 'source-1' } } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(getSourceFileReference).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      'source-1'
    )
    expect(result.data).toEqual(expect.objectContaining({
      file: expect.objectContaining({
        fileKey: 'source-1',
        targetId: 'project-1'
      })
    }))
    expect((result.data as { file: Record<string, unknown> }).file).not.toHaveProperty('url')
  })

  it('syncs only the selected source material characteristics into its quotation project', async () => {
    const syncMappedFacts = jest.fn().mockResolvedValue([{ id: 'fact-1', status: 'candidate' }])
    const provider = createProvider(
      {} as SuperBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      undefined,
      {} as QuickQuotationCostingService,
      {} as QuickQuotationSourceExtractionQueueService,
      { syncMappedFacts } as unknown as QuickQuotationSourceMaterialBridgeService
    )

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'sync_quick_quotation_source_material_features',
      { input: { projectId: 'project-1', sourceId: 'source-1' } } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(syncMappedFacts).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'source-1',
      'project-1'
    )
  })

  it('forwards audited Technical BOM deletion, reorder and adjustment revision actions', async () => {
    const deleteTechnicalLine = jest.fn().mockResolvedValue({ deletedCount: 2, deletedLineIds: ['line-1', 'line-2'] })
    const reorderTechnicalLines = jest.fn().mockResolvedValue({ id: 'technical-1', status: 'draft' })
    const createTechnicalBomAdjustmentRevision = jest.fn().mockResolvedValue({ id: 'technical-2', status: 'draft' })
    const provider = createProvider({} as SuperBomService, {
      deleteTechnicalLine,
      reorderTechnicalLines,
      createTechnicalBomAdjustmentRevision
    } as unknown as QuickQuotationProjectService)

    const deleted = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'delete_technical_bom_line',
      { input: { technicalRevisionId: 'technical-1', lineId: 'line-1', expectedRevision: 3 } } as XpertViewActionRequest
    )
    const revised = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'create_technical_bom_adjustment_revision',
      { input: { projectId: 'project-1', sourceRevisionId: 'technical-1' } } as XpertViewActionRequest
    )
    const reordered = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'reorder_technical_bom_lines',
      { input: { technicalRevisionId: 'technical-1', lineOrderJson: '["line-2","line-1"]' } } as XpertViewActionRequest
    )

    expect(deleted.success).toBe(true)
    expect(deleteTechnicalLine).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'technical-1',
      'line-1',
      { expectedRevision: 3, comment: undefined }
    )
    expect(revised.success).toBe(true)
    expect(reordered.success).toBe(true)
    expect(reorderTechnicalLines).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'technical-1',
      ['line-2', 'line-1']
    )
    expect(createTechnicalBomAdjustmentRevision).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      'technical-1'
    )
  })

  it('forwards candidate review with optimistic fact revision', async () => {
    const reviewConfigurationFact = jest.fn().mockResolvedValue([])
    const provider = createProvider({} as SuperBomService, {
      reviewConfigurationFact
    } as unknown as QuickQuotationProjectService)

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'review_configuration_fact',
      { input: {
        projectId: 'project-1', factId: 'fact-1', reviewDecision: 'override', valueJson: '42', expectedRevision: 3
      } } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(reviewConfigurationFact).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      'fact-1',
      { decision: 'override', value: 42, expectedRevision: 3 }
    )
  })

  it('forwards a batch of non-conflicting candidate ids', async () => {
    const acceptConfigurationFacts = jest.fn().mockResolvedValue([])
    const provider = createProvider({} as SuperBomService, {
      acceptConfigurationFacts
    } as unknown as QuickQuotationProjectService)

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'review_configuration_facts',
      { input: {
        projectId: 'project-1', factIdsJson: '["fact-a","fact-b"]'
      } } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(acceptConfigurationFacts).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      ['fact-a', 'fact-b']
    )
  })

  it('previews costing prices without creating a costing revision', async () => {
    const previewCostingRevision = jest.fn().mockResolvedValue({
      projectId: 'project-1',
      technicalBomRevisionId: 'technical-1',
      lines: [{ materialNo: 'MAT-1', matchedUnitPrice: 12.5, priceListName: '2026 标准价格表' }]
    })
    const costingService = { previewCostingRevision } as unknown as QuickQuotationCostingService
    const provider = createProvider(
      {} as SuperBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      undefined,
      costingService
    )

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'preview_costing_revision',
      { input: { projectId: 'project-1', assumptionsJson: '{"currency":"CNY"}' } } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(previewCostingRevision).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      { assumptions: { currency: 'CNY' }, manualUnitPrices: undefined }
    )
  })

  it('returns a useful localized Super BOM rule validation error', async () => {
    const replaceVersionModel = jest.fn().mockRejectedValue(new Error("Super BOM rule 'voltage-rule' references unknown or not-yet-derived fact 'rated_voltage'"))
    const provider = createProvider({ replaceVersionModel } as unknown as SuperBomService)

    const result = await provider.executeViewAction(
      context,
      BOM_SUPER_BOM_LIBRARY_VIEW_KEY,
      'save_super_bom_model',
      { input: {
        versionId: 'version-1',
        modelJson: JSON.stringify({ features: [], featureBindings: [], nodes: [], rules: [] })
      } } as XpertViewActionRequest
    )

    expect(result.success).toBe(false)
    expect((result.data as Record<string, unknown>)?.errorMessage).toBe(
      '配置规则“voltage-rule”引用了未知或尚未生成的特征“rated_voltage”，请修正规则或恢复该特征编码。'
    )
  })

  it('exports a downloadable workbook for the selected Super BOM version', async () => {
    const exportSuperBomTemplate = jest.fn().mockResolvedValue({
      fileName: 'motor-1.1.0-超级BOM导入模板.xlsx',
      buffer: Buffer.from('xlsx')
    })
    const uploadBuffer = jest.fn().mockResolvedValue({
      filePath: 'exports/super-bom/template.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: 4,
      url: 'https://workspace.example/template.xlsx'
    })
    const provider = createProvider(
      {} as SuperBomService,
      {} as QuickQuotationProjectService,
      { exportSuperBomTemplate } as unknown as QuickQuotationExcelService,
      { get: jest.fn(() => ({ uploadBuffer })) }
    )

    const result = await provider.executeViewAction(
      context,
      BOM_SUPER_BOM_LIBRARY_VIEW_KEY,
      'download_super_bom_template',
      { input: { versionId: 'version-1', locale: 'zh-Hans' } } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(exportSuperBomTemplate).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'version-1',
      'zh-Hans'
    )
    expect(uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({
      originalName: 'motor-1.1.0-超级BOM导入模板.xlsx',
      folder: 'exports/super-bom'
    }))
    expect(result.data).toEqual(expect.objectContaining({
      file: expect.objectContaining({
        fileKey: 'exports/super-bom/template.xlsx',
        targetId: 'version-1'
      })
    }))
    expect((result.data as { file: Record<string, unknown> }).file).not.toHaveProperty('url')
  })

  it('exports a quotation workbook as a scoped file key instead of a public volume URL', async () => {
    const exportProjectWorkbook = jest.fn().mockResolvedValue({
      fileName: 'QQ-20260722-88873257-快速报价.xlsx',
      buffer: Buffer.from('xlsx')
    })
    const uploadBuffer = jest.fn().mockResolvedValue({
      filePath: 'exports/quick-quotation/QQ-20260722-88873257-快速报价.xlsx',
      workspacePath: 'exports/quick-quotation/QQ-20260722-88873257-快速报价.xlsx',
      catalog: 'xperts',
      scopeId: 'xpert-1',
      name: 'QQ-20260722-88873257-快速报价.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: 4,
      url: 'https://api.example/api/sandbox/volume/xpert/xpert-1/export.xlsx'
    })
    const provider = createProvider(
      {} as SuperBomService,
      {} as QuickQuotationProjectService,
      { exportProjectWorkbook } as unknown as QuickQuotationExcelService,
      { get: jest.fn(() => ({ uploadBuffer })) }
    )

    const result = await provider.executeViewAction(
      context,
      BOM_QUICK_QUOTATION_VIEW_KEY,
      'export_quick_quotation_excel',
      { input: { projectId: 'project-1', locale: 'zh-Hans' } } as XpertViewActionRequest
    )

    expect(result.success).toBe(true)
    expect(result.data).toEqual(expect.objectContaining({
      file: expect.objectContaining({
        fileKey: 'exports/quick-quotation/QQ-20260722-88873257-快速报价.xlsx'
      })
    }))
    expect((result.data as { file: Record<string, unknown> }).file).not.toHaveProperty('url')
    expect(uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({
      folder: 'exports/quick-quotation',
      xpertId: 'xpert-1',
      isolateByUser: false
    }))
  })

  it('resolves source previews through the current non-default tenant', async () => {
    const getSourceFileReference = jest.fn().mockResolvedValue({
      sourceId: 'source-1',
      projectId: 'project-1',
      name: 'case.jpg',
      file: {
        source: 'platform.workspace.files',
        filePath: 'files/quick-quotation/source-1/case.jpg',
        workspacePath: 'files/quick-quotation/source-1/case.jpg',
        catalog: 'xperts',
        xpertId: 'xpert-1',
        isolateByUser: false,
        mimeType: 'image/jpeg',
        size: 128
      }
    })
    const resolveFile = jest.fn().mockResolvedValue({
      filePath: 'files/quick-quotation/source-1/case.jpg',
      name: 'case.jpg',
      mimeType: 'image/jpeg',
      size: 128
    })
    const provider = createProvider(
      {} as SuperBomService,
      { getSourceFileReference } as unknown as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      { get: jest.fn(() => ({ resolveFile })) }
    )

    const result = await provider.resolveViewFile(context, BOM_QUICK_QUOTATION_VIEW_KEY, {
      fileKey: 'source-1',
      targetId: 'project-1',
      purpose: 'preview'
    })

    expect(getSourceFileReference).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1',
      'source-1'
    )
    expect(resolveFile).toHaveBeenCalledWith(expect.objectContaining({
      source: 'platform.workspace.files',
      tenantId: 'tenant-1',
      userId: 'user-1',
      catalog: 'xperts',
      xpertId: 'xpert-1',
      filePath: 'files/quick-quotation/source-1/case.jpg'
    }))
    expect(result).toEqual(expect.objectContaining({
      fileName: 'case.jpg',
      mimeType: 'image/jpeg',
      reference: expect.objectContaining({ tenantId: 'tenant-1' })
    }))
  })

  it('rejects a source reference from another tenant before issuing access', async () => {
    const resolveFile = jest.fn()
    const provider = createProvider(
      {} as SuperBomService,
      {
        getSourceFileReference: jest.fn().mockResolvedValue({
          name: 'case.jpg',
          file: {
            source: 'platform.workspace.files',
            tenantId: 'tenant-other',
            catalog: 'xperts',
            xpertId: 'xpert-1',
            filePath: 'files/quick-quotation/source-1/case.jpg'
          }
        })
      } as unknown as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      { get: jest.fn(() => ({ resolveFile })) }
    )

    await expect(provider.resolveViewFile(context, BOM_QUICK_QUOTATION_VIEW_KEY, {
      fileKey: 'source-1',
      targetId: 'project-1',
      purpose: 'preview'
    })).rejects.toThrow('Workspace file belongs to another tenant')
    expect(resolveFile).not.toHaveBeenCalled()
  })

  it.each([
    ['zh-Hans', 'Workspace 文件属于其他 Agent'],
    ['en-US', 'Workspace file belongs to another agent']
  ])('localizes the expected cross-agent source rejection for %s', async (locale, message) => {
    const resolveFile = jest.fn()
    const provider = createProvider(
      {} as SuperBomService,
      {
        getSourceFileReference: jest.fn().mockResolvedValue({
          name: 'case.jpg',
          file: {
            source: 'platform.workspace.files',
            tenantId: 'tenant-1',
            catalog: 'xperts',
            xpertId: 'xpert-other',
            filePath: 'files/quick-quotation/source-1/case.jpg'
          }
        })
      } as unknown as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      { get: jest.fn(() => ({ resolveFile })) }
    )

    try {
      await provider.resolveViewFile({ ...context, locale }, BOM_QUICK_QUOTATION_VIEW_KEY, {
        fileKey: 'source-1',
        targetId: 'project-1',
        purpose: 'preview'
      })
      throw new Error('Expected cross-agent file access to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException)
      if (error instanceof ForbiddenException) {
        expect(error.getStatus()).toBe(403)
        expect(error.message).toBe(message)
      }
    }
    expect(resolveFile).not.toHaveBeenCalled()
  })

  it('resolves quotation downloads through a tenant-scoped portable file reference', async () => {
    const getProject = jest.fn().mockResolvedValue({
      id: 'project-1',
      projectNo: 'QQ-20260722-88873257'
    })
    const resolveFile = jest.fn().mockResolvedValue({
      filePath: 'exports/quick-quotation/QQ-20260722-88873257-快速报价.xlsx',
      workspacePath: 'exports/quick-quotation/QQ-20260722-88873257-快速报价.xlsx',
      catalog: 'xperts',
      name: 'QQ-20260722-88873257-快速报价.xlsx',
      size: 4096
    })
    const provider = createProvider(
      {} as SuperBomService,
      { getProject } as unknown as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      { get: jest.fn(() => ({ resolveFile })) }
    )

    const result = await provider.resolveViewFile(context, BOM_QUICK_QUOTATION_VIEW_KEY, {
      fileKey: 'exports/quick-quotation/QQ-20260722-88873257-快速报价.xlsx',
      targetId: 'project-1',
      purpose: 'download'
    })

    expect(getProject).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1'
    )
    expect(resolveFile).toHaveBeenCalledWith(expect.objectContaining({
      source: 'platform.workspace.files',
      tenantId: 'tenant-1',
      userId: 'user-1',
      catalog: 'xperts',
      xpertId: 'xpert-1',
      isolateByUser: false,
      filePath: 'exports/quick-quotation/QQ-20260722-88873257-快速报价.xlsx'
    }))
    expect(result).toEqual(expect.objectContaining({
      fileName: 'QQ-20260722-88873257-快速报价.xlsx',
      size: 4096,
      reference: expect.objectContaining({ tenantId: 'tenant-1', size: 4096 })
    }))
  })

  it('rejects a quotation file key that does not belong to the selected project', async () => {
    const getProject = jest.fn().mockResolvedValue({
      id: 'project-1',
      projectNo: 'QQ-20260722-88873257'
    })
    const resolveFile = jest.fn()
    const provider = createProvider(
      {} as SuperBomService,
      { getProject } as unknown as QuickQuotationProjectService,
      {} as QuickQuotationExcelService,
      { get: jest.fn(() => ({ resolveFile })) }
    )

    await expect(provider.resolveViewFile(context, BOM_QUICK_QUOTATION_VIEW_KEY, {
      fileKey: 'exports/quick-quotation/QQ-OTHER-快速报价.xlsx',
      targetId: 'project-1',
      purpose: 'download'
    })).rejects.toThrow('Quick quotation export file is not available for this project')
    expect(resolveFile).not.toHaveBeenCalled()
  })
})

function createProvider(
  superBomService: SuperBomService,
  projectService: QuickQuotationProjectService = {} as QuickQuotationProjectService,
  excelService: QuickQuotationExcelService = {} as QuickQuotationExcelService,
  runtimeCapabilities?: { get: jest.Mock },
  costingService: QuickQuotationCostingService = {} as QuickQuotationCostingService,
  sourceExtractionQueueService: QuickQuotationSourceExtractionQueueService = {} as QuickQuotationSourceExtractionQueueService,
  sourceMaterialBridge: QuickQuotationSourceMaterialBridgeService = {} as QuickQuotationSourceMaterialBridgeService,
  ontologyService: QuickQuotationOntologyService = {} as QuickQuotationOntologyService
): QuickQuotationViewProvider {
  return new QuickQuotationViewProvider(
    superBomService,
    projectService,
    costingService,
    ontologyService,
    excelService,
    {} as QuickQuotationSourceUploadService,
    sourceExtractionQueueService,
    sourceMaterialBridge,
    {} as never,
    {} as never,
    runtimeCapabilities as never
  )
}
