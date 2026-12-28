jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  createRuntimeCapability: (id: string) => ({ id }),
  ProjectPipelinesRuntimeCapability: { id: 'pipeline' }, ProjectAccessRuntimeCapability: { id: 'access' }, ProjectProvisioningRuntimeCapability: { id: 'provision' }, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities'
}))
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import type { ProjectEnsureInput, ProjectHumanAccess, RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DataSource, type FindOptionsWhere } from 'typeorm'
import { BOM_CASE_PROJECT_TYPE } from '../../../project-type'
import { CaseProjectService } from './case-project.service'
import { LifecycleCaseEntity } from '../../../infrastructure/entities'

const caseId = '20000000-0000-4000-8000-000000000001'
const projectId = '10000000-0000-4000-8000-000000000001'
const context: XpertResolvedViewHostContext = { hostType: 'agent', hostId: 'assistant', tenantId: 'tenant', organizationId: 'org', userId: 'user', slots: [], runtimeScope: { projectId, conversationId: null, dataScopeKey: `projects:${projectId}`, project: { id: projectId, name: '汽车项目' }, workspaceFiles: { catalog: 'projects', scopeId: projectId } } }

function fixture() {
  const cases = [Object.assign(new LifecycleCaseEntity(), { id: caseId, tenantId: 'tenant', organizationId: 'org', createdById: 'legacy-owner', xpertId: 'legacy-assistant', caseNo: 'AUTO-001', title: '汽车电机', status: 'draft', revision: 1, flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 1 })]
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const repository = dataSource.getRepository(LifecycleCaseEntity)
  const matches = (item: LifecycleCaseEntity, where: FindOptionsWhere<LifecycleCaseEntity>) => Object.entries(where).every(([key, value]) => Reflect.get(item, key) === value)
  jest.spyOn(repository, 'findOneBy').mockImplementation(async where => {
    const row = cases.find(item => matches(item, where as FindOptionsWhere<LifecycleCaseEntity>))
    return row ? Object.assign(new LifecycleCaseEntity(), row) : null
  })
  jest.spyOn(repository, 'existsBy').mockImplementation(async where => cases.some(item => matches(item, where as FindOptionsWhere<LifecycleCaseEntity>)))
  jest.spyOn(repository, 'find').mockImplementation(async options => {
    const where = options?.where as FindOptionsWhere<LifecycleCaseEntity> | undefined
    return where ? cases.filter(item => matches(item, where)) : cases
  })
  jest.spyOn(repository, 'update').mockImplementation(async (where, values) => {
    const row = cases.find(item => matches(item, where as FindOptionsWhere<LifecycleCaseEntity>))
    if (row) Object.assign(row, values)
    return { raw: [], affected: row ? 1 : 0, generatedMaps: [] }
  })
  jest.spyOn(dataSource.manager, 'query').mockResolvedValue([])
  jest.spyOn(dataSource, 'transaction').mockImplementation(async work => typeof work === 'function' ? work(dataSource.manager) : undefined as never)
  const access = { ...BOM_CASE_PROJECT_TYPE, projectId, archived: false, assistantIds: ['assistant'], role: 'owner' as ProjectHumanAccess['role'], canManage: true }
  const listReadable = jest.fn(async ({ projectIds }: { projectIds: string[] }) => [{ ...access, projectId: projectIds[0] }])
  const assertManage = jest.fn(async () => access)
  const assertEdit = jest.fn(async () => access)
  const ensure = jest.fn(async (_input: ProjectEnsureInput) => ({}))
  const capabilities = { require: (capability: { id: string }) => capability.id === 'pipeline' ? { refresh: async () => ({ status: 'queued' }), synchronize: async () => ({ instanceId: caseId, revision: 1, tasks: [] }) } : capability.id === 'access' ? { listReadable, assertManage, assertEdit } : { ensure } } as unknown as RuntimeCapabilityRegistry
  return { service: new CaseProjectService(dataSource, capabilities), cases, ensure, listReadable, assertManage, assertEdit, access }
}

