jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { CaseKnowledgeRetrievalService } from './case-knowledge-retrieval.service'

describe('CaseKnowledgeRetrievalService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
  const caseId = '11111111-1111-4111-8111-111111111111'

  function createScope() {
    return {
      getEffectiveSourceManifest: jest.fn(async () => ({
        knowledgebaseIds: ['kb-source'],
        folders: {
          caseSpecific: { knowledgebaseId: 'kb-source', folderPath: 'customers/CLIENT/cases/CASE-001' },
          customerShared: { knowledgebaseId: 'kb-source', folderPath: 'customers/CLIENT/shared' }
        },
        documents: [
          { knowledgebaseId: 'kb-source', knowledgeDocumentId: 'doc-inquiry', name: 'Inquiry.pdf', status: 'recognized' },
          { knowledgebaseId: 'kb-source', knowledgeDocumentId: 'doc-agreement', name: 'Agreement.pdf', status: 'recognized' }
        ],
        totalDocuments: 2,
        enabledDocumentCount: 2,
        excludedDisabledCount: 0,
        complete: true,
        limit: 1000
      })),
      requireSourceDocumentReference: jest.fn(async (input: { knowledgeDocumentId: string }) => ({
        knowledgebaseId: 'kb-source',
        knowledgeDocumentId: input.knowledgeDocumentId,
        name: input.knowledgeDocumentId === 'doc-inquiry' ? 'Inquiry.pdf' : 'Agreement.pdf',
        status: 'recognized'
      })),
      requireLifecycleSourceDocumentReference: jest.fn(async () => ({
        knowledgebaseId: 'kb-source',
        knowledgeDocumentId: 'doc-agreement',
        name: 'Agreement.pdf',
        status: 'recognized'
      }))
    }
  }

  it('builds a standard folder plus selected-document filter inside the plugin', async () => {
    const caseScope = createScope()
    const runtime = {
      search: jest.fn(async () => ({
        documents: [
          { pageContent: 'Rated voltage is stated in the agreement.', metadata: { knowledgebaseId: 'kb-source', documentId: 'doc-agreement', chunkId: 'chunk-2', page: 2, sourceBlockIds: ['block-2'], score: 0.92 } },
          { pageContent: 'An unrelated document must be removed after retrieval.', metadata: { knowledgebaseId: 'kb-source', documentId: 'doc-outside', chunkId: 'chunk-x' } }
        ],
        diagnostics: [{ code: 'vector_search' }]
      }))
    }
    const service = new CaseKnowledgeRetrievalService(caseScope as never)

    const result = await service.search({
      caseId,
      query: 'Compare rated voltage and protection grade',
      k: 8,
      selectedKnowledgebaseId: 'kb-source',
      selectedDocumentIds: ['doc-inquiry', 'doc-agreement', 'doc-inquiry'],
      scope
    }, runtime as never)

    expect(caseScope.requireSourceDocumentReference).toHaveBeenCalledTimes(2)
    expect(runtime.search).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      knowledgebaseIds: ['kb-source'],
      query: 'Compare rated voltage and protection grade',
      k: 8,
      filter: {
        kind: 'group',
        operator: 'and',
        children: [
          {
            kind: 'group',
            operator: 'or',
            children: [
              { kind: 'condition', field: 'document.folderPath', operator: 'under', value: { kind: 'literal', value: 'customers/CLIENT/cases/CASE-001' } },
              { kind: 'condition', field: 'document.folderPath', operator: 'under', value: { kind: 'literal', value: 'customers/CLIENT/shared' } }
            ]
          },
          { kind: 'condition', field: 'document.id', operator: 'in', value: { kind: 'literal', value: ['doc-inquiry', 'doc-agreement'] } }
        ]
      },
      retrieval: { mode: 'vector' },
      source: 'bom_lifecycle_search_case_knowledge',
      requestId: expect.any(String)
    }))
    expect(result).toMatchObject({
      scope: 'selected_documents',
      selectedDocumentCount: 2,
      hitCount: 1,
      diagnosticCount: 1,
      scopeManifestComplete: true,
      chunks: [{
        documentName: 'Agreement.pdf',
        page: 2,
        sourceBlockIds: ['block-2'],
        citationMarkdown: expect.stringMatching(/^\[⟦1⟧\]\(xpert:\/\/knowledgebase\/chunk\?/)
      }]
    })
    expect(JSON.stringify(result)).not.toContain('doc-outside')
  })

  it('uses the current Case folder boundary and post-filters disabled or stale hits', async () => {
    const caseScope = createScope()
    const runtime = {
      search: jest.fn(async () => [
        { pageContent: 'Current Case evidence.', metadata: { documentId: 'doc-inquiry', chunkId: 'chunk-1' } },
        { pageContent: 'Stale disabled evidence.', metadata: { documentId: 'doc-disabled', chunkId: 'chunk-9' } }
      ])
    }
    const service = new CaseKnowledgeRetrievalService(caseScope as never)

    const result = await service.search({ caseId, query: 'Summarize current evidence', k: 6, scope }, runtime as never)

    expect(runtime.search).toHaveBeenCalledWith(expect.objectContaining({
      filter: expect.objectContaining({ kind: 'group', operator: 'or' })
    }))
    expect(result.scope).toBe('current_case')
    expect(result.hitCount).toBe(1)
    expect(result.chunks[0]).toMatchObject({ documentId: 'doc-inquiry', documentName: 'Inquiry.pdf' })
  })

  it('resolves a lifecycle Source UUID and restricts retrieval to exactly that governed document', async () => {
    const caseScope = createScope()
    const sourceDocumentId = '22222222-2222-4222-8222-222222222222'
    const runtime = {
      search: jest.fn(async () => [
        { pageContent: 'The governed technical notice clause.', metadata: { documentId: 'doc-agreement', chunkId: 'chunk-1' } },
        { pageContent: 'A different Case source must be excluded.', metadata: { documentId: 'doc-inquiry', chunkId: 'chunk-2' } }
      ])
    }
    const service = new CaseKnowledgeRetrievalService(caseScope as never)

    const result = await service.search({
      caseId,
      sourceDocumentId,
      query: 'Locate the component replacement clause',
      k: 4,
      scope
    }, runtime as never)

    expect(caseScope.requireLifecycleSourceDocumentReference).toHaveBeenCalledWith({ caseId, sourceDocumentId, scope })
    expect(runtime.search).toHaveBeenCalledWith(expect.objectContaining({
      knowledgebaseIds: ['kb-source'],
      filter: expect.objectContaining({
        kind: 'group',
        operator: 'and',
        children: expect.arrayContaining([
          { kind: 'condition', field: 'document.id', operator: 'in', value: { kind: 'literal', value: ['doc-agreement'] } }
        ])
      })
    }))
    expect(result).toMatchObject({ scope: 'selected_documents', selectedDocumentCount: 1, hitCount: 1 })
    expect(result.chunks[0]).toMatchObject({ documentId: 'doc-agreement' })
  })

  it('rejects a selected knowledgebase outside the current Case before generic retrieval', async () => {
    const caseScope = createScope()
    const runtime = { search: jest.fn() }
    const service = new CaseKnowledgeRetrievalService(caseScope as never)

    await expect(service.search({
      caseId,
      query: 'Search outside scope',
      k: 4,
      selectedKnowledgebaseId: 'kb-other',
      scope
    }, runtime as never)).rejects.toMatchObject({ code: 'case_knowledgebase_out_of_scope' })
    expect(runtime.search).not.toHaveBeenCalled()
  })

  it('rejects a selected document that is not ready for knowledge retrieval', async () => {
    const caseScope = createScope()
    caseScope.requireSourceDocumentReference.mockResolvedValueOnce({
      knowledgebaseId: 'kb-source', knowledgeDocumentId: 'doc-inquiry', name: 'Inquiry.pdf', status: 'processing'
    })
    const runtime = { search: jest.fn() }
    const service = new CaseKnowledgeRetrievalService(caseScope as never)

    await expect(service.search({
      caseId,
      query: 'Summarize inquiry',
      k: 4,
      selectedDocumentIds: ['doc-inquiry'],
      scope
    }, runtime as never)).rejects.toMatchObject({ code: 'case_document_not_searchable' })
    expect(runtime.search).not.toHaveBeenCalled()
  })
})
