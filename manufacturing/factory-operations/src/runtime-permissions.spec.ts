import { describe, expect, it } from 'vitest'
import { ProjectPipelineCommandsRuntimeCapability, ProjectProvisioningRuntimeCapability, AssistantTaskRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { permissions } from './permissions.js'

describe('Factory runtime permissions', () => {
  it('declares each capability once and requests no assistant execution or delegation', () => {
    const operations = (key: { id: string }) => permissions.find(p => p.capability === key.id)?.operations
    expect(new Set(permissions.map(p => p.capability)).size).toBe(permissions.length)
    expect(operations(ProjectPipelineCommandsRuntimeCapability)).toEqual(['configure', 'decide', 'start'])
    expect(operations(ProjectProvisioningRuntimeCapability)).toEqual(['ensure'])
    expect(operations(AssistantTaskRuntimeCapability)).toEqual(['assertExternalAssistantBinding', 'resolvePublishedAgent'])
  })
})
