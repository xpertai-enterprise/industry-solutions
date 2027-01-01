// Persistence transaction invariants are exercised by bom-pipeline-execution.postgres.spec.ts.
jest.mock('../../integration/project-pipeline/bom-pipeline-execution', () => ({ savePipelineExecution: (repository: { save(value: import('../../infrastructure/entities').LifecycleAgentExecutionEntity): Promise<import('../../infrastructure/entities').LifecycleAgentExecutionEntity> }, value: import('../../infrastructure/entities').LifecycleAgentExecutionEntity) => repository.save(value) }))
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, AssistantTaskRuntimeCapability: 'tasks', XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
jest.mock('./document-query.service', () => ({ DocumentQueryService: class {} }))
jest.mock('./document-source.service', () => ({ DocumentSourceService: class {} }))
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DataSource, Like } from 'typeorm'
import { DocumentExecutionService } from './document-execution.service'
import { DocumentBomStore, DOCUMENT_BOM_INTAKE_FEATURE } from './document-bom.store'
import type { DocumentQueryService } from './document-query.service'
import type { DocumentSourceService } from './document-source.service'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import type { DocumentActor } from './contracts'
import { DocumentBomCaseEntity } from './document-bom.entities'
import { LifecycleCaseEntity } from '../../infrastructure/entities'

const projects = { executionProject: async () => 'case-project', synchronizePipeline: async () => ({ projectId: 'case-project' }) }

it.each([
  ['matched', {}, 'succeeded'],
  ['another executor', { executorXpertId: 'other' }, 'running'],
  ['another execution', { executionId: 'other' }, 'running'],
  ['another operation', { operationId: 'other' }, 'running'],
  ['another Case', { subjectId: 'other' }, 'running'],
  ['another node', { attributes: { nodeKey: 'product-features' } }, 'running'],
  ['another product', { attributes: { nodeKey: 'document-products', productLineId: 'other' } }, 'running'],
] as const)('uses only the requester-scoped receipt for delegated Studio refresh (%s)', async (_, change, expected) => {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  jest.spyOn(store, 'requireCase').mockResolvedValue({} as Awaited<ReturnType<DocumentBomStore['requireCase']>>)
  const actor: DocumentActor = { scope: { tenantId: 't', organizationId: 'o', userId: 'u', xpertId: 'host' }, surface: 'view', agentKey: 'Agent_LifecycleOrchestrator', features: [] }
  const row = Object.assign(new LifecycleAgentExecutionEntity(), {
    requestId: 'document:run', operationId: 'op', nodeKey: 'document-products', requestingXpertId: 'host',
    executorXpertId: 'engineer', executionId: 'run', status: 'running', createdAt: new Date(), updatedAt: new Date()
  })
  const repo = ds.getRepository(LifecycleAgentExecutionEntity)
  jest.spyOn(repo, 'find').mockResolvedValue([row])
  const save = jest.spyOn(repo, 'save').mockResolvedValue(row)
  const getTaskStatus = jest.fn(() => { throw new Error('View cannot impersonate the executor') })
  const listCorrelatedExecutions = jest.fn(async () => [{
    operationId: 'op', subjectId: 'case', executorXpertId: 'engineer', executionId: 'run',
    attributes: { nodeKey: 'document-products', productLineId: '' }, status: 'succeeded', ...change
  }])
  const query = { assertRead: jest.fn() } as unknown as DocumentQueryService
  const capabilities = { require: () => ({ getTaskStatus, listCorrelatedExecutions }) } as unknown as RuntimeCapabilityRegistry
  const service = new DocumentExecutionService(store, query, {} as DocumentSourceService, capabilities, projects as never)
  const [result] = await service.refresh(actor, 'case')
  expect(result.status).toBe(expected)
  expect(getTaskStatus).not.toHaveBeenCalled()
  expect(listCorrelatedExecutions).toHaveBeenCalledWith(expect.objectContaining({
    requesterXpertId: 'host', requesterAgentKey: actor.agentKey, namespace: 'bom_lifecycle.document_bom', subjectId: 'case'
  }))
  expect(save).toHaveBeenCalledTimes(expected === 'succeeded' ? 1 : 0)
})

