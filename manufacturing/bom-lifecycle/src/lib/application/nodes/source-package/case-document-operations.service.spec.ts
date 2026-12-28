jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  KnowledgebaseDocumentsRuntimeCapability: { key: 'platform.knowledgebase.documents' },
  KnowledgebaseRuntimeCapability: { key: 'platform.knowledgebase' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('runtime-capabilities'),
  INTEGRATION_PERMISSION_SERVICE_TOKEN: Symbol('integration-permissions')
}))

import { CaseDocumentOperationsService } from './case-document-operations.service'

describe('CaseDocumentOperationsService', () => {
  it('authorizes the document against the current Case before restarting processing', async () => {
    const scope = { requireSourceDocumentReference: jest.fn(async () => ({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-1' })) }
    const api = { startProcessing: jest.fn(async () => ({ documents: [{ id: 'doc-1', status: 'running', progress: 0 }] })) }
    const capabilities = { get: jest.fn(() => api) }
    const service = new CaseDocumentOperationsService(scope as never, capabilities as never)
    const result = await service.retryProcessing({ caseId: 'case-1', knowledgebaseId: 'kb-1', documentId: 'doc-1', scope: { tenantId: 'tenant-1' } })
    expect(scope.requireSourceDocumentReference).toHaveBeenCalledWith(expect.objectContaining({ caseId: 'case-1', knowledgeDocumentId: 'doc-1' }))
    expect(api.startProcessing).toHaveBeenCalledWith({ knowledgebaseId: 'kb-1', documentIds: ['doc-1'] })
    expect(result).toEqual({ knowledgebaseId: 'kb-1', documentId: 'doc-1', status: 'running', progress: 0 })
  })

  it('authorizes Case or same-customer shared ownership before deleting one document', async () => {
    const scope = { requireSourceDocumentReference: jest.fn(async () => ({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-1' })) }
    const api = { deleteDocuments: jest.fn(async () => ({ knowledgebaseId: 'kb-1', documentIds: ['doc-1'], deletedDocumentCount: 1 })) }
    const capabilities = { get: jest.fn(() => api) }
    const service = new CaseDocumentOperationsService(scope as never, capabilities as never)
    const result = await service.deleteDocument({ caseId: 'case-1', knowledgebaseId: 'kb-1', documentId: 'doc-1', scope: { tenantId: 'tenant-1' } })
    expect(scope.requireSourceDocumentReference).toHaveBeenCalledWith(expect.objectContaining({ caseId: 'case-1', knowledgeDocumentId: 'doc-1', scope: { tenantId: 'tenant-1' } }))
    expect(api.deleteDocuments).toHaveBeenCalledWith({ knowledgebaseId: 'kb-1', documentIds: ['doc-1'] })
    expect(result).toEqual({ knowledgebaseId: 'kb-1', documentId: 'doc-1', deletedDocumentCount: 1 })
  })

  it('does not silently succeed when the runtime does not delete the document', async () => {
    const scope = { requireSourceDocumentReference: jest.fn(async () => ({ knowledgebaseId: 'kb-1', knowledgeDocumentId: 'doc-missing' })) }
    const api = { deleteDocuments: jest.fn(async () => ({ documentIds: ['doc-missing'], deletedDocumentCount: 0, missingDocumentIds: ['doc-missing'] })) }
    const service = new CaseDocumentOperationsService(scope as never, { get: jest.fn(() => api) } as never)
    await expect(service.deleteDocument({ caseId: 'case-1', knowledgebaseId: 'kb-1', documentId: 'doc-missing', scope: { tenantId: 'tenant-1' } })).rejects.toThrow('could not be deleted')
  })
})

describe('Document Center original file grants', () => {
  const knowledgebaseId = '22222222-2222-4222-8222-222222222222'
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
  const fileKey = JSON.stringify({ knowledgebaseId, documentId: 'doc-1', version: 4 })
  function fixture() {
    const authorize = jest.fn().mockResolvedValue({ knowledgebaseId, knowledgeDocumentId: 'doc-1' })
    const getDocumentStatus = jest.fn().mockResolvedValue({ documents: [{ id: 'doc-1', version: 4, name: 'AUTO-MOTOR-001.pdf', filePath: 'documents/motor.pdf', mimeType: 'application/pdf', size: 128 }] })
    const resolveFile = jest.fn().mockRejectedValue(new Error('Workspace 文件 catalog 不属于当前执行范围。'))
    const api = { getDocumentStatus, resolveFile }
    const service = new CaseDocumentOperationsService({ requireSourceDocumentReference: authorize } as never, { require: jest.fn(() => api) } as never)
    return { service, authorize, getDocumentStatus, resolveFile }
  }
  it('resolves the original only after Case/customer scope authorization, preserving platform ownership', async () => {
    const f = fixture()
    const result = await f.service.originalFile('case-1', fileKey, { ...scope, xpertId: 'agent-1', agentKey: 'Agent_BomEngineer', conversationId: 'conv-1' })
    expect(f.authorize).toHaveBeenCalledWith({ caseId: 'case-1', knowledgebaseId, knowledgeDocumentId: 'doc-1', scope: { ...scope, xpertId: 'agent-1', agentKey: 'Agent_BomEngineer', conversationId: 'conv-1' } })
    expect(f.authorize.mock.invocationCallOrder[0]).toBeLessThan(f.getDocumentStatus.mock.invocationCallOrder[0])
    expect(f.resolveFile).not.toHaveBeenCalled()
    expect(result).toMatchObject({ fileName: 'AUTO-MOTOR-001.pdf', mimeType: 'application/pdf', size: 128, reference: { source: 'platform.workspace.files', catalog: 'knowledges', knowledgeId: knowledgebaseId, scopeId: knowledgebaseId, ...scope } })
    expect(result.reference.xpertId).toBeUndefined()
  })
  it('refuses another customer or Case before reading any file', async () => {
    const f = fixture(); f.authorize.mockRejectedValue(new Error('case_document_out_of_scope'))
    await expect(f.service.originalFile('case-other', fileKey, scope)).rejects.toThrow('out_of_scope')
    expect(f.getDocumentStatus).not.toHaveBeenCalled(); expect(f.resolveFile).not.toHaveBeenCalled()
  })
  it('requires a fresh selection after a document version changes', async () => {
    const f = fixture(); f.getDocumentStatus.mockResolvedValue({ documents: [{ id: 'doc-1', version: 5, filePath: 'new.pdf' }] })
    await expect(f.service.originalFile('case-1', fileKey, scope)).rejects.toThrow('version changed')
    expect(f.resolveFile).not.toHaveBeenCalled()
  })
  it('does not pretend parsed text is the original when no binary is retained', async () => {
    const f = fixture(); f.getDocumentStatus.mockResolvedValue({ documents: [{ id: 'doc-1', version: 4 }] })
    await expect(f.service.originalFile('case-1', fileKey, scope)).rejects.toThrow('Original file is unavailable')
    expect(f.resolveFile).not.toHaveBeenCalled()
  })
  it('rejects a browser-supplied path instead of resolving it', async () => {
    const f = fixture()
    await expect(f.service.originalFile('case-1', JSON.stringify({ ...JSON.parse(fileKey), filePath: '/private/another-file.pdf' }), scope)).rejects.toThrow()
    expect(f.authorize).not.toHaveBeenCalled(); expect(f.resolveFile).not.toHaveBeenCalled()
  })
})