it('reads an unlinked selected Project without creating anything', async () => {
  const f = fixture()
  expect(await f.service.selection(context)).toEqual({ projectId, projectName: '汽车项目', case: null, status: 'unlinked' })
  expect(f.cases[0].workspaceProjectId).toBeUndefined()
  expect(f.ensure).not.toHaveBeenCalled()
})
it('creates a classified Project for an unlinked Case instead of adopting the selected Project', async () => {
  const f = fixture()
  const opened = await f.service.open(context, caseId)
  expect(opened.projectId).not.toBe(projectId)
  expect((await f.service.open(context, caseId)).projectId).toBe(opened.projectId)
  expect(f.cases[0]).toMatchObject({ workspaceProjectId: opened.projectId, projectProvisioningStatus: 'ready' })
  expect(f.ensure).toHaveBeenCalledTimes(1)
  expect(f.ensure).toHaveBeenCalledWith(expect.objectContaining({ projectId: opened.projectId, projectType: BOM_CASE_PROJECT_TYPE }))
  expect((await f.service.selection(context)).status).toBe('unlinked')
})
it('persists a new id before provisioning and reuses it after failure', async () => {
  const f = fixture(), personal = { ...context, runtimeScope: undefined }
  f.ensure.mockImplementationOnce(async () => { expect(f.cases[0].projectProvisioningStatus).toBe('pending'); throw new Error('temporary outage') })
  await expect(f.service.open(personal, caseId)).rejects.toThrow('temporary outage')
  const persistedId = f.cases[0].workspaceProjectId
  expect(persistedId).not.toBe(caseId)
  expect((await f.service.open(personal, caseId)).projectId).toBe(persistedId)
  expect(f.cases).toHaveLength(1)
  expect(f.cases[0].projectProvisioningStatus).toBe('ready')
  expect(f.ensure.mock.calls.every(call => call[0].projectId === persistedId)).toBe(true)
  await f.service.open(personal, caseId)
  expect(f.ensure).toHaveBeenCalledTimes(2)
})
it('never replaces an occupied Project binding when another Case is opened', async () => {
  const f = fixture()
  f.cases.push(Object.assign(new LifecycleCaseEntity(), { id: 'other-case', workspaceProjectId: projectId, scopeKey: 'tenant:org', tenantId: 'tenant', organizationId: 'org', projectProvisioningStatus: 'ready' }))
  const opened = await f.service.open(context, caseId)
  expect(opened.projectId).not.toBe(projectId)
  expect(f.cases[1].workspaceProjectId).toBe(projectId)
  expect(f.cases).toHaveLength(2)
})
it('scopes Case lookups to the organization before provisioning', async () => {
  const f = fixture()
  await expect(f.service.open({ ...context, organizationId: 'other-org' }, caseId)).rejects.toMatchObject({ code: 'case_not_found' })
  expect(f.cases[0].workspaceProjectId).toBeUndefined()
  expect(f.ensure).not.toHaveBeenCalled()
})

it('preserves legacy Case ownership and concurrent business updates when provisioning completes', async () => {
  const f = fixture(), personal = { ...context, runtimeScope: undefined }
  f.ensure.mockImplementationOnce(async () => {
    Object.assign(f.cases[0], { title: '汽车项目已复核', revision: 2, status: 'processing' })
    throw new Error('temporary outage')
  })
  await expect(f.service.open(personal, caseId)).rejects.toThrow('temporary outage')
  expect(f.cases[0]).toMatchObject({ createdById: 'legacy-owner', xpertId: 'legacy-assistant', projectProvisioningUserId: 'user', projectProvisioningXpertId: 'assistant' })
  await expect(f.service.open({ ...personal, userId: 'legacy-owner', hostId: 'legacy-assistant' }, caseId)).rejects.toMatchObject({ code: 'case_project_pending' })
  await f.service.open(personal, caseId)
  expect(f.cases[0]).toMatchObject({ title: '汽车项目已复核', revision: 2, status: 'processing', projectProvisioningStatus: 'ready', createdById: 'legacy-owner', xpertId: 'legacy-assistant' })
  expect(f.ensure).toHaveBeenCalledTimes(2)
})

it('does not expose a mapped Case from another organization or query-create a Project for an unlinked Case', async () => {
  const f = fixture()
  Object.assign(f.cases[0], { workspaceProjectId: projectId, projectProvisioningStatus: 'ready' })
  expect((await f.service.selection({ ...context, organizationId: 'other-org' })).status).toBe('unlinked')
  expect((await f.service.selection({ ...context, runtimeScope: undefined })).status).toBe('personal')
  expect(f.ensure).not.toHaveBeenCalled()
})
it('rejects inaccessible, archived or unassigned Projects and mismatched Case writes', async () => {
  const f = fixture()
  const opened = await f.service.open(context, caseId)
  const selectedContext = { ...context, runtimeScope: { ...context.runtimeScope!, projectId: opened.projectId } }
  await expect(f.service.assertSelectedCase(context, 'other-case')).rejects.toMatchObject({ code: 'case_project_mismatch' })
  await expect(f.service.assertSelectedCase(selectedContext, caseId)).resolves.toBeUndefined()
  f.access.archived = true
  await expect(f.service.open(context, caseId)).rejects.toMatchObject({ code: 'case_project_archived' })
  f.access.archived = false; f.access.assistantIds = []
  await expect(f.service.open(context, caseId)).rejects.toMatchObject({ code: 'case_project_assistant_unavailable' })
  f.listReadable.mockResolvedValue([])
  await expect(f.service.open(context, caseId)).rejects.toMatchObject({ code: 'case_project_forbidden' })
})

