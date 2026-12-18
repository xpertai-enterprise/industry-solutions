import { DOCUMENT_FLOW_TEMPLATES } from '../document-bom/flow-catalog'
import {
  FlowTemplateRegistry,
  FLOW_LANES,
  FLOW_NODES,
  validateFlowTemplate,
  type FlowNodeDefinition,
  type FlowTemplateDefinition
} from './flow-template.registry'
import {
  FLOW_TEMPLATES,
  FULL_LIFECYCLE_V3,
  FULL_LIFECYCLE_V4,
  TECHNICAL_NOTICE_BOM_CHANGE_V3,
  TECHNICAL_NOTICE_BOM_CHANGE_V4,
  TECHNICAL_NOTICE_BOM_CHANGE_V5,
  SALES_INQUIRY_V1
} from './flow/templates'

describe('FlowTemplateRegistry', () => {
  it('compiles only current templates and requires explicit current versions', () => {
    const registry = new FlowTemplateRegistry()
    expect(registry.require('full_lifecycle').version).toBe(4)
    expect(registry.require('technical_notice_bom_change').version).toBe(7)
    expect(registry.require('sales_inquiry').version).toBe(1)
    expect(() => registry.require('full_lifecycle', 1)).toThrow(expect.objectContaining({ code: 'flow_template_not_found' }))
    for (const version of [3, 4, 5, 6, 7]) {
      expect(registry.require('technical_notice_bom_change', version).version).toBe(version)
    }
    expect(() => registry.requireForCreation('technical_notice_bom_change')).toThrow(expect.objectContaining({ code: 'flow_template_retired' }))
    expect(registry.listOptions()).toHaveLength(4)
    expect(registry.listOptions().map((option) => [option.value, option.caseType, option.version])).toEqual([
      ['contract_document_to_bom', 'bom', 2],
      ['sales_order_to_bom', 'bom', 2],
      ['sales_inquiry', 'sales_inquiry', 1],
      ['full_lifecycle', 'bom', 4],
    ])
  })

  it('distinguishes contract and sales order templates without changing their identities or versions', () => {
    const options = new FlowTemplateRegistry().listOptions()
    const contract = options.find(option => option.value === 'contract_document_to_bom')!
    const order = options.find(option => option.value === 'sales_order_to_bom')!
    expect(contract).toMatchObject({ version: 2, caseType: 'bom', label: { zh_Hans: '合同资料转 BOM' } })
    expect(order).toMatchObject({ version: 2, caseType: 'bom', label: { zh_Hans: '销售订单转 BOM' } })
    expect(contract.label.en_US).not.toBe(order.label.en_US)
    expect(contract.description.zh_Hans).not.toBe(order.description.zh_Hans)
  })

  it('registers the independently defined template modules', () => {
    expect(FLOW_TEMPLATES).toEqual([
      ...DOCUMENT_FLOW_TEMPLATES,
      FULL_LIFECYCLE_V3,
      FULL_LIFECYCLE_V4,
      TECHNICAL_NOTICE_BOM_CHANGE_V3,
      TECHNICAL_NOTICE_BOM_CHANGE_V4,
      TECHNICAL_NOTICE_BOM_CHANGE_V5,
      SALES_INQUIRY_V1
    ])
    expect(FULL_LIFECYCLE_V3.templateKey).toBe('full_lifecycle')
    expect(TECHNICAL_NOTICE_BOM_CHANGE_V3.templateKey).toBe('technical_notice_bom_change')
    expect(TECHNICAL_NOTICE_BOM_CHANGE_V5.nodeKeys).toContain('technical-notice-bom-review')
    expect(TECHNICAL_NOTICE_BOM_CHANGE_V5.nodeKeys).not.toContain('pbom-selection')
    expect(TECHNICAL_NOTICE_BOM_CHANGE_V5.nodeKeys).not.toContain('bom-change-plan')
    const combinedReview = new FlowTemplateRegistry().node('technical-notice-bom-review')
    expect(combinedReview.allowedActionKeys).toContain('prepare_notice_bom_review')
    expect(combinedReview.allowedActionKeys).not.toContain('select_pbom_candidate')
    expect(combinedReview.allowedActionKeys).not.toContain('confirm_notice_interpretation')
    expect(SALES_INQUIRY_V1.caseType).toBe('sales_inquiry')
    expect(FULL_LIFECYCLE_V3.laneBindings.map((binding) => binding.laneKey)).not.toContain('flow-system')
    expect(TECHNICAL_NOTICE_BOM_CHANGE_V3.laneBindings.map((binding) => binding.laneKey)).not.toContain('flow-system')
  })

  it.each(DOCUMENT_FLOW_TEMPLATES)('assigns document-center source registration to intake for $templateKey', (template) => {
    const registry = new FlowTemplateRegistry()
    expect(registry.assertActionAvailable(template.templateKey, template.version, 'register_source'))
      .toMatchObject({ nodeKey: 'document-intake', laneKey: 'technical-inquiry' })
    expect(() => registry.assertActionAvailable(template.templateKey, template.version, 'lock_baseline'))
      .toThrow(expect.objectContaining({ code: 'flow_node_not_available' }))
  })

  it('rejects an operation whose node is absent from the selected template', () => {
    const registry = new FlowTemplateRegistry()
    expect(() => registry.assertActionAvailable('technical_notice_bom_change', 3, 'create_quotation'))
      .toThrow(expect.objectContaining({ code: 'flow_node_not_available' }))
  })

  it('allows external-completion claims only on explicitly governed fulfillment nodes', () => {
    const registry = new FlowTemplateRegistry()
    expect(registry.node('contract').externalCompletionAllowed).toBe(true)
    expect(registry.node('production-release').externalCompletionAllowed).toBe(true)
    expect(registry.node('technical-notice').externalCompletionAllowed).toBe(false)
    expect(registry.node('technical-bom-lock').externalCompletionAllowed).toBe(false)
    expect(registry.node('new-material-router').externalCompletionAllowed).toBe(false)
  })

  it.each([
    ['duplicate node', { nodeKeys: ['start', 'router', 'end', 'end'] }],
    ['dangling edge', { edges: [{ from: 'start', to: 'missing' }] }],
    ['missing terminal', { terminalNodeKey: 'missing' }],
    ['router outlet without condition', { edges: [{ from: 'start', to: 'router' }, { from: 'router', to: 'end' }] }]
  ])('rejects an invalid template with %s', (_label, change) => {
    expect(() => validateFlowTemplate({ ...validTemplate(), ...change } as FlowTemplateDefinition, catalog())).toThrow()
  })

  it.each([
    ['missing node ownership', (template: FlowTemplateDefinition) => ({
      ...template,
      laneBindings: template.laneBindings.map((binding, index) => index === 0
        ? { ...binding, nodeKeys: binding.nodeKeys.slice(1) }
        : binding)
    })],
    ['duplicate Agent profile ownership', (template: FlowTemplateDefinition) => ({
      ...template,
      laneBindings: template.laneBindings.map((binding) => binding.laneKey === 'commercial'
        ? { ...binding, executionProfileKey: 'bom_engineering' }
        : binding)
    })],
    ['logical node assigned to a business lane', (template: FlowTemplateDefinition) => ({
      ...template,
      laneBindings: template.laneBindings.map((binding) => binding.laneKey === 'bom-engineering'
        ? { ...binding, nodeKeys: [...binding.nodeKeys, 'new-material-router'] }
        : binding)
    })]
  ])('rejects a lane-owned template with %s', (_label, mutate) => {
    const template = mutate(FULL_LIFECYCLE_V3) as FlowTemplateDefinition
    expect(() => validateFlowTemplate(
      template,
      new Map(FLOW_NODES.map((node) => [node.nodeKey, node])),
      new Map(FLOW_LANES.map((lane) => [lane.laneKey, lane]))
    )).toThrow()
  })
})

