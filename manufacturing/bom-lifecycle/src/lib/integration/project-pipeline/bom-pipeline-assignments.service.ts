// Assignment is resolved before the snapshot transaction. It is display data,
// never permission to dispatch; execution revalidates the published binding.
import { Inject, Injectable } from '@nestjs/common'
import { AssistantTaskRuntimeCapability, ProjectAccessRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ProjectPipelineContext, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { FlowExecutionProfileRegistry } from '../../application/flow/flow-execution-profile.registry'
import type { LifecycleCaseEntity } from '../../infrastructure/entities'

@Injectable()
export class BomPipelineAssignmentsService {
  constructor(@Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    private readonly templates: FlowTemplateRegistry, private readonly profiles: FlowExecutionProfileRegistry) {}

  async resolve(context: ProjectPipelineContext, entity: LifecycleCaseEntity): Promise<ReadonlyMap<string, string>> {
    const assignments = new Map<string, string>()
    if (entity.workspaceProjectId !== context.projectId || entity.projectProvisioningStatus !== 'ready' || !entity.projectProvisioningXpertId) return assignments
    const project = (await this.capabilities.require(ProjectAccessRuntimeCapability)
      .listReadable({ actor: context.actor, projectIds: [context.projectId] })).find(project => project.projectId === context.projectId)
    const ids = [...new Set(project?.assistantIds ?? [])]
    if (!project || project.archived || !ids.includes(entity.projectProvisioningXpertId) || ids.length > 100) return assignments
    const runtime = this.capabilities.require(AssistantTaskRuntimeCapability)
    if (!runtime.getPublishedContext || !runtime.assertExternalAssistantBinding) return assignments
    const candidates = await Promise.all(ids.map(async id => {
      try { return { id, published: await runtime.getPublishedContext!(id) } }
      catch { return null } // Revoked/unpublished candidates cannot become task assignees.
    }))
    const requester = candidates.find(item => item?.id === entity.projectProvisioningXpertId)
    if (!requester?.published.primaryAgentKey || requester.published.templateSource?.pluginName !== BOM_LIFECYCLE_PLUGIN_NAME) return assignments
    const template = this.templates.require(entity.flowTemplateKey, entity.flowTemplateVersion)
    for (const key of new Set(template.laneBindings.map(lane => lane.executionProfileKey))) {
      const profile = this.profiles.require(key)
      if (!profile.agentKey || !profile.standaloneAssistantTemplateKey) continue
      const matches = candidates.filter(item => item && item.published.primaryAgentKey === profile.agentKey &&
        item.published.templateSource?.pluginName === BOM_LIFECYCLE_PLUGIN_NAME &&
        item.published.templateSource.templateKey === profile.standaloneAssistantTemplateKey)
      if (matches.length !== 1 || !matches[0]) continue
      const candidate = matches[0]
      if (candidate.id !== requester.id) {
        try {
          await runtime.assertExternalAssistantBinding({ requesterXpertId: requester.id,
            requesterAgentKey: requester.published.primaryAgentKey, executorXpertId: candidate.id,
            expectation: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: profile.standaloneAssistantTemplateKey, agentKey: profile.agentKey } })
        } catch { continue }
      }
      assignments.set(key, candidate.id)
    }
    return assignments
  }
}
