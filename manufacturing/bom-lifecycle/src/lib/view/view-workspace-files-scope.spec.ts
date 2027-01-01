jest.mock('../application/core/master-data-access', () => ({
  canManageMasterData: () => true,
  assertMasterDataManage: () => undefined
}))

import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import {
  AssistantTaskRuntimeCapability,
  KnowledgebaseDocumentsRuntimeCapability,
  WorkspaceFilesRuntimeCapability,
  type WorkspaceFileScope,
  type WorkspacePortableFileReference
} from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../assistant/assistant-role.constants'
import {
  BOM_CASE_OPERATIONS_FEATURE,
  BOM_CASE_OPERATIONS_VIEW_KEY,
  BOM_COMMERCIAL_FEATURE,
  BOM_CONTRACT_VIEW_KEY,
  BOM_FULFILLMENT_FEATURE,
  BOM_MATERIAL_CATALOG_FEATURE,
  BOM_MATERIAL_CATALOG_VIEW_KEY,
  BOM_MATERIAL_PRICE_VIEW_KEY,
  BOM_OPERATIONS_ANALYTICS_FEATURE,
  BOM_OPERATIONS_DASHBOARD_VIEW_KEY,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_QUOTATION_VIEW_KEY,
  BOM_SUPER_BOM_VIEW_KEY
} from '../constants'
import { CaseDocumentOperationsService } from '../application/nodes/source-package/case-document-operations.service'
import { DocumentSourceService } from '../document-bom/runtime/document-source.service'
import { CaseOperationsViewProvider } from '../operations/view/case-operations-view.provider'
import { OperationsDashboardViewProvider } from '../operations/view/operations-dashboard-view.provider'
import { BomFulfillmentDocumentViewProvider } from './bom-fulfillment-document-view.provider'
import { BomMaterialCatalogViewProvider } from './bom-material-catalog-view.provider'
import { BomMaterialPriceViewProvider } from './bom-material-price-view.provider'
import { BomPbomLibraryViewProvider } from './bom-pbom-library-view.provider'
import { BomQuotationViewProvider } from './bom-quotation-view.provider'
import { BomSuperBomViewProvider } from './bom-super-bom-view.provider'

const SCOPE_CATALOG_ERROR = 'Workspace 文件 catalog 不属于当前执行范围。'
const TENANT_ID = 'tenant-1'
const ORG_ID = 'org-1'
const USER_ID = 'user-1'
const HOST_AGENT_ID = 'xpert-agent-1'
const PROJECT_ID = 'proj-case-1'
const KB_ID = '22222222-2222-4222-8222-222222222222'
const CASE_ID = '10000000-0000-4000-8000-000000000002'
const SOURCE_ID = '10000000-0000-4000-8000-000000000001'
const VERSION_ID = '30000000-0000-4000-8000-000000000003'
const TRIAL_ID = '40000000-0000-4000-8000-000000000004'

type BoundScope = {
  tenantId?: string
  organizationId?: string
  userId?: string
  catalog: 'projects' | 'xperts' | 'user-xperts' | 'users'
  scopeId: string
  projectId?: string
  xpertId?: string
  isolateByUser: boolean
}