function validTemplate(): FlowTemplateDefinition {
  return {
    templateKey: 'test_flow', version: 1, caseType: 'bom', accessModel: 'lane_owned',
    title: { en_US: 'Test', zh_Hans: '测试' }, description: { en_US: 'Test', zh_Hans: '测试' },
    startNodeKey: 'start', terminalNodeKey: 'end', nodeKeys: ['start', 'router', 'branch', 'end'],
    laneBindings: [{ laneKey: 'lane', accountableRoleKey: 'role', executionProfileKey: 'bom_engineering', nodeKeys: ['start', 'branch'] }],
    edges: [
      { from: 'start', to: 'router' },
      { from: 'router', to: 'branch', conditionKey: 'new_material_required' },
      { from: 'router', to: 'end', conditionKey: 'new_material_not_required' },
      { from: 'branch', to: 'end' }
    ]
  }
}

function catalog() {
  const shared = { title: { en_US: 'Node', zh_Hans: '节点' }, description: { en_US: 'Node', zh_Hans: '节点' }, laneKey: 'lane', workspaceMode: 'review' as const, accountableRoleKey: 'role', executionProfileKey: 'bom_engineering' as const, iconKey: 'workflow', allowedActionKeys: [] as const }
  return new Map<string, FlowNodeDefinition>([
    ['start', { ...shared, nodeKey: 'start', kind: 'task', workspaceKey: 'start', completionKey: 'source-package' }],
    ['router', { ...shared, nodeKey: 'router', kind: 'router', laneKey: 'flow-system', accountableRoleKey: 'flow_system', executionProfileKey: 'flow_system', workspaceMode: 'route', completionKey: 'new-material-route', routerEvaluatorKey: 'new-material-count' }],
    ['branch', { ...shared, nodeKey: 'branch', kind: 'task', workspaceKey: 'branch', completionKey: 'new-material' }],
    ['end', { ...shared, nodeKey: 'end', kind: 'terminal', laneKey: 'flow-system', accountableRoleKey: 'flow_system', executionProfileKey: 'flow_system', workspaceMode: 'read_only', completionKey: 'terminal' }]
  ])
}
