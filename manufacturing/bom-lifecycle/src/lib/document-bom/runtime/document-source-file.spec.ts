jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, KnowledgebaseDocumentsRuntimeCapability: { id: 'documents' }, WorkspaceFilesRuntimeCapability: { id: 'files' } }))
import { DocumentBomSourceSnapshotEntity } from './document-bom.entities'
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DocumentSourceService } from './document-source.service'
import type { DocumentBomStore } from './document-bom.store'
import type { CaseKnowledgeScopeService } from '../../application/nodes/source-package/case-knowledge-scope.service'
import type { DocumentActor } from './contracts'

const sourceId = '10000000-0000-4000-8000-000000000001'
const caseId = '10000000-0000-4000-8000-000000000002'
const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }, agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.workbench'], surface: 'view' }
function fixture() {
  const source = { id: sourceId, caseId, knowledgebaseId: 'kb', knowledgeDocumentId: 'doc', snapshotRevision: 'revision-1', contentHash: 'hash-1', name: 'AUTO-MOTOR.pdf' }
  const findOne = jest.fn().mockResolvedValue(source)
  const findSnapshot = jest.fn().mockResolvedValue(null)
  const requireCase = jest.fn().mockResolvedValue({})
  const requireSourceDocumentReference = jest.fn().mockResolvedValue(source)
  const getDocumentStatus = jest.fn().mockResolvedValue({ documents: [{ id: 'doc', filePath: 'uploads/auto-motor.pdf', name: source.name, mimeType: 'application/pdf', size: 1200 }] })
  const resolveFile = jest.fn().mockRejectedValue(new Error('Workspace 文件 catalog 不属于当前执行范围。'))
  const store = { requireCase, dataSource: { manager: {}, getRepository: (entity: unknown) => ({ findOne: entity === DocumentBomSourceSnapshotEntity ? findSnapshot : findOne }) } } as unknown as DocumentBomStore
  const knowledge = { requireSourceDocumentReference } as unknown as CaseKnowledgeScopeService
  const capabilities = { require: (token: { id: string }) => token.id === 'documents' ? { getDocumentStatus } : { resolveFile } } as unknown as RuntimeCapabilityRegistry
  return { service: new DocumentSourceService(store, knowledge, capabilities), source, findOne, findSnapshot, requireCase, requireSourceDocumentReference, getDocumentStatus, resolveFile, key: JSON.stringify({ sourceId, revision: 'revision-1' }) }
}
describe('governed source file preview', () => {
  it('resolves original bytes from the authorized knowledge volume without trusting an iframe path', async () => {
    const f = fixture(); const result = await f.service.originalFile(actor, caseId, f.key)
    expect(f.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ caseId, id: sourceId, tenantId: 'tenant', organizationId: 'organization' }) }))
    expect(f.requireSourceDocumentReference).toHaveBeenCalled()
    expect(result.reference).toMatchObject({ catalog: 'knowledges', knowledgeId: 'kb', scopeId: 'kb', filePath: 'uploads/auto-motor.pdf' })
    expect(result).toMatchObject({ fileName: 'AUTO-MOTOR.pdf', mimeType: 'application/pdf', size: 1200 })
    expect(f.resolveFile).not.toHaveBeenCalled()
  })
  it('rejects a source from another Case before granting file access', async () => {
    const f = fixture(); f.findOne.mockResolvedValue(null)
    await expect(f.service.originalFile(actor, caseId, f.key)).rejects.toThrow('不属于当前 Case')
    expect(f.resolveFile).not.toHaveBeenCalled()
  })
  it('does not confuse the Knowledge revision with the Studio chunk snapshot hash', async () => {
    const f = fixture(); f.requireSourceDocumentReference.mockResolvedValue({ ...f.source, snapshotRevision: 'knowledge-version-9' })
    await expect(f.service.originalFile(actor, caseId, f.key)).resolves.toMatchObject({ mimeType: 'application/pdf' })
  })
  it('rejects an obsolete iframe revision', async () => {
    const f = fixture(); f.source.snapshotRevision = 'revision-2'
    await expect(f.service.originalFile(actor, caseId, f.key)).rejects.toThrow('来源版本已变化')
    expect(f.getDocumentStatus).not.toHaveBeenCalled()
  })
  it('rejects a reprocessed document even when the stored Case reference has not refreshed', async () => {
    const f = fixture(); f.requireSourceDocumentReference.mockResolvedValue({ ...f.source, contentHash: 'hash-2' })
    await expect(f.service.originalFile(actor, caseId, f.key)).rejects.toThrow('来源已重新处理')
    expect(f.resolveFile).not.toHaveBeenCalled()
  })
  it('serves the original bytes while the first parse has not produced a snapshot yet', async () => {
    const f = fixture(); f.source.snapshotRevision = null
    f.requireSourceDocumentReference.mockResolvedValue({ ...f.source, contentHash: 'hash-2' })
    await expect(f.service.originalFile(actor, caseId, JSON.stringify({ sourceId, revision: 'unprocessed' }))).resolves.toMatchObject({ fileName: 'AUTO-MOTOR.pdf' })
  })
  it.each([false, true])('uses original byte identity for parsed evidence after reindexing (file changed: %s)', async changed => {
    const f = fixture()
    f.requireSourceDocumentReference.mockResolvedValue({ ...f.source, contentHash: 'new-index' })
    f.findSnapshot.mockResolvedValue({ snapshot: { evidence: { kind: 'parsed_document', sourceHash: 'file-1' } } })
    f.getDocumentStatus.mockResolvedValue({ documents: [{ id: 'doc', filePath: 'uploads/auto-motor.pdf', sourceHash: changed ? 'file-2' : 'file-1', mimeType: 'application/pdf' }] })
    if (changed) {
      await expect(f.service.originalFile(actor, caseId, f.key)).rejects.toThrow('来源已重新处理')
      expect(f.resolveFile).not.toHaveBeenCalled()
    } else await expect(f.service.originalFile(actor, caseId, f.key)).resolves.toMatchObject({ mimeType: 'application/pdf' })
  })
  it('rejects raw paths and missing originals', async () => {
    const f = fixture()
    await expect(f.service.originalFile(actor, caseId, '/private/source.pdf')).rejects.toThrow()
    f.getDocumentStatus.mockResolvedValue({ documents: [{ id: 'doc' }] })
    await expect(f.service.originalFile(actor, caseId, f.key)).rejects.toThrow('未保留')
    expect(f.resolveFile).not.toHaveBeenCalled()
  })
})