it('rejects a Project classified by another application', async () => {
  const f = fixture()
  f.access.applicationKey = 'other:application'
  await expect(f.service.selection(context)).rejects.toMatchObject({ code: 'case_project_type_mismatch' })
})

const orchestratorContext: XpertResolvedViewHostContext = { ...context, hostState: { agent: { key: 'Agent_LifecycleOrchestrator' } } }

it('provisions the configured workflow roles when the orchestrator opens a new Case', async () => {
  const f = fixture()
  Object.assign(f.cases[0], { flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1 })
  await f.service.open(orchestratorContext, caseId)
  expect(f.ensure).toHaveBeenCalledWith(expect.objectContaining({
    requesterAgentKey: 'Agent_LifecycleOrchestrator',
    externalAssistantExpectations: [
      { pluginName: '@xpert-ai/plugin-bom-lifecycle', templateKey: 'bom-lifecycle-inquiry-engineer', agentKey: 'Agent_InquiryEngineer' },
      { pluginName: '@xpert-ai/plugin-bom-lifecycle', templateKey: 'bom-lifecycle-bom-engineer', agentKey: 'Agent_BomEngineer' }
    ]
  }))
})

it('repairs a ready Project on owner open from its originating orchestrator without replacing the Case or Project', async () => {
  const f = fixture()
  Object.assign(f.cases[0], { workspaceProjectId: projectId, projectProvisioningStatus: 'ready', projectProvisioningUserId: 'user', projectProvisioningXpertId: 'assistant', flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1 })
  const before = { ...f.cases[0] }
  await expect(f.service.open(orchestratorContext, caseId)).resolves.toMatchObject({ projectId })
  expect(f.ensure).toHaveBeenCalledWith(expect.objectContaining({ projectId, xpertId: 'assistant', requesterAgentKey: 'Agent_LifecycleOrchestrator' }))
  expect(f.cases[0]).toEqual(before)
  await f.service.selection(orchestratorContext)
  expect(f.ensure).toHaveBeenCalledTimes(1)
})

it.each(['manager', 'editor', 'member'] as const)('does not synchronize a ready Project for a %s', async role => {
  const f = fixture()
  Object.assign(f.cases[0], { workspaceProjectId: projectId, projectProvisioningStatus: 'ready', projectProvisioningXpertId: 'assistant' })
  f.access.role = role
  await f.service.open(orchestratorContext, caseId)
  expect(f.ensure).not.toHaveBeenCalled()
})

it('does not synchronize from a different orchestrator or revive an archived Project', async () => {
  const f = fixture()
  Object.assign(f.cases[0], { workspaceProjectId: projectId, projectProvisioningStatus: 'ready', projectProvisioningXpertId: 'origin-assistant' })
  await f.service.open(orchestratorContext, caseId)
  expect(f.ensure).not.toHaveBeenCalled()
  f.cases[0].projectProvisioningXpertId = 'assistant'
  f.access.archived = true
  await expect(f.service.open(orchestratorContext, caseId)).rejects.toMatchObject({ code: 'case_project_archived' })
  expect(f.ensure).not.toHaveBeenCalled()
})

it('propagates invalid external binding failures without marking a new Project ready', async () => {
  const f = fixture()
  Object.assign(f.cases[0], { flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1 })
  f.ensure.mockRejectedValueOnce(new Error('project_assistant_binding_missing'))
  await expect(f.service.open(orchestratorContext, caseId)).rejects.toThrow('project_assistant_binding_missing')
  expect(f.cases[0].projectProvisioningStatus).toBe('pending')
})