it('returns evolution preparations in Studio history without reconciling them through the document-task namespace', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  jest.spyOn(store, 'requireCase').mockResolvedValue({} as Awaited<ReturnType<DocumentBomStore['requireCase']>>)
  const actor: DocumentActor = { scope: { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto', xpertId: 'assistant-auto' }, surface: 'view', agentKey: 'Agent_BomEngineer', features: [] }
  const row = (requestId: string, nodeKey: string) => Object.assign(new LifecycleAgentExecutionEntity(), { id: requestId, requestId, nodeKey, operationId: 'gap-auto', productLineId: 'product-auto', status: 'running', createdAt: new Date(), updatedAt: new Date() })
  const find = jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue([row('document:extract', 'product-features'), row('feature-evolution:gap-auto:0', 'feature-model-draft')])
  const getTaskStatus = jest.fn(async () => null), listCorrelatedExecutions = jest.fn(async () => [])
  const requireCapability = jest.fn(() => ({ getTaskStatus, listCorrelatedExecutions }))
  const assertRead = jest.fn()
  const service = new DocumentExecutionService(store, { assertRead } as unknown as DocumentQueryService, {} as DocumentSourceService, { require: requireCapability } as unknown as RuntimeCapabilityRegistry, projects as never)
  const result = await service.refresh(actor, 'case-auto')
  expect(result.map(item => item.nodeKey)).toEqual(['product-features', 'feature-model-draft'])
  expect(result[1].operationId).toBe('gap-auto')
  expect(getTaskStatus).toHaveBeenCalledTimes(1)
  expect(listCorrelatedExecutions).toHaveBeenCalledWith(expect.objectContaining({ namespace: 'bom_lifecycle.document_bom' }))
  const filters = find.mock.calls[0][0]?.where
  expect(filters).toEqual([
    expect.objectContaining({ tenantId: actor.scope.tenantId, organizationId: actor.scope.organizationId, caseId: 'case-auto', requestId: Like('document:%') }),
    expect.objectContaining({ tenantId: actor.scope.tenantId, organizationId: actor.scope.organizationId, caseId: 'case-auto', nodeKey: 'feature-model-draft', requestId: Like('feature-evolution:%') })
  ])
})

it.each(['contract', 'sales_order'] as const)('starts %s intake without requiring a product artifact', async kind => {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const caseId = '10000000-0000-4000-8000-000000000001'
  jest.spyOn(store, 'requireCase').mockResolvedValue({
    caseEntity: Object.assign(new LifecycleCaseEntity(), { id: caseId, caseNo: 'AUTO-WORKFLOW-001', flowTemplateKey: 'auto-flow', flowTemplateVersion: 1 }),
    documentCase: Object.assign(new DocumentBomCaseEntity(), { caseId, kind, revision: 2, productsConfirmed: false })
  })
  jest.spyOn(ds, 'transaction').mockImplementation(async run => run(ds.manager))
  const repository = ds.getRepository(LifecycleAgentExecutionEntity)
  jest.spyOn(repository, 'findOne').mockResolvedValue(null)
  jest.spyOn(repository, 'find').mockResolvedValue([])
  jest.spyOn(repository, 'create').mockImplementation(entity => Object.assign(new LifecycleAgentExecutionEntity(), entity))
  jest.spyOn(repository, 'save').mockImplementation(async entity => Object.assign(new LifecycleAgentExecutionEntity(), entity, { createdAt: new Date(), updatedAt: new Date() }))
  const artifact = jest.spyOn(store, 'artifact')
  const startTask = jest.fn(async () => ({ status: 'running' as const }))
  const query = { studioStep: async () => ({ runtime: { products: [], sources: [{ status: 'recognized' }] } }) } as unknown as DocumentQueryService
  const refreshSources = jest.fn(async () => undefined)
  const sources = { refresh: refreshSources } as unknown as DocumentSourceService
  const service = new DocumentExecutionService(store, query, sources, { require: () => ({ startTask }) } as unknown as RuntimeCapabilityRegistry, projects as never)
  jest.spyOn(service, 'refresh').mockResolvedValue([])
  const actor: DocumentActor = { scope: { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto', xpertId: 'assistant-auto' }, surface: 'view', agentKey: 'Agent_InquiryEngineer', features: [DOCUMENT_BOM_INTAKE_FEATURE] }
  const result = await service.start(actor, { caseId, expectedRevision: 2, operationId: 'auto-intake-run', nodeKey: 'document-products' }, { expectedPublishedVersion: 'published-auto-v1' })
  expect(result.status).toBe('running')
  expect(refreshSources).toHaveBeenCalledWith(actor, caseId, { rereadText: true })
  expect(artifact).not.toHaveBeenCalled()
  expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ expectedPublishedVersion: 'published-auto-v1',
    prompt: expect.stringContaining('/bom-extract-contract-products') }))
  await expect(service.start(actor, { caseId, expectedRevision: 2, operationId: 'auto-intake-other', nodeKey: 'document-products',
    expectedPublishedVersion: 'client-override' })).rejects.toThrow()
  expect(startTask).toHaveBeenCalledTimes(1)
})

