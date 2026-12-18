jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: { id: 'capabilities' }, KnowledgebaseDocumentsRuntimeCapability: { id: 'documents' } }))
import { DataSource, type EntityManager } from 'typeorm'
import type { KnowledgebaseDocumentsApi, RuntimeCapabilityKey, RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { CaseKnowledgeScopeService } from '../../application/nodes/source-package/case-knowledge-scope.service'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { DOCUMENT_ACTION_SCHEMAS } from './actions'
import { DocumentBomStore, assertDocumentAuthority } from './document-bom.store'
import { DocumentBomCaseEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { DocumentSourceService } from './document-source.service'
import { DocumentRuntimeService } from './document-runtime.service'
import type { DocumentActor } from './contracts'

const caseId = '10000000-0000-4000-8000-000000000001'
const sourceId = '10000000-0000-4000-8000-000000000002'
const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }, agentKey: 'Agent_InquiryEngineer', features: ['bom_lifecycle.document_intake'], surface: 'view' }
const input = { caseId, sourceId, expectedRevision: 1, operationId: 'automotive-source-action' }

function fixture() {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: sourceId, caseId, name: '汽车驱动电机合同.pdf', sourceType: 'contract', status: 'failed', processMessage: 'Unsupported embedding model', knowledgeDocumentId: 'document-1', knowledgebaseId: 'knowledge-1' })
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { caseId, productsConfirmed: false, revision: 1 })
  const sourceRepository = dataSource.getRepository(LifecycleSourceDocumentEntity)
  const findSources = jest.spyOn(sourceRepository, 'find').mockResolvedValue([source])
  const findSource = jest.spyOn(sourceRepository, 'findOne').mockResolvedValue(source)
  const saveSource = jest.spyOn(sourceRepository, 'save').mockResolvedValue(source)
  const deleteSource = jest.spyOn(sourceRepository, 'delete').mockResolvedValue({ affected: 1, raw: [] })
  const updateSource = jest.spyOn(sourceRepository, 'update').mockResolvedValue({ affected: 1, raw: [], generatedMaps: [] })
  const products = jest.spyOn(dataSource.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([])
  const executions = jest.spyOn(dataSource.getRepository(LifecycleAgentExecutionEntity), 'existsBy').mockResolvedValue(false)
  const intake = jest.spyOn(dataSource.getRepository(ProductIntakeTaskEntity), 'existsBy').mockResolvedValue(false)
  const store = new DocumentBomStore(dataSource)
  const caseEntity = Object.assign(new LifecycleCaseEntity(), { id: caseId, revision: 1 })
  jest.spyOn(dataSource, 'transaction').mockImplementation(async <T>(isolationOrWork: string | ((manager: EntityManager) => Promise<T>), work?: (manager: EntityManager) => Promise<T>) => typeof isolationOrWork === 'function' ? isolationOrWork(dataSource.manager) : work!(dataSource.manager))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity, documentCase })
  jest.spyOn(dataSource.getRepository(DocumentBomCaseEntity), 'save').mockResolvedValue(documentCase)
  jest.spyOn(dataSource.getRepository(LifecycleCaseEntity), 'save').mockResolvedValue(caseEntity)
  const operations: DocumentBomOperationEntity[] = []
  const operationRepository = dataSource.getRepository(DocumentBomOperationEntity)
  jest.spyOn(operationRepository, 'findOne').mockImplementation(async options => {
    const where = Array.isArray(options.where) ? options.where[0] : options.where
    return operations.find(operation => operation.operationId === where?.operationId) ?? null
  })
  jest.spyOn(operationRepository, 'create').mockImplementation(value => Object.assign(new DocumentBomOperationEntity(), value))
  jest.spyOn(operationRepository, 'save').mockImplementation(async value => { const operation = Object.assign(new DocumentBomOperationEntity(), value); operations.push(operation); return operation })
  const mutate = jest.spyOn(store, 'mutate')
  const failedReference: Awaited<ReturnType<CaseKnowledgeScopeService['requireSourceDocumentReference']>> = { knowledgebaseId: 'knowledge-1', knowledgeDocumentId: 'document-1', name: source.name, status: 'failed', folderId: 'source-folder', folderPathSnapshot: '/sources/automotive' }
  const knowledge = Object.create(CaseKnowledgeScopeService.prototype) as CaseKnowledgeScopeService
  const reference = jest.spyOn(knowledge, 'requireSourceDocumentReference').mockResolvedValue(failedReference)
  const startProcessing = jest.fn<ReturnType<KnowledgebaseDocumentsApi['startProcessing']>, Parameters<KnowledgebaseDocumentsApi['startProcessing']>>().mockResolvedValue({ documents: [{ id: 'document-1', knowledgebaseId: 'knowledge-1', name: source.name, status: 'running', processMsg: '', progress: 0 }] })
  // One capability binding, with the same generic boundary as the platform registry.
  const requireCapability = <T>(key: RuntimeCapabilityKey<T> | string): T => {
    if ((typeof key === 'string' ? key : key.id) !== 'documents') throw new Error('Unexpected capability')
    return { startProcessing } as T
  }
  const capabilities: RuntimeCapabilityRegistry = { require: requireCapability, get: requireCapability, has: () => true, register() { throw new Error('Unexpected registration') } }
  const service = new DocumentSourceService(store, knowledge, capabilities)
  const runtime = Object.create(DocumentRuntimeService.prototype) as DocumentRuntimeService
  Object.assign(runtime, { sources: service })
  return { service, runtime, source, documentCase, findSource, findSources, saveSource, deleteSource, updateSource, products, executions, intake, reference, failedReference, startProcessing, mutate }
}

