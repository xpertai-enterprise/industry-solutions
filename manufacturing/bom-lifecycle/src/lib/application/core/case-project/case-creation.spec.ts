jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  createRuntimeCapability: (id: string) => ({ id }),
  ProjectPipelinesRuntimeCapability: { id: 'pipeline' }, ProjectAccessRuntimeCapability: { id: 'access' }, ProjectProvisioningRuntimeCapability: { id: 'provision' }, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities'
}))
jest.mock('../../../document-bom/evolution/document-evolution.service')
import { BOM_CASE_PROJECT_TYPE } from '../../../project-type'
import { randomUUID } from 'node:crypto'
import { DataSource, type FindOptionsWhere, type ObjectLiteral } from 'typeorm'
import type { ProjectEnsureInput, RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { CaseProjectService } from './case-project.service'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, OutboxEventEntity, ConfigurationProjectionEntity } from '../../../infrastructure/entities'
import { FlowRuntimeService } from '../../flow/flow-runtime.service'
import { DocumentBomCaseEntity, DocumentBomOperationEntity } from '../../../document-bom/runtime/document-bom.entities'
import { DocumentProductService } from '../../../document-bom/runtime/document-product.service'
import { DocumentBomStore } from '../../../document-bom/runtime/document-bom.store'
import { DocumentEvolutionService } from '../../../document-bom/evolution/document-evolution.service'
import { InquiryLifecycleService } from '../../nodes/requirement-baseline/inquiry-lifecycle.service'
import { LifecycleStore } from '../lifecycle-store.service'
import { FlowTemplateRegistry } from '../../../domain/flow-template.registry'
import { SalesInquiryService } from '../../../sales-inquiry/application/sales-inquiry.service'
import { SALES_INQUIRY_ENTITIES, SalesInquiryEntity, SalesInquiryClassificationEntity, SalesInquiryAgreementEntity, SalesInquiryCandidateEntity } from '../../../sales-inquiry/infrastructure/entities/sales-inquiry.entities'
import { DocumentCenterCreationService } from '../document-center-creation.service'
import { documentBomBlueprint } from '../../../document-bom/blueprints'
import type { DocumentActor } from '../../../document-bom/runtime/contracts'
import type { LifecycleScope } from '../../../domain/types'

const scope: LifecycleScope = { tenantId: 'tenant', organizationId: 'org', userId: 'creator', xpertId: 'assistant' }
const caseInput = { caseNo: 'AUTO-001', title: '汽车驱动电机', customerCode: 'AUTO-CUSTOMER' }
const actor: DocumentActor = { scope, surface: 'view', agentKey: 'Agent_InquiryEngineer', features: ['bom_lifecycle.document_intake'] }

