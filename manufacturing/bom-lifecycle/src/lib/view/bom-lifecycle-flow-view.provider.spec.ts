jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => Object.freeze({ id }),
  ViewExtensionProvider: () => (target: unknown) => target,
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>BOM Lifecycle Flow</body></html>')
}))

import { ASSISTANT_CONTEXT_SET_COMMAND, WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import { BomLifecycleFlowViewProvider } from './bom-lifecycle-flow-view.provider'
import { FlowTemplateRegistry } from '../domain/flow-template.registry'
import { FlowAccessPolicyService } from '../application/flow/flow-access-policy.service'
import { FlowCaseProjectionService } from '../application/flow/flow-case-projection.service'
import {
  BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_ENGINEERING_FEATURE,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES,
  BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_TOOL_NAMES
} from '../constants'

describe('BomLifecycleFlowViewProvider', () => {
  const caseId = '11111111-1111-4111-8111-111111111111'
  const context = {
    hostType: 'agent', hostId: 'assistant-1', tenantId: 'tenant-1', organizationId: 'org-1',
    workspaceId: 'workspace-1', userId: 'user-1', slots: [], hostState: { agent: { key: 'Agent_BomEngineer' } },
    capabilities: { features: [
      BOM_LIFECYCLE_WORKBENCH_FEATURE,
      BOM_CASE_DOCUMENTS_FEATURE,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
      BOM_REQUIREMENT_BASELINE_FEATURE,
      BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE,
      BOM_PBOM_CONFIGURATION_FEATURE,
      BOM_ENGINEERING_FEATURE,
      BOM_SALES_INQUIRY_FEATURE
    ] }
  } as never
  const inquiryContext = {
    ...context,
    hostState: { agent: { key: 'Agent_InquiryEngineer' } }
  } as never
  const table = (key: string) => ({ key, items: [], total: 0, page: 1, pageSize: 20 })
  const caseOverview = () => {
    const overview = {
      id: caseId,
      caseNo: 'AUTO-CASE-001',
      caseType: 'bom' as const,
      stage: 'bom_engineering' as const,
      revision: 8,
      flowTemplateKey: 'full_lifecycle',
      flowTemplateVersion: 3,
      flowRouteRevision: 1,
      flowDecisions: {
        'new-material-router': {
          routerNodeKey: 'new-material-router',
          conditionKey: 'new_material_not_required' as const,
          facts: { newMaterialCount: 0 },
          factsHash: 'facts-hash',
          reason: 'No new material is required',
          decidedAt: '2026-08-26T00:00:00.000Z'
        }
      },
      blockers: [],
      counts: {
        sourceCount: 2,
        technicalNoticeSourceCount: 0,
        requirementCount: 1,
        bomLineCount: 3,
        openMaterialRequestCount: 0,
        totalMaterialRequestCount: 0
      },
      references: {
        baselineId: '22222222-2222-4222-8222-222222222222',
        selectedPbomRootId: '33333333-3333-4333-8333-333333333333',
        pbomMatchRunId: '44444444-4444-4444-8444-444444444444',
        pbomSelectionId: '55555555-5555-4555-8555-555555555555'
      },
      baseline: { id: '22222222-2222-4222-8222-222222222222', revision: 1, status: 'locked' },
      masterDataContext: { superBom: { familyCode: 'AUTO_MOTOR', version: '1.2.0' } },
      configurationProjection: {
        id: '66666666-6666-4666-8666-666666666666', revision: 1, status: 'confirmed',
        blockerCount: 0, newMaterialCount: 0, contentHash: 'projection-hash'
      },
      artifacts: {
        technicalBom: { id: '77777777-7777-4777-8777-777777777777', revision: 1, status: 'draft', issueCount: 0 },
        quotation: null,
        contract: null,
        production: null,
        notice: null
      }
    }
    return {
      ...overview,
      flow: new FlowCaseProjectionService(new FlowTemplateRegistry()).project(overview)
    }
  }
  const createService = () => ({
    listCases: jest.fn(async () => ({ ...table('cases'), items: [{ id: caseId }] })),
    listCustomerProjectOptions: jest.fn(async () => [{ value: 'CUST-002', label: 'CUST-002', caseCount: 2, hasKnowledgeFolder: true }]),
    getCaseOverview: jest.fn(async () => caseOverview()),
    getCaseSummary: jest.fn(async () => ({ id: caseId, caseNo: 'CASE-001', revision: 1, stage: 'inquiry_draft', references: {} })),
    listSources: jest.fn(async () => table('sources')),
    listRequirements: jest.fn(async () => table('requirements')),
    listRequirementReviewFields: jest.fn(async () => table('requirement_review_fields')),
    getRequirementReviewSummary: jest.fn(async () => ({ total: 40, pending: 40, canLock: false })),
    getRequirementReviewFieldDetail: jest.fn(async (_caseId, scopeId, fieldKey) => ({
      id: `missing:${scopeId}:${fieldKey}`, scopeId, requirementKey: fieldKey, status: 'missing', evidence: []
    })),
    getCurrentTechnicalBom: jest.fn(async () => ({ id: 'bom-1', status: 'draft' })),
    listBomLines: jest.fn(async () => table('bom_lines')),
    listMaterialRequests: jest.fn(async () => table('material_requests')),
    searchFormalMaterials: jest.fn(async () => []),
    listLearningEvents: jest.fn(async () => table('learning_events')),
    getRequirementDetail: jest.fn(async () => undefined)
  })
  const createWorkbench = () => ({
    requireDocumentReference: jest.fn(async () => undefined),
    listSourceDocuments: jest.fn(async () => ({ knowledgebaseId: '33333333-3333-4333-8333-333333333333', documents: [], total: 0, page: 1, pageSize: 50 })),
    listLatestAgentExecutions: jest.fn(async () => [{
      id: '77777777-7777-4777-8777-777777777777', caseId, nodeKey: 'requirement-baseline', workflow: 'requirement_extraction', status: 'succeeded',
      conversationId: '88888888-8888-4888-8888-888888888888', executionId: '99999999-9999-4999-8999-999999999999', threadId: 'thread-1'
    }]),
    listAgentExecutions: jest.fn(async () => ({
      items: [{
        id: '77777777-7777-4777-8777-777777777777', caseId, nodeKey: 'requirement-baseline', workflow: 'requirement_extraction', status: 'succeeded',
        conversationId: '88888888-8888-4888-8888-888888888888', executionId: '99999999-9999-4999-8999-999999999999', threadId: 'thread-1'
      }],
      total: 1,
      page: 1,
      pageSize: 200
    })),
    getLatestAgentExecution: jest.fn(async () => ({
      id: '77777777-7777-4777-8777-777777777777', caseId, nodeKey: 'requirement-baseline', workflow: 'requirement_extraction', status: 'succeeded',
      conversationId: '88888888-8888-4888-8888-888888888888', executionId: '99999999-9999-4999-8999-999999999999', threadId: 'thread-1'
    })),
    refreshLatestAgentExecution: jest.fn(async () => ({
      id: '77777777-7777-4777-8777-777777777777', caseId, nodeKey: 'requirement-baseline', workflow: 'requirement_extraction', status: 'succeeded',
      conversationId: '88888888-8888-4888-8888-888888888888', executionId: '99999999-9999-4999-8999-999999999999', threadId: 'thread-1'
    }))
  })
  const createProvider = (
    service = createService(),
    inquiryService: Record<string, jest.Mock> = {},
    workbench = createWorkbench(),
    engineering: Record<string, jest.Mock> = {},
    masterDataContext: Record<string, jest.Mock> = {},
    flowNodeExecutions: Record<string, jest.Mock> = {
      listCaseExecutions: jest.fn(async (input) => workbench.listLatestAgentExecutions(input)),
      listLatest: jest.fn(async (input) => workbench.listLatestAgentExecutions(input)),
      listNodeExecutions: jest.fn(async (input) => workbench.listAgentExecutions({
        ...input,
        workflow: 'requirement_extraction'
      })),
      getLatestNodeExecution: jest.fn(async (input) => workbench.getLatestAgentExecution({
        ...input,
        workflow: 'requirement_extraction'
      })),
      refresh: jest.fn(async (input) => workbench.refreshLatestAgentExecution({
        ...input,
        workflow: 'requirement_extraction'
      })),
      start: jest.fn(async () => ({
        disposition: 'started', nodeKey: 'requirement-baseline', executionProfileKey: 'inquiry_engineering',
        executorAgentKey: 'Agent_InquiryEngineer', task: { status: 'running', executionId: 'execution-2' }
      }))
    },
    technicalNoticeInterpretation: Record<string, jest.Mock> = {
      getCurrent: jest.fn(async () => undefined),
      list: jest.fn(async () => ({ items: [], total: 0, revision: 1 })),
      getReviewTree: jest.fn(async () => undefined)
    },
    bomChangePlans: Record<string, jest.Mock> = {
      getCurrent: jest.fn(async () => undefined),
      listOperations: jest.fn(async () => ({ items: [], total: 0, revision: 1, nextCursor: null }))
    },
  ) => new BomLifecycleFlowViewProvider(
    service as never,
    new FlowTemplateRegistry(),
    inquiryService as never,
    engineering as never,
    { getStatus: jest.fn() } as never,
    workbench as never,
    { getCaseScope: jest.fn(async () => null) } as never,
    {} as never,
    {} as never,
    {} as never,
    {
      listPublishedOptions: jest.fn(async () => []),
      getCurrent: jest.fn(async () => undefined),
      ...masterDataContext
    } as never,
    { getCurrent: jest.fn(async () => undefined) } as never,
    {} as never,
    { getCurrent: jest.fn(async () => undefined) } as never,
    technicalNoticeInterpretation as never,
    bomChangePlans as never,
    new FlowAccessPolicyService(),
    {} as never,
    {} as never,
    flowNodeExecutions as never,
    undefined as never,
    {
      availableCaseIds: jest.fn(async () => ['case-1']),
      availableCaseIdsForContext: jest.fn(async (ctx: { hostType?: string; hostState?: { restricted?: boolean } }) =>
        ctx.hostType === 'project' || ctx.hostState?.restricted ? [caseId] : ['case-1']),
      assertSelectedCase: jest.fn(async () => undefined),
      assertCaseReadableInContext: jest.fn(async (_ctx: unknown, id: string) => {
        if (id !== caseId) throw new Error('case_project_mismatch')
      })
    } as never
  )

  it('registers an independent fixed swimlane view for every lifecycle Agent', () => {
    const provider = createProvider()
    const [manifest] = provider.getViewManifests(context, 'agent.workbench.fixed')
    expect(provider.supports(context)).toBe(true)
    expect(manifest).toMatchObject({
      key: BOM_LIFECYCLE_FLOW_VIEW_KEY,
      activation: { requiredFeatures: [BOM_LIFECYCLE_WORKBENCH_FEATURE] },
      source: { provider: BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY },
      view: { type: 'remote_component', component: { entry: BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY } },
      workbench: { fixed: true, menu: { enabled: true } }
    })
    expect(manifest).not.toHaveProperty('permissions')
    expect(manifest.hostEvents?.subscriptions?.[0].filter?.toolNames).toEqual([
      ...BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES,
      ...BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES,
      ...BOM_SALES_INQUIRY_TOOL_NAMES,
    ])
    expect(manifest.actions?.map((action) => action.key)).toEqual(expect.arrayContaining([
      'create_case', 'register_source', 'register_all_sources', 'run_inquiry_agent', 'restart_inquiry_agent', 'update_requirement_value', 'lock_baseline',
      'bind_master_data_context', 'reassign_master_data_context',
      'refresh_agent_execution',
      'run_flow_node_agent',
      'create_technical_bom', 'upsert_bom_line', 'create_material_request', 'submit_material_request',
      'resolve_material_request', 'cancel_material_request', 'simulate_approve_all_material_requests',
      'validate_technical_bom', 'lock_technical_bom'
      ,'generate_configuration_projection', 'review_configuration_difference', 'confirm_configuration_projection'
    ]))
    expect(manifest.actions?.map((action) => action.key)).not.toContain('prepare_notice_bom_review')
    expect(manifest.clientCommands?.map((command) => command.key)).toContain('assistant.chat.send_message')
    expect(manifest.clientCommands?.map((command) => command.key)).toContain(ASSISTANT_CONTEXT_SET_COMMAND)
    expect(manifest.clientCommands?.map((command) => command.key)).toContain(WORKBENCH_NAVIGATION_OPEN_COMMAND)
    expect(manifest.dataSource.querySchema).toMatchObject({ supportsSelection: true, supportsParameters: true })
    expect(manifest.actions?.find((action) => action.key === 'restart_inquiry_agent')?.inputSchema).toMatchObject({
      required: expect.arrayContaining(['runId']),
      properties: { runId: { type: 'string', format: 'uuid' } }
    })
    expect(manifest.actions?.find((action) => action.key === 'select_pbom_candidate')?.inputSchema).toMatchObject({
      required: expect.arrayContaining(['reasonCode']),
      properties: { reasonCode: { type: 'string', enum: expect.arrayContaining(['recommended_correct', 'other']) } }
    })
  })

  it.each(['activate_notice_interpretation', 'ensure_notice_change_review', 'retry_notice_change_review',
    'reparse_notice_change_review', 'review_notice_interpretation_item', 'confirm_notice_interpretation',
    'prepare_notice_bom_review', 'generate_bom_change_plan', 'plan_update', 'plan_confirm', 'create_technical_bom_from_plan'])(
    'removes the legacy notice action %s from discovery and direct calls', async action => {
      const provider = createProvider(createService())
      const [manifest] = provider.getViewManifests(context, 'agent.workbench.fixed')
      expect(manifest.actions?.map(item => item.key)).not.toContain(action)
      const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, action, { input: {} })
      expect(result).toMatchObject({ success: false, data: { errorCode: 'flow_action_not_available' } })
    })

  it('keeps generic flow-node human fallback as a successful handoff result', async () => {
    const base = caseOverview()
    const inputOverview = {
      ...base,
      revision: 8,
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5,
      counts: { ...base.counts, technicalNoticeSourceCount: 1 },
      technicalNoticeInterpretation: null,
      bomChangePlan: null,
      artifacts: { ...base.artifacts, technicalBom: null }
    }
    const overview = {
      ...inputOverview,
      flow: new FlowCaseProjectionService(new FlowTemplateRegistry()).project(inputOverview)
    }
    const service = createService()
    service.getCaseOverview.mockResolvedValue(overview)
    const flowNodeExecutions = {
      start: jest.fn(async () => ({
        disposition: 'human_fallback',
        nodeKey: 'technical-notice-bom-review',
        executionProfileKey: 'bom_engineering',
        executorAgentKey: 'Agent_BomEngineer',
        reason: 'assistant_binding_missing'
      }))
    }
    const provider = createProvider(service, {}, createWorkbench(), {}, {}, flowNodeExecutions)

    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'run_flow_node_agent', {
      input: {
        caseId,
        nodeKey: 'technical-notice-bom-review',
        expectedCaseRevision: 8,
        flowRouteRevision: overview.flow.routeRevision,
        operationId: '88888888-8888-4888-8888-888888888888'
      }
    })

    expect(result).toMatchObject({
      success: true,
      data: {
        execution: {
          disposition: 'human_fallback',
          reason: 'assistant_binding_missing'
        }
      }
    })
  })

  it('creates an isolated BOM scenario through the lifecycle application service', async () => {
    const receipt = { aggregateId: caseId, caseId, revision: 1, status: 'draft', stage: 'inquiry_draft' }
    const inquiryService = { createCase: jest.fn(async () => receipt) }
    const service = createService()
    const provider = createProvider(service, inquiryService, createWorkbench(), {}, {
      listPublishedOptions: jest.fn(async () => [{ familyCode: 'AUTO_MOTOR' }])
    })
    const result = await provider.executeViewAction(inquiryContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'create_case', {
      input: { caseNo: 'CASE-002', title: 'Example Automotive Motor Inquiry', customerCode: 'CUST-001', productFamily: 'AUTO_MOTOR', caseType: 'bom', flowTemplateKey: 'full_lifecycle', idempotencyKey: 'create-case-002' }
    })
    expect(result).toMatchObject({ success: true, refresh: true, data: { receipt } })
    expect(inquiryService.createCase).toHaveBeenCalledWith(expect.objectContaining({
      caseNo: 'CASE-002', title: 'Example Automotive Motor Inquiry',
      customerCode: 'CUST-001',
      caseType: 'bom',
      flowTemplateKey: 'full_lifecycle',
      scope: expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'assistant-1' })
    }))
    expect(service.listCustomerProjectOptions).not.toHaveBeenCalled()
  })

  it('rejects a retired notice template before creating a Case', async () => {
    const inquiry = { createCase: jest.fn() }
    const provider = createProvider(createService(), inquiry, createWorkbench())
    const result = await provider.executeViewAction(inquiryContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'create_case', {
      input: { caseNo: 'AUTO-002', title: '汽车电机', customerCode: 'AUTO', caseType: 'bom', flowTemplateKey: 'technical_notice_bom_change', idempotencyKey: 'notice-create-002' }
    })
    expect(result.success).toBe(false)
    expect(inquiry.createCase).not.toHaveBeenCalled()
  })

  it('projects the current Assistant Feature and action boundary for the remote UI', async () => {
    const service = createService()
    const provider = createProvider(service)
    const restrictedContext = {
      ...context,
      capabilities: { features: [BOM_LIFECYCLE_WORKBENCH_FEATURE, BOM_CASE_DOCUMENTS_FEATURE] }
    } as never

    const result = await provider.getViewData(restrictedContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'cases' }
    })
    expect(service.listCases).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', xpertId: 'assistant-1' }), 1, 20, undefined, ['case-1'])

    expect(result.meta).toMatchObject({
      availableFeatureKeys: [BOM_LIFECYCLE_WORKBENCH_FEATURE, BOM_CASE_DOCUMENTS_FEATURE],
      availableActionKeys: expect.arrayContaining(['refresh', 'ensure_case_scope', 'upload_case_document', 'refresh_agent_execution', 'run_flow_node_agent']),
      flowTemplates: expect.arrayContaining([
        expect.objectContaining({ value: 'sales_inquiry', version: 1 }),
        expect.objectContaining({ value: 'full_lifecycle', version: 4 }),
        expect.objectContaining({ value: 'contract_document_to_bom', version: 2 }),
        expect.objectContaining({ value: 'sales_order_to_bom', version: 2 })
      ])
    })
    expect((result.meta as any).availableActionKeys).not.toEqual(expect.arrayContaining([
      'create_case', 'bind_master_data_context', 'create_technical_bom'
    ]))

    const orchestratorResult = await provider.getViewData({
      ...restrictedContext,
      hostState: { agent: { key: 'Agent_LifecycleOrchestrator' } },
      capabilities: { features: [BOM_LIFECYCLE_WORKBENCH_FEATURE] }
    } as never, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'cases' }
    })
    const actions = (orchestratorResult.meta as any).availableActionKeys
    expect(actions).toContain('run_pbom_match')
    expect(actions).not.toContain('activate_notice_interpretation')
    expect(actions).not.toContain('create_technical_bom_from_plan')
  })

  it('rejects a node action when the current Assistant lacks its required Feature', async () => {
    const engineering = { lockTechnicalBom: jest.fn() }
    const provider = createProvider(createService(), {}, createWorkbench(), engineering)
    const restrictedContext = {
      ...context,
      capabilities: { features: [BOM_LIFECYCLE_WORKBENCH_FEATURE, BOM_REQUIREMENT_BASELINE_FEATURE] }
    } as never

    const result = await provider.executeViewAction(restrictedContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'lock_technical_bom', {
      input: {
        caseId,
        bomId: '22222222-2222-4222-8222-222222222222',
        expectedRevision: 1,
        changeSummary: 'Lock validated technical BOM',
        idempotencyKey: 'lock-technical-bom-001'
      }
    })

    expect(result).toMatchObject({
      success: false,
      data: { errorCode: 'flow_action_not_available' }
    })
    expect(result.data).not.toHaveProperty('requiredFeatureKeys')
    expect(engineering.lockTechnicalBom).not.toHaveBeenCalled()
  })

  it('returns the frozen Super BOM review tree for technical-notice interpretation', async () => {
    const service = createService()
    const noticeOverview = {
      ...caseOverview(),
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 4
    }
    noticeOverview.flow = new FlowCaseProjectionService(new FlowTemplateRegistry()).project(noticeOverview)
    service.getCaseOverview.mockResolvedValue(noticeOverview)
    const projection = {
      schemaVersion: 'technical-notice-review-tree@1',
      interpretationId: '22222222-2222-4222-8222-222222222222',
      interpretationRevision: 13,
      superBom: { familyCode: 'AUTO-MOTOR-001', version: '1.0' },
      nodes: [],
      unlocated: []
    }
    const technicalNoticeInterpretation = { getReviewTree: jest.fn(async () => projection) }
    const provider = createProvider(service, {}, createWorkbench(), {}, {}, undefined, technicalNoticeInterpretation)

    const result = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'technical_notice_review_tree', caseId }
    })

    expect(result).toEqual({ item: projection, meta: { tableKey: 'technical_notice_review_tree' } })
    expect(technicalNoticeInterpretation.getReviewTree).toHaveBeenCalledWith(caseId, expect.objectContaining({
      tenantId: 'tenant-1', organizationId: 'org-1'
    }))
  })

  it('returns an empty BOM operation page before the change plan is generated', async () => {
    const service = createService()
    const noticeOverview = {
      ...caseOverview(),
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5
    }
    noticeOverview.flow = new FlowCaseProjectionService(new FlowTemplateRegistry()).project(noticeOverview)
    service.getCaseOverview.mockResolvedValue(noticeOverview)
    const bomChangePlans = {
      getCurrent: jest.fn(async () => undefined),
      listOperations: jest.fn(async () => ({ items: [{ operationKey: 'unexpected' }], total: 1, revision: 1, nextCursor: null }))
    }
    const provider = createProvider(service, {}, createWorkbench(), {}, {}, undefined, undefined, bomChangePlans)

    const result = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      page: 1,
      pageSize: 50,
      parameters: { table: 'bom_change_operations', caseId }
    })

    expect(result).toEqual({
      items: [],
      total: 0,
      meta: { tableKey: 'bom_change_operations', revision: null, nextCursor: null }
    })
    expect(bomChangePlans.getCurrent).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      scope: expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' })
    }))
    expect(bomChangePlans.listOperations).not.toHaveBeenCalled()
  })

  it('lists existing customer/project codes and published Super BOM families for Case creation', async () => {
    const service = createService()
    const provider = createProvider(service, {}, createWorkbench(), {}, {
      listPublishedOptions: jest.fn(async () => [{
        familyId: '22222222-2222-4222-8222-222222222222',
        familyCode: 'AUTO_MOTOR',
        familyName: 'Automotive motor',
        versionId: '33333333-3333-4333-8333-333333333333',
        version: '1.2.0',
        revision: 4
      }])
    })

    const result = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'create_case_options' }
    })

    expect(result.item).toEqual({
      customerProjectCodes: [expect.objectContaining({ value: 'CUST-002', hasKnowledgeFolder: true })],
      productFamilies: [expect.objectContaining({ value: 'AUTO_MOTOR', description: 'v1.2.0 · R4' })],
      flowTemplates: expect.arrayContaining([
        expect.objectContaining({ value: 'sales_inquiry', caseType: 'sales_inquiry', version: 1 }),
        expect.objectContaining({ value: 'full_lifecycle', version: 4 }),
        expect.objectContaining({ value: 'contract_document_to_bom', version: 2 }),
        expect.objectContaining({ value: 'sales_order_to_bom', version: 2 })
      ])
    })
    expect(result.item.flowTemplates).toEqual(expect.arrayContaining([
      expect.objectContaining({
        nodePreview: expect.arrayContaining([
          expect.objectContaining({ nodeKey: 'new-material-router', kind: 'router', laneKey: undefined }),
          expect.objectContaining({ nodeKey: 'flow-complete', kind: 'terminal', laneKey: undefined })
        ])
      })
    ]))
    expect(service.listCustomerProjectOptions).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', organizationId: 'org-1'
    }))
  })

  it('links every KnowledgeDocument matching the current catalog filter in one batch', async () => {
    const knowledgebaseId = '33333333-3333-4333-8333-333333333333'
    const workbench = {
      ...createWorkbench(),
      listSourceDocuments: jest.fn(async () => ({
        knowledgebaseId,
        documents: [
          { id: 'document-1', name: 'technical-agreement.pdf', status: 'finish', knowledgebaseId },
          { id: 'document-2', name: 'drawing-01.pdf', status: 'finish', knowledgebaseId }
        ],
        total: 2,
        page: 1,
        pageSize: 50
      })),
      requireDocumentReference: jest.fn(async ({ knowledgeDocumentId }: { knowledgeDocumentId: string }) => ({
        knowledgebaseId,
        knowledgeDocumentId,
        name: `${knowledgeDocumentId}.pdf`,
        status: 'recognized'
      }))
    }
    const receipt = { aggregateId: caseId, caseId, revision: 7, status: 'draft', stage: 'evidence_processing', changedIds: ['source-1', 'source-2'] }
    const inquiryService = { registerSources: jest.fn(async () => receipt) }
    const provider = createProvider(createService(), inquiryService, workbench)

    const result = await provider.executeViewAction(inquiryContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'register_all_sources', {
      input: {
        caseId,
        expectedRevision: 6,
        search: 'motor',
        changeSummary: 'Link all matching controlled source documents',
        idempotencyKey: 'link-all-source-documents-001'
      }
    })

    expect(result).toMatchObject({ success: true, data: { receipt, linkedCount: 2, skippedCount: 0 } })
    expect(workbench.listSourceDocuments).toHaveBeenCalledWith(expect.objectContaining({ search: 'motor', page: 1, pageSize: 50 }))
    expect(inquiryService.registerSources).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      expectedRevision: 6,
      sources: expect.arrayContaining([
        expect.objectContaining({ knowledgeDocumentId: 'document-1', sourceType: 'technical_agreement' }),
        expect.objectContaining({ knowledgeDocumentId: 'document-2', sourceType: 'drawing' })
      ])
    }))
  })

  it('reassigns Case master data through an auditable baseline revision', async () => {
    const nextVersionId = '22222222-2222-4222-8222-222222222222'
    const receipt = {
      aggregateType: 'CaseMasterDataContext', aggregateId: 'context-2', caseId,
      revision: 15, status: 'frozen', stage: 'difference_review'
    }
    const masterDataContext = { reassign: jest.fn(async () => receipt) }
    const provider = createProvider(createService(), {}, createWorkbench(), {}, masterDataContext)
    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'reassign_master_data_context', {
      input: {
        caseId,
        expectedRevision: 14,
        superBomVersionId: nextVersionId,
        changeSummary: 'Reassign MOTOR_01 taxonomy revision',
        idempotencyKey: 'reassign-master-data-001'
      }
    })
    expect(result).toMatchObject({ success: true, refresh: true, data: { receipt } })
    expect(masterDataContext.reassign).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      expectedRevision: 14,
      superBomVersionId: nextVersionId,
      scope: expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'assistant-1' })
    }))
  })

  it('keeps the flow_case first paint light and loads step tables lazily', async () => {
    const service = createService()
    const provider = createProvider(service)
    const result = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, { parameters: { table: 'flow_case', caseId } })
    expect(result.item).toEqual({ overview: expect.objectContaining({
      id: caseId,
      stage: 'bom_engineering',
      activeAgentKey: 'Agent_BomEngineer',
      masterDataOptions: [],
      agentExecutions: [expect.objectContaining({ workflow: 'requirement_extraction', status: 'succeeded' })],
      allowedUploadSourceTypes: [
        'sales_order', 'purchase_order', 'inquiry_form', 'technical_agreement', 'quotation', 'contract', 'technical_notice', 'bom', 'drawing', 'datasheet', 'other'
      ],
      defaultUploadSourceType: 'inquiry_form',
      caseKnowledgeScope: null,
      flow: expect.objectContaining({ templateVersion: 3, accessModel: 'lane_owned' })
    }) })
    expect(service.getCaseOverview).toHaveBeenCalledWith(caseId, expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'assistant-1' }))
    expect(service.listSources).not.toHaveBeenCalled()
    const sources = await provider.getViewData(inquiryContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, { page: 1, pageSize: 20, parameters: { table: 'sources', caseId } })
    expect(sources).toMatchObject({ items: [], total: 0 })
    expect(service.listSources).toHaveBeenCalledWith(caseId, expect.any(Object), 1, 20)
  })

  it.each(['contract_document_to_bom', 'sales_order_to_bom'])('loads only graph status for %s instead of catalogues and execution history', async flowTemplateKey => {
    const service = createService(), workbench = createWorkbench()
    const masterData = { listPublishedOptions: jest.fn(async () => []) }
    const { flow: _flow, ...base } = caseOverview()
    const documentBom = { canConfirmProducts: false, viewKey: 'bom_lifecycle_contract_bom_studio', nodes: {} }
    const overview = { ...base, flowTemplateKey, flowTemplateVersion: 1, documentBom }
    service.getCaseOverview.mockResolvedValue({ ...overview, flow: new FlowCaseProjectionService(new FlowTemplateRegistry()).project(overview) })
    const provider = createProvider(service, {}, workbench, {}, masterData)
    for (const table of ['flow_case', 'case_overview']) {
      const result = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, { parameters: { table, caseId } })
      const expected = expect.objectContaining({ id: caseId, documentBom, flow: expect.objectContaining({ templateKey: flowTemplateKey }) })
      expect(result.item).toEqual(table === 'flow_case' ? { overview: expected } : expected)
      const item = table === 'flow_case' ? result.item.overview : result.item
      expect(item).not.toHaveProperty('masterDataOptions')
      expect(item).not.toHaveProperty('agentExecutions')
      expect(item).not.toHaveProperty('caseKnowledgeScope')
    }
    expect(masterData.listPublishedOptions).not.toHaveBeenCalled()
    expect(workbench.listLatestAgentExecutions).not.toHaveBeenCalled()
  })

  it('authorizes shared requirement tables through the technical-notice baseline node', async () => {
    const service = createService()
    const { flow: _legacyFlow, ...baseOverview } = caseOverview()
    const technicalNoticeOverview = {
      ...baseOverview,
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 3,
      counts: { ...baseOverview.counts, technicalNoticeSourceCount: 1 }
    }
    service.getCaseOverview.mockResolvedValue({
      ...technicalNoticeOverview,
      flow: new FlowCaseProjectionService(new FlowTemplateRegistry()).project(technicalNoticeOverview)
    })
    const workbench = createWorkbench()
    const provider = createProvider(service, {}, workbench)

    const flowCase = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'flow_case', caseId }
    })
    expect(flowCase.item).toEqual({ overview: expect.objectContaining({
      allowedUploadSourceTypes: ['technical_notice', 'contract', 'bom'],
      defaultUploadSourceType: 'technical_notice'
    }) })

    const history = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      page: 1,
      pageSize: 200,
      parameters: { table: 'agent_executions', caseId, nodeKey: 'technical-notice-baseline' }
    })
    expect(history).toMatchObject({ items: [{ status: 'succeeded' }], total: 1 })
    expect(workbench.listAgentExecutions).toHaveBeenCalledWith(expect.objectContaining({
      caseId, nodeKey: 'technical-notice-baseline'
    }))

    const denied = await provider.getViewData(inquiryContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'requirement_extraction', caseId }
    })
    expect(denied).toMatchObject({ meta: { errorCode: 'flow_action_not_available', tableKey: 'requirement_extraction' } })
  })

  it('enriches legacy Case source rows with the current KnowledgeDocument processor label', async () => {
    const service = createService()
    service.listSources.mockResolvedValueOnce({
      ...table('sources'),
      items: [{
        id: '22222222-2222-4222-8222-222222222222',
        name: 'contract.pdf',
        sourceType: 'contract',
        knowledgebaseId: '33333333-3333-4333-8333-333333333333',
        knowledgeDocumentId: 'document-1',
        processorType: null,
        recognitionProvider: null
      }],
      total: 1
    })
    const workbench = {
      ...createWorkbench(),
      requireDocumentReference: jest.fn(async () => ({
        knowledgebaseId: '33333333-3333-4333-8333-333333333333',
        knowledgeDocumentId: 'document-1',
        name: 'contract.pdf',
        status: 'recognized',
        platformStatus: 'finish',
        processorType: 'baidu-paddleocr-vl',
        processorLabel: { en_US: 'Baidu PaddleOCR-VL', zh_Hans: '百度 PaddleOCR-VL' },
        chunkCount: 12
      }))
    }
    const provider = createProvider(service, {}, workbench)
    const result = await provider.getViewData(
      { ...inquiryContext, locale: 'zh-Hans' } as never,
      BOM_LIFECYCLE_FLOW_VIEW_KEY,
      { page: 1, pageSize: 20, parameters: { table: 'sources', caseId } }
    )

    expect(result.items).toEqual([expect.objectContaining({
      processorType: 'baidu-paddleocr-vl',
      processorLabel: '百度 PaddleOCR-VL',
      platformStatus: 'finish',
      chunkCount: 12
    })])
    expect(workbench.requireDocumentReference).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      knowledgeDocumentId: 'document-1'
    }))
  })

  it('rejects an invalid Case id before querying persistence', async () => {
    const service = createService()
    const provider = createProvider(service)
    await expect(provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, { parameters: { table: 'flow_case', caseId: '../other-tenant' } })).rejects.toThrow('caseId must be a UUID')
    expect(service.getCaseOverview).not.toHaveBeenCalled()
  })

  it('loads the authoritative requirement summary and forwards bounded filters', async () => {
    const service = createService()
    const provider = createProvider(service)
    const summary = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'requirement_summary', caseId }
    })
    expect(summary).toMatchObject({ item: { total: 40, pending: 40, canLock: false } })
    expect(service.getRequirementReviewSummary).toHaveBeenCalledWith(caseId, expect.any(Object))

    await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      page: 2,
      pageSize: 10,
      search: 'rotation',
      parameters: {
        table: 'requirements', caseId, status: 'conflict', confidenceBand: 'medium',
        riskLevel: 'high', category: 'mechanical', sourceDocumentId: '22222222-2222-4222-8222-222222222222'
      }
    })
    expect(service.listRequirements).toHaveBeenCalledWith(caseId, expect.any(Object), 2, 10, {
      status: 'conflict', confidenceBand: 'medium', riskLevel: 'high', category: 'mechanical',
      sourceDocumentId: '22222222-2222-4222-8222-222222222222'
    }, 'rotation')

    await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      page: 1, pageSize: 100, search: 'voltage', parameters: { table: 'requirement_review_fields', caseId }
    })
    expect(service.listRequirementReviewFields).toHaveBeenCalledWith(caseId, expect.any(Object), 1, 100, 'voltage')
  })

  it('loads virtual missing requirement detail by field selector without treating the row id as a UUID', async () => {
    const service = createService()
    const result = await createProvider(service).getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'requirement_detail', caseId, scopeId: 'case', fieldKey: 'contract_info' }
    })

    expect(result).toMatchObject({ item: {
      id: 'missing:case:contract_info', scopeId: 'case', requirementKey: 'contract_info', status: 'missing', evidence: []
    } })
    expect(service.getRequirementReviewFieldDetail).toHaveBeenCalledWith(caseId, 'case', 'contract_info', expect.any(Object))
    expect(service.getRequirementDetail).not.toHaveBeenCalled()
  })

  it('returns a controlled bad request for an invalid persisted requirement id', async () => {
    const service = createService()
    await expect(createProvider(service).getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'requirement_detail', caseId, requirementId: 'missing:case:contract_info' }
    })).rejects.toMatchObject({ status: 400 })
    expect(service.getRequirementDetail).not.toHaveBeenCalled()
  })

  it('exposes and refreshes the Case-linked Assistant execution for ChatKit navigation', async () => {
    const workbench = createWorkbench()
    const flowNodeExecutions = {
      listCaseExecutions: jest.fn(async () => []),
      listLatest: jest.fn(async () => []),
      listNodeExecutions: jest.fn(async () => workbench.listAgentExecutions({
        caseId, workflow: 'requirement_extraction', page: 1, pageSize: 200, scope: {}
      })),
      getLatestNodeExecution: jest.fn(async () => workbench.getLatestAgentExecution({
        caseId, workflow: 'requirement_extraction', scope: {}
      })),
      refresh: jest.fn(async () => workbench.refreshLatestAgentExecution({
        caseId, workflow: 'requirement_extraction', xpertId: 'assistant-1', scope: {}
      }))
    }
    const provider = createProvider(createService(), {}, workbench, {}, {}, flowNodeExecutions)

    const loaded = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      parameters: { table: 'agent_execution', caseId, nodeKey: 'requirement-baseline' }
    })
    expect(loaded.item).toMatchObject({
      status: 'succeeded',
      conversationId: '88888888-8888-4888-8888-888888888888',
      executionId: '99999999-9999-4999-8999-999999999999'
    })
    expect(flowNodeExecutions.getLatestNodeExecution).toHaveBeenCalledWith(expect.objectContaining({
      caseId, nodeKey: 'requirement-baseline', scope: expect.objectContaining({ tenantId: 'tenant-1' })
    }))

    const history = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      page: 1, pageSize: 200, parameters: { table: 'agent_executions', caseId, nodeKey: 'requirement-baseline' }
    })
    expect(history).toMatchObject({ items: [{ status: 'succeeded' }], total: 1 })
    expect(flowNodeExecutions.listNodeExecutions).toHaveBeenCalledWith(expect.objectContaining({
      caseId, nodeKey: 'requirement-baseline', xpertId: 'assistant-1', page: 1, pageSize: 200
    }))

    const pbomHistory = await provider.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      page: 1, pageSize: 10, parameters: { table: 'agent_executions', caseId, nodeKey: 'pbom-selection' }
    })
    expect(pbomHistory).toMatchObject({ items: [{ status: 'succeeded' }], total: 1 })
    expect(flowNodeExecutions.listNodeExecutions).toHaveBeenCalledWith(expect.objectContaining({
      caseId, nodeKey: 'pbom-selection', xpertId: 'assistant-1', page: 1, pageSize: 10
    }))

    const refreshed = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'refresh_agent_execution', {
      input: { caseId, nodeKey: 'requirement-baseline' }
    })
    expect(refreshed).toMatchObject({ success: true, refresh: false, data: { agentExecution: { status: 'succeeded' } } })
    expect(flowNodeExecutions.refresh).toHaveBeenCalledWith(expect.objectContaining({
      caseId, nodeKey: 'requirement-baseline', xpertId: 'assistant-1'
    }))

    await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'refresh_agent_execution', {
      input: { caseId, nodeKey: 'pbom-selection' }
    })
    expect(flowNodeExecutions.refresh).toHaveBeenCalledWith(expect.objectContaining({
      caseId, nodeKey: 'pbom-selection', xpertId: 'assistant-1'
    }))
  })

  it('passes targeted fields and optional user guidance to the BOM Agent that owns the baseline node', async () => {
    const service = createService()
    service.getCaseSummary.mockResolvedValueOnce({
      id: caseId,
      caseNo: 'CASE-001',
      revision: 8,
      stage: 'difference_review',
      references: { baselineId: '22222222-2222-4222-8222-222222222222' }
    })
    const current = caseOverview()
    const executableOverview = {
      ...current,
      revision: 8,
      flow: {
        ...current.flow,
        routeRevision: 3,
        nodes: current.flow.nodes.map((node) => node.nodeKey === 'requirement-baseline'
          ? { ...node, status: 'active' as const, executable: true }
          : node)
      }
    }
    service.getCaseOverview.mockResolvedValueOnce(executableOverview).mockResolvedValueOnce(executableOverview)
    const workbench = {
      ...createWorkbench(),
      startAgentExtraction: jest.fn(async () => ({ conversationId: 'conversation-2', executionId: 'execution-2' }))
    }
    const flowNodeExecutions = {
      listCaseExecutions: jest.fn(async () => []),
      listLatest: jest.fn(async () => []),
      start: jest.fn(async () => ({
        disposition: 'started', nodeKey: 'requirement-baseline', executionProfileKey: 'bom_engineering',
        executorAgentKey: 'Agent_BomEngineer', task: { conversationId: 'conversation-2', executionId: 'execution-2' }
      }))
    }
    const provider = createProvider(service, {}, workbench, {}, {}, flowNodeExecutions)

    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'run_flow_node_agent', {
      input: {
        caseId,
        nodeKey: 'requirement-baseline',
        expectedCaseRevision: 8,
        flowRouteRevision: 3,
        operationId: '33333333-3333-4333-8333-333333333333',
        targetRequirementKeys: ['power_factor', 'shaft_extension_spec'],
        userGuidance: '优先检查询价表附页和图纸标注。'
      }
    })

    expect(result).toMatchObject({ success: true, refresh: false, data: { task: { executionId: 'execution-2' } } })
    expect(flowNodeExecutions.start).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      nodeKey: 'requirement-baseline',
      expectedCaseRevision: 8,
      flowRouteRevision: 3,
      targetRequirementKeys: ['power_factor', 'shaft_extension_spec'],
      userGuidance: '优先检查询价表附页和图纸标注。'
    }))
  })

  it('restarts only the extraction Run selected by the execution record', async () => {
    const service = createService()
    service.getCaseSummary.mockResolvedValueOnce({
      id: caseId,
      caseNo: 'CASE-001',
      revision: 8,
      stage: 'difference_review',
      references: { baselineId: '22222222-2222-4222-8222-222222222222' }
    })
    const workbench = {
      ...createWorkbench(),
      restartAgentExtraction: jest.fn(async () => ({
        task: { status: 'running', executionId: 'execution-new' },
        supersededRunId: '44444444-4444-4444-8444-444444444444'
      }))
    }
    const provider = createProvider(service, {}, workbench)

    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'restart_inquiry_agent', {
      input: {
        caseId,
        expectedRevision: 8,
        idempotencyKey: '33333333-3333-4333-8333-333333333333',
        runId: '44444444-4444-4444-8444-444444444444',
        confirmRestart: true
      }
    })

    expect(result).toMatchObject({ success: true, refresh: false })
    expect(workbench.restartAgentExtraction).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '44444444-4444-4444-8444-444444444444'
    }))
  })

  it('keeps manual correction as a single edit action instead of a review workflow', async () => {
    const requirementId = '44444444-4444-4444-8444-444444444444'
    const receipt = { aggregateType: 'RequirementItem', aggregateId: requirementId, revision: 9, status: 'candidate' }
    const inquiryService = { updateRequirementValue: jest.fn(async () => receipt) }
    const provider = createProvider(createService(), inquiryService)

    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'update_requirement_value', {
      input: {
        caseId,
        requirementId,
        expectedRevision: 8,
        normalizedValue: 'IP55',
        comment: '按最新技术协议修正。',
        changeSummary: 'Correct protection grade',
        idempotencyKey: '55555555-5555-4555-8555-555555555555'
      }
    })

    expect(result).toMatchObject({ success: true, refresh: true, data: { receipt } })
    expect(inquiryService.updateRequirementValue).toHaveBeenCalledWith(expect.objectContaining({
      normalizedValue: 'IP55',
      comment: '按最新技术协议修正。'
    }))
  })

  it('allows a responsible user to supply a missing repeatable requirement value', async () => {
    const receipt = { aggregateType: 'RequirementItem', aggregateId: '44444444-4444-4444-8444-444444444444', status: 'candidate' }
    const inquiryService = { upsertRequirement: jest.fn(async () => receipt) }
    const provider = createProvider(createService(), inquiryService)

    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'upsert_requirement_value', {
      input: {
        caseId,
        baselineId: '22222222-2222-4222-8222-222222222222',
        scopeId: 'change-001',
        requirementKey: 'change_action',
        category: 'notice_change',
        normalizedValue: 'add',
        riskLevel: 'critical',
        evidenceText: 'Responsible engineer verified the notice change.',
        changeSummary: 'Supply missing change action',
        idempotencyKey: '55555555-5555-4555-8555-555555555555'
      }
    })

    expect(result).toMatchObject({ success: true, refresh: true, data: { receipt } })
    expect(inquiryService.upsertRequirement).toHaveBeenCalledWith(expect.objectContaining({
      scopeId: 'change-001', requirementKey: 'change_action', normalizedValue: 'add', status: 'candidate'
    }))
  })

  it('routes governed material submission, formal-number writeback and cancellation to the engineering service', async () => {
    const requestId = '22222222-2222-4222-8222-222222222222'
    const engineering = {
      submitMaterialRequest: jest.fn(async () => ({ aggregateId: requestId, status: 'submitted' })),
      resolveMaterialRequest: jest.fn(async () => ({ aggregateId: requestId, status: 'coded' })),
      cancelMaterialRequest: jest.fn(async () => ({ aggregateId: requestId, status: 'cancelled' }))
    }
    const provider = createProvider(createService(), {}, createWorkbench(), engineering)
    const base = { caseId, expectedRevision: 3, materialRequestId: requestId, changeSummary: 'Process material request', idempotencyKey: 'material-request-action-1' }

    await expect(provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'submit_material_request', { input: base })).resolves.toMatchObject({ success: true })
    await expect(provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'resolve_material_request', { input: { ...base, idempotencyKey: 'material-request-action-2', materialNo: 'MAT-001', materialName: 'Automotive motor component', resolutionMode: 'reuse' } })).resolves.toMatchObject({ success: true })
    await expect(provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'cancel_material_request', { input: { ...base, idempotencyKey: 'material-request-action-3', reason: 'The component is no longer required' } })).resolves.toMatchObject({ success: true })

    expect(engineering.submitMaterialRequest).toHaveBeenCalledWith(expect.objectContaining({ materialRequestId: requestId, scope: expect.objectContaining({ tenantId: 'tenant-1' }) }))
    expect(engineering.resolveMaterialRequest).toHaveBeenCalledWith(expect.objectContaining({ materialNo: 'MAT-001', resolutionMode: 'reuse' }))
    expect(engineering.cancelMaterialRequest).toHaveBeenCalledWith(expect.objectContaining({ reason: 'The component is no longer required' }))
  })

  it('routes the explicit development-only one-click material approval simulation', async () => {
    const engineering = {
      simulateApproveAllMaterialRequests: jest.fn(async () => ({
        aggregateId: 'bom-1', aggregateType: 'MaterialApprovalSimulation', status: 'validated', revision: 4
      }))
    }
    const provider = createProvider(createService(), {}, createWorkbench(), engineering)

    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'simulate_approve_all_material_requests', {
      input: {
        caseId,
        expectedRevision: 3,
        technicalBomId: '22222222-2222-4222-8222-222222222222',
        developmentOverride: true,
        changeSummary: 'Simulate complete material approval workflow',
        idempotencyKey: 'simulate-material-approval-1'
      }
    })

    expect(result).toMatchObject({ success: true, refresh: true })
    expect(engineering.simulateApproveAllMaterialRequests).toHaveBeenCalledWith(expect.objectContaining({
      caseId,
      developmentOverride: true,
      scope: expect.objectContaining({ tenantId: 'tenant-1' })
    }))
  })

  it('publishes publicVisitor read-only manifests on agent and project.content slots', () => {
    const provider = createProvider()
    const [agentManifest] = provider.getViewManifests(context, 'agent.workbench.fixed')
    expect(agentManifest.access).toEqual({ publicVisitor: 'allow' })

    const projectContext = {
      hostType: 'project',
      hostId: 'project-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'visitor-1',
      slots: ['project.content']
    } as never
    const [projectManifest] = provider.getViewManifests(projectContext, 'project.content')
    expect(projectManifest.key).toBe(BOM_LIFECYCLE_FLOW_VIEW_KEY)
    expect(projectManifest.access).toEqual({ publicVisitor: 'allow' })
    expect(projectManifest.activation).toBeUndefined()
    expect(projectManifest.workbench).toBeUndefined()
    expect(projectManifest.hostEvents).toBeUndefined()
  })

  it('serves read-only overview/case data and rejects private tables, cross-project Cases, and mutations for visitors', async () => {
    const service = createService()
    const provider = createProvider(service)
    const visitorContext = {
      hostType: 'project',
      hostId: 'project-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'visitor-1',
      slots: ['project.content']
    } as never

    const flowCase = await provider.getViewData(visitorContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      selectionId: caseId,
      parameters: { table: 'flow_case', caseId }
    }) as { meta?: { readOnly?: boolean; availableActionKeys?: string[] }; item?: { overview?: { flow?: { nodes?: Array<{ workspaceKey?: string; accessLevel?: string; workspaceMode?: string; canOpenDetails?: boolean; canOpenWorkspace?: boolean; canExecute?: boolean; allowedActions?: string[] }> } } } }
    expect(flowCase.meta).toMatchObject({ readOnly: true, availableActionKeys: [] })
    const workspaceNode = flowCase.item?.overview?.flow?.nodes?.find((node) => node.workspaceKey)
    expect(workspaceNode).toMatchObject({
      accessLevel: 'overview_only',
      workspaceMode: 'read_only',
      canOpenDetails: true,
      canOpenWorkspace: true,
      canExecute: false,
      allowedActions: []
    })

    for (const tableKey of ['knowledge_setup', 'processor_connections', 'create_case_options']) {
      const blocked = await provider.getViewData(visitorContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
        parameters: { table: tableKey }
      })
      expect(blocked).toEqual({ item: null, items: [], total: 0, meta: { tableKey, readOnly: true } })
    }
    expect(service.listCustomerProjectOptions).not.toHaveBeenCalled()

    await expect(provider.getViewData(visitorContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, {
      selectionId: '99999999-9999-4999-8999-999999999999',
      parameters: { table: 'flow_case', caseId: '99999999-9999-4999-8999-999999999999' }
    })).rejects.toThrow('case_project_mismatch')

    const action = await provider.executeViewAction(visitorContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'create_case', { input: {} })
    expect(action).toMatchObject({ success: false, data: { errorCode: 'flow_action_not_available' } })
    const fileAction = await provider.executeViewFileAction(visitorContext, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'upload_case_document', { input: {} }, { buffer: Buffer.from('x'), originalname: 'a.pdf', mimetype: 'application/pdf' })
    expect(fileAction).toMatchObject({ success: false, data: { errorCode: 'flow_action_not_available' } })
  })
})
