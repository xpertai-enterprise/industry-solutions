jest.mock('./bridge', () => ({
  numberValue: (value: unknown) => typeof value === 'number' ? value : Number(value) || 0,
  stringValue: (value: unknown) => typeof value === 'string' ? value : value == null ? '' : String(value),
  objectValue: (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value : undefined,
  objectArray: (value: unknown) => Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : []
}))

import type { JsonObject } from './bridge'
import { buildFlowNodes, buildFlowProjection, buildLaneAgentExecutions } from './model'

describe('flow Agent execution summaries', () => {
  const data: JsonObject = {
    overview: {
      id: 'case-1',
      caseNo: 'CASE-1',
      stage: 'difference_review',
      flow: {
        templateKey: 'full_lifecycle',
        templateVersion: 1,
        templateTitle: { en_US: 'Full lifecycle', zh_Hans: '全流程' },
        flowStatus: 'active',
        columns: [
          { columnKey: 'requirement-baseline', title: { en_US: 'Requirement baseline', zh_Hans: '需求基线' }, iconKey: 'clipboard-check', kind: 'task' },
          { columnKey: 'new-material-router', title: { en_US: 'New material?', zh_Hans: '是否需要新物料' }, iconKey: 'git-branch', kind: 'router' }
        ],
        lanes: [{
          laneKey: 'bom-engineering', title: { en_US: 'BOM engineering', zh_Hans: 'BOM 工程' }, subtitle: { en_US: 'BOM engineer', zh_Hans: 'BOM 工程师' }, iconKey: 'layers', executionProfileKeys: ['inquiry_engineering'],
          assistantTitle: 'BOM Engineering Assistant',
          assistantAvatar: { emoji: { id: 'speech_balloon', colons: ':speech_balloon:', unified: '1F4AC' }, background: 'rgba(226, 240, 236, 0.9)' }
        }],
        nodes: [{
          nodeKey: 'requirement-baseline', columnKey: 'requirement-baseline', kind: 'task', laneKey: 'bom-engineering',
          presentationLaneKey: 'bom-engineering',
          title: { en_US: 'Requirement baseline', zh_Hans: '需求基线' }, description: { en_US: 'Review', zh_Hans: '复核' },
          identifier: 'RB-R1', meta: '4 requirements', status: 'active', visible: true, workspaceKey: 'requirement-baseline',
          workspaceMode: 'review', accountableRoleKey: 'bom_engineer', executionProfileKey: 'inquiry_engineering',
          executionMode: 'agent_assisted', executorAgentKey: 'Agent_InquiryEngineer', assistantTemplateKey: 'bom-lifecycle-inquiry-engineer',
          fallbackPolicy: 'human', requiredFeatureKeys: ['bom_lifecycle.requirement_baseline'],
          iconKey: 'clipboard-check', blockingReasons: [], allowedActions: ['lock_baseline'], executable: true,
          accessLevel: 'manage', canOpenDetails: true, canOpenWorkspace: true, canExecute: true, runtimeBinding: 'orchestrator_child'
        }, {
          nodeKey: 'new-material-router', columnKey: 'new-material-router', kind: 'router', presentationLaneKey: 'bom-engineering',
          title: { en_US: 'New material?', zh_Hans: '是否需要新物料' }, description: { en_US: 'Route', zh_Hans: '路由' },
          identifier: 'ROUTE-R1', meta: 'new_material_required', status: 'completed', visible: true, workspaceMode: 'route',
          accountableRoleKey: 'flow_system', executionProfileKey: 'flow_system', executionMode: 'system',
          fallbackPolicy: 'blocked', requiredFeatureKeys: [], iconKey: 'git-branch', blockingReasons: [], allowedActions: [], executable: false,
          accessLevel: 'system_readonly', canOpenDetails: true, canOpenWorkspace: false, canExecute: false, accessReason: 'system_node', runtimeBinding: 'system',
          routeDecision: { conditionKey: 'new_material_required', factsHash: 'facts-1', reason: 'One new material', decidedAt: '2026-08-13T12:01:00.000Z' }
        }],
        executionProfiles: [{
          executionProfileKey: 'inquiry_engineering', title: { en_US: 'Inquiry Agent', zh_Hans: '征询 Agent' },
          standaloneAssistantTitle: 'Inquiry Engineering Assistant'
        }],
        edges: [{ from: 'new-material-router', to: 'new-material', conditionKey: 'new_material_required', routeState: 'selected' }],
        executableNodes: [{ nodeKey: 'requirement-baseline' }]
      },
      agentExecutions: [{
        id: 'execution-1',
        workflow: 'requirement_extraction',
        agentKey: 'Agent_InquiryEngineer',
        status: 'running',
        conversationId: 'conversation-1',
        executionId: 'execution-runtime-1',
        threadId: 'thread-1',
        startedAt: '2026-08-13T12:00:00.000Z'
      }, {
        id: 'execution-0',
        workflow: 'requirement_extraction',
        agentKey: 'Agent_InquiryEngineer',
        status: 'failed',
        conversationId: 'conversation-0',
        executionId: 'execution-runtime-0',
        threadId: 'thread-0',
        startedAt: '2026-08-13T11:00:00.000Z',
        completedAt: '2026-08-13T11:05:00.000Z'
      }]
    }
  }

  it('assigns governed executions to the responsible Agent lane', () => {
    expect(buildLaneAgentExecutions(data)['bom-engineering']).toEqual([
      expect.objectContaining({ id: 'execution-0', status: 'failed', conversationId: 'conversation-0' }),
      expect.objectContaining({ id: 'execution-1', status: 'running', conversationId: 'conversation-1' })
    ])
  })

  it('keeps only the latest ten execution dots for both the lane and its node', () => {
    const executions = Array.from({ length: 12 }, (_, index) => ({
      id: `execution-${index}`,
      workflow: 'flow_node',
      nodeKey: 'requirement-baseline',
      agentKey: 'Agent_InquiryEngineer',
      status: index === 11 ? 'succeeded' : 'failed',
      conversationId: `conversation-${index}`,
      executionId: `runtime-${index}`,
      startedAt: `2026-08-13T${String(index).padStart(2, '0')}:00:00.000Z`
    }))
    const many: JsonObject = {
      overview: {
        flow: {
          columns: [{ columnKey: 'requirement-baseline', title: 'Requirement baseline', kind: 'task' }],
          lanes: [{ laneKey: 'bom-engineering', title: 'BOM engineering' }],
          nodes: [{
            nodeKey: 'requirement-baseline', columnKey: 'requirement-baseline', laneKey: 'bom-engineering', presentationLaneKey: 'bom-engineering',
            title: 'Requirement baseline', kind: 'task', visible: true, canOpenDetails: true
          }]
        },
        agentExecutions: executions
      }
    }

    const laneHistory = buildLaneAgentExecutions(many)['bom-engineering']
    const nodeHistory = buildFlowNodes(many, 'en-US')[0]?.agentExecutions
    expect(laneHistory).toHaveLength(10)
    expect(nodeHistory).toHaveLength(10)
    expect(laneHistory?.map((execution) => execution.id)).toEqual(Array.from({ length: 10 }, (_, index) => `execution-${index + 2}`))
    expect(nodeHistory?.map((execution) => execution.id)).toEqual(Array.from({ length: 10 }, (_, index) => `execution-${index + 2}`))
  })

  it('exposes the latest execution status on the governed workflow node', () => {
    const nodes = buildFlowNodes(data, 'en-US')
    expect(nodes.find((node) => node.id === 'requirement-baseline')?.agentExecutions).toEqual([
      expect.objectContaining({ id: 'execution-0', status: 'failed' }),
      expect.objectContaining({ id: 'execution-1', status: 'running', executionId: 'execution-runtime-1' })
    ])
    expect(nodes.find((node) => node.id === 'requirement-baseline')).toMatchObject({
      accountableRoleKey: 'bom_engineer', executionProfileKey: 'inquiry_engineering',
      executionProfileTitle: 'Inquiry Agent', executorAgentKey: 'Agent_InquiryEngineer'
    })
  })

  it('preserves the owning Assistant Avatar for swimlane rendering', () => {
    const flow = buildFlowProjection(data, 'en-US')
    expect(flow.lanes[0]?.assistantTitle).toBe('BOM Engineering Assistant')
    expect(flow.executionProfiles[0]?.assistantTitle).toBe('Inquiry Engineering Assistant')
    expect(flow.lanes[0]?.assistantAvatar).toEqual({
      emoji: { id: 'speech_balloon', colons: ':speech_balloon:', unified: '1F4AC' },
      background: 'rgba(226, 240, 236, 0.9)'
    })
  })

  it('preserves logical-node placement, decision audit and route-state metadata', () => {
    const flow = buildFlowProjection(data, 'en-US')
    expect(flow.columns.map((column) => [column.key, column.kind])).toEqual([
      ['requirement-baseline', 'task'],
      ['new-material-router', 'router']
    ])
    expect(flow.nodes.find((node) => node.id === 'new-material-router')).toMatchObject({
      lane: '', presentationLane: 'bom-engineering', kind: 'router',
      routeDecision: { conditionKey: 'new_material_required', factsHash: 'facts-1', reason: 'One new material' }
    })
    expect(flow.edges).toEqual([{ from: 'new-material-router', to: 'new-material', conditionKey: 'new_material_required', routeState: 'selected' }])
  })
})
