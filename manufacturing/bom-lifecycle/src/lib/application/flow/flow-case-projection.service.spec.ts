jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { FlowTemplateRegistry, type FlowRouteDecisionMap } from '../../domain/flow-template.registry'
import { FlowCaseProjectionService } from './flow-case-projection.service'

describe('FlowCaseProjectionService', () => {
  const service = new FlowCaseProjectionService(new FlowTemplateRegistry())

  it.each(['ready', 'accepted'])('ends version 4 only after the production receipt is accepted (%s)', (status) => {
    const input = overview({ templateVersion: 4, decisions: decision('new_material_not_required'), technicalBomStatus: 'locked' })
    const flow = service.project({ ...input, artifacts: {
      ...input.artifacts,
      quotation: { id: 'quotation-001', revision: 1, status: 'locked', currency: 'CNY', totalAmount: '100' },
      contract: { id: 'contract-001', revision: 1, status: 'signed' },
      production: { id: 'release-001', status }
    } })
    expect(flow.nodes.some((node) => node.nodeKey === 'technical-notice')).toBe(false)
    expect(flow.flowStatus === 'completed').toBe(status === 'accepted')
    expect(flow.nodes.find((node) => node.nodeKey === 'flow-complete')).toMatchObject({
      presentationLaneKey: 'contract-fulfillment', status: status === 'accepted' ? 'completed' : 'not_started'
    })
  })

  it('blocks an undecided Router and does not render an empty material lane', () => {
    const flow = service.project(overview())
    expect(flow.nodes.find((node) => node.nodeKey === 'new-material-router')?.status).toBe('blocked')
    expect(flow.nodes.find((node) => node.nodeKey === 'technical-bom-lock')?.status).toBe('not_started')
    expect(flow.lanes.map((lane) => lane.laneKey)).not.toContain('material-master')
    expect(flow.nodes.find((node) => node.nodeKey === 'master-data-context')).toMatchObject({
      accountableRoleKey: 'bom_engineer',
      executionProfileKey: 'bom_engineering',
      executionMode: 'agent_assisted',
      executorAgentKey: 'Agent_BomEngineer'
    })
    expect(flow.nodes.find((node) => node.nodeKey === 'new-material-router')).toMatchObject({
      executionProfileKey: 'flow_system', executionMode: 'system', executorAgentKey: undefined
    })
    expect(flow.executionProfiles.map((profile) => profile.executionProfileKey)).toEqual(expect.arrayContaining([
      'inquiry_engineering', 'bom_engineering', 'commercial_engineering', 'fulfillment_coordination', 'flow_system'
    ]))
  })

  it('renders the material lane only for the selected new-material outlet', () => {
    const flow = service.project(overview({ decisions: decision('new_material_required'), newMaterialCount: 1 }))
    expect(flow.lanes.map((lane) => lane.laneKey)).not.toContain('material-master')
    expect(flow.lanes.find((lane) => lane.laneKey === 'bom-engineering')?.executionProfileKeys).toEqual(['bom_engineering'])
    expect(flow.edges).toContainEqual({ from: 'new-material-router', to: 'new-material', conditionKey: 'new_material_required', routeState: 'selected', label: { en_US: 'New material required', zh_Hans: '需要新物料' } })
  })

  it('skips the material node and completes the notice template after BOM lock', () => {
    const input = overview({ templateKey: 'technical_notice_bom_change', decisions: decision('new_material_not_required'), technicalBomStatus: 'locked' })
    input.counts.technicalNoticeSourceCount = 1
    const flow = service.project(input)
    expect(flow.nodes.find((node) => node.nodeKey === 'new-material')?.status).toBe('not_applicable')
    expect(flow.flowStatus).toBe('completed')
    expect(flow.nodes.some((node) => node.nodeKey === 'quotation')).toBe(false)
  })

  it('ends v5 in the governed no-BOM-change terminal without exposing draft materialization', () => {
    const input = overview({ templateKey: 'technical_notice_bom_change', templateVersion: 5, technicalBomStatus: null })
    input.counts.technicalNoticeSourceCount = 1
    input.technicalNoticeInterpretation = { id: 'interpretation-001', revision: 2, status: 'confirmed', contractFeatureCount: 4, blockerCount: 0, featureCount: 2, clauseCount: 1, nonBomCount: 1 }
    input.bomChangePlan = { id: 'plan-001', revision: 1, status: 'no_effective_change', operationCount: 0, conflictCount: 0, newMaterialCount: 0, contentHash: 'no-change-plan-hash' }
    const flow = service.project(input)
    expect(flow.nodes.find((node) => node.nodeKey === 'technical-notice-bom-review')?.status).toBe('completed')
    expect(flow.nodes.find((node) => node.nodeKey === 'technical-bom-draft')?.status).toBe('not_applicable')
    expect(flow.nodes.find((node) => node.nodeKey === 'technical-bom-lock')?.status).toBe('not_applicable')
    expect(flow.nodes.find((node) => node.nodeKey === 'flow-complete')?.status).toBe('completed')
    expect(flow.flowStatus).toBe('completed')
  })

  it('projects Assistant Avatars only onto business lanes and overlays system nodes on the predecessor lane', () => {
    const input = overview({ templateKey: 'technical_notice_bom_change' })
    const flow = service.project(input)
    expect(flow.lanes.find((lane) => lane.laneKey === 'technical-inquiry')).toMatchObject({
      assistantTitle: '技术征询工程助手',
      assistantAvatar: { emoji: { unified: '1F4AC' } }
    })
    expect(flow.lanes.find((lane) => lane.laneKey === 'bom-engineering')).toMatchObject({
      assistantTitle: 'BOM 工程助手',
      assistantAvatar: { emoji: { unified: '1F9F1' } }
    })
    expect(flow.lanes.map((lane) => lane.laneKey)).not.toContain('flow-system')
    expect(flow.nodes.find((node) => node.nodeKey === 'new-material-router')).toMatchObject({
      laneKey: undefined, presentationLaneKey: 'bom-engineering'
    })
    expect(flow.nodes.find((node) => node.nodeKey === 'flow-complete')).toMatchObject({
      laneKey: undefined, presentationLaneKey: 'bom-engineering'
    })
  })

  it('projects Router and terminal nodes without lane ownership', () => {
    const input = overview({ templateKey: 'technical_notice_bom_change' })
    const flow = service.project(input)
    expect(flow.lanes.map((lane) => lane.laneKey)).toEqual(['technical-inquiry', 'bom-engineering'])
    expect(flow.nodes.find((node) => node.nodeKey === 'new-material-router')).toMatchObject({
      kind: 'router', laneKey: undefined, presentationLaneKey: 'bom-engineering', executionMode: 'system'
    })
    expect(flow.nodes.find((node) => node.nodeKey === 'flow-complete')).toMatchObject({
      kind: 'terminal', laneKey: undefined, presentationLaneKey: 'bom-engineering', executionMode: 'system'
    })
    expect(flow.columns.find((column) => column.columnKey === 'new-material-router')?.kind).toBe('router')
    expect(flow.columns.find((column) => column.columnKey === 'flow-complete')?.kind).toBe('terminal')
    expect(flow.edges.filter((edge) => edge.from === 'new-material-router').map((edge) => edge.routeState))
      .toEqual(['candidate', 'candidate'])
  })

  it('projects the persisted Router audit with selected and not-applicable outlets', () => {
    const input = overview({ templateKey: 'technical_notice_bom_change', decisions: decision('new_material_required'), newMaterialCount: 1 })
    const flow = service.project(input)
    expect(flow.nodes.find((node) => node.nodeKey === 'new-material-router')?.routeDecision).toMatchObject({
      conditionKey: 'new_material_required', factsHash: 'facts-hash', reason: 'test route'
    })
    expect(flow.edges.filter((edge) => edge.from === 'new-material-router')).toEqual([
      { from: 'new-material-router', to: 'new-material', conditionKey: 'new_material_required', routeState: 'selected', label: { en_US: 'New material required', zh_Hans: '需要新物料' } },
      { from: 'new-material-router', to: 'technical-bom-lock', conditionKey: 'new_material_not_required', routeState: 'not_applicable', label: { en_US: 'No new material required', zh_Hans: '无需新物料' } }
    ])
  })

  it.each([
    ['standard_product', 'sales-inquiry-pbom-selection', 'sales-inquiry-technical-review'],
    ['derivative_product', 'sales-inquiry-technical-review', 'sales-inquiry-ipd-handoff'],
    ['new_product_ipd', 'sales-inquiry-ipd-handoff', 'sales-inquiry-pbom-selection']
  ] as const)('projects the %s sales inquiry route without creating a flow-system lane', (conditionKey, selectedNodeKey, skippedNodeKey) => {
    const flow = service.project(salesInquiryOverview(conditionKey))
    expect(flow.lanes.map((lane) => lane.laneKey)).toEqual(expect.arrayContaining(['sales-inquiry', 'technical-inquiry']))
    expect(flow.lanes.map((lane) => lane.laneKey)).not.toContain('flow-system')
    expect(flow.nodes.find((node) => node.nodeKey === 'sales-inquiry-route-router')).toMatchObject({
      kind: 'router', laneKey: undefined, executionMode: 'system', status: 'completed'
    })
    expect(flow.nodes.find((node) => node.nodeKey === selectedNodeKey)?.visible).toBe(true)
    expect(flow.nodes.find((node) => node.nodeKey === skippedNodeKey)?.status).toBe('not_applicable')
    expect(flow.edges.filter((edge) => edge.from === 'sales-inquiry-route-router' && edge.routeState === 'selected'))
      .toHaveLength(1)
  })

  it('keeps an incomplete inquiry parameter node executable for its assigned Agent', () => {
    const input = salesInquiryOverview('standard_product')
    input.salesInquiry.parameterCount = 0
    input.salesInquiry.confirmedParameterCount = 0
    input.salesInquiry.parametersConfirmed = false
    input.salesInquiry.missingRequiredKeys = ['rated_power_kw', 'rated_voltage_v']
    const flow = service.project(input)
    expect(flow.nodes.find((node) => node.nodeKey === 'sales-inquiry-parameters')).toMatchObject({
      status: 'ready', executable: true, executionMode: 'agent_assisted', executionProfileKey: 'sales_inquiry_coordination'
    })
  })
})

