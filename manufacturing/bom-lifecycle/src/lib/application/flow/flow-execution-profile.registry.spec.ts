jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { FLOW_NODES } from '../../domain/flow-template.registry'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import { bomEngineerRole, inquiryEngineerRole } from '../../assistant/roles'
import { FLOW_EXECUTION_PROFILES, FlowExecutionProfileRegistry } from './flow-execution-profile.registry'

describe('FlowExecutionProfileRegistry', () => {
  const registry = new FlowExecutionProfileRegistry()

  it('assigns every catalog node to one declared execution profile', () => {
    expect(FLOW_NODES.map((node) => registry.require(node.executionProfileKey).executionProfileKey))
      .toHaveLength(FLOW_NODES.length)
    expect(new Set(FLOW_EXECUTION_PROFILES.map((profile) => profile.executionProfileKey)).size)
      .toBe(FLOW_EXECUTION_PROFILES.length)
  })

  it('keeps system nodes deterministic and role nodes launchable from the orchestrator', () => {
    const system = registry.require('flow_system')
    expect(system).toMatchObject({ executionMode: 'system', launchableFromAgentKeys: [] })
    expect(system.agentKey).toBeUndefined()

    for (const profile of FLOW_EXECUTION_PROFILES.filter((item) => item.executionMode === 'agent_assisted')) {
      expect(profile.agentKey).toBeTruthy()
      expect(profile.standaloneAssistantTemplateKey).toBeTruthy()
      expect(profile.standaloneAssistantTitle).toBeTruthy()
      expect(profile.launchableFromAgentKeys).toContain(BOM_LIFECYCLE_AGENT_KEYS.orchestrator)
      expect(profile.fallbackPolicy).toBe('human')
    }
  })

  it('assigns BOM-owned master-data and new-material work to the BOM lane', () => {
    const masterDataNode = FLOW_NODES.find((node) => node.nodeKey === 'master-data-context')
    const materialNode = FLOW_NODES.find((node) => node.nodeKey === 'new-material')
    expect(masterDataNode).toMatchObject({ laneKey: 'bom-engineering', accountableRoleKey: 'bom_engineer', executionProfileKey: 'bom_engineering' })
    expect(registry.require(masterDataNode!.executionProfileKey).agentKey).toBe(BOM_LIFECYCLE_AGENT_KEYS.bom)
    expect(materialNode).toMatchObject({ laneKey: 'bom-engineering', accountableRoleKey: 'bom_engineer', executionProfileKey: 'bom_engineering' })
    expect(registry.require(materialNode!.executionProfileKey).agentKey).toBe(BOM_LIFECYCLE_AGENT_KEYS.bom)
  })

  it('reuses the exact Assistant Avatar for each executable lane profile', () => {
    expect(registry.require('inquiry_engineering').assistantAvatar).toEqual({
      emoji: inquiryEngineerRole.emoji,
      background: inquiryEngineerRole.background
    })
    expect(registry.require('bom_engineering').assistantAvatar).toEqual({
      emoji: bomEngineerRole.emoji,
      background: bomEngineerRole.background
    })
    expect(registry.require('bom_engineering').standaloneAssistantTitle).toBe(bomEngineerRole.title)
    expect(registry.require('flow_system').assistantAvatar).toBeUndefined()
    expect(registry.require('flow_system').standaloneAssistantTitle).toBeUndefined()
  })
})