it('lists only selectable Projects, preserving unlinked and same-creator pending retry paths without writing', async () => {
  const f = fixture()
  const row = (id: string, values: Partial<LifecycleCaseEntity>) => Object.assign(new LifecycleCaseEntity(), { id, tenantId: 'tenant', organizationId: 'org', ...values })
  f.cases.splice(0, f.cases.length,
    row('connected', { workspaceProjectId: projectId, projectProvisioningStatus: 'ready' }),
    row('unassigned', { workspaceProjectId: 'unassigned-project', projectProvisioningStatus: 'ready' }),
    row('archived', { workspaceProjectId: 'archived-project', projectProvisioningStatus: 'ready' }),
    row('foreign-app', { workspaceProjectId: 'foreign-project', projectProvisioningStatus: 'ready' }),
    row('inaccessible', { workspaceProjectId: 'private-project', projectProvisioningStatus: 'ready' }),
    row('pending', { workspaceProjectId: 'pending-project', projectProvisioningStatus: 'pending', projectProvisioningUserId: 'user', projectProvisioningXpertId: 'assistant' }),
    row('other-pending', { workspaceProjectId: 'other-pending-project', projectProvisioningStatus: 'pending', projectProvisioningUserId: 'other-user', projectProvisioningXpertId: 'assistant' }),
    row('unlinked', {})
  )
  f.listReadable.mockResolvedValue([
    f.access,
    { ...f.access, projectId: 'unassigned-project', assistantIds: [] },
    { ...f.access, projectId: 'archived-project', archived: true },
    { ...f.access, projectId: 'foreign-project', applicationKey: 'other-app' }
  ])
  expect(await f.service.availableCaseIds({ tenantId: 'tenant', organizationId: 'org', userId: 'user', xpertId: 'assistant' })).toEqual(['connected', 'pending', 'unlinked'])
  expect(f.listReadable).toHaveBeenCalledTimes(1)
  expect(f.ensure).not.toHaveBeenCalled()
})

it.each([
  {
    name: 'restricted agent public showcase',
    visitorContext: {
      hostType: 'agent',
      hostId: 'assistant',
      tenantId: 'tenant',
      organizationId: 'org',
      userId: 'visitor',
      slots: [],
      hostState: { publicProjectId: projectId, restricted: true }
    } as XpertResolvedViewHostContext
  },
  {
    name: 'project content showcase',
    visitorContext: {
      hostType: 'project',
      hostId: projectId,
      tenantId: 'tenant',
      organizationId: 'org',
      userId: 'visitor',
      slots: []
    } as XpertResolvedViewHostContext
  }
])('scopes read-only selection and Case reads without membership lookups for $name', async ({ visitorContext }) => {
  const f = fixture()
  Object.assign(f.cases[0], { workspaceProjectId: projectId, projectProvisioningStatus: 'ready' })
  f.cases.push(
    Object.assign(new LifecycleCaseEntity(), {
      id: 'other-project-case',
      tenantId: 'tenant',
      organizationId: 'org',
      workspaceProjectId: 'other-project',
      projectProvisioningStatus: 'ready'
    }),
    Object.assign(new LifecycleCaseEntity(), {
      id: 'pending-same-project-case',
      tenantId: 'tenant',
      organizationId: 'org',
      workspaceProjectId: projectId,
      projectProvisioningStatus: 'pending'
    })
  )
  f.listReadable.mockRejectedValue(new Error('membership lookup must not run for visitors'))

  expect(await f.service.selection(visitorContext)).toMatchObject({
    projectId,
    status: 'ready',
    readOnly: true,
    case: { id: caseId }
  })
  expect(await f.service.availableCaseIdsForContext(visitorContext)).toEqual([caseId])
  await expect(f.service.assertCaseReadableInContext(visitorContext, caseId)).resolves.toBeUndefined()
  await expect(f.service.assertCaseReadableInContext(visitorContext, 'other-project-case')).rejects.toMatchObject({ code: 'case_project_mismatch' })
  await expect(f.service.assertCaseReadableInContext(visitorContext, 'pending-same-project-case')).rejects.toMatchObject({ code: 'case_project_mismatch' })
  await expect(f.service.open(visitorContext, caseId)).rejects.toMatchObject({ code: 'case_project_readonly' })
  expect(f.listReadable).not.toHaveBeenCalled()
  expect(f.ensure).not.toHaveBeenCalled()
})

it('returns unlinked readOnly selection and empty Cases when a visitor has no bound project', async () => {
  const f = fixture()
  const unboundVisitor: XpertResolvedViewHostContext = {
    hostType: 'agent',
    hostId: 'assistant',
    tenantId: 'tenant',
    organizationId: 'org',
    userId: 'visitor',
    slots: [],
    hostState: { restricted: true }
  }
  f.listReadable.mockRejectedValue(new Error('membership lookup must not run'))
  expect(await f.service.selection(unboundVisitor)).toMatchObject({ status: 'personal', case: null, readOnly: true })
  expect(await f.service.availableCaseIdsForContext(unboundVisitor)).toEqual([])
  await expect(f.service.assertCaseReadableInContext(unboundVisitor, caseId)).rejects.toMatchObject({ code: 'case_project_mismatch' })
})
