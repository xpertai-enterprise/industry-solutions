jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { FLOW_NODE_AGENT_TOOL_NAMES, flowNodeAgentToolNames, flowNodeSupportsAgentExecution } from './flow-node-agent-tool-policy'

describe('flow-node Agent tool policy', () => {
  it.each(['requirement-baseline'])(
    'preserves the graph-owned evidence delegate and governed image tool for %s', nodeKey => {
      expect(flowNodeAgentToolNames(nodeKey)).toEqual(expect.arrayContaining([
        'requirement-evidence-specialist', 'knowledge_document_view_images'
      ]))
      expect(flowNodeAgentToolNames('pbom-selection')).not.toContain('requirement-evidence-specialist')
      expect(flowNodeAgentToolNames('source-package')).not.toContain('requirement-evidence-specialist')
    }
  )
  it('keeps Technical BOM materialization deterministic with no Agent tool surface', () => {
    expect(flowNodeAgentToolNames('technical-bom-draft')).toEqual([])
    expect(flowNodeSupportsAgentExecution('technical-bom-draft')).toBe(false)
  })

  it('limits PBOM matching to read tools and one candidate-generation mutation', () => {
    expect(flowNodeAgentToolNames('pbom-selection')).toEqual(expect.arrayContaining([
      'bom_lifecycle_get_case_summary',
      'bom_lifecycle_get_pbom_match',
      'bom_lifecycle_run_pbom_match'
    ]))
    expect(flowNodeAgentToolNames('pbom-selection')).not.toContain('bom_lifecycle_select_pbom_candidate')
    expect(flowNodeAgentToolNames('pbom-selection')).not.toContain('bom_lifecycle_review_configuration_difference')
  })

  it.each(['external-technical-notice', 'technical-notice-baseline', 'technical-notice-interpretation',
    'technical-notice-bom-review', 'technical-notice-change-projection', 'bom-change-plan'])(
    'exposes no Agent tools for the retired node %s', nodeKey => {
      expect(flowNodeAgentToolNames(nodeKey)).toEqual([])
    })


})
