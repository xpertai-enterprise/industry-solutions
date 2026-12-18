jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), ViewExtensionProvider: () => (target: unknown) => target, pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: { id: 'capabilities' }, KnowledgebaseDocumentsRuntimeCapability: 'documents' }))
import { DocumentSourceService } from './document-source.service'
import { DocumentBomSourceSnapshotEntity } from './document-bom.entities'
import { LifecycleAgentExecutionEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { DocumentBomStore } from './document-bom.store'
import type { CaseKnowledgeScopeService } from '../../application/nodes/source-package/case-knowledge-scope.service'
import type { DocumentActor } from './contracts'
import { projectSourceRows } from './product-source-rows'
import { BomDocumentStudioViewProvider } from '../../view/bom-document-studio-view.provider'
import { DOCUMENT_BOM_BLUEPRINTS, DOCUMENT_BOM_STUDIO_FEATURE } from '../blueprints'
import { sourceUploadReadiness } from '../../remote-components/document-bom-studio/source-upload-state'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'

const sourceId = '10000000-0000-4000-8000-000000000001'
const caseId = '10000000-0000-4000-8000-000000000002'
const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }, agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.workbench'], surface: 'view' }

function fixture(contentHash: string) {
  const source: Pick<LifecycleSourceDocumentEntity, 'id' | 'caseId' | 'knowledgeDocumentId' | 'knowledgebaseId' | 'status' | 'processMessage' | 'contentHash' | 'snapshotRevision' | 'name' | 'sourceType'> = { id: sourceId, caseId, knowledgeDocumentId: 'doc-1', knowledgebaseId: 'kb-1', status: 'recognized', contentHash: 'hash-1', snapshotRevision: 'rev-1', name: '汽车驱动电机合同.pdf', sourceType: 'contract' }
  const readText = jest.fn(async () => ({ documentId: 'doc-1', knowledgebaseId: 'kb-1', version: 2, sourceHash: contentHash, total: 1, chunks: [{ id: 'chunk-1', text: '产品型号：AUTO-MOTOR-001', version: 2 }] }))
  const readSource = jest.fn(async () => ({ documentId: 'doc-1', knowledgebaseId: 'kb-1', revision: 'parsed-r1', sourceHash: 'file-hash', total: 1, chunks: [{ id: 'source-0-0', text: '产品型号：AUTO-MOTOR-001' }] }))
  const update = jest.fn(async () => ({ affected: 1 }))
  const findOne = jest.fn(async () => ({ sourceRevision: 'rev-1', snapshot: { chunks: [] } }))
  const insert = jest.fn().mockReturnValue({ orIgnore: () => ({ execute: async () => undefined }) })
  const running = jest.fn(async () => false)
  const repos = new Map<unknown, unknown>([
    [LifecycleAgentExecutionEntity, { existsBy: running }],
    [LifecycleSourceDocumentEntity, { find: jest.fn(async () => [source]), update }],
    [DocumentBomSourceSnapshotEntity, { findOne, createQueryBuilder: () => ({ insert: () => ({ values: insert }) }) }]
  ])
  const documentCase = { productsConfirmed: false }
  const manager = { getRepository: (entity: unknown) => repos.get(entity) }
  const store = { requireCase: jest.fn(async () => ({ documentCase })), dataSource: { ...manager, manager, transaction: async (work: (value: typeof manager) => Promise<void>) => work(manager) } } as unknown as DocumentBomStore
  const reference = jest.fn<ReturnType<CaseKnowledgeScopeService['requireSourceDocumentReference']>, Parameters<CaseKnowledgeScopeService['requireSourceDocumentReference']>>().mockResolvedValue({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-1', name: source.name, status: 'recognized', contentHash })
  const knowledge = { requireSourceDocumentReference: reference } as unknown as CaseKnowledgeScopeService
  const service = new DocumentSourceService(store, knowledge, { require: () => ({ readText, readSource }) } as never)
  return { service, source, readText, readSource, update, findOne, reference, store, documentCase, insert, running }
}

it.each(['recognized', 'failed'] as const)('adopts a parser transition to %s when the lightweight Studio reloads after polling', async status => {
  const f = fixture('hash-2')
  f.source.status = 'processing'; f.source.snapshotRevision = null
  const text = '| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车驱动电机 | AUTO-MOTOR-001 | 2 |'
  f.readSource.mockResolvedValue({ documentId: 'doc-1', knowledgebaseId: 'kb-1', revision: 'parsed-r1', sourceHash: 'file-hash', total: 1, chunks: [{ id: 'source-0-0', text }] })
  f.reference.mockResolvedValue({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-1', name: f.source.name, status, contentHash: 'hash-2', ...(status === 'failed' ? { processMessage: 'Parser unavailable' } : {}) })
  const query = { assertRead: jest.fn(), assertStudioCase: jest.fn(), get: jest.fn(), studioStatus: jest.fn(async () => ({})),
    studioStep: jest.fn(async () => ({ runtime: { sources: [{ id: sourceId, status: f.source.status, revision: f.source.snapshotRevision }] } })) }
  const provider = new BomDocumentStudioViewProvider({ refresh: jest.fn(async () => []) } as never, undefined, query as never, f.service)
  const context: XpertResolvedViewHostContext = { tenantId: 'tenant', organizationId: 'organization', userId: 'user', hostType: 'agent', hostId: 'assistant', slots: [],
    capabilities: { features: [DOCUMENT_BOM_STUDIO_FEATURE] }, hostState: { agent: { key: 'Agent_InquiryEngineer' } } }
  const viewKey = DOCUMENT_BOM_BLUEPRINTS[0].viewKey
  const poll = await provider.getViewData(context, viewKey, { selectionId: caseId, parameters: { table: 'studio_status' } })
  expect(poll).toMatchObject({ sources: [{ id: sourceId, status }] })
  expect(f.readSource).not.toHaveBeenCalled()
  expect(f.source.status).toBe('processing')
  const response = await provider.getViewData(context, viewKey, { selectionId: caseId, parameters: { tab: 'sources' } })
  expect(response).toMatchObject({ runtime: { sources: [{ id: sourceId, status }] } })
  expect(f.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status }))
  expect(sourceUploadReadiness([{ status: f.source.status }]).canContinue).toBe(status === 'recognized')
  if (status === 'recognized') {
    const snapshot = f.insert.mock.calls[0][0].snapshot
    expect(projectSourceRows({ id: sourceId, revision: snapshot.revision, chunks: snapshot.chunks }).rows).toHaveLength(1)
    expect(f.source.snapshotRevision).toBe(snapshot.revision)
    await provider.getViewData(context, viewKey, { selectionId: caseId, parameters: { tab: 'products' } })
    expect(f.readSource).toHaveBeenCalledTimes(1)
  } else {
    expect(f.readSource).not.toHaveBeenCalled()
    expect(f.insert).not.toHaveBeenCalled()
  }
  expect(query.get).not.toHaveBeenCalled()
})

it.each([7, 75])('extracts the same four source rows regardless of %s indexed chunks', async count => {
  const f = fixture('hash-2')
  const text = ['| 序号 | 产品名称 | 型号 | 数量(台) |', ...[1, 2, 3, 4].map(n => `| ${n} | 汽车驱动电机 | AUTO-MOTOR-${n} | 2 |`)].join('\n')
  f.readSource.mockResolvedValue({ documentId: 'doc-1', knowledgebaseId: 'kb-1', revision: 'parsed-r1', sourceHash: 'file-hash', total: 1, chunks: [{ id: 'source-0-0', text }] })
  f.readText.mockResolvedValue({ documentId: 'doc-1', knowledgebaseId: 'kb-1', version: count, sourceHash: 'file-hash', total: count, chunks: Array.from({ length: count }, (_, i) => ({ id: `index-${i}`, text: text.slice(i * Math.ceil(text.length / count), (i + 1) * Math.ceil(text.length / count)), version: count })) })
  await f.service.refresh(actor, caseId, { rereadText: true })
  expect(f.readText).not.toHaveBeenCalled()
  expect(f.readSource).toHaveBeenCalled()
  const snapshot = f.insert.mock.calls[0][0].snapshot
  expect(projectSourceRows({ id: sourceId, revision: snapshot.revision, chunks: snapshot.chunks }).rows.map(r => r.lineNo)).toEqual(['1', '2', '3', '4'])
})

it('keeps the frozen source snapshot when the knowledge hash is unchanged', async () => {
  const { service, source, readText, update, findOne } = fixture('hash-1')
  await service.refresh(actor, caseId)
  expect(readText).not.toHaveBeenCalled()
  expect(source.snapshotRevision).toBe('rev-1')
  expect(update).toHaveBeenCalled()
  expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ select: { id: true } }))
})