function overview(options: { templateKey?: string; templateVersion?: number; decisions?: FlowRouteDecisionMap; newMaterialCount?: number; technicalBomStatus?: string | null } = {}) {
  return {
    id: 'case-001', caseNo: 'CASE-001', caseType: 'bom' as const, stage: 'bom_engineering' as const, revision: 8,
    flowTemplateKey: options.templateKey ?? 'full_lifecycle', flowTemplateVersion: options.templateVersion ?? 3, flowRouteRevision: options.decisions ? 1 : 0, flowDecisions: options.decisions ?? {}, blockers: [],
    counts: { sourceCount: 1, technicalNoticeSourceCount: 0, requirementCount: 4, bomLineCount: 3, openMaterialRequestCount: 0, totalMaterialRequestCount: 0 },
    references: { baselineId: 'baseline-001', selectedPbomRootId: 'pbom-root-001', pbomMatchRunId: 'match-001', pbomSelectionId: 'selection-001' },
    baseline: { id: 'baseline-001', revision: 1, status: 'locked' },
    masterDataContext: { superBom: { familyCode: 'AUTO-MOTOR-001', version: '1.0' } },
    configurationProjection: { id: 'projection-001', revision: 1, status: options.decisions ? 'confirmed' : 'draft', blockerCount: 0, newMaterialCount: options.newMaterialCount ?? 0, contentHash: 'projection-hash' },
    artifacts: { technicalBom: options.technicalBomStatus === null ? null : { id: 'tbom-001', revision: 1, status: options.technicalBomStatus ?? 'draft', issueCount: 0 }, quotation: null, contract: null, production: null, notice: null }
  }
}