it('retries the governed document with its existing parser settings and resumes status polling', async () => {
  const f = fixture()
  await expect(f.service.retry(actor, input)).resolves.toMatchObject({ status: 'source_processing', artifactId: sourceId })
  expect(f.mutate).toHaveBeenCalledWith(actor, 'retry_source', input, expect.any(Function))
  expect(f.reference).toHaveBeenCalledWith({ caseId, knowledgebaseId: 'knowledge-1', knowledgeDocumentId: 'document-1', scope: actor.scope })
  expect(f.startProcessing).toHaveBeenCalledWith({ knowledgebaseId: 'knowledge-1', documentIds: ['document-1'] })
  expect(f.saveSource).toHaveBeenCalledWith(expect.objectContaining({ status: 'processing', processMessage: '', processingProgress: 0 }))
})

it('keeps the failure when the platform rejects retrying', async () => {
  const f = fixture(); f.startProcessing.mockRejectedValue(new Error('Processing unavailable'))
  await expect(f.service.retry(actor, input)).rejects.toThrow('Processing unavailable')
  expect(f.source.status).toBe('failed'); expect(f.saveSource).not.toHaveBeenCalled()
})

it('does not restart a document that has already recovered since the displayed failure', async () => {
  const f = fixture(); f.reference.mockResolvedValue({ ...f.failedReference, status: 'recognized' })
  await expect(f.service.retry(actor, input)).rejects.toThrow('状态已变化')
  expect(f.startProcessing).not.toHaveBeenCalled()
})

it('deletes the failed Case source without deleting the knowledge document', async () => {
  const f = fixture()
  await expect(f.service.remove(actor, input)).resolves.toMatchObject({ status: 'source_deleted' })
  expect(f.deleteSource).toHaveBeenCalledWith(expect.objectContaining({ id: sourceId, caseId, tenantId: 'tenant', organizationId: 'organization' }))
  expect(f.reference).toHaveBeenCalledTimes(1); expect(f.startProcessing).not.toHaveBeenCalled()
})

it.each(['recognized', 'reviewed'])('deletes an unreferenced %s source while preserving identified products', async status => {
  const f = fixture(); f.source.status = status
  f.reference.mockResolvedValue({ ...f.failedReference, status: 'recognized' })
  f.products.mockResolvedValue([Object.assign(new LifecycleCaseProductEntity(), {
    id: 'automotive-product', phase: 'identified', artifacts: {},
    input: { sourceReferences: [{ sourceId: 'other-source' }] }
  })])
  await expect(f.service.remove(actor, input)).resolves.toMatchObject({ status: 'source_deleted', caseRevision: 2 })
  expect(f.deleteSource).toHaveBeenCalledTimes(1)
  expect(f.startProcessing).not.toHaveBeenCalled()
})

it('rejects deletion of a source referenced by a product', async () => {
  const f = fixture(); f.products.mockResolvedValue([Object.assign(new LifecycleCaseProductEntity(), { input: { sourceReferences: [{ sourceId }] } })])
  await expect(f.service.remove(actor, input)).rejects.toThrow('已被产品引用')
  expect(f.deleteSource).not.toHaveBeenCalled()
})

it.each(['retry', 'remove'] as const)('%s rejects another Case source, frozen source packages and active intake', async (method) => {
  const missing = fixture(); missing.findSource.mockResolvedValue(null)
  await expect(missing.service[method](actor, input)).rejects.toThrow('不属于当前 Case')
  const frozen = fixture(); frozen.documentCase.productsConfirmed = true
  await expect(frozen.service[method](actor, input)).rejects.toThrow('来源资料已冻结')
  const running = fixture(); running.intake.mockResolvedValue(true)
  await expect(running.service[method](actor, input)).rejects.toThrow('任务正在运行')
  const executing = fixture(); executing.executions.mockResolvedValue(true)
  await expect(executing.service[method](actor, input)).rejects.toThrow('任务正在运行')
})

it('still limits retry to failed sources', async () => {
  const f = fixture(); f.source.status = 'recognized'
  await expect(f.service.retry(actor, input)).rejects.toThrow('仅支持处理解析失败')
  expect(f.startProcessing).not.toHaveBeenCalled()
})