it('honors a user-selected extraction workflow, persists its profile key and rejects kind mismatches', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const caseId = '10000000-0000-4000-8000-000000000001'
  const buildCase = (kind: string) => ({
    caseEntity: Object.assign(new LifecycleCaseEntity(), { id: caseId, caseNo: 'AUTO-WORKFLOW-001', flowTemplateKey: 'auto-flow', flowTemplateVersion: 1 }),
    documentCase: Object.assign(new DocumentBomCaseEntity(), { caseId, kind, revision: 2, productsConfirmed: false })
  })
  jest.spyOn(ds, 'transaction').mockImplementation(async run => run(ds.manager))
  const repository = ds.getRepository(LifecycleAgentExecutionEntity)
  jest.spyOn(repository, 'findOne').mockResolvedValue(null)
  jest.spyOn(repository, 'find').mockResolvedValue([])
  const created: LifecycleAgentExecutionEntity[] = []
  jest.spyOn(repository, 'create').mockImplementation(entity => { created.push(Object.assign(new LifecycleAgentExecutionEntity(), entity)); return created[created.length - 1] })
  jest.spyOn(repository, 'save').mockImplementation(async entity => Object.assign(entity, { createdAt: new Date(), updatedAt: new Date() }))
  const startTask = jest.fn(async () => ({ status: 'running' as const }))
  const query = { studioStep: async () => ({ runtime: { products: [], sources: [{ status: 'recognized' }] } }) } as unknown as DocumentQueryService
  const sources = { refresh: async () => undefined } as unknown as DocumentSourceService
  const service = new DocumentExecutionService(store, query, sources, { require: () => ({ startTask }) } as unknown as RuntimeCapabilityRegistry, projects as never)
  jest.spyOn(service, 'refresh').mockResolvedValue([])
  const actor: DocumentActor = { scope: { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto', xpertId: 'assistant-auto' }, surface: 'view', agentKey: 'Agent_InquiryEngineer', features: [DOCUMENT_BOM_INTAKE_FEATURE] }

  jest.spyOn(store, 'requireCase').mockResolvedValue(buildCase('contract'))
  await service.start(actor, { caseId, expectedRevision: 2, operationId: 'selected-run', nodeKey: 'document-products', workflowKey: 'bom-extract-contract-products' })
  expect(created[0].executionProfileKey).toBe('bom-extract-contract-products')

  jest.spyOn(store, 'requireCase').mockResolvedValue(buildCase('technical_notice'))
  await expect(service.start(actor, { caseId, expectedRevision: 2, operationId: 'mismatch-run', nodeKey: 'document-products', workflowKey: 'bom-extract-contract-products' })).rejects.toMatchObject({ code: 'flow_template_retired' })
  expect(created).toHaveLength(1)
})
