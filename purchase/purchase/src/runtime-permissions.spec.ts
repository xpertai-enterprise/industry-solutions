import { describe, expect, it } from 'vitest'
import {
  AssistantTaskRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectProvisioningRuntimeCapability,
  WorkbenchDecisionCapability
} from '@xpert-ai/plugin-sdk'
import { permissions } from './permissions.js'

describe('Purchase runtime permissions', () => {
  it('declares the Project selector and pipeline capabilities explicitly', () => {
    const entry = (capability: { id: string }) => permissions.find((permission) => permission.capability === capability.id)

    expect(new Set(permissions.map((permission) => permission.capability)).size).toBe(permissions.length)
    expect(entry(ProjectAccessRuntimeCapability)).toMatchObject({
      operations: ['assertEdit', 'listReadable'],
      projectDirectory: true
    })
    expect(entry(ProjectPipelineCatalogRuntimeCapability)?.operations).toEqual(['bindings'])
    expect(entry(ProjectPipelineCommandsRuntimeCapability)?.operations).toEqual(['start'])
    expect(entry(ProjectProvisioningRuntimeCapability)?.operations).toEqual(['ensure'])
    expect(entry(WorkbenchDecisionCapability)?.operations).toEqual(['submit'])
    expect(entry(AssistantTaskRuntimeCapability)?.operations).toEqual(['assertExternalAssistantBinding', 'resolvePublishedAgent'])
  })
})
