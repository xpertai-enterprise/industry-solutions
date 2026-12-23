import {
  AssistantTaskRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  ProjectProvisioningRuntimeCapability
} from '@xpert-ai/plugin-sdk'

export const permissions = [
  {
    type: 'runtime' as const,
    capability: ProjectAccessRuntimeCapability.id,
    operations: ['assertManage', 'listReadable']
  },
  { type: 'runtime' as const, capability: ProjectPipelinesRuntimeCapability.id, operations: ['graph'] },
  {
    type: 'runtime' as const,
    capability: ProjectPipelineCommandsRuntimeCapability.id,
    operations: ['configure', 'decide', 'start']
  },
  { type: 'runtime' as const, capability: ProjectProvisioningRuntimeCapability.id, operations: ['ensure'] },
  {
    type: 'runtime' as const,
    capability: AssistantTaskRuntimeCapability.id,
    operations: ['assertExternalAssistantBinding', 'resolvePublishedAgent']
  }
]
