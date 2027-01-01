import { ProcurementQuoteComparisonViewProvider } from './purchase-quote-comparison-view.provider.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PURCHASE_QUOTE_COMPARISON_FEATURE,
  PURCHASE_QUOTE_COMPARISON_PROVIDER_KEY,
  PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY,
  PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
  AGENT_WORKBENCH_SLOT,
} from './constants.js'
import { describe, expect, it, vi } from 'vitest'
import { ProjectAccessRuntimeCapability } from '@xpert-ai/plugin-sdk'

const assistantContext = (runtimeScope?: { projectId?: string }) => ({
  tenantId: 'tenant-1',
  organizationId: 'organization-1',
  userId: 'user-1',
  hostType: 'agent' as const,
  hostId: 'assistant-1',
  ...(runtimeScope ? { runtimeScope } : {}),
  slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' as const }]
})

describe('ProcurementQuoteComparisonViewProvider', () => {
  const remoteSource = readFileSync(join(process.cwd(), 'remote/main.tsx'), 'utf8')

  const createService = () => ({
    getWorkbenchData: vi.fn(),
    createComparisonCase: vi.fn(),
    createCaseFromRequirementDocument: vi.fn(),
    registerSourceDocument: vi.fn(),
    startRequirementParse: vi.fn(),
    startSupplierQuoteParseBatch: vi.fn(),
    prepareRequirementParseChatMessage: vi.fn(),
    prepareSupplierQuoteParseMessages: vi.fn(),
    markParseMessageDispatched: vi.fn(),
    deleteComparisonCase: vi.fn()
  })

  it('does not publish the Procurement Workbench from a Project host', () => {
    const provider = new ProcurementQuoteComparisonViewProvider(createService())
    const context = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      hostType: 'project' as const,
      hostId: 'project-1',
      slots: [{ key: 'detail.sections', mode: 'sections' as const }]
    }

    expect(provider.supports(context)).toBe(false)
    expect(provider.getViewManifests(context, 'detail.sections')).toEqual([])
    expect(provider.getViewManifests(context, 'project.workbench')).toEqual([])
  })

  it('publishes the Procurement Workbench in the Assistant Workbench slot', () => {
    const provider = new ProcurementQuoteComparisonViewProvider(createService())
    const context = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      userId: 'user-1',
      hostType: 'agent' as const,
      hostId: 'xpert-1',
      slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' as const }]
    }

    const manifests = provider.getViewManifests(context, AGENT_WORKBENCH_SLOT)
    expect(provider.supports(context)).toBe(true)
    expect(manifests).toHaveLength(1)
    expect(manifests[0]).toMatchObject({
      hostType: 'agent',
      slot: AGENT_WORKBENCH_SLOT,
      key: PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      workbench: { openMode: 'auto', menu: { enabled: true } }
    })
    expect(manifests[0].source.provider).toBe(PURCHASE_QUOTE_COMPARISON_PROVIDER_KEY)
    expect(manifests[0].activation?.requiredFeatures).toEqual([PURCHASE_QUOTE_COMPARISON_FEATURE])
    expect(manifests[0].view.type).toBe('remote_component')
  })

  it('uses the Project runtime scope while the Assistant owns the host', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    await provider.getViewData(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        runtimeScope: { projectId: 'project-1' },
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {}
    )

    expect(service.getWorkbenchData).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'xpert-1', projectId: 'project-1' }),
      expect.any(Object)
    )
  })

  it('publishes the complete Purchase module catalog with every Workbench data response', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const data = await provider.getViewData(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {}
    )

    expect(data.meta?.workbench?.schemaVersion).toBe('purchase.workbench.v1')
    expect(data.meta?.workbench?.modules.map((module: { key: string }) => module.key)).toEqual([
      'requests',
      'sourcing',
      'agreements',
      'orders',
      'receiving',
      'invoicing',
      'finance',
      'exceptions',
      'evidence',
      'analytics'
    ])
    expect(data.meta?.workbench?.scenarios).toHaveLength(6)
    expect(data.meta?.projectId).toBeNull()
  })

  it('publishes compatible platform Projects for the Purchase selector', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const access = {
      listReadable: vi.fn().mockResolvedValue([
        {
          projectId: 'purchase-project-1',
          name: '办公设备采购',
          applicationKey: '@xpert-ai/plugin-purchase:purchase',
          projectTypeKey: 'procurement-case'
        },
        {
          projectId: 'other-project',
          name: '销售项目',
          applicationKey: '@xpert-ai/plugin-sales:sales',
          projectTypeKey: 'sales-case'
        },
        {
          projectId: 'purchase-project-2',
          name: '办公耗材采购',
          applicationKey: '@xpert-ai/plugin-purchase:purchase',
          projectTypeKey: 'procurement-case'
        }
      ])
    }
    const capabilities = {
      get: vi.fn((key: { id: string }) => key.id === ProjectAccessRuntimeCapability.id ? access : undefined)
    }
    const provider = new ProcurementQuoteComparisonViewProvider(service, capabilities as never)

    const data = await provider.getViewData(
      {
        ...assistantContext({ projectId: 'purchase-project-1' }),
        runtimeScope: {
          projectId: 'purchase-project-1',
          conversationId: 'conversation-1',
          project: { id: 'purchase-project-1', name: '办公设备采购', status: 'active' },
          dataScopeKey: 'project:purchase-project-1',
          workspaceFiles: { catalog: 'projects', scopeId: 'purchase-project-1' }
        }
      } as never,
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {}
    )

    expect(access.listReadable).toHaveBeenCalledWith({
      actor: { tenantId: 'tenant-1', organizationId: 'organization-1', userId: 'user-1' }
    })
    expect(data.meta?.projectId).toBe('purchase-project-1')
    expect(data.meta?.projectOptions).toEqual([
      { id: 'purchase-project-1', name: '办公设备采购' },
      { id: 'purchase-project-2', name: '办公耗材采购' }
    ])
  })

  it('keeps the current Project visible when the optional project directory is unavailable', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const data = await provider.getViewData(
      {
        ...assistantContext({ projectId: 'purchase-project-1' }),
        runtimeScope: {
          projectId: 'purchase-project-1',
          conversationId: null,
          project: {
            id: 'purchase-project-1',
            name: '当前采购项目',
            status: 'active',
            applicationKey: '@xpert-ai/plugin-purchase:purchase',
            projectTypeKey: 'procurement-case'
          },
          dataScopeKey: 'project:purchase-project-1',
          workspaceFiles: { catalog: 'projects', scopeId: 'purchase-project-1' }
        }
      } as never,
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {}
    )

    expect(data.meta?.projectOptions).toEqual([{ id: 'purchase-project-1', name: '当前采购项目' }])
  })

  it('resolves the restricted project workbench context from the platform public project state', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const access = {
      listReadable: vi.fn().mockResolvedValue([
        {
          projectId: 'purchase-project-1',
          name: '受限项目采购',
          applicationKey: '@xpert-ai/plugin-purchase:purchase',
          projectTypeKey: 'procurement-case'
        },
        {
          projectId: 'purchase-project-2',
          name: '另一采购项目',
          applicationKey: '@xpert-ai/plugin-purchase:purchase',
          projectTypeKey: 'procurement-case'
        }
      ])
    }
    const capabilities = {
      get: vi.fn((key: { id: string }) => key.id === ProjectAccessRuntimeCapability.id ? access : undefined)
    }
    const provider = new ProcurementQuoteComparisonViewProvider(service, capabilities as never)

    const data = await provider.getViewData(
      {
        ...assistantContext(),
        // Restricted project workbench contexts expose only the platform's
        // authorized public project marker, without runtimeScope.project.
        hostState: {
          publicProjectId: 'purchase-project-1',
          publicProjectName: '受限项目采购',
          publicProjectOptions: [
            {
              id: 'purchase-project-1',
              name: '受限项目采购',
              applicationKey: '@xpert-ai/plugin-purchase:purchase',
              projectTypeKey: 'procurement-case'
            },
            {
              id: 'purchase-project-2',
              name: '另一采购项目',
              applicationKey: '@xpert-ai/plugin-purchase:purchase',
              projectTypeKey: 'procurement-case'
            },
            {
              id: 'sales-project',
              name: '销售项目',
              applicationKey: '@xpert-ai/plugin-sales:sales',
              projectTypeKey: 'sales-case'
            }
          ]
        }
      } as never,
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {}
    )

    expect(service.getWorkbenchData).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'purchase-project-1' }),
      expect.any(Object)
    )
    expect(data.meta?.projectId).toBe('purchase-project-1')
    expect(data.meta?.projectOptions).toEqual([
      { id: 'purchase-project-1', name: '受限项目采购' },
      { id: 'purchase-project-2', name: '另一采购项目' }
    ])
  })

  it('uses the restricted host project directory when runtime capabilities are unavailable', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const data = await provider.getViewData(
      {
        ...assistantContext(),
        hostState: {
          publicProjectId: 'purchase-project-2',
          publicProjectName: '另一采购项目',
          publicProjectOptions: [
            {
              id: 'purchase-project-1',
              name: '办公设备采购',
              applicationKey: '@xpert-ai/plugin-purchase:purchase',
              projectTypeKey: 'procurement-case'
            },
            {
              id: 'purchase-project-2',
              name: '另一采购项目',
              applicationKey: '@xpert-ai/plugin-purchase:purchase',
              projectTypeKey: 'procurement-case'
            },
            {
              id: 'sales-project',
              name: '销售项目',
              applicationKey: '@xpert-ai/plugin-sales:sales',
              projectTypeKey: 'sales-case'
            }
          ]
        }
      } as never,
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {}
    )

    expect(data.meta?.projectId).toBe('purchase-project-2')
    expect(data.meta?.projectOptions).toEqual([
      { id: 'purchase-project-2', name: '另一采购项目' },
      { id: 'purchase-project-1', name: '办公设备采购' }
    ])
  })

  it('does not expose a non-Purchase Project even when it is the current context', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const access = {
      listReadable: vi.fn()
        .mockResolvedValueOnce([{
          projectId: 'purchase-project-1',
          name: '本地验收网络设备采购',
          applicationKey: '@xpert-ai/plugin-sales:sales',
          projectTypeKey: 'sales-case'
        }])
    }
    const capabilities = {
      get: vi.fn((key: { id: string }) => key.id === ProjectAccessRuntimeCapability.id ? access : undefined)
    }
    const provider = new ProcurementQuoteComparisonViewProvider(service, capabilities as never)

    const data = await provider.getViewData(
      assistantContext({ projectId: 'purchase-project-1' }) as never,
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {}
    )

    expect(access.listReadable).toHaveBeenNthCalledWith(1, {
      actor: { tenantId: 'tenant-1', organizationId: 'organization-1', userId: 'user-1' },

    })
    expect(access.listReadable).toHaveBeenNthCalledWith(2, {
      actor: { tenantId: 'tenant-1', organizationId: 'organization-1', userId: 'user-1' },
      projectIds: ['purchase-project-1']
    })
    expect(data.meta?.projectOptions).toEqual([])
  })

  it('uses the request-scoped Project Access capability supplied by the host runtime', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const access = {
      listReadable: vi.fn().mockResolvedValue([
        {
          projectId: 'purchase-project-1',
          name: '本地验收网络设备采购',
          applicationKey: '@xpert-ai/plugin-purchase:purchase',
          projectTypeKey: 'procurement-case'
        },
        {
          projectId: 'purchase-project-2',
          name: '办公耗材采购',
          applicationKey: '@xpert-ai/plugin-purchase:purchase',
          projectTypeKey: 'procurement-case'
        }
      ])
    }
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const data = await provider.getViewData(
      {
        ...assistantContext({ projectId: 'purchase-project-1' }),
        runtimeScope: {
          projectId: 'purchase-project-1',
          project: { id: 'purchase-project-1', name: '本地验收网络设备采购', status: 'active' }
        }
      } as never,
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {},
      { capabilities: { get: vi.fn((key: { id: string }) => key.id === ProjectAccessRuntimeCapability.id ? access : undefined) } } as never
    )

    expect(access.listReadable).toHaveBeenCalledWith({
      actor: { tenantId: 'tenant-1', organizationId: 'organization-1', userId: 'user-1' },

    })
    expect(data.meta?.projectOptions).toEqual([
      { id: 'purchase-project-1', name: '本地验收网络设备采购' },
      { id: 'purchase-project-2', name: '办公耗材采购' }
    ])
  })

  it('publishes the ERP registry and latest execution receipt through view metadata', async () => {
    const service = createService()
    service.getWorkbenchData.mockResolvedValue({ items: [], total: 0, summary: {} })
    const erpRuntime = {
      readWorkbenchStatus: vi.fn().mockResolvedValue({
        registry: { schemaVersion: 'erp.registry.v1', generatedAt: '2026-01-02T03:04:05.000Z', adapters: [] },
        latestReceipt: null,
        receiptLinks: null
      })
    }
    const provider = new ProcurementQuoteComparisonViewProvider(service, undefined, erpRuntime)

    const data = await provider.getViewData(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        projectId: 'project-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        runtimeScope: { projectId: 'project-1' },
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      { parameters: { caseId: 'case-1' } } as never
    )

    expect(data.meta?.erp).toEqual({
      registry: { schemaVersion: 'erp.registry.v1', generatedAt: '2026-01-02T03:04:05.000Z', adapters: [] },
      latestReceipt: null,
      receiptLinks: null
    })
    expect(data.meta?.workbench?.schemaVersion).toBe('purchase.workbench.v1')
    expect(erpRuntime.readWorkbenchStatus).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', projectId: 'project-1' }),
      'case-1'
    )
  })

  it('serves the Purchase Workbench shell with the primary navigation', async () => {
    const provider = new ProcurementQuoteComparisonViewProvider(createService())

    const entry = await provider.getRemoteComponentEntry(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {
        isolation: 'iframe',
        entry: PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY
      }
    )

    expect(entry.html).toContain('Purchase & Procurement')
    expect(remoteSource).toContain('询价与比价')
    expect(remoteSource).toContain('Finance 交接')
  })

  it('renders the Finance handoff and platform pipeline boundary in the Workbench panel', async () => {
    const provider = new ProcurementQuoteComparisonViewProvider(createService())

    const entry = await provider.getRemoteComponentEntry(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      {
        isolation: 'iframe',
        entry: PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY
      }
    )

    expect(remoteSource).toContain('不自动过账或付款')
    expect(remoteSource).toContain('创建交接预览')
    expect(remoteSource).toContain('Xpert 项目流水线')
    expect(remoteSource).toContain('Finance 审批')
    expect(remoteSource).toContain("target: 'project.pipelines'")
  })

  it('uses the current agent host as default purchase Xpert for new cases', async () => {
    const service = createService()
    service.createComparisonCase.mockResolvedValue({ id: 'case-1' })
    const provisioning = { ensure: vi.fn().mockResolvedValue({ projectId: 'project-1', operation: 'created', xpertIds: [], assistantBindings: [] }) }
    const provider = new ProcurementQuoteComparisonViewProvider(service, { get: vi.fn().mockReturnValue(provisioning) } as never)

    await provider.executeViewAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'create_comparison_case',
      {
        input: {
          title: '办公电脑采购',
          purchaseNo: 'PR-001'
        }
      }
    )

    expect(service.createComparisonCase).toHaveBeenCalledWith(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        projectId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        userId: 'user-1',
        assistantId: 'xpert-1'
      },
      expect.objectContaining({
        title: '办公电脑采购',
        purchaseNo: 'PR-001',
        xpertId: 'xpert-1'
      })
    )
    expect(provisioning.ensure).toHaveBeenCalledWith(expect.objectContaining({
      projectId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      xpertId: 'xpert-1',
      projectType: { applicationKey: '@xpert-ai/plugin-purchase:purchase', projectTypeKey: 'procurement-case' },
      name: '办公电脑采购',
      status: 'active'
    }))
  })

  it('deletes a purchase project through a scoped view action', async () => {
    const service = createService()
    service.deleteComparisonCase.mockResolvedValue({ deleted: true, caseId: 'case-1' })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const result = await provider.executeViewAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'delete_comparison_case',
      {
        targetId: 'case-1',
        input: {
          caseId: 'case-1'
        }
      }
    )

    expect(result.success).toBe(true)
    expect(result.refresh).toBe(true)
    expect(result.data).toEqual({ deleted: true, caseId: 'case-1' })
    expect(service.deleteComparisonCase).toHaveBeenCalledWith(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        projectId: null,
        userId: 'user-1',
        assistantId: 'xpert-1'
      },
      'case-1'
    )
  })

  it('initiates the Finance handoff through the Project Pipeline launch service', async () => {
    const service = createService()
    const pipelineLaunch = {
      initiateFinanceHandoff: vi.fn().mockResolvedValue({
        projectId: 'project-1',
        instanceId: 'instance-1',
        triggerKey: 'purchase-finance-handoff:case-1:v0'
      })
    }
    const provider = new ProcurementQuoteComparisonViewProvider(service, undefined, undefined, pipelineLaunch)

    const result = await provider.executeViewAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'initiate_finance_handoff',
      { targetId: 'case-1', input: { caseId: 'case-1' } }
    )

    expect(result.success).toBe(true)
    expect(result.refresh).toBe(true)
    expect(pipelineLaunch.initiateFinanceHandoff).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }),
      'case-1'
    )
  })

  it('creates a project from an uploaded requirement document in the agent workbench', async () => {
    const service = createService()
    service.createCaseFromRequirementDocument.mockResolvedValue({
      case: { id: 'case-1', title: '办公电脑采购需求单' },
      document: { id: 'document-1', caseId: 'case-1', role: 'requirement' }
    })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const result = await provider.executeViewFileAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'create_case_from_requirement_file',
      { input: null },
      {
        originalname: '办公电脑采购需求单.pdf',
        mimetype: 'application/pdf',
        size: 1024,
        buffer: Buffer.from('demo'),
        fileAssetId: 'file-asset-1',
        fileId: 'file-asset-1',
        storageFileId: 'storage-file-1'
      }
    )

    expect(result.success).toBe(true)
    expect(result.data).toEqual({
      case: { id: 'case-1', title: '办公电脑采购需求单' },
      document: { id: 'document-1', caseId: 'case-1', role: 'requirement' }
    })
    expect(service.createCaseFromRequirementDocument).toHaveBeenCalledWith(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        projectId: null,
        userId: 'user-1',
        assistantId: 'xpert-1'
      },
      expect.objectContaining({
        name: '办公电脑采购需求单.pdf',
        fileAssetId: 'file-asset-1',
        fileId: 'file-asset-1',
        storageFileId: 'storage-file-1',
        mimeType: 'application/pdf',
        size: 1024,
        xpertId: 'xpert-1'
      })
    )
  })

  it('passes uploaded file asset handles when creating a project from a requirement document', async () => {
    const service = createService()
    service.createCaseFromRequirementDocument.mockResolvedValue({
      case: { id: 'case-1', title: '研发中心办公电脑更新采购' },
      document: { id: 'document-1', caseId: 'case-1', role: 'requirement' }
    })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    await provider.executeViewFileAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'create_case_from_requirement_file',
      {
        input: {
          name: '采购需求单-研发中心办公电脑更新采购.xlsx'
        }
      },
      {
        originalname: '采购需求单-研发中心办公电脑更新采购.xlsx',
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: 4096,
        buffer: Buffer.from('excel'),
        fileAssetId: 'file-asset-1',
        fileId: 'file-asset-1',
        storageFileId: 'storage-file-1'
      }
    )

    expect(service.createCaseFromRequirementDocument).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        fileAssetId: 'file-asset-1',
        fileId: 'file-asset-1',
        storageFileId: 'storage-file-1'
      })
    )
  })

  it('creates a purchase project from extracted CSV content when the uploaded file has no platform handle', async () => {
    const service = createService()
    service.createCaseFromRequirementDocument.mockResolvedValue({
      case: { id: 'case-1', title: '采购需求单' },
      document: { id: 'document-1', caseId: 'case-1', role: 'requirement' }
    })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const result = await provider.executeViewFileAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'create_case_from_requirement_file',
      {
        input: {
          name: '采购需求单.csv'
        }
      },
      {
        originalname: '采购需求单.csv',
        mimetype: 'text/csv',
        size: 128,
        buffer: Buffer.from('采购编号,项目名称\nPR-001,研发中心办公电脑更新采购')
      }
    )

    expect(result.success).toBe(true)
    expect(service.createCaseFromRequirementDocument).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        name: '采购需求单.csv',
        extractedContent: expect.stringContaining('研发中心办公电脑更新采购'),
        extractionStatus: 'extracted'
      })
    )
  })

  it('returns a prepared chat command when starting requirement parsing', async () => {
    const service = createService()
    service.prepareRequirementParseChatMessage.mockResolvedValue({
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: '请解析采购需求并调用 purchase_save_requirement',
        clientMessageId: 'purchase-requirement-parse:job-1',
        files: [],
        attachments: [],
        references: [],
        followUpMode: 'queue',
        state: {
          purchaseQuoteComparison: {
            action: 'parse_requirement',
            caseId: 'case-1',
            documentId: 'doc-1',
            parseJobId: 'job-1'
          }
        }
      },
      caseId: 'case-1',
      documentId: 'doc-1',
      parseJobId: 'job-1'
    })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const result = await provider.executeViewAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'start_requirement_parse',
      {
        targetId: 'case-1',
        input: null
      }
    )

    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual({
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: '请解析采购需求并调用 purchase_save_requirement',
        clientMessageId: 'purchase-requirement-parse:job-1',
        files: [],
        attachments: [],
        references: [],
        followUpMode: 'queue',
        state: {
          purchaseQuoteComparison: {
            action: 'parse_requirement',
            caseId: 'case-1',
            documentId: 'doc-1',
            parseJobId: 'job-1'
          }
        }
      },
      caseId: 'case-1',
      documentId: 'doc-1',
      parseJobId: 'job-1'
    })
    expect(service.prepareRequirementParseChatMessage).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        caseId: 'case-1',
        xpertId: 'xpert-1'
      })
    )
    expect(service.startRequirementParse).not.toHaveBeenCalled()
  })

  it('marks a prepared parse message as dispatched from the remote workbench', async () => {
    const service = createService()
    service.markParseMessageDispatched.mockResolvedValue({
      id: 'job-1',
      caseId: 'case-1',
      status: 'running',
      clientMessageId: 'purchase-requirement-parse:job-1'
    })
    const provider = new ProcurementQuoteComparisonViewProvider(service)

    const result = await provider.executeViewAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'mark_parse_message_dispatched',
      {
        targetId: 'case-1',
        input: {
          caseId: 'case-1',
          parseJobId: 'job-1',
          clientMessageId: 'purchase-requirement-parse:job-1',
          conversationId: 'conversation-1',
          threadId: 'thread-1'
        }
      }
    )

    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(service.markParseMessageDispatched).toHaveBeenCalledWith(
      expect.any(Object),
      {
        caseId: 'case-1',
        parseJobId: 'job-1',
        clientMessageId: 'purchase-requirement-parse:job-1',
        conversationId: 'conversation-1',
        threadId: 'thread-1'
      }
    )
  })

  it('prefers the browser file name from remote input when host originalname is mojibake', async () => {
    const service = createService()
    service.createCaseFromRequirementDocument.mockResolvedValue({
      case: { id: 'case-1', title: '研发中心办公电脑更新采购' },
      document: { id: 'document-1', caseId: 'case-1', role: 'requirement' }
    })
    const provider = new ProcurementQuoteComparisonViewProvider(service)
    const brokenName = Buffer.from('乱码文件名.xlsx', 'utf8').toString('latin1')

    await provider.executeViewFileAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'create_case_from_requirement_file',
      {
        input: {
          name: '采购需求单-研发中心办公电脑更新采购.xlsx'
        }
      },
      {
        originalname: brokenName,
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: 2048,
        buffer: Buffer.from('demo'),
        fileAssetId: 'file-asset-1'
      }
    )

    expect(service.createCaseFromRequirementDocument).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        name: '采购需求单-研发中心办公电脑更新采购.xlsx'
      })
    )
  })

  it('repairs UTF-8 mojibake file names from the host when registering source documents', async () => {
    const service = createService()
    service.registerSourceDocument.mockResolvedValue({
      id: 'document-1',
      caseId: 'case-1',
      role: 'supplier_quote'
    })
    const provider = new ProcurementQuoteComparisonViewProvider(service)
    const brokenName = Buffer.from('报价单-上海启明科技有限公司.xlsx', 'utf8').toString('latin1')

    await provider.executeViewFileAction(
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        userId: 'user-1',
        hostType: 'agent',
        hostId: 'xpert-1',
        slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' }]
      },
      PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
      'upload_supplier_quote_file',
      {
        targetId: 'case-1',
        input: null
      },
      {
        originalname: brokenName,
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: 2048,
        buffer: Buffer.from('demo'),
        fileAssetId: 'file-asset-1'
      }
    )

    expect(service.registerSourceDocument).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        name: '报价单-上海启明科技有限公司.xlsx'
      })
    )
  })
})
