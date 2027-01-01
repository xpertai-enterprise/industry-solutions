jest.mock('@xpert-ai/plugin-sdk', () => ({
  ViewExtensionProvider: () => (target: unknown) => target,
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>Document Center</body></html>')
}))

jest.mock('./master-data-view.helpers', () => ({ readSourcePreviewEngines: jest.fn() }))

import { ASSISTANT_CHAT_SEND_MESSAGE_COMMAND, ASSISTANT_CONTEXT_SET_COMMAND, WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import { DomainRuleViolation } from '../domain/errors'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY
} from '../constants'
import { BomLifecycleDocumentCenterViewProvider } from './bom-lifecycle-document-center-view.provider'
import { readSourcePreviewEngines } from './master-data-view.helpers'

describe('BomLifecycleDocumentCenterViewProvider', () => {
  const caseId = '11111111-1111-4111-8111-111111111111'
  const context = {
    hostType: 'agent', hostId: 'assistant-1', tenantId: 'tenant-1', organizationId: 'org-1', workspaceId: 'workspace-1', userId: 'user-1',
    capabilities: { features: [BOM_CASE_DOCUMENTS_FEATURE] }
  } as never
  const createProvider = () => {
    const scope = {
      listCaseCustomers: jest.fn(async () => [{ customerCode: 'CUST-001', caseCount: 1, updatedAt: '2026-08-28T00:00:00.000Z' }]),
      listCaseScopes: jest.fn(async () => ({ items: [{ id: caseId, caseNo: 'CASE-001', customerCode: 'CUST-001', status: 'active', caseRevision: 3 }], total: 1, page: 1, pageSize: 20 })),
      listEffectiveSourceDocuments: jest.fn(async () => ({
        caseFolder: { knowledgebaseId: 'kb-source', folderPath: 'customers/CUST-001/cases/CASE-001' },
        sharedFolder: { knowledgebaseId: 'kb-source', folderPath: 'customers/CUST-001/shared' },
        documents: [{ id: 'doc-shared', name: 'AUTO-MOTOR-001 技术协议.pdf', sourceType: 'local', folderPath: 'customers/CUST-001/shared/02-技术协议', status: 'finish', chunkNum: 42 }],
        counts: {
          total: 3,
          scopes: { customer_shared: 2, case_specific: 1 },
          folders: {
            customer_shared: { technical_agreement: 1 },
            case_specific: { technical_agreement: 0 }
          }
        },
        total: 1, page: 1, pageSize: 20
      }))
    }
    const intake = { uploadAndRegister: jest.fn(async () => ({ documentId: 'doc-uploaded', receipt: { caseId, revision: 4 } })) }
    const ocr = { listBaiduOcrConnections: jest.fn(async () => []) }
    const operations = {
      retryProcessing: jest.fn(async () => ({ documentId: 'doc-shared', status: 'processing', progress: 0 })),
      deleteDocument: jest.fn(async () => ({ documentId: 'doc-shared', deletedDocumentCount: 1 })),
      originalFile: jest.fn(async () => ({ fileName: 'AUTO-MOTOR-001.pdf', mimeType: 'application/pdf' }))
    }
    const customers = { list: scope.listCaseCustomers, create: jest.fn(async (customerCode: string) => ({ customerCode })) }
    const creation = { options: jest.fn(async () => ({ flowTemplates: [], productFamilies: [] })), create: jest.fn(async () => ({ caseId, revision: 1 })) }
    const caseProjects = { availableCaseIds: jest.fn(async () => [caseId]), assertSelectedCase: jest.fn(async () => undefined) }
    return { provider: new BomLifecycleDocumentCenterViewProvider(scope as never, intake as never, ocr as never, operations as never, undefined!, undefined!, undefined!, undefined!, undefined!, customers as never, creation as never, caseProjects as never), scope, intake, operations, customers, creation, caseProjects }
  }


  const creatorContext = {
    ...context, capabilities: { features: [BOM_CASE_DOCUMENTS_FEATURE, BOM_LIFECYCLE_WORKBENCH_FEATURE] },
    hostState: { agent: { key: 'Agent_LifecycleOrchestrator' } }
  }

  describe('original file preview engines', () => {
    beforeEach(() => jest.mocked(readSourcePreviewEngines).mockReset())

    it('advertises and serves the document center preview bundle without requiring a Case mutation', async () => {
      const { provider, caseProjects } = createProvider()
      const engines = { script: 'window.BomLifecycleSourcePreview = {}', css: '.preview{}' }
      jest.mocked(readSourcePreviewEngines).mockResolvedValue(engines)
      expect(provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)[0].actions).toEqual(expect.arrayContaining([
        expect.objectContaining({ key: 'load_source_preview_engines', actionType: 'invoke' })
      ]))
      for (let request = 0; request < 2; request++) {
        await expect(provider.executeViewAction(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'load_source_preview_engines', { input: {} }))
          .resolves.toMatchObject({ success: true, refresh: false, data: engines })
      }
      expect(readSourcePreviewEngines).toHaveBeenCalledTimes(1)
      expect(readSourcePreviewEngines).toHaveBeenCalledWith(BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY)
      expect(caseProjects.assertSelectedCase).not.toHaveBeenCalled()
    })

    it('does not load preview resources for an unavailable feature or another view', async () => {
      const { provider } = createProvider()
      await expect(provider.executeViewAction({ ...context, capabilities: { features: [] } }, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'load_source_preview_engines', { input: {} }))
        .resolves.toMatchObject({ success: false, data: { errorCode: 'view_feature_not_available' } })
      await expect(provider.executeViewAction(context, 'another-view', 'load_source_preview_engines', { input: {} }))
        .resolves.toMatchObject({ success: false })
      expect(readSourcePreviewEngines).not.toHaveBeenCalled()
    })

    it('reports a failed engine load and allows a subsequent retry', async () => {
      const { provider } = createProvider()
      const engines = { script: 'window.BomLifecycleSourcePreview = {}', css: '.preview{}' }
      jest.mocked(readSourcePreviewEngines).mockRejectedValueOnce(new Error('preview asset unavailable')).mockResolvedValueOnce(engines)
      await expect(provider.executeViewAction(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'load_source_preview_engines', { input: {} }))
        .resolves.toMatchObject({ success: false, message: { en_US: 'preview asset unavailable' } })
      await expect(provider.executeViewAction(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'load_source_preview_engines', { input: {} }))
        .resolves.toMatchObject({ success: true, data: engines })
    })
  })

  it('exposes creation only to existing BOM creator roles and enforces it on direct actions', async () => {
    const { provider, customers, creation } = createProvider()
    expect(provider.getViewManifests(creatorContext, AGENT_WORKBENCH_FIXED_SLOT)[0].actions).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'create_customer' }), expect.objectContaining({ key: 'create_case' })]))
    expect(provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)[0].actions?.some(action => action.key === 'create_case')).toBe(false)
    for (const action of ['create_customer', 'create_case']) {
      expect(await provider.executeViewAction(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, action, { input: {} })).toMatchObject({ success: false })
    }
    expect(customers.create).not.toHaveBeenCalled()
    expect(creation.create).not.toHaveBeenCalled()
    expect(await provider.getViewData(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, { parameters: { table: 'creation_options' } })).toMatchObject({ meta: { canCreate: false } })
    expect(creation.options).not.toHaveBeenCalled()
  })

  it('persists a trimmed customer within the current organization without refreshing away the selection', async () => {
    const { provider, customers } = createProvider()
    expect(await provider.executeViewAction(creatorContext, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'create_customer', { input: { customerCode: ' CUST-002 ' } })).toMatchObject({ success: true, refresh: false, data: { customerCode: 'CUST-002' } })
    expect(customers.create).toHaveBeenCalledWith('CUST-002', expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }))
    expect(await provider.executeViewAction(creatorContext, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'create_customer', { input: { customerCode: ' ' } })).toMatchObject({ success: false })
  })

  it('reuses lifecycle creation with the selected customer and idempotency key', async () => {
    const { provider, creation } = createProvider()
    const input = { caseNo: 'AUTO-CASE-002', title: '示例汽车驱动电机场景', customerCode: 'CUST-002', caseType: 'bom', flowTemplateKey: 'full_lifecycle', idempotencyKey: 'create-scenario-002' }
    expect(await provider.executeViewAction(creatorContext, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'create_case', { input })).toMatchObject({ success: true, refresh: false, data: { receipt: { caseId } } })
    expect(creation.create).toHaveBeenCalledWith(input, expect.objectContaining({ organizationId: 'org-1' }))
    expect(await provider.executeViewAction(creatorContext, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'create_case', { input: { ...input, caseType: 'sales_inquiry' } })).toMatchObject({ success: false })
  })

  it('publishes the first fixed workbench entry for ordinary lifecycle users', () => {
    const { provider } = createProvider()
    const [manifest] = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)
    expect(manifest).toMatchObject({
      key: BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY,
      order: 10,
      activation: { requiredFeatures: [BOM_CASE_DOCUMENTS_FEATURE] },
      source: { provider: BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY },
      view: { component: { entry: BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY } },
      workbench: { fixed: true, menu: { label: { zh_Hans: '资料中心' }, order: 10 } }
    })
    expect(manifest.clientCommands?.map((item) => item.key)).toEqual(expect.arrayContaining([
      WORKBENCH_NAVIGATION_OPEN_COMMAND, ASSISTANT_CHAT_SEND_MESSAGE_COMMAND, ASSISTANT_CONTEXT_SET_COMMAND
    ]))
    expect(manifest.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'upload_source_document', placement: 'row', transport: 'file' }),
      expect.objectContaining({ key: 'delete_document', placement: 'row' })
    ]))
  })

  it('returns the effective Case document view with customer-shared scope classification', async () => {
    const { provider, scope } = createProvider()
    const result = await provider.getViewData(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, {
      page: 1,
      pageSize: 20,
      parameters: {
        table: 'effective_documents',
        caseId,
        targetScope: 'customer_shared',
        sourceType: 'technical_agreement'
      }
    })
    expect(scope.listEffectiveSourceDocuments).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      page: 1,
      pageSize: 20,
      targetScope: 'customer_shared',
      sourceType: 'technical_agreement'
    }))
    expect(result).toMatchObject({
      items: [{ id: 'doc-shared', targetScope: 'customer_shared', sourceType: 'technical_agreement', chunkNum: 42 }],
      total: 1,
      meta: {
        targetScope: 'customer_shared',
        sourceType: 'technical_agreement',
        counts: { total: 3, scopes: { customer_shared: 2, case_specific: 1 } }
      }
    })
  })

  it('lists organization customers and filters Case options by the selected customer', async () => {
    const { provider, scope, caseProjects } = createProvider()
    const customers = await provider.getViewData(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, {
      parameters: { table: 'case_customers' }
    })
    const cases = await provider.getViewData(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, {
      page: 1,
      pageSize: 50,
      parameters: { table: 'case_scopes', customerCode: 'CUST-001' }
    })

    expect(scope.listCaseCustomers).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), 1, 20, undefined)
    expect(customers).toMatchObject({ items: [{ customerCode: 'CUST-001', caseCount: 1 }], meta: { hasMore: false } })
    expect(scope.listCaseScopes).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1' }),
      1,
      50,
      undefined,
      'CUST-001',
      undefined,
      [caseId]
    )
    expect(caseProjects.availableCaseIds).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }))
    expect(cases).toMatchObject({
      items: [{ id: caseId, customerCode: 'CUST-001' }],
      meta: { customerCode: 'CUST-001' }
    })
  })

  it('removes document data and actions when the Case Documents Feature is absent', async () => {
    const { provider, scope, operations } = createProvider()
    const restrictedContext = { ...context, capabilities: { features: [] } } as never

    const data = await provider.getViewData(restrictedContext, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, {
      parameters: { table: 'effective_documents', caseId }
    })
    const action = await provider.executeViewAction(restrictedContext, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'delete_document', {
      input: { caseId, knowledgebaseId: '22222222-2222-4222-8222-222222222222', documentId: 'doc-shared' }
    })

    expect(data).toMatchObject({ meta: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_CASE_DOCUMENTS_FEATURE] } })
    expect(action).toMatchObject({ success: false, data: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_CASE_DOCUMENTS_FEATURE] } })
    expect(scope.listEffectiveSourceDocuments).not.toHaveBeenCalled()
    expect(operations.deleteDocument).not.toHaveBeenCalled()
  })

  it('returns an empty document list when the Case knowledge folder scope is missing', async () => {
    const { provider, scope } = createProvider()
    scope.listEffectiveSourceDocuments.mockRejectedValue(
      new DomainRuleViolation('case_knowledge_scope_required', 'The Case knowledge folder scope must be initialized and active')
    )
    await expect(provider.getViewData(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, {
      parameters: { table: 'effective_documents', caseId }
    })).resolves.toMatchObject({
      items: [],
      total: 0,
      meta: { table: 'effective_documents', targetScope: 'all', sourceType: null }
    })
  })

  it('uploads through the governed intake service instead of browser-owned persistence', async () => {
    const { provider, intake } = createProvider()
    const result = await provider.executeViewFileAction(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'upload_source_document', {
      input: { caseId, expectedRevision: 3, targetScope: 'case_specific', sourceType: 'drawing', processor: 'default', changeSummary: 'Upload drawing', idempotencyKey: 'document-center-upload-1' }
    }, { buffer: Buffer.from('pdf'), originalname: 'CASE-001 drawing.pdf', mimetype: 'application/pdf' })
    expect(result).toMatchObject({ success: true, data: { documentId: 'doc-uploaded' } })
    expect(intake.uploadAndRegister).toHaveBeenCalledWith(expect.objectContaining({ caseId, targetScope: 'case_specific', sourceType: 'drawing', scope: expect.objectContaining({ tenantId: 'tenant-1' }) }))
  })

  it('retries processing only through the Case-scoped document operation', async () => {
    const { provider, operations } = createProvider()
    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'retry_document_processing', {
      input: { caseId, knowledgebaseId: '22222222-2222-4222-8222-222222222222', documentId: 'doc-shared' }
    })
    expect(result).toMatchObject({ success: true, data: { documentId: 'doc-shared', status: 'processing' } })
    expect(operations.retryProcessing).toHaveBeenCalledWith(expect.objectContaining({ caseId, documentId: 'doc-shared', scope: expect.objectContaining({ tenantId: 'tenant-1' }) }))
  })

  it('deletes only through the Case-scoped document operation', async () => {
    const { provider, operations } = createProvider()
    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'delete_document', {
      input: { caseId, knowledgebaseId: '22222222-2222-4222-8222-222222222222', documentId: 'doc-shared' }
    })
    expect(result).toMatchObject({ success: true, data: { documentId: 'doc-shared', deletedDocumentCount: 1 } })
    expect(operations.deleteDocument).toHaveBeenCalledWith(expect.objectContaining({ caseId, documentId: 'doc-shared', scope: expect.objectContaining({ tenantId: 'tenant-1' }) }))
  })
  it('paginates customer options and never exposes the sentinel row', async () => {
    const { provider, scope } = createProvider()
    scope.listCaseCustomers.mockResolvedValue([
      { customerCode: 'CUST-A', caseCount: 1, updatedAt: '' },
      { customerCode: 'CUST-B', caseCount: 1, updatedAt: '' }
    ])
    const result = await provider.getViewData(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, { page: 2, pageSize: 1, search: 'CUST', parameters: { table: 'case_customers' } })
    expect(scope.listCaseCustomers).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), 2, 1, 'CUST')
    expect(result).toMatchObject({ items: [{ customerCode: 'CUST-A' }], meta: { hasMore: true } })
    expect(result.items).toHaveLength(1)
  })

  it('restores only the selected Case and gates original file access by feature and purpose', async () => {
    const { provider, scope, operations } = createProvider()
    await provider.getViewData(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, { page: 1, pageSize: 1, parameters: { table: 'case_scopes', caseId } })
    expect(scope.listCaseScopes).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), 1, 1, undefined, undefined, caseId, [caseId])
    const request = { fileKey: 'opaque-file-key', targetId: caseId, purpose: 'preview' as const }
    await provider.resolveViewFile(context, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, request)
    expect(operations.originalFile).toHaveBeenCalledWith(caseId, request.fileKey, expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }), false)
    operations.originalFile.mockClear()
    await expect(provider.resolveViewFile({ ...context, capabilities: { features: [] } } as never, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, request)).rejects.toThrow('unavailable')
    expect(operations.originalFile).not.toHaveBeenCalled()
    const manifest = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)[0]
    expect(manifest.fileAccess).toEqual({ purposes: ['preview', 'download'] })
    expect(manifest.actions?.some((action) => action.key === 'prepare_and_start_extraction')).toBe(false)
  })

})