/** Exercise the real creation services and receipts with transactional in-memory repositories. */
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const tables = new Map<Function, ObjectLiteral[]>()
  function table<T extends ObjectLiteral>(entity: new () => T): T[] {
    const rows: T[] = []
    tables.set(entity, rows)
    const repository = ds.getRepository(entity)
    const matches = (row: T, where: FindOptionsWhere<T>) => Object.entries(where).every(([key, value]) => row[key] === value)
    jest.spyOn(repository, 'create').mockImplementation(input => Object.assign(new entity(), input))
    jest.spyOn(repository, 'save').mockImplementation(async input => {
      const save = (value: Partial<T>) => {
        const row = Object.assign(new entity(), value, { id: value.id ?? randomUUID() })
        const index = rows.findIndex(item => item.id === row.id)
        if (index === -1) rows.push(row); else rows[index] = row
        return row
      }
      return Array.isArray(input) ? input.map(save) : save(input)
    })
    jest.spyOn(repository, 'findOne').mockImplementation(async options => rows.find(row => matches(row, options.where as FindOptionsWhere<T>)) ?? null)
    jest.spyOn(repository, 'findOneBy').mockImplementation(async where => rows.find(row => matches(row, where as FindOptionsWhere<T>)) ?? null)
    jest.spyOn(repository, 'find').mockImplementation(async options => rows.filter(row => !options?.where || matches(row, options.where as FindOptionsWhere<T>)))
    jest.spyOn(repository, 'update').mockImplementation(async (where, values) => {
      const row = rows.find(row => matches(row, where as FindOptionsWhere<T>))
      if (row) Object.assign(row, values)
      return { raw: [], affected: row ? 1 : 0, generatedMaps: [] }
    })
    return rows
  }
  const cases = table(LifecycleCaseEntity)
  table(DocumentBomCaseEntity); table(DocumentBomOperationEntity); table(OutboxEventEntity); table(LifecycleSourceDocumentEntity); table(ConfigurationProjectionEntity)
  for (const entity of SALES_INQUIRY_ENTITIES) table(entity)
  let inTransaction = false
  jest.spyOn(ds.manager, 'query').mockResolvedValue([])
  jest.spyOn(ds, 'transaction').mockImplementation(async work => {
    const before = new Map([...tables].map(([entity, rows]) => [entity, rows.map(row => ({ ...row }))]))
    inTransaction = true
    try { return typeof work === 'function' ? await work(ds.manager) : undefined as never }
    catch (error) { for (const [entity, rows] of tables) rows.splice(0, rows.length, ...before.get(entity)!); throw error }
    finally { inTransaction = false }
  })
  const projects = new Set<string>()
  let timeoutAfterCreation = false
  const ensure = jest.fn(async (input: ProjectEnsureInput) => {
    expect(inTransaction).toBe(false)
    const entity = cases.find(item => item.workspaceProjectId === input.projectId)!
    expect(entity.projectProvisioningStatus).toBe('pending')
    const operation = projects.has(input.projectId) ? 'updated' : 'created'
    projects.add(input.projectId)
    if (timeoutAfterCreation) { timeoutAfterCreation = false; throw new Error('response timed out after host accepted the project') }
    return { projectId: input.projectId, xpertIds: [input.xpertId], operation }
  })
  const listReadable = jest.fn(async ({ projectIds }: { projectIds: string[] }) => projectIds.filter(id => projects.has(id)).map(projectId => ({ projectId, archived: false, assistantIds: ['assistant'] })))
  const capabilities = { require: (capability: { id: string }) => capability.id === 'pipeline' ? { refresh: async () => ({ status: 'queued' }), synchronize: async () => ({ instanceId: caseId, revision: 1, tasks: [] }) } : capability.id === 'access' ? { listReadable } : { ensure } } as unknown as RuntimeCapabilityRegistry
  const caseProjects = new CaseProjectService(ds, capabilities)
  const templates = new FlowTemplateRegistry()
  const documents = new DocumentProductService(new DocumentBomStore(ds), new DocumentEvolutionService(undefined!, undefined!), caseProjects)
  const inquiry = new InquiryLifecycleService(new LifecycleStore(ds, templates, new FlowRuntimeService(templates)), templates, undefined!, undefined!, caseProjects)
  const sales = new SalesInquiryService(ds, caseProjects)
  const center = new DocumentCenterCreationService(inquiry, undefined!, templates)
  return { ds, cases, projects, caseProjects, ensure, documents, inquiry, sales, center, timeout: () => { timeoutAfterCreation = true } }
}

const entrypoints = ['document-view', 'document-agent', 'flow', 'document-center', 'sales'] as const
function create(f: ReturnType<typeof fixture>, entry: typeof entrypoints[number], requestScope = scope) {
  if (entry === 'document-view' || entry === 'document-agent') return f.documents.create({ ...actor, scope: requestScope, surface: entry === 'document-agent' ? 'agent' : 'view' }, { ...caseInput, kind: 'contract', operationId: 'create-auto-001' })
  if (entry === 'sales') return f.sales.create({ ...caseInput, scope: requestScope, flowTemplateKey: 'sales_inquiry', productFamily: 'AUTO', applicationScenario: '汽车动力总成', quantity: 1, idempotencyKey: 'create-auto-001' })
  const input = { ...caseInput, caseType: 'bom' as const, flowTemplateKey: documentBomBlueprint('contract').templateKey, idempotencyKey: 'create-auto-001' }
  return entry === 'document-center' ? f.center.create({ ...input, flowTemplateKey: 'full_lifecycle' }, requestScope) : f.inquiry.createCase({ ...input, scope: requestScope })
}

