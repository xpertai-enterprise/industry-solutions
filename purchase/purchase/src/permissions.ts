import {
  AssistantTaskRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectProvisioningRuntimeCapability,
  WorkbenchDecisionCapability
} from '@xpert-ai/plugin-sdk'

/** Runtime capabilities used by the Purchase App View, tools, and Project Pipeline handoff. */
export const permissions = [
  {
    type: 'runtime' as const,
    capability: ProjectAccessRuntimeCapability.id,
    operations: ['assertEdit', 'listReadable'],
    // Project selection is a read-only directory of Projects available to the
    // current user. The View filters this directory to Purchase's own project
    // type, while assertEdit remains resource-scoped by the host.
    projectDirectory: true as const
  },
  {
    type: 'runtime' as const,
    capability: ProjectPipelineCatalogRuntimeCapability.id,
    operations: ['bindings']
  },
  {
    type: 'runtime' as const,
    capability: ProjectPipelineCommandsRuntimeCapability.id,
    operations: ['start']
  },
  {
    type: 'runtime' as const,
    capability: ProjectProvisioningRuntimeCapability.id,
    operations: ['ensure']
  },
  {
    type: 'runtime' as const,
    capability: WorkbenchDecisionCapability.id,
    operations: ['submit']
  },
  {
    type: 'runtime' as const,
    capability: AssistantTaskRuntimeCapability.id,
    operations: ['assertExternalAssistantBinding', 'resolvePublishedAgent']
  }
]
