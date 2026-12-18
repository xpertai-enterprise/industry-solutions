jest.mock('@xpert-ai/plugin-sdk', () => ({
  AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' }, ProjectAccessRuntimeCapability: { key: 'platform.project.access' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { BomPipelineAssignmentsService } from './bom-pipeline-assignments.service'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { FlowExecutionProfileRegistry } from '../../application/flow/flow-execution-profile.registry'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../../assistant/assistant-role.constants'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'

describe('BOM assignment from current Project and published bindings', () => {
  const context = { projectId: randomUUID(), actor: { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() } }
  const requester = randomUUID(), executor = randomUUID()
  const templates = new FlowTemplateRegistry(), profiles = new FlowExecutionProfileRegistry()
  const inquiry = templates.require('full_lifecycle', 4).laneBindings.find(lane => profiles.require(lane.executionProfileKey).agentKey === BOM_LIFECYCLE_AGENT_KEYS.inquiry)!
  const entity = Object.assign(new LifecycleCaseEntity(), { workspaceProjectId: context.projectId, projectProvisioningStatus: 'ready',
    projectProvisioningXpertId: requester, flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 4 })
  const listReadable = jest.fn(), getPublishedContext = jest.fn(), assertExternalAssistantBinding = jest.fn(), startTask = jest.fn()
  const capabilities = { require: (capability: { key: string }) => capability.key === 'platform.project.access'
    ? { listReadable } : { getPublishedContext, assertExternalAssistantBinding, startTask } }
  const service = new BomPipelineAssignmentsService(capabilities as never, templates, profiles)
  const published = (role: 'orchestrator' | 'inquiry') => ({ primaryAgentKey: BOM_LIFECYCLE_AGENT_KEYS[role], publishedVersion: '1',
    features: [], availableAgents: [], templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS[role] } })
  beforeEach(() => {
    jest.resetAllMocks()
    listReadable.mockResolvedValue([{ projectId: context.projectId, archived: false, assistantIds: [requester, executor] }])
    getPublishedContext.mockImplementation(async id => published(id === requester ? 'orchestrator' : 'inquiry'))
    assertExternalAssistantBinding.mockResolvedValue({ status: 'available' })
  })
  it('resolves a role before any execution without starting an Agent', async () => {
    expect((await service.resolve(context, entity)).get(inquiry.executionProfileKey)).toBe(executor)
    expect(listReadable).toHaveBeenCalledWith({ actor: context.actor, projectIds: [context.projectId] })
    expect(assertExternalAssistantBinding).toHaveBeenCalledWith({ requesterXpertId: requester,
      requesterAgentKey: BOM_LIFECYCLE_AGENT_KEYS.orchestrator, executorXpertId: executor,
      expectation: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.inquiry, agentKey: BOM_LIFECYCLE_AGENT_KEYS.inquiry } })
    expect(startTask).not.toHaveBeenCalled()
  })
  it('does not use an unrelated Project or a removed requester binding', async () => {
    expect((await service.resolve({ ...context, projectId: randomUUID() }, entity)).size).toBe(0)
    expect(listReadable).not.toHaveBeenCalled()
    listReadable.mockResolvedValue([{ projectId: context.projectId, archived: false, assistantIds: [executor] }])
    expect((await service.resolve(context, entity)).size).toBe(0)
    expect(getPublishedContext).not.toHaveBeenCalled()
  })
  it.each(['revoked', 'unpublished'])('does not assign an inaccessible %s candidate', async () => {
    getPublishedContext.mockImplementation(async id => { if (id === executor) throw Error('not accessible'); return published('orchestrator') })
    expect((await service.resolve(context, entity)).size).toBe(0)
    expect(assertExternalAssistantBinding).not.toHaveBeenCalled()
  })
  it('rejects a matching template without its required direct published connection', async () => {
    assertExternalAssistantBinding.mockRejectedValue(new Error('binding removed'))
    expect((await service.resolve(context, entity)).size).toBe(0)
  })
  it('never picks between ambiguous role instances or matches a different plugin by display name', async () => {
    listReadable.mockResolvedValue([{ projectId: context.projectId, archived: false, assistantIds: [requester, executor, randomUUID()] }])
    expect((await service.resolve(context, entity)).size).toBe(0)
    expect(assertExternalAssistantBinding).not.toHaveBeenCalled()
    getPublishedContext.mockImplementation(async id => id === requester ? published('orchestrator') : {
      ...published('inquiry'), templateSource: { ...published('inquiry').templateSource, pluginName: 'unrelated' } })
    expect((await service.resolve(context, entity)).size).toBe(0)
  })
  it('supports a Case owned by the exact role Assistant without inventing an external connection', async () => {
    listReadable.mockResolvedValue([{ projectId: context.projectId, archived: false, assistantIds: [requester] }])
    getPublishedContext.mockResolvedValue(published('inquiry'))
    expect((await service.resolve(context, entity)).get(inquiry.executionProfileKey)).toBe(requester)
    expect(assertExternalAssistantBinding).not.toHaveBeenCalled()
  })
})