it('rereads source text after the knowledge hash changes', async () => {
  const { service, readSource } = fixture('hash-2')
  await service.refresh(actor, caseId)
  expect(readSource).toHaveBeenCalled()
})

it('rereads unchanged governed text when resuming intake and keeps the rebuilt revision stable', async () => {
  const { service, source, readSource, insert } = fixture('hash-1')
  await service.refresh(actor, caseId, { rereadText: true })
  expect(readSource).toHaveBeenCalledTimes(1)
  expect(source.snapshotRevision).not.toBe('rev-1')
  expect(source.contentHash).toBe('hash-1')
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ sourceRevision: source.snapshotRevision }))
  const rebuilt = source.snapshotRevision
  await service.refresh(actor, caseId, { rereadText: true })
  expect(source.snapshotRevision).toBe(rebuilt)
})

it('keeps row identities stable when only the vector index hash changes', async () => {
  const f = fixture('index-hash-2')
  await f.service.refresh(actor, caseId, { rereadText: true })
  const revision = f.source.snapshotRevision
  f.reference.mockResolvedValue({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-1', name: f.source.name, status: 'recognized', contentHash: 'index-hash-3' })
  await f.service.refresh(actor, caseId, { rereadText: true })
  expect(f.source.snapshotRevision).toBe(revision)
  expect(f.readText).not.toHaveBeenCalled()
})

it.each(['revision', 'duplicate', 'scope', 'missing'] as const)('rejects inconsistent parsed source pages: %s', async problem => {
  const f = fixture('hash-2')
  const first = await f.readSource()
  f.readSource.mockResolvedValueOnce({ ...first, total: 2 })
  f.readSource.mockResolvedValueOnce({ ...first, total: 2,
    revision: problem === 'revision' ? 'parsed-r2' : first.revision,
    documentId: problem === 'scope' ? 'foreign' : first.documentId,
    chunks: problem === 'missing' ? [] : first.chunks.map(chunk => ({ ...chunk, id: problem === 'duplicate' ? chunk.id : 'source-0-1' })) })
  await expect(f.service.refresh(actor, caseId, { rereadText: true })).rejects.toThrow()
  expect(f.insert).not.toHaveBeenCalled()
  expect(f.update).not.toHaveBeenCalled()
  expect(f.source.snapshotRevision).toBe('rev-1')
  expect(f.readText).not.toHaveBeenCalled()
})

it('pins every later page to the first parsed revision', async () => {
  const f = fixture('hash-2'), first = await f.readSource()
  f.readSource.mockClear()
  f.readSource.mockResolvedValueOnce({ ...first, total: 2 })
  f.readSource.mockResolvedValueOnce({ ...first, total: 2, chunks: [{ id: 'source-0-1', text: 'Automotive contract terms' }] })
  await f.service.refresh(actor, caseId, { rereadText: true })
  expect(f.readSource).toHaveBeenNthCalledWith(2, { knowledgebaseId: 'kb-1', documentId: 'doc-1', offset: 1, limit: 100, revision: 'parsed-r1' })
})

it.each(['confirmed', 'running'] as const)('does not adopt a read that finishes after the Case becomes %s', async state => {
  const f = fixture('hash-2'), first = await f.readSource()
  f.readSource.mockImplementationOnce(async () => {
    if (state === 'confirmed') f.documentCase.productsConfirmed = true
    else f.running.mockResolvedValue(true)
    return first
  })
  await f.service.refresh(actor, caseId, { rereadText: true })
  expect(f.source.snapshotRevision).toBe('rev-1')
  expect(f.insert).not.toHaveBeenCalled()
  expect(f.update).not.toHaveBeenCalled()
  expect(f.store.requireCase).toHaveBeenLastCalledWith(expect.anything(), caseId, actor.scope, true)
})

it('does not silently fall back to indexed fragments when original evidence is unavailable', async () => {
  const f = fixture('hash-2')
  f.readSource.mockRejectedValue(new Error('Transform snapshot missing'))
  await expect(f.service.refresh(actor, caseId, { rereadText: true })).rejects.toThrow('Transform snapshot missing')
  expect(f.readText).not.toHaveBeenCalled()
  expect(f.insert).not.toHaveBeenCalled()
})

it('does not rebuild an unchanged snapshot after the product manifest is confirmed', async () => {
  const { service, source, readText, documentCase } = fixture('hash-1')
  documentCase.productsConfirmed = true
  await service.refresh(actor, caseId, { rereadText: true })
  expect(readText).not.toHaveBeenCalled()
  expect(source.snapshotRevision).toBe('rev-1')
})

it('does not rebuild an unchanged snapshot while another execution uses it', async () => {
  const { service, source, readText, running } = fixture('hash-1')
  running.mockResolvedValue(true)
  await service.refresh(actor, caseId, { rereadText: true })
  expect(readText).not.toHaveBeenCalled()
  expect(source.snapshotRevision).toBe('rev-1')
})

it.each(['processing', 'recognized', 'failed'] as const)('polls current %s metadata without adopting a snapshot or saving the source', async (status) => {
  const { service, source, reference, readText, update, findOne } = fixture('hash-1')
  source.status = 'processing'
  const processMessage = '404 Unsupported embedding model'
  reference.mockResolvedValue({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-1', name: source.name, status, processMessage })
  expect(await service.processingStatus(actor, caseId)).toEqual([{ id: sourceId, status, processMessage: status === 'failed' ? processMessage : undefined }])
  expect(reference).toHaveBeenCalledWith({ caseId, knowledgeDocumentId: 'doc-1', knowledgebaseId: 'kb-1', scope: actor.scope })
  expect(source.status).toBe('processing')
  expect(readText).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
  expect(findOne).not.toHaveBeenCalled()
})

it('keeps an unlinked source visible with its local failure reason', async () => {
  const { service, source, reference } = fixture('hash-1')
  source.knowledgeDocumentId = null
  source.status = 'failed'
  source.processMessage = 'Automotive source processing failed'
  expect(await service.processingStatus(actor, caseId)).toEqual([{ id: sourceId, status: 'failed', processMessage: source.processMessage }])
  expect(reference).not.toHaveBeenCalled()
})

it('propagates knowledge status errors rather than reporting a stale processing state', async () => {
  const { service, reference, update } = fixture('hash-1')
  reference.mockRejectedValue(new Error('Source scope unavailable'))
  await expect(service.processingStatus(actor, caseId)).rejects.toThrow('Source scope unavailable')
  expect(update).not.toHaveBeenCalled()
})

it('checks Case access before requesting knowledge metadata', async () => {
  const { service, store, reference } = fixture('hash-1')
  jest.spyOn(store, 'requireCase').mockRejectedValue(new Error('Case not found'))
  await expect(service.processingStatus(actor, caseId)).rejects.toThrow('Case not found')
  expect(reference).not.toHaveBeenCalled()
})

it('adopts the concrete failure reason on the full refresh triggered by polling', async () => {
  const { service, source, reference, readText, update } = fixture('hash-1')
  source.status = 'processing'
  const processMessage = '404 Unsupported embedding model'
  reference.mockResolvedValue({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-1', name: source.name, status: 'failed', processMessage })
  expect(await service.refresh(actor, caseId)).toEqual([expect.objectContaining({ id: sourceId, status: 'failed', processMessage })])
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ id: sourceId, caseId, status: 'processing' }), expect.objectContaining({ status: 'failed', processMessage }))
  expect(readText).not.toHaveBeenCalled()
})
