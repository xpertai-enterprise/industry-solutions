import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import type { IXpertViewExtensionProvider } from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT, BOM_CASE_DOCUMENTS_FEATURE, BOM_COMMERCIAL_FEATURE,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, BOM_LIFECYCLE_FLOW_VIEW_KEY, BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_PBOM_LIBRARY_FEATURE, BOM_PBOM_LIBRARY_VIEW_KEY, BOM_QUOTATION_VIEW_KEY
} from '../constants'
import { BomDocumentStudioViewProvider } from './bom-document-studio-view.provider'
import { BomLifecycleDocumentCenterViewProvider } from './bom-lifecycle-document-center-view.provider'
import { BomLifecycleFlowViewProvider } from './bom-lifecycle-flow-view.provider'
import { BomNodeWorkbenchViewProvider } from './bom-node-workbench-view.provider'
import { BomPbomLibraryViewProvider } from './bom-pbom-library-view.provider'
import { BomQuotationViewProvider } from './bom-quotation-view.provider'
import { BOM_NODE_WORKBENCH_KEY } from './bom-node-workbench.constants'
import { assertPanel, publicEntry } from './public-workbench'
const visitor: XpertResolvedViewHostContext = {
  hostType: 'agent', hostId: 'assistant', tenantId: 'tenant', organizationId: 'org', userId: 'visitor', slots: [],
  hostState: { restricted: true, publicProjectId: 'project', publicWorkbenchOnly: true },
  capabilities: { features: [BOM_LIFECYCLE_WORKBENCH_FEATURE, BOM_COMMERCIAL_FEATURE, BOM_CASE_DOCUMENTS_FEATURE] }
}

// No member or administrator services are installed on this host.
const flow = Reflect.construct(BomLifecycleFlowViewProvider, [])
const providers: [string, IXpertViewExtensionProvider, string][] = [
  [BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, Reflect.construct(BomLifecycleDocumentCenterViewProvider, []), 'upload_source_document'],
  [BOM_LIFECYCLE_FLOW_VIEW_KEY, flow, 'create_case'],
  [BOM_NODE_WORKBENCH_KEY, new BomNodeWorkbenchViewProvider(flow), 'bind_master_data_context'],
  [BOM_PBOM_LIBRARY_VIEW_KEY, Reflect.construct(BomPbomLibraryViewProvider, []), 'set_pbom_status'],
  [BOM_QUOTATION_VIEW_KEY, Reflect.construct(BomQuotationViewProvider, []), 'lock_quotation_revision'],
  ['bom_lifecycle_contract_bom_studio', new BomDocumentStudioViewProvider(), 'lock_bom']
]