it.each(['registered', 'recognizing', 'processing', 'unknown'])('rejects deletion while the Case source status is %s', async status => {
  const f = fixture(); f.source.status = status
  await expect(f.service.remove(actor, input)).rejects.toMatchObject({ code: status === 'unknown' ? 'source_status_unconfirmed' : 'source_processing' })
  expect(f.deleteSource).not.toHaveBeenCalled()
})

it('rejects deletion when the knowledge document has started reprocessing after the last refresh', async () => {
  const f = fixture(); f.source.status = 'recognized'
  f.reference.mockResolvedValue({ ...f.failedReference, status: 'processing' })
  await expect(f.service.remove(actor, input)).rejects.toThrow('文件正在解析')
  expect(f.deleteSource).not.toHaveBeenCalled()
})

it('protects raw product table evidence even if the main source reference list is empty', async () => {
  const f = fixture(); f.source.status = 'recognized'
  f.products.mockResolvedValue([Object.assign(new LifecycleCaseProductEntity(), { input: { sourceReferences: [], rawExtraction: { rows: [{ sourceId }] } } })])
  await expect(f.service.remove(actor, input)).rejects.toThrow('已被产品引用')
  expect(f.deleteSource).not.toHaveBeenCalled()
})

it('allows removal of a failed upload without a knowledge document', async () => {
  const f = fixture(); f.source.knowledgeDocumentId = undefined
  await expect(f.service.remove(actor, input)).resolves.toMatchObject({ status: 'source_deleted' })
  expect(f.reference).not.toHaveBeenCalled()
})

it.each(['retry_source', 'delete_source'] as const)('%s requires a human intake action and a Case revision', (action) => {
  expect(() => assertDocumentAuthority(actor, action)).not.toThrow()
  expect(() => assertDocumentAuthority({ ...actor, surface: 'agent' }, action)).toThrow()
  expect(() => assertDocumentAuthority({ ...actor, features: [] }, action)).toThrow()
  expect(DOCUMENT_ACTION_SCHEMAS[action].parse(input)).toEqual(input)
  expect(() => DOCUMENT_ACTION_SCHEMAS[action].parse({ ...input, productLineId: sourceId })).toThrow()
})

it.each(['retry_source', 'delete_source'] as const)('%s dispatches without refreshing unrelated files and replays its receipt without repeating the side effect', async action => {
  const f = fixture()
  const refresh = jest.spyOn(f.service, 'refresh').mockRejectedValue(new Error('An unrelated source cannot refresh'))
  const receipt = await f.runtime.execute(actor, action, input)
  expect(receipt).toMatchObject({ revision: 2, caseRevision: 2 })
  if (action === 'delete_source') f.findSource.mockResolvedValue(null)
  await expect(f.runtime.execute(actor, action, input)).resolves.toEqual(receipt)
  expect(refresh).not.toHaveBeenCalled()
  expect(action === 'retry_source' ? f.startProcessing : f.deleteSource).toHaveBeenCalledTimes(1)
})

it.each(['retry_source', 'delete_source'] as const)('%s rejects a stale revision before changing a source', async action => {
  const f = fixture(); f.documentCase.revision = 2
  await expect(f.runtime.execute(actor, action, input)).rejects.toThrow('Refresh before editing')
  expect(f.startProcessing).not.toHaveBeenCalled(); expect(f.deleteSource).not.toHaveBeenCalled()
})

it('does not resurrect a deleted source when an older full refresh finishes afterwards', async () => {
  const f = fixture()
  let exists = true
  f.deleteSource.mockImplementation(async () => { exists = false; return { affected: 1, raw: [] } })
  f.saveSource.mockImplementation(async () => { exists = true; return f.source })
  f.updateSource.mockImplementation(async () => ({ affected: exists ? 1 : 0, raw: [], generatedMaps: [] }))
  f.reference.mockImplementationOnce(async () => { await f.service.remove(actor, input); return f.failedReference })
  await f.service.refresh(actor, caseId)
  expect(exists).toBe(false)
})

it('does not overwrite a retry with failure metadata from an older refresh', async () => {
  const f = fixture()
  f.findSources.mockResolvedValueOnce([Object.assign(new LifecycleSourceDocumentEntity(), f.source)])
  f.reference.mockImplementationOnce(async () => { await f.service.retry(actor, input); return f.failedReference })
  f.updateSource.mockResolvedValue({ affected: 0, raw: [], generatedMaps: [] })
  await expect(f.service.refresh(actor, caseId)).resolves.toEqual([expect.objectContaining({ status: 'processing' })])
  expect(f.updateSource).toHaveBeenCalledWith(expect.objectContaining({ id: sourceId, caseId, status: 'failed' }), expect.objectContaining({ status: 'failed' }))
})
