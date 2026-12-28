jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareRuntimeCapabilityRegistry: class AgentMiddlewareRuntimeCapabilityRegistry {},
  ViewExtensionProvider: () => (target: unknown) => target,
  WorkspaceFilesRuntimeCapability: class WorkspaceFilesRuntimeCapability {},
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>Quotation Workbench</body></html>')
}))

import { AGENT_WORKBENCH_FIXED_SLOT, BOM_COMMERCIAL_FEATURE, BOM_QUOTATION_VIEW_KEY } from '../constants'
import { BomQuotationViewProvider } from './bom-quotation-view.provider'

describe('BomQuotationViewProvider', () => {
  const context = {
    hostType: 'agent', hostId: 'assistant-1', tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1',
    capabilities: { features: [BOM_COMMERCIAL_FEATURE] }
  } as never

  const createProvider = () => {
    const commercial = {
      getWorkbench: jest.fn(async () => ({ case: { id: 'case-1' } })),
      createCostingRevision: jest.fn(async () => ({ aggregateId: 'costing-1', revision: 2 }))
    }
    const query = { listCases: jest.fn(async () => ({ items: [], total: 0 })) }
    const prices = { listPriceLists: jest.fn(async () => ({ items: [], total: 0 })) }
    return {
      provider: new BomQuotationViewProvider(commercial as never, query as never, prices as never, {} as never),
      commercial,
      query
    }
  }

  it('publishes the quotation View only for the Commercial Feature contract', () => {
    const { provider } = createProvider()
    const [manifest] = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)

    expect(manifest).toMatchObject({
      key: BOM_QUOTATION_VIEW_KEY,
      activation: { requiredFeatures: [BOM_COMMERCIAL_FEATURE] }
    })
  })

  it('rejects quotation data and writes when the Commercial Feature is absent', async () => {
    const { provider, commercial, query } = createProvider()
    const restrictedContext = { ...context, capabilities: { features: [] } } as never

    const data = await provider.getViewData(restrictedContext, BOM_QUOTATION_VIEW_KEY, { parameters: { table: 'cases' } })
    const action = await provider.executeViewAction(restrictedContext, BOM_QUOTATION_VIEW_KEY, 'create_costing_revision', {
      input: {
        caseId: 'case-1', expectedRevision: 1, currency: 'CNY',
        changeSummary: 'Create automotive component costing', idempotencyKey: 'create-costing-001'
      }
    })

    expect(data).toMatchObject({ meta: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_COMMERCIAL_FEATURE] } })
    expect(action).toMatchObject({ success: false, data: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_COMMERCIAL_FEATURE] } })
    expect(commercial.createCostingRevision).not.toHaveBeenCalled()
    expect(query.listCases).not.toHaveBeenCalled()
  })

  it('exposes publicVisitor read-only showcase on project.content and blocks price lists, cross-project Cases, and mutations', async () => {
    const commercial = {
      getWorkbench: jest.fn(async () => ({
        case: { id: 'case-1' },
        gates: { canCreateCosting: true, canSubmit: true, canApprove: true }
      })),
      createCostingRevision: jest.fn()
    }
    const query = { listCases: jest.fn(async () => ({ items: [{ id: 'case-1' }], total: 1 })) }
    const prices = { listPriceLists: jest.fn(async () => ({ items: [{ id: 'price-1' }], total: 1 })) }
    const caseProjects = {
      availableCaseIdsForContext: jest.fn(async () => ['case-1']),
      assertCaseReadableInContext: jest.fn(async (_ctx: unknown, id: string) => {
        if (id !== 'case-1') throw new Error('case_project_mismatch')
      })
    }
    const provider = new BomQuotationViewProvider(commercial as never, query as never, prices as never, {} as never, undefined, caseProjects as never)
    const visitorContext = {
      hostType: 'project',
      hostId: 'project-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'visitor-1',
      slots: ['project.content']
    } as never

    const [manifest] = provider.getViewManifests(visitorContext, 'project.content')
    expect(manifest.key).toBe(BOM_QUOTATION_VIEW_KEY)
    expect(manifest.access).toEqual({ publicVisitor: 'allow' })
    expect(manifest.activation).toBeUndefined()
    expect(manifest.workbench).toBeUndefined()
    expect(manifest.hostEvents).toBeUndefined()

    const cases = await provider.getViewData(visitorContext, BOM_QUOTATION_VIEW_KEY, { parameters: { table: 'cases' } })
    expect(cases).toMatchObject({ meta: { readOnly: true } })
    expect(caseProjects.availableCaseIdsForContext).toHaveBeenCalledWith(visitorContext)

    const workbench = await provider.getViewData(visitorContext, BOM_QUOTATION_VIEW_KEY, {
      selectionId: 'case-1',
      parameters: { table: 'workbench' }
    }) as { item?: { gates?: Record<string, boolean> }; meta?: { readOnly?: boolean } }
    expect(workbench.meta?.readOnly).toBe(true)
    expect(Object.values(workbench.item?.gates ?? {}).every((value) => value === false)).toBe(true)

    const priceLists = await provider.getViewData(visitorContext, BOM_QUOTATION_VIEW_KEY, { parameters: { table: 'price_lists' } })
    expect(priceLists).toMatchObject({ meta: { readOnly: true } })
    expect(prices.listPriceLists).not.toHaveBeenCalled()

    await expect(provider.getViewData(visitorContext, BOM_QUOTATION_VIEW_KEY, {
      selectionId: 'other-case',
      parameters: { table: 'workbench' }
    })).rejects.toThrow('case_project_mismatch')

    const action = await provider.executeViewAction(visitorContext, BOM_QUOTATION_VIEW_KEY, 'create_costing_revision', { input: {} })
    expect(action).toMatchObject({ success: false, message: { zh_Hans: expect.stringContaining('只读') } })
    expect(commercial.createCostingRevision).not.toHaveBeenCalled()
  })
})