describe('anonymous project workbench', () => {
  it.each(providers)('publishes %s without member commands or downloads', async (key, provider, action) => {
    expect(await provider.supports(visitor)).toBe(true)
    const manifests = await provider.getViewManifests(visitor, AGENT_WORKBENCH_FIXED_SLOT)
    expect(manifests).toHaveLength(1)
    const [view] = manifests
    expect(view).toMatchObject({
      key, access: { publicVisitor: 'allow' }, actions: [], workbench: { menu: { enabled: true } },
      dataSource: { cache: { enabled: false } }
    })
    const entries = {
      [BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY]: 'bom-lifecycle-document-center',
      [BOM_LIFECYCLE_FLOW_VIEW_KEY]: 'bom-lifecycle-flow',
      [BOM_NODE_WORKBENCH_KEY]: 'bom-node-workbench',
      [BOM_PBOM_LIBRARY_VIEW_KEY]: 'bom-pbom-library',
      [BOM_QUOTATION_VIEW_KEY]: 'bom-quotation-workbench',
      bom_lifecycle_contract_bom_studio: 'bom-contract-bom-studio'
    }
    expect(view.view).toMatchObject({ component: { entry: entries[key] } })
    expect(view.fileAccess?.purposes).toEqual([BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, 'bom_lifecycle_contract_bom_studio'].includes(key) ? ['preview'] : undefined)
    expect(view.clientCommands).toBeUndefined()
    expect(view.hostEvents).toBeUndefined()
    await expect(provider.executeViewAction!(visitor, key, action, { input: {} })).resolves.toMatchObject({ success: false })
    if (provider.resolveViewFile) {
      await expect(provider.resolveViewFile(visitor, key, { purpose: 'download', fileKey: 'source', targetId: 'case' })).rejects.toThrow()
    }
    if (provider.executeViewFileAction) {
      await expect(provider.executeViewFileAction(visitor, key, action, { input: {} }, {
        buffer: Buffer.from('test'), originalname: 'test.pdf', mimetype: 'application/pdf', size: 4
      })).resolves.toMatchObject({ success: false })
    }
  })

  it.each(providers)('fails closed for an unbound %s', async (_key, provider) => {
    const unbound: XpertResolvedViewHostContext = {
      ...visitor, hostState: { restricted: true, publicWorkbenchOnly: true },
      runtimeScope: { projectId: 'client-supplied', conversationId: null, dataScopeKey: 'test',
        workspaceFiles: { catalog: 'projects', scopeId: 'client-supplied' } }
    }
    expect(await provider.getViewManifests(unbound, AGENT_WORKBENCH_FIXED_SLOT)).toEqual([])
  })

  it('limits native document reads to the bound case and excludes unrelated shared files', async () => {
    const caseId = '11111111-1111-4111-8111-111111111111'
    const projects = { assertCaseReadableInContext: jest.fn() }
    const knowledge = { listEffectiveSourceDocuments: jest.fn().mockResolvedValue({
      documents: [], total: 0, caseFolder: {}, sharedFolder: { folderPath: 'private' }
    }) }
    const files = { originalFile: jest.fn() }
    const provider = new BomLifecycleDocumentCenterViewProvider(
      knowledge as never, null!, null!, files as never, null!, null!, null!, null!, null!, null!, null!, projects as never
    )
    const parameters = { table: 'effective_documents', caseId, targetScope: 'customer_shared' }
    const result = await provider.getViewData(visitor, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, { parameters })
    expect(knowledge.listEffectiveSourceDocuments).toHaveBeenCalledWith(expect.objectContaining({
      caseId, projectOnly: true, targetScope: 'case_specific'
    }))
    expect(result.meta).not.toHaveProperty('sharedFolder')
    const request = { purpose: 'preview' as const, targetId: caseId, fileKey: 'file' }
    await provider.resolveViewFile(visitor, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, request)
    expect(files.originalFile).toHaveBeenCalledWith(caseId, 'file', expect.anything(), true)
    projects.assertCaseReadableInContext.mockRejectedValue(new Error('revoked'))
    await expect(provider.resolveViewFile(visitor, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, request)).rejects.toThrow('revoked')
    expect(files.originalFile).toHaveBeenCalledTimes(1)
  })

  it('keeps native Studio queries and reauthorizes each file against the project', async () => {
    const key = 'bom_lifecycle_contract_bom_studio'
    const caseId = '10000000-0000-4000-8000-000000000001'
    const projects = { assertCaseReadableInContext: jest.fn().mockImplementation(async (_, id) => {
      if (id !== caseId) throw new Error('case_project_mismatch')
    }) }
    const query = { assertRead: jest.fn(), assertStudioCase: jest.fn(), bootstrap: jest.fn().mockResolvedValue({ products: [] }) }
    const sources = { originalFile: jest.fn().mockResolvedValue({ fileName: 'test.pdf' }) }
    const studio = Reflect.construct(BomDocumentStudioViewProvider, [null, null, query, sources, null, null, projects])
    const parameters = { table: 'studio_bootstrap' }
    await expect(studio.getViewData(visitor, key, { selectionId: caseId, parameters })).resolves.toMatchObject({ bootstrap: { products: [] } })
    await expect(studio.getViewData(visitor, key, { selectionId: 'other', parameters })).rejects.toThrow('case_project_mismatch')
    expect(query.bootstrap).toHaveBeenCalledTimes(1)
    const preview = { purpose: 'preview', fileKey: 'file', targetId: caseId }
    await expect(studio.resolveViewFile(visitor, key, preview)).resolves.toEqual({ fileName: 'test.pdf' })
    projects.assertCaseReadableInContext.mockRejectedValueOnce(new Error('revoked'))
    await expect(studio.resolveViewFile(visitor, key, preview)).rejects.toThrow('revoked')
    expect(sources.originalFile).toHaveBeenCalledTimes(1)
    expect(() => assertPanel(visitor, key, 'nodes')).toThrow()
    expect(() => publicEntry(visitor, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'flow', { isolation: 'iframe', entry: 'bom-node-workbench' })).toThrow()
  })

  it('preserves the contracted studio as the initial view and respects the published features', async () => {
    const listed = async (context: XpertResolvedViewHostContext) =>
      (await Promise.all(providers.map(([, provider]) => provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)))).flat()
    const views = await listed(visitor)
    expect(views.filter(view => view.workbench?.openMode === 'auto').map(view => view.key)).toEqual(['bom_lifecycle_contract_bom_studio'])
    const limited = await listed({ ...visitor, capabilities: { features: [BOM_LIFECYCLE_WORKBENCH_FEATURE] } })
    expect(limited.map(view => view.key)).toEqual([BOM_LIFECYCLE_FLOW_VIEW_KEY, BOM_NODE_WORKBENCH_KEY, BOM_PBOM_LIBRARY_VIEW_KEY, 'bom_lifecycle_contract_bom_studio'])
    const elevated = { ...visitor, capabilities: { features: [...visitor.capabilities!.features!, BOM_PBOM_LIBRARY_FEATURE] } }
    const pbom = providers.find(([key]) => key === BOM_PBOM_LIBRARY_VIEW_KEY)![1]
    await expect(pbom.executeViewAction!(elevated, BOM_PBOM_LIBRARY_VIEW_KEY, 'import_pbom_workbook', { input: {} })).resolves.toMatchObject({ success: false })
  })
})