function normalize(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** Faithful model of Xpert 3.44.4 workspace-files-runtime-scope.ts + workspaceFilesView. */
function bindViewWorkspaceScope(context: XpertResolvedViewHostContext): BoundScope {
  const tenantId = normalize(context.tenantId)
  const organizationId = normalize(context.organizationId)
  const userId = normalize(context.userId)
  const projectId = context.hostType === 'project'
    ? normalize(context.hostId)
    : normalize(context.runtimeScope?.projectId)
  const xpertId = context.hostType === 'agent' ? normalize(context.hostId) : undefined
  const runtimeCatalog = normalize(context.runtimeScope?.workspaceFiles?.catalog)

  if (runtimeCatalog === 'users') {
    if (!userId || projectId || xpertId) throw new Error('Personal MCP files require an authenticated user and no Project or Xpert binding.')
    return { tenantId, organizationId, userId, catalog: 'users', scopeId: userId, isolateByUser: false }
  }
  if (projectId) {
    return { tenantId, organizationId, userId, catalog: 'projects', scopeId: projectId, projectId, xpertId, isolateByUser: false }
  }
  if (!xpertId) throw new Error('Missing Xpert or Project scope in view context')
  const catalog = runtimeCatalog === 'user-xperts' ? 'user-xperts' : 'xperts'
  return { tenantId, organizationId, userId, catalog, scopeId: xpertId, xpertId, isolateByUser: catalog === 'user-xperts' }
}

function assertScopedInput(input: WorkspaceFileScope, bound: BoundScope) {
  const requestedCatalog = normalize(input.catalog)
  if (requestedCatalog && requestedCatalog !== bound.catalog) {
    throw new Error(SCOPE_CATALOG_ERROR)
  }
  const requestedScopeId = normalize(input.scopeId)
  if (requestedScopeId && requestedScopeId !== bound.scopeId) {
    throw new Error('Workspace file scopeId is outside the current execution scope')
  }
  const requestedProjectId = normalize(input.projectId)
  const requestedXpertId = normalize(input.xpertId)
  if (
    (requestedProjectId && requestedProjectId !== bound.projectId) ||
    (requestedXpertId && requestedXpertId !== bound.xpertId) ||
    (typeof input.isolateByUser === 'boolean' && input.isolateByUser !== bound.isolateByUser) ||
    normalize(input.knowledgeId) ||
    normalize(input.rootId) ||
    (bound.catalog !== 'projects' && requestedProjectId)
  ) {
    throw new Error('Workspace file scope is outside the current execution scope')
  }
  return { ...input, ...bound }
}

function createScopedViewWorkspaceFiles(context: XpertResolvedViewHostContext, initialFiles: Record<string, Buffer> = {}) {
  const bound = bindViewWorkspaceScope(context)
  const store = new Map<string, Buffer>(Object.entries(initialFiles))
  const calls: Array<{ op: string; input: Record<string, unknown> }> = []
  const api = {
    scope: Object.freeze({ ...bound }),
    uploadBuffer: jest.fn(async (input: WorkspaceFileScope & { folder?: string; originalName?: string; mimeType?: string; buffer: Buffer }) => {
      calls.push({ op: 'uploadBuffer', input: { ...input, buffer: undefined } })
      const scoped = assertScopedInput(input, bound)
      const filePath = `${input.folder ? `${input.folder}/` : ''}${input.originalName ?? 'file'}`
      store.set(filePath, input.buffer)
      return { name: input.originalName ?? 'file', filePath, workspacePath: filePath, mimeType: input.mimeType, size: input.buffer.length, catalog: scoped.catalog, scopeId: scoped.scopeId }
    }),
    resolveFile: jest.fn(async (input: WorkspaceFileScope & { filePath: string }) => {
      calls.push({ op: 'resolveFile', input: { ...input } })
      const scoped = assertScopedInput(input, bound)
      const buf = store.get(input.filePath)
      return { name: input.filePath.slice(input.filePath.lastIndexOf('/') + 1), filePath: input.filePath, workspacePath: input.filePath, size: buf?.length ?? 1024, mimeType: 'application/octet-stream', catalog: scoped.catalog, scopeId: scoped.scopeId }
    }),
    readBuffer: jest.fn(async (input: WorkspaceFileScope & { filePath: string }) => {
      calls.push({ op: 'readBuffer', input: { ...input } })
      assertScopedInput(input, bound)
      const buffer = store.get(input.filePath)
      if (!buffer) throw new Error('File not found')
      return { buffer, size: buffer.length, filePath: input.filePath }
    }),
    understandFile: jest.fn(async (input: WorkspaceFileScope & { filePath: string }) => {
      calls.push({ op: 'understandFile', input: { ...input } })
      assertScopedInput(input, bound)
      return { id: 'u-1', fileId: 'f-1', fileAssetId: 'fa-1', storageFileId: 'sf-1' }
    })
  }
  return { api, bound, calls, store }
}

function assertValidHostPortableFileReference(ref: WorkspacePortableFileReference, expectedCatalog?: string) {
  expect(ref.source).toBe('platform.workspace.files')
  expect(ref.filePath).toBeTruthy()
  if (expectedCatalog) expect(ref.catalog).toBe(expectedCatalog)
  if (ref.catalog === 'knowledges') {
    expect(ref.knowledgeId).toBeTruthy()
    expect(ref.scopeId).toBe(ref.knowledgeId)
    expect(ref.xpertId).toBeUndefined()
    expect(ref.projectId).toBeUndefined()
    expect((ref as Record<string, unknown>)['agentKey']).toBeUndefined()
    expect((ref as Record<string, unknown>)['conversationId']).toBeUndefined()
  } else if (ref.catalog === 'projects') {
    expect(ref.projectId).toBeTruthy()
    expect(ref.scopeId).toBe(ref.projectId)
  } else if (ref.catalog === 'xperts' || ref.catalog === 'user-xperts') {
    expect(ref.xpertId).toBeTruthy()
    expect(ref.scopeId).toBe(ref.xpertId)
    expect(ref.isolateByUser).toBe(ref.catalog === 'user-xperts')
  }
}

function makeRegistry(entries: Array<[unknown, unknown]>) {
  const map = new Map(entries)
  return {
    get: (token: unknown) => map.get(token),
    require: (token: unknown) => {
      if (!map.has(token)) throw new Error(`Missing capability: ${String(token)}`)
      return map.get(token)
    }
  }
}

function projectAgentContext(features: string[], agentKey?: string): XpertResolvedViewHostContext {
  return {
    hostType: 'agent',
    hostId: HOST_AGENT_ID,
    tenantId: TENANT_ID,
    organizationId: ORG_ID,
    userId: USER_ID,
    locale: 'zh-Hans',
    slots: [],
    capabilities: { features },
    hostState: agentKey ? { agent: { key: agentKey } } : undefined,
    runtimeScope: {
      projectId: PROJECT_ID,
      conversationId: null,
      dataScopeKey: `projects:${PROJECT_ID}`,
      workspaceFiles: { catalog: 'projects', scopeId: PROJECT_ID }
    }
  }
}

function agentContext(features: string[], catalog: 'xperts' | 'user-xperts' = 'xperts', agentKey?: string): XpertResolvedViewHostContext {
  return {
    hostType: 'agent',
    hostId: HOST_AGENT_ID,
    tenantId: TENANT_ID,
    organizationId: ORG_ID,
    userId: USER_ID,
    locale: 'zh-Hans',
    slots: [],
    capabilities: { features },
    hostState: agentKey ? { agent: { key: agentKey } } : undefined,
    runtimeScope: {
      projectId: null,
      conversationId: null,
      dataScopeKey: `${catalog}:${HOST_AGENT_ID}`,
      workspaceFiles: { catalog, scopeId: HOST_AGENT_ID }
    }
  }
}

describe('Shift-left host contract: View WorkspaceFilesRuntimeCapability execution scope', () => {
  it('1. DocumentSourceService.originalFile does not call View-scoped WorkspaceFiles for catalog=knowledges', async () => {
    const context = projectAgentContext(['bom_lifecycle.workbench'])
    const ws = createScopedViewWorkspaceFiles(context)
    const source = { id: SOURCE_ID, caseId: CASE_ID, knowledgebaseId: KB_ID, knowledgeDocumentId: 'doc-1', snapshotRevision: 'rev-1', contentHash: 'h-1', name: 'CONTRACT.pdf' }
    const store = {
      requireCase: jest.fn().mockResolvedValue({}),
      dataSource: { manager: {}, getRepository: () => ({ findOne: jest.fn().mockResolvedValue(source) }) }
    }
    const knowledge = { requireSourceDocumentReference: jest.fn().mockResolvedValue(source) }
    const docsApi = {
      getDocumentStatus: jest.fn().mockResolvedValue({
        documents: [{ id: 'doc-1', filePath: 'uploads/contract.pdf', name: 'CONTRACT.pdf', mimeType: 'application/pdf', size: 2048 }]
      })
    }
    const service = new DocumentSourceService(
      store as never,
      knowledge as never,
      makeRegistry([
        [KnowledgebaseDocumentsRuntimeCapability, docsApi],
        [WorkspaceFilesRuntimeCapability, ws.api]
      ]) as never
    )
    const resource = await service.originalFile(
      { scope: { tenantId: TENANT_ID, organizationId: ORG_ID, userId: USER_ID, xpertId: HOST_AGENT_ID, agentKey: 'Agent_BomEngineer', conversationId: 'conv-1' }, agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.workbench'], surface: 'view' },
      CASE_ID,
      JSON.stringify({ sourceId: SOURCE_ID, revision: 'rev-1' })
    )
    expect(ws.api.resolveFile).not.toHaveBeenCalled()
    assertValidHostPortableFileReference(resource.reference, 'knowledges')
    expect(resource).toMatchObject({ fileName: 'CONTRACT.pdf', mimeType: 'application/pdf', size: 2048 })
  })

  it('2. CaseDocumentOperationsService.originalFile does not call View-scoped WorkspaceFiles for catalog=knowledges', async () => {
    const context = projectAgentContext(['bom_lifecycle.workbench'])
    const ws = createScopedViewWorkspaceFiles(context)
    const knowledge = { requireSourceDocumentReference: jest.fn().mockResolvedValue({ knowledgebaseId: KB_ID, knowledgeDocumentId: 'doc-2' }) }
    const docsApi = {
      getDocumentStatus: jest.fn().mockResolvedValue({
        documents: [{ id: 'doc-2', version: 3, filePath: 'uploads/spec.pdf', name: 'SPEC.pdf', mimeType: 'application/pdf', size: 4096 }]
      })
    }
    const service = new CaseDocumentOperationsService(
      knowledge as never,
      makeRegistry([
        [KnowledgebaseDocumentsRuntimeCapability, docsApi],
        [WorkspaceFilesRuntimeCapability, ws.api]
      ]) as never
    )
    const resource = await service.originalFile(
      CASE_ID,
      JSON.stringify({ knowledgebaseId: KB_ID, documentId: 'doc-2', version: 3 }),
      { tenantId: TENANT_ID, organizationId: ORG_ID, userId: USER_ID, xpertId: HOST_AGENT_ID, agentKey: 'Agent_BomEngineer', conversationId: 'conv-1' }
    )
    expect(ws.api.resolveFile).not.toHaveBeenCalled()
    assertValidHostPortableFileReference(resource.reference, 'knowledges')
    expect(resource).toMatchObject({ fileName: 'SPEC.pdf', mimeType: 'application/pdf', size: 4096 })
  })

  it.each([
    ['projects', projectAgentContext([BOM_FULFILLMENT_FEATURE])],
    ['xperts', agentContext([BOM_FULFILLMENT_FEATURE], 'xperts')],
    ['user-xperts', agentContext([BOM_FULFILLMENT_FEATURE], 'user-xperts')]
  ] as const)('3. BomFulfillmentDocumentViewProvider obeys %s scope on export and resolveViewFile', async (expectedCatalog, context) => {
    const ws = createScopedViewWorkspaceFiles(context)
    const fulfillment = { getWorkbench: jest.fn().mockResolvedValue({ case: { id: CASE_ID } }) }
    const documents = { export: jest.fn().mockResolvedValue({ buffer: Buffer.from('docx'), fileName: 'contract.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }) }
    const provider = new BomFulfillmentDocumentViewProvider(
      fulfillment as never,
      documents as never,
      {} as never,
      makeRegistry([[WorkspaceFilesRuntimeCapability, ws.api]]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_CONTRACT_VIEW_KEY, 'export_document', { input: { caseId: CASE_ID } })
    expect(exported.success).toBe(true)
    const fileKey = (exported.data as { file: { fileKey: string } }).file.fileKey
    const resolved = await provider.resolveViewFile(context, BOM_CONTRACT_VIEW_KEY, { purpose: 'preview', fileKey })
    assertValidHostPortableFileReference(resolved.reference, expectedCatalog)
  })

  it('4. BomQuotationViewProvider obeys project scope on export and resolveViewFile', async () => {
    const context = projectAgentContext([BOM_COMMERCIAL_FEATURE])
    const ws = createScopedViewWorkspaceFiles(context)
    const commercial = {
      getWorkbench: jest.fn().mockResolvedValue({
        case: { caseNo: 'C-1', title: 'T', customerCode: 'CUST' },
        quotation: { customerName: 'ACME', quotationNo: 'Q-1', revision: 1, status: 'draft', currency: 'CNY', validUntil: '', subtotalAmount: 1, taxRate: 0.13, taxAmount: 0.13, totalAmount: 1.13, lines: [] },
        costing: { revision: 1, status: 'locked', lockedAt: '', materialCost: 1, scrapCost: 0, manufacturingCost: 0, salesCost: 0, totalCost: 1, targetGrossMarginRate: 0.2, assumptions: {}, analysisLines: [] }
      })
    }
    const excel = { export: jest.fn().mockResolvedValue({ buffer: Buffer.from('xlsx'), fileName: 'quote.xlsx' }) }
    const provider = new BomQuotationViewProvider(
      commercial as never,
      {} as never,
      {} as never,
      excel as never,
      makeRegistry([[WorkspaceFilesRuntimeCapability, ws.api]]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_QUOTATION_VIEW_KEY, 'export_quotation_excel', { input: { caseId: CASE_ID } })
    expect(exported.success).toBe(true)
    const fileKey = (exported.data as { file: { fileKey: string } }).file.fileKey
    const resolved = await provider.resolveViewFile(context, BOM_QUOTATION_VIEW_KEY, { purpose: 'download', fileKey })
    assertValidHostPortableFileReference(resolved.reference, 'projects')
  })

  it.each([
    ['xperts', agentContext(['bom_lifecycle.super_bom'], 'xperts')],
    ['user-xperts', agentContext(['bom_lifecycle.super_bom'], 'user-xperts')],
    ['projects', projectAgentContext(['bom_lifecycle.super_bom'])]
  ] as const)('5. BomSuperBomViewProvider obeys %s scope across export, upload, preview, and drawing trial', async (expectedCatalog, context) => {
    const ws = createScopedViewWorkspaceFiles(context, {
      [`runtime/super-bom/drawing-rule-trials/${TRIAL_ID}.json`]: Buffer.from(JSON.stringify({ status: 'matched', message: 'ok' }), 'utf8')
    })
    const service = { getVersion: jest.fn().mockResolvedValue({ id: VERSION_ID }) }
    const imports = { exportPackage: jest.fn().mockResolvedValue({ buffer: Buffer.from('zip'), fileName: 'sbom.zip' }) }
    const assistantTask = { startTask: jest.fn().mockResolvedValue({ status: 'queued', taskId: 't-1' }) }
    const provider = new BomSuperBomViewProvider(
      service as never,
      imports as never,
      makeRegistry([
        [WorkspaceFilesRuntimeCapability, ws.api],
        [AssistantTaskRuntimeCapability, assistantTask]
      ]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_SUPER_BOM_VIEW_KEY, 'export_super_bom_package', { input: { versionId: VERSION_ID } })
    expect(exported.success).toBe(true)
    const exportKey = (exported.data as { file: { fileKey: string } }).file.fileKey
    assertValidHostPortableFileReference((await provider.resolveViewFile(context, BOM_SUPER_BOM_VIEW_KEY, { purpose: 'download', fileKey: exportKey })).reference, expectedCatalog)

    const uploaded = await provider.executeViewFileAction(
      context,
      BOM_SUPER_BOM_VIEW_KEY,
      'upload_super_bom_drawing_source',
      { input: { versionId: VERSION_ID, featureKey: 'outer_diameter' } },
      { buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]), originalname: 'drawing.png', mimetype: 'image/png', size: 4 }
    )
    expect(uploaded.success).toBe(true)
    const drawingKey = (uploaded.data as { file: { fileKey: string } }).file.fileKey
    assertValidHostPortableFileReference((await provider.resolveViewFile(context, BOM_SUPER_BOM_VIEW_KEY, { purpose: 'preview', fileKey: drawingKey })).reference, expectedCatalog)

    const trialStart = await provider.executeViewAction(context, BOM_SUPER_BOM_VIEW_KEY, 'run_super_bom_drawing_rule_trial', {
      input: {
        operation: 'start',
        versionId: VERSION_ID,
        featureKey: 'outer_diameter',
        sourceFile: { fileKey: drawingKey, name: 'drawing.png', mimeType: 'image/png' },
        rule: { scope: 'front', reference: 'axis', target: 'shaft', measurement: 'diameter', unit: 'mm' }
      }
    })
    expect(trialStart.success).toBe(true)
    const trialStatus = await provider.executeViewAction(context, BOM_SUPER_BOM_VIEW_KEY, 'run_super_bom_drawing_rule_trial', {
      input: { operation: 'status', trialId: TRIAL_ID, task: { taskId: 't-1' } }
    })
    expect(trialStatus.success).toBe(true)
    expect((trialStatus.data as { status?: string }).status).toBe('matched')
  })

  it.each([
    ['projects', projectAgentContext(['bom_lifecycle.pbom_library'])],
    ['user-xperts', agentContext(['bom_lifecycle.pbom_library'], 'user-xperts')]
  ] as const)('6. BomPbomLibraryViewProvider obeys %s scope on template export and resolveViewFile', async (expectedCatalog, context) => {
    const ws = createScopedViewWorkspaceFiles(context)
    const workbooks = { createTemplate: jest.fn().mockReturnValue({ buffer: Buffer.from('xlsx'), fileName: 'pbom-template.xlsx' }) }
    const provider = new BomPbomLibraryViewProvider(
      {} as never,
      workbooks as never,
      {} as never,
      {} as never,
      makeRegistry([[WorkspaceFilesRuntimeCapability, ws.api]]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_PBOM_LIBRARY_VIEW_KEY, 'download_pbom_template', { input: {} })
    expect(exported.success).toBe(true)
    const fileKey = (exported.data as { file: { fileKey: string } }).file.fileKey
    assertValidHostPortableFileReference((await provider.resolveViewFile(context, BOM_PBOM_LIBRARY_VIEW_KEY, { purpose: 'download', fileKey })).reference, expectedCatalog)
  })

  it('7. BomMaterialPriceViewProvider obeys project scope on template export and resolveViewFile', async () => {
    const context = projectAgentContext(['bom_lifecycle.material_prices'])
    const ws = createScopedViewWorkspaceFiles(context)
    const prices = { createTemplate: jest.fn().mockReturnValue({ buffer: Buffer.from('xlsx'), fileName: 'price-template.xlsx' }) }
    const provider = new BomMaterialPriceViewProvider(
      prices as never,
      makeRegistry([[WorkspaceFilesRuntimeCapability, ws.api]]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_MATERIAL_PRICE_VIEW_KEY, 'download_price_template', { input: {} })
    expect(exported.success).toBe(true)
    const fileKey = (exported.data as { file: { fileKey: string } }).file.fileKey
    assertValidHostPortableFileReference((await provider.resolveViewFile(context, BOM_MATERIAL_PRICE_VIEW_KEY, { purpose: 'download', fileKey })).reference, 'projects')
  })

  it('8. BomMaterialCatalogViewProvider obeys project scope on template export and resolveViewFile', async () => {
    const context = projectAgentContext([BOM_MATERIAL_CATALOG_FEATURE])
    const ws = createScopedViewWorkspaceFiles(context)
    const provider = new BomMaterialCatalogViewProvider(
      {} as never,
      makeRegistry([[WorkspaceFilesRuntimeCapability, ws.api]]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_MATERIAL_CATALOG_VIEW_KEY, 'download_catalog_template', { input: {} })
    expect(exported.success).toBe(true)
    const fileKey = (exported.data as { fileKey: string }).fileKey
    assertValidHostPortableFileReference((await provider.resolveViewFile(context, BOM_MATERIAL_CATALOG_VIEW_KEY, { purpose: 'download', fileKey })).reference, 'projects')
  })

  it('9. CaseOperationsViewProvider obeys project scope on CSV export and resolveViewFile', async () => {
    const context = projectAgentContext([BOM_CASE_OPERATIONS_FEATURE], BOM_LIFECYCLE_AGENT_KEYS.caseOperationsManager)
    const ws = createScopedViewWorkspaceFiles(context)
    const operations = { list: jest.fn().mockResolvedValue({ items: [] }), toCsv: jest.fn().mockReturnValue('a,b\n1,2') }
    const provider = new CaseOperationsViewProvider(
      operations as never,
      {} as never,
      makeRegistry([[WorkspaceFilesRuntimeCapability, ws.api]]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_CASE_OPERATIONS_VIEW_KEY, 'export_case_operations_csv', { input: {} })
    expect(exported.success).toBe(true)
    const fileKey = (exported.data as { file: { fileKey: string } }).file.fileKey
    assertValidHostPortableFileReference((await provider.resolveViewFile(context, BOM_CASE_OPERATIONS_VIEW_KEY, { purpose: 'download', fileKey })).reference, 'projects')
  })

  it('10. OperationsDashboardViewProvider obeys project scope on CSV export and resolveViewFile', async () => {
    const context = projectAgentContext([BOM_OPERATIONS_ANALYTICS_FEATURE], BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst)
    const ws = createScopedViewWorkspaceFiles(context)
    const operations = { list: jest.fn().mockResolvedValue({ items: [] }), toCsv: jest.fn().mockReturnValue('a,b\n1,2') }
    const provider = new OperationsDashboardViewProvider(
      operations as never,
      {} as never,
      makeRegistry([[WorkspaceFilesRuntimeCapability, ws.api]]) as never
    )
    const exported = await provider.executeViewAction(context, BOM_OPERATIONS_DASHBOARD_VIEW_KEY, 'export_case_operations_csv', {
      input: { from: '2026-12-01T00:00:00.000Z', to: '2026-12-28T00:00:00.000Z' }
    })
    expect(exported.success).toBe(true)
    const fileKey = (exported.data as { file: { fileKey: string } }).file.fileKey
    assertValidHostPortableFileReference((await provider.resolveViewFile(context, BOM_OPERATIONS_DASHBOARD_VIEW_KEY, { purpose: 'download', fileKey })).reference, 'projects')
  })
})