describe.each(entrypoints)('%s Case creation', entry => {
  it('connects the saved workflow roles when creation runs in the lifecycle orchestrator', async () => {
    const f = fixture()
    const result = await create(f, entry, { ...scope, agentKey: 'Agent_LifecycleOrchestrator' })
    expect(f.ensure).toHaveBeenCalledWith(expect.objectContaining({
      projectId: result.workspaceProjectId,
      requesterAgentKey: 'Agent_LifecycleOrchestrator',
      externalAssistantExpectations: expect.arrayContaining([
        expect.objectContaining({ pluginName: '@xpert-ai/plugin-bom-lifecycle', templateKey: 'bom-lifecycle-bom-engineer', agentKey: 'Agent_BomEngineer' })
      ])
    }))
    expect(f.cases[0].projectProvisioningStatus).toBe('ready')
  })

  it('saves a distinct project mapping and provisions before creation returns, without opening the Case', async () => {
    const f = fixture()
    const result = await create(f, entry)
    expect(f.cases).toHaveLength(1)
    expect(f.cases[0]).toMatchObject({ id: result.caseId, workspaceProjectId: result.workspaceProjectId, projectProvisioningStatus: 'ready', tenantId: scope.tenantId, organizationId: scope.organizationId, xpertId: scope.xpertId, createdById: scope.userId })
    expect(result.workspaceProjectId).not.toBe(result.caseId)
    expect(f.projects).toEqual(new Set([result.workspaceProjectId]))
    expect(f.ensure).toHaveBeenCalledWith({ projectType: BOM_CASE_PROJECT_TYPE, projectId: result.workspaceProjectId, xpertId: scope.xpertId, name: `${caseInput.caseNo} · ${caseInput.title}`, status: 'active' })
    expect((await create(f, entry)).workspaceProjectId).toBe(result.workspaceProjectId)
    expect(f.ensure).toHaveBeenCalledTimes(1)
  })
  it('retains the Case and project id after a provisioning timeout and replays creation safely', async () => {
    const f = fixture(); f.timeout()
    await expect(create(f, entry)).rejects.toMatchObject({ code: 'case_project_pending' })
    const projectId = f.cases[0].workspaceProjectId
    expect(f.cases[0].projectProvisioningStatus).toBe('pending')
    expect(f.cases).toHaveLength(1)
    const result = await create(f, entry)
    expect(result.workspaceProjectId).toBe(projectId)
    expect(f.projects.size).toBe(1)
    expect(f.cases).toHaveLength(1)
    expect(f.cases[0].projectProvisioningStatus).toBe('ready')
    expect(f.ensure).toHaveBeenCalledTimes(2)
  })
  it('rolls back business creation when trusted project scope is missing', async () => {
    const f = fixture()
    await expect(create(f, entry, { ...scope, xpertId: undefined })).rejects.toMatchObject({ code: 'case_project_scope_required' })
    expect(f.cases).toHaveLength(0)
    expect(f.ensure).not.toHaveBeenCalled()
  })
})

it('opens a newly created Case in its saved project even if ChatKit has an unused project selected', async () => {
  const f = fixture(), result = await create(f, 'document-view')
  const unrelated = randomUUID()
  const opened = await f.caseProjects.open({ hostType: 'agent', hostId: scope.xpertId!, tenantId: scope.tenantId!, organizationId: scope.organizationId!, userId: scope.userId!, slots: [], runtimeScope: { projectId: unrelated, conversationId: null, dataScopeKey: `projects:${unrelated}`, workspaceFiles: { catalog: 'projects', scopeId: unrelated } } }, result.caseId)
  expect(opened.projectId).toBe(result.workspaceProjectId)
  expect(opened.projectId).not.toBe(unrelated)
  expect(f.ensure).toHaveBeenCalledTimes(1)
})

it('does not let another user or Assistant complete pending creation', async () => {
  const f = fixture(); f.timeout()
  await expect(create(f, 'flow')).rejects.toMatchObject({ code: 'case_project_pending' })
  for (const changed of [{ userId: 'other' }, { xpertId: 'other' }]) {
    await expect(create(f, 'flow', { ...scope, ...changed })).rejects.toMatchObject({ code: 'case_project_pending' })
  }
  expect(f.ensure).toHaveBeenCalledTimes(1)
})

it('creates an independent project for the BOM Case produced by sales handoff and retries the target only', async () => {
  const f = fixture(), source = await create(f, 'sales')
  const inquiry = (await f.ds.getRepository(SalesInquiryEntity).find())[0]
  inquiry.currentAgreementId = randomUUID(); inquiry.selectedCandidateId = randomUUID(); inquiry.status = 'agreement_approved'
  await f.ds.getRepository(SalesInquiryEntity).save(inquiry)
  const columns = { tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: source.caseId }
  await f.ds.getRepository(SalesInquiryClassificationEntity).save({ ...columns, current: true, productRoute: 'standard', driveType: 'synchronous' })
  await f.ds.getRepository(SalesInquiryAgreementEntity).save({ ...columns, id: inquiry.currentAgreementId, status: 'approved', content: {} })
  await f.ds.getRepository(SalesInquiryCandidateEntity).save({ ...columns, id: inquiry.selectedCandidateId, matchRevision: inquiry.currentMatchRevision, decision: 'selected' })
  const command = { scope, caseId: source.caseId, expectedRevision: source.revision, changeSummary: '汽车电机移交 BOM', idempotencyKey: 'auto-handoff-001', targetCaseNo: 'AUTO-BOM-001' }
  f.timeout()
  await expect(f.sales.handoffToBom(command)).rejects.toMatchObject({ code: 'case_project_pending' })
  expect(f.cases).toHaveLength(2)
  expect(f.cases[1].projectProvisioningStatus).toBe('pending')
  const targetProjectId = f.cases[1].workspaceProjectId
  const result = await f.sales.handoffToBom(command)
  expect(result.targetWorkspaceProjectId).toBe(targetProjectId)
  expect(result.targetWorkspaceProjectId).not.toBe(source.workspaceProjectId)
  expect(f.cases[1]).toMatchObject({ id: result.targetCaseId, projectProvisioningStatus: 'ready' })
  expect(f.cases).toHaveLength(2)
  expect(f.projects.size).toBe(2)
})
