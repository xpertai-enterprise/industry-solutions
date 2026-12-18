import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import {
  agentExecutionNavigation,
  autoOpenAgentExecutionNavigation,
  evidenceAgentExecutionNavigation,
  knowledgeEvidenceNavigation,
  PBOM_LIBRARY_VIEW_KEY,
  pbomRootNavigation,
  resolveNextFlowStep,
  SUPER_BOM_VIEW_KEY,
  superBomVersionNavigation
} from './navigation'
import type { FlowProjection, FlowNode } from './model'

describe('Super BOM Workbench navigation', () => {
  it('opens the Super BOM view with the frozen version selected', () => {
    expect(superBomVersionNavigation(' 94dbe0e3-57d8-4ce5-81c6-44751671f48b ')).toEqual({
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: {
        target: 'workbench.view',
        viewKey: SUPER_BOM_VIEW_KEY,
        selectionId: '94dbe0e3-57d8-4ce5-81c6-44751671f48b'
      }
    })
  })

  it('rejects navigation without a Super BOM version id', () => {
    expect(() => superBomVersionNavigation('   ')).toThrow('super_bom_version_id_required')
  })

  it('opens the PBOM Library with the exact governed PBOM root selected', () => {
    expect(pbomRootNavigation(' pbom-root-1 ')).toEqual({
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: {
        target: 'workbench.view',
        viewKey: PBOM_LIBRARY_VIEW_KEY,
        selectionId: 'pbom-root-1'
      }
    })
  })

  it('rejects PBOM navigation without a root id', () => {
    expect(() => pbomRootNavigation(' ')).toThrow('pbom_root_id_required')
  })

  it('carries exact KnowledgeDocument evidence anchors and the source excerpt', () => {
    expect(knowledgeEvidenceNavigation({
      knowledgebaseId: ' kb-1 ',
      knowledgeDocumentId: ' doc-1 ',
      chunkId: 'chunk-9',
      page: 3,
      sourceBlockIds: ['block-7', 'block-8'],
      evidenceText: 'Power factor shall be at least 0.85.'
    })).toEqual({
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: {
        target: 'knowledgebase.documents',
        knowledgebaseId: 'kb-1',
        documentId: 'doc-1',
        chunkId: 'chunk-9',
        page: 3,
        sourceBlockIds: ['block-7', 'block-8'],
        evidenceText: 'Power factor shall be at least 0.85.'
      }
    })
  })

  it('rejects evidence navigation without its governed KnowledgeDocument identity', () => {
    expect(() => knowledgeEvidenceNavigation({ knowledgebaseId: 'kb-1' })).toThrow('knowledge_document_id_required')
  })

  it('opens the Assistant execution with the same conversation payload as the manual action', () => {
    expect(agentExecutionNavigation({
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'execution-1'
    })).toEqual({
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: {
        target: 'assistant.conversation',
        conversationId: 'conversation-1',
        threadId: 'thread-1',
        executionId: 'execution-1'
      }
    })
  })

  it('opens the exact Agent execution that created an evidence item', () => {
    expect(evidenceAgentExecutionNavigation({
      agentContext: {
        agentKey: 'Agent_RequirementEvidenceSpecialist',
        conversationId: 'conversation-evidence-1',
        threadId: 'thread-evidence-1',
        executionId: 'execution-evidence-1',
        toolCallId: 'call-upsert-1'
      }
    })).toEqual({
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: {
        target: 'assistant.conversation',
        conversationId: 'conversation-evidence-1',
        threadId: 'thread-evidence-1',
        executionId: 'execution-evidence-1'
      }
    })
  })

  it('rejects evidence execution navigation when the server did not persist Agent context', () => {
    expect(() => evidenceAgentExecutionNavigation({})).toThrow('evidence_agent_context_required')
  })

  it('auto-opens only the execution created by the pending extraction request', () => {
    const execution = {
      requestId: 'request-2',
      conversationId: 'conversation-2',
      executionId: 'execution-2'
    }
    expect(autoOpenAgentExecutionNavigation(execution, 'request-1')).toBeUndefined()
    expect(autoOpenAgentExecutionNavigation(execution, 'request-2')).toEqual({
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: {
        target: 'assistant.conversation',
        conversationId: 'conversation-2',
        executionId: 'execution-2'
      }
    })
  })

  it('waits until the execution record exposes a conversation id before auto-opening', () => {
    expect(autoOpenAgentExecutionNavigation({ requestId: 'request-3', status: 'queued' }, 'request-3')).toBeUndefined()
  })
})

describe('governed next-step navigation', () => {
  const node = (id: string, status: FlowNode['status'], kind: FlowNode['kind'] = 'task') => ({ id, status, kind } as FlowNode)
  const flow = (nodes: FlowNode[], edges: FlowProjection['edges']) => ({ nodes, edges } as FlowProjection)

  it('opens the next task selected by the backend projection', () => {
    const projection = flow(
      [node('external-technical-notice', 'completed'), node('master-data-context', 'ready')],
      [{ from: 'external-technical-notice', to: 'master-data-context', conditionKey: '', routeState: 'unconditional' }]
    )
    expect(resolveNextFlowStep(projection, 'external-technical-notice')).toEqual({
      state: 'ready',
      node: projection.nodes[1]
    })
  })

  it('does not leave an incomplete current task', () => {
    const projection = flow([node('source-package', 'active'), node('requirement-baseline', 'ready')], [
      { from: 'source-package', to: 'requirement-baseline', conditionKey: '', routeState: 'unconditional' }
    ])
    expect(resolveNextFlowStep(projection, 'source-package')).toEqual({ state: 'current_incomplete' })
  })

  it('follows a completed router only after the backend selects its branch', () => {
    const projection = flow([
      node('source-package', 'completed'),
      node('change-router', 'completed', 'router'),
      node('technical-notice-interpretation', 'ready')
    ], [
      { from: 'source-package', to: 'change-router', conditionKey: '', routeState: 'unconditional' },
      { from: 'change-router', to: 'technical-notice-interpretation', conditionKey: 'notice', routeState: 'selected' }
    ])
    expect(resolveNextFlowStep(projection, 'source-package')).toEqual({ state: 'ready', node: projection.nodes[2] })

    projection.nodes[1].status = 'active'
    expect(resolveNextFlowStep(projection, 'source-package')).toEqual({ state: 'route_pending' })
  })
})
