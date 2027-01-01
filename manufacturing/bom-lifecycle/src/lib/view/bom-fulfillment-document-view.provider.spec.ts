jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareRuntimeCapabilityRegistry: class AgentMiddlewareRuntimeCapabilityRegistry {},
  ViewExtensionProvider: () => (target: unknown) => target,
  WorkspaceFilesRuntimeCapability: class WorkspaceFilesRuntimeCapability {},
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>Fulfillment Workbench</body></html>')
}))

import { BomFulfillmentDocumentViewProvider } from './bom-fulfillment-document-view.provider'
import { AGENT_WORKBENCH_FIXED_SLOT, BOM_CONTRACT_VIEW_KEY, BOM_FULFILLMENT_FEATURE, BOM_PRODUCTION_VIEW_KEY } from '../constants'

describe('BomFulfillmentDocumentViewProvider', () => {
  const context = {
    hostType: 'agent', hostId: 'xpert-1', tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1',
    capabilities: { features: [BOM_FULFILLMENT_FEATURE] }
  } as never

  it('allows every fulfillment workbench to preview and download generated DOCX files', () => {
    const provider = new BomFulfillmentDocumentViewProvider(
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    const manifests = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)

    expect(manifests).toHaveLength(2)
    expect(manifests.every((manifest) => manifest.activation?.requiredFeatures?.includes(BOM_FULFILLMENT_FEATURE))).toBe(true)
    expect(manifests.map((manifest) => manifest.fileAccess?.purposes)).toEqual([
      ['preview', 'download'],
      ['preview', 'download']
    ])
    expect(manifests.find((manifest) => manifest.key === BOM_CONTRACT_VIEW_KEY)?.actions?.map((action) => action.key)).toContain('update_contract_draft')
    expect(manifests.find((manifest) => manifest.key === BOM_PRODUCTION_VIEW_KEY)?.actions?.map((action) => action.key)).toContain('update_production_draft')
  })

  it.each([
    {
      viewKey: BOM_CONTRACT_VIEW_KEY,
      actionKey: 'update_contract_draft',
      method: 'updateContractDraft',
      identifier: { contractId: 'contract-1' },
      snapshotKey: 'contractSnapshot',
      snapshot: { contractNo: 'AUTO-CT-001' }
    },
    {
      viewKey: BOM_PRODUCTION_VIEW_KEY,
      actionKey: 'update_production_draft',
      method: 'updateProductionDraft',
      identifier: { productionReleaseId: 'production-1' },
      snapshotKey: 'releaseSnapshot',
      snapshot: { productionNo: 'AUTO-PR-001' }
    }
  ])('maps $actionKey to a child-record update without a Case revision', async ({ viewKey, actionKey, method, identifier, snapshotKey, snapshot }) => {
    const update = jest.fn().mockResolvedValue({ aggregateId: Object.values(identifier)[0], status: 'ready' })
    const provider = new BomFulfillmentDocumentViewProvider(
      { [method]: update } as never,
      {} as never,
      {} as never,
      {} as never
    )

    const result = await provider.executeViewAction(
      context,
      viewKey,
      actionKey,
      { input: { caseId: 'case-1', ...identifier, changeSummary: 'auto-save', idempotencyKey: 'save-1', [snapshotKey]: snapshot } } as never
    )

    expect(result.success).toBe(true)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ caseId: 'case-1', ...identifier, [snapshotKey]: snapshot }))
    expect(update.mock.calls[0][0]).not.toHaveProperty('expectedRevision')
  })

  it('rejects the removed view and prevents notice actions through retained views', async () => {
    const createTechnicalNotice = jest.fn()
    const provider = new BomFulfillmentDocumentViewProvider({ createTechnicalNotice } as never, {} as never, {} as never)
    const removedView = 'bom_lifecycle_technical_notice_workbench'
    const manifests = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)
    expect(manifests.map((manifest) => manifest.key)).toEqual([BOM_CONTRACT_VIEW_KEY, BOM_PRODUCTION_VIEW_KEY])
    expect(await provider.getViewData(context, removedView, {})).toEqual({})
    expect(await provider.executeViewAction(context, removedView, 'refresh', {} as never)).toMatchObject({ success: false })
    expect(await provider.executeViewAction(context, BOM_CONTRACT_VIEW_KEY, 'create_technical_notice', {} as never)).toMatchObject({ success: false })
    expect(await provider.executeViewAction(context, BOM_PRODUCTION_VIEW_KEY, 'prepare_contract', {} as never)).toMatchObject({ success: false })
    expect(createTechnicalNotice).not.toHaveBeenCalled()
  })

  it('rejects fulfillment actions when the Fulfillment Feature is absent', async () => {
    const updateContractDraft = jest.fn()
    const provider = new BomFulfillmentDocumentViewProvider(
      { updateContractDraft } as never,
      {} as never,
      {} as never,
      {} as never
    )

    const result = await provider.executeViewAction(
      { ...context, capabilities: { features: [] } } as never,
      BOM_CONTRACT_VIEW_KEY,
      'update_contract_draft',
      { input: { caseId: 'case-1', contractId: 'contract-1', changeSummary: 'auto-save', idempotencyKey: 'save-1', contractSnapshot: {} } } as never
    )

    expect(result).toMatchObject({ success: false, data: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_FULFILLMENT_FEATURE] } })
    expect(updateContractDraft).not.toHaveBeenCalled()
  })

  it('exposes publicVisitor read-only showcase on project.content and zeros gates / blocks writes', async () => {
    const updateContractDraft = jest.fn()
    const query = { listCases: jest.fn(async () => ({ items: [{ id: 'case-1' }], total: 1 })) }
    const fulfillment = {
      updateContractDraft,
      getWorkbench: jest.fn(async () => ({
        case: { id: 'case-1' },
        gates: { canEdit: true, canSubmit: true, canApprove: true, canExport: true }
      }))
    }
    const caseProjects = {
      availableCaseIdsForContext: jest.fn(async () => ['case-1']),
      assertCaseReadableInContext: jest.fn(async (_ctx: unknown, id: string) => {
        if (id !== 'case-1') throw new Error('case_project_mismatch')
      })
    }
    const provider = new BomFulfillmentDocumentViewProvider(
      fulfillment as never,
      {} as never,
      query as never,
      undefined,
      caseProjects as never
    )
    const visitorContext = {
      hostType: 'project',
      hostId: 'project-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'visitor-1',
      slots: ['project.content']
    } as never

    const manifests = provider.getViewManifests(visitorContext, 'project.content')
    expect(manifests.map((manifest) => manifest.key)).toEqual([BOM_CONTRACT_VIEW_KEY, BOM_PRODUCTION_VIEW_KEY])
    for (const manifest of manifests) {
      expect(manifest.access).toEqual({ publicVisitor: 'allow' })
      expect(manifest.activation).toBeUndefined()
      expect(manifest.workbench).toBeUndefined()
      expect(manifest.fileAccess).toBeUndefined()
      expect(manifest.hostEvents).toBeUndefined()
    }

    const workbench = await provider.getViewData(visitorContext, BOM_CONTRACT_VIEW_KEY, {
      selectionId: 'case-1',
      parameters: { table: 'workbench' }
    }) as { item?: { gates?: Record<string, boolean> }; meta?: { readOnly?: boolean } }
    expect(workbench.meta?.readOnly).toBe(true)
    expect(Object.values(workbench.item?.gates ?? {}).every((value) => value === false)).toBe(true)

    await expect(provider.getViewData(visitorContext, BOM_CONTRACT_VIEW_KEY, {
      selectionId: 'other-case',
      parameters: { table: 'workbench' }
    })).rejects.toThrow('case_project_mismatch')

    const action = await provider.executeViewAction(visitorContext, BOM_CONTRACT_VIEW_KEY, 'update_contract_draft', { input: {} } as never)
    expect(action).toMatchObject({ success: false, message: { zh_Hans: expect.stringContaining('只读') } })
    expect(updateContractDraft).not.toHaveBeenCalled()
  })
})
