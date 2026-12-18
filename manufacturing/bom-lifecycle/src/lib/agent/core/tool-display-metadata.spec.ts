jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { BOM_AGENT_TOOL_NAMES } from '../../constants'
import { configuredToolDisplayNames, toolDisplayMetadata } from './tool-display-metadata'

describe('Agent tool display metadata', () => {
  it('provides a localized default title for every model-visible middleware tool', () => {
    const configured = configuredToolDisplayNames()

    expect(BOM_AGENT_TOOL_NAMES.filter(name => name.startsWith('notice_'))).toEqual([])
    expect(Object.keys(configured)).toEqual(expect.arrayContaining([...BOM_AGENT_TOOL_NAMES]))
    expect(Object.keys(configured)).toHaveLength(BOM_AGENT_TOOL_NAMES.length)
    expect(new Set(BOM_AGENT_TOOL_NAMES).size).toBe(BOM_AGENT_TOOL_NAMES.length)

    for (const name of BOM_AGENT_TOOL_NAMES) {
      const metadata = toolDisplayMetadata(name)
      expect(metadata.toolName.en_US.trim()).not.toBe('')
      expect(metadata.toolName.zh_Hans.trim()).not.toBe('')
      expect(metadata.toolName.en_US).not.toBe(name)
      expect(metadata.toolName.zh_Hans).not.toBe(name)
    }
  })

  it('fails fast when a new tool has no registered display title', () => {
    expect(() => toolDisplayMetadata('unregistered_tool')).toThrow('Missing localized tool title')
  })
})