function decision(conditionKey: 'new_material_required' | 'new_material_not_required'): FlowRouteDecisionMap {
  return { 'new-material-router': { routerNodeKey: 'new-material-router', conditionKey, facts: { newMaterialCount: conditionKey === 'new_material_required' ? 1 : 0 }, factsHash: 'facts-hash', reason: 'test route', decidedAt: '2026-08-25T00:00:00.000Z' } }
}

function salesInquiryOverview(conditionKey: 'standard_product' | 'derivative_product' | 'new_product_ipd') {
  const productRoute = conditionKey === 'standard_product' ? 'standard' : conditionKey === 'derivative_product' ? 'derivative' : 'new_product'
  return {
    id: 'inquiry-001', caseNo: 'AUTO-INQ-001', caseType: 'sales_inquiry' as const, stage: 'inquiry_draft' as const, revision: 4,
    flowTemplateKey: 'sales_inquiry', flowTemplateVersion: 1, flowRouteRevision: 1,
    flowDecisions: {
      'sales-inquiry-route-router': {
        routerNodeKey: 'sales-inquiry-route-router', conditionKey,
        facts: { productRoute }, factsHash: `route-${productRoute}`, reason: `Confirmed ${productRoute}`,
        decidedAt: '2026-08-26T00:00:00.000Z'
      }
    },
    blockers: [], counts: { sourceCount: 1, requirementCount: 0, bomLineCount: 0, openMaterialRequestCount: 0 }, references: {},
    salesInquiry: {
      id: 'sales-inquiry-001', status: 'qualifying', revision: 4, intakeComplete: true,
      parameterCount: 9, confirmedParameterCount: 9, requiredParameterCount: 9, missingRequiredKeys: [], parametersConfirmed: true,
      classification: { id: 'classification-001', revision: 1, productRoute, driveType: 'asynchronous', factsHash: `route-${productRoute}` },
      technicalReviewComplete: conditionKey !== 'derivative_product', openDeviationCount: 0, highRiskOpenDeviationCount: 0,
      candidateCount: 0, selectedCandidate: null, agreement: null, handoff: null
    },
    artifacts: { technicalBom: null, quotation: null, contract: null, production: null, notice: null }
  }
}
