jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { RequirementEvidenceRetrievalService } from './requirement-evidence-retrieval.service'

describe('RequirementEvidenceRetrievalService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
  const caseId = '11111111-1111-4111-8111-111111111111'
  const baselineId = '22222222-2222-4222-8222-222222222222'
  const runId = '33333333-3333-4333-8333-333333333333'
  const sourceDocumentId = '44444444-4444-4444-8444-444444444444'

  it('uses Case and customer-shared folders for coverage routing and excludes out-of-scope hits', async () => {
    const caseKnowledgeScope = {
      getEffectiveSourceManifest: jest.fn(async () => ({
        knowledgebaseIds: ['kb-source'],
        folders: {
          caseSpecific: { folderPath: 'customers/AUTO-001/cases/CASE-001' },
          customerShared: { folderPath: 'customers/AUTO-001/shared' }
        },
        documents: [
          manifestDocument('doc-case', 'case_specific'),
          manifestDocument('doc-shared', 'customer_shared'),
          manifestDocument('doc-unregistered', 'customer_shared')
        ],
        totalDocuments: 3,
        enabledDocumentCount: 3,
        excludedDisabledCount: 0,
        complete: true,
        limit: 500
      }))
    }
    const extraction = {
      getRetrievalScopeBoundary: jest.fn(async () => ({
        sources: [
          lifecycleSource(sourceDocumentId, 'doc-case'),
          lifecycleSource('55555555-5555-4555-8555-555555555555', 'doc-shared')
        ]
      }))
    }
    const runtime = {
      search: jest.fn(async () => ({
        documents: [
          knowledgeDocument('doc-shared', 'shared evidence', 2),
          knowledgeDocument('doc-outside', 'unrelated evidence', 7)
        ],
        diagnostics: []
      }))
    }
    const service = new RequirementEvidenceRetrievalService(caseKnowledgeScope as never, extraction as never)

    const result = await service.searchScope({
      caseId, baselineId, runId, scope,
      changeSummary: '检查汽车驱动电机案例目录的需求证据覆盖',
      idempotencyKey: 'scope-search-auto-motor-1',
      query: 'rated power and protection grade',
      requirementKeys: ['rated_power', 'protection_grade'],
      k: 20
    }, runtime as never)

    expect(runtime.search).toHaveBeenCalledWith(expect.objectContaining({
      knowledgebaseIds: ['kb-source'],
      filter: {
        kind: 'group',
        operator: 'or',
        children: [
          expect.objectContaining({ field: 'document.folderPath', operator: 'under', value: { kind: 'literal', value: 'customers/AUTO-001/cases/CASE-001' } }),
          expect.objectContaining({ field: 'document.folderPath', operator: 'under', value: { kind: 'literal', value: 'customers/AUTO-001/shared' } })
        ]
      }
    }))
    expect(result.routes).toHaveLength(1)
    expect(result.routes[0]).toMatchObject({ knowledgeDocumentId: 'doc-shared', routeOnly: true, page: 2 })
    expect(result.coverage).toMatchObject({ status: 'registration_required', complete: false })
    expect(result.coverage.unregisteredDocuments).toEqual([
      expect.objectContaining({ knowledgeDocumentId: 'doc-unregistered' })
    ])
  })

  it('returns opaque exact-document visual candidates without exposing asset locations', async () => {
    const extraction = {
      getSourceRetrievalBoundary: jest.fn(async () => ({
        sourceDocumentId,
        knowledgebaseId: 'kb-source',
        knowledgeDocumentId: 'doc-drawing',
        sourceType: 'drawing',
        snapshotRevision: 'rev-1',
        recognitionConfidence: 0.91,
        sourceStatus: 'collecting',
        visualExtractionRules: [{
          id: `visual_rule_${'a'.repeat(64)}`,
          featureKey: 'frame_radius',
          sourceKind: 'drawing_characteristic' as const,
          sourceAttributeCode: '壳体基准圆',
          sourceCategoryCode: '外形图',
          priority: 5,
          locator: {
            scope: '汽车驱动电机外形图',
            reference: '输出轴中心',
            target: '从中心向外第二个完整同心圆',
            measurement: 'radius' as const,
            unit: 'mm'
          }
        }]
      })),
      recordSourceRetrieval: jest.fn(async () => ({ status: 'collecting' }))
    }
    const knowledgebase = {
      search: jest.fn(async () => ({
        documents: [
          {
            pageContent: 'Drawing note: ingress protection IP67.',
            metadata: {
              documentId: 'doc-drawing', chunkId: 'chunk-2', page: 2, sourceBlockIds: ['block-2'],
              assets: [
                { type: 'image', filePath: '/knowledge-assets/drawing-page-2.png', page: 2, order: 1 },
                { type: 'file', filePath: '/knowledge-assets/source.pdf' }
              ]
            }
          },
          {
            pageContent: 'A different customer drawing.',
            metadata: { documentId: 'doc-outside', chunkId: 'chunk-x', page: 2, assets: [{ type: 'image', filePath: '/outside.png' }] }
          }
        ],
        diagnostics: []
      }))
    }
    const visualAssets = {
      issueCandidates: jest.fn(async () => ({
        candidates: [{
          filePath: 'knowledge-documents/doc-drawing/sources/source-1/visual-assets/visual-page-2-1',
          knowledgeDocumentId: 'doc-drawing',
          sourceDocumentId,
          page: 2,
          chunkId: 'chunk-2',
          sourceBlockIds: ['block-2'],
          visualAssetId: 'visual-page-2-1',
          candidateReason: 'same_block' as const,
          summary: 'Ingress protection detail'
        }],
        warnings: []
      }))
    }
    const service = new RequirementEvidenceRetrievalService({} as never, extraction as never)

    const result = await service.searchSource({
      caseId, baselineId, runId, sourceDocumentId, scope,
      changeSummary: '检索汽车驱动电机图纸中的防护等级证据与视觉候选',
      idempotencyKey: 'source-search-auto-motor-visual-1',
      query: '汽车驱动电机壳体半径',
      requirementKeys: ['frame_radius'],
      k: 12,
      includeVisualAssets: 'auto',
      maxVisualAssets: 3
    }, { knowledgebase, visualAssets } as never)

    expect(knowledgebase.search).toHaveBeenCalledWith(expect.objectContaining({
      knowledgebaseIds: ['kb-source'],
      query: expect.stringContaining('从中心向外第二个完整同心圆'),
      filter: { kind: 'condition', field: 'document.id', operator: 'eq', value: { kind: 'literal', value: 'doc-drawing' } }
    }))
    expect(visualAssets.issueCandidates).toHaveBeenCalledWith(expect.objectContaining({
      knowledgebaseId: 'kb-source',
      knowledgeDocumentId: 'doc-drawing',
      maxAssets: 3,
      textAnchors: [expect.objectContaining({
        page: 2,
        chunkId: 'chunk-2',
        sourceBlockIds: ['block-2']
      })],
      businessScope: expect.objectContaining({ attributes: { caseId, baselineId, runId }, sourceDocumentId })
    }))
    expect(result.visualCandidates).toEqual([expect.objectContaining({
      filePath: 'knowledge-documents/doc-drawing/sources/source-1/visual-assets/visual-page-2-1',
      page: 2,
      chunkId: 'chunk-2',
      sourceBlockIds: ['block-2'],
      visualAssetId: 'visual-page-2-1'
    })])
    expect(result.visualCandidateCount).toBe(1)
    expect(result.visualExtractionRules).toEqual([expect.objectContaining({
      id: `visual_rule_${'a'.repeat(64)}`,
      featureKey: 'frame_radius'
    })])
    expect(result.visualExtractionRuleCount).toBe(1)
    expect(result.visualConfirmationRequired).toBe(true)
    expect(result.hits[0]?.locator).toMatchObject({
      visualExtractionRuleIds: [`visual_rule_${'a'.repeat(64)}`]
    })
    expect(result.nextAction).toContain('knowledge_document_view_images')
    expect(result.nextAction).toContain('mandatory')
    expect(result.nextAction).toContain('scope -> reference -> target -> measurement')
    expect(result.nextAction).toContain('visualExtractionRuleId')
    expect(result.nextAction).toContain('filePaths')
    expect(JSON.stringify(result)).toContain('knowledge-documents/doc-drawing/')
    expect(JSON.stringify(result)).not.toContain('/knowledge-assets/')
    expect(extraction.recordSourceRetrieval).toHaveBeenCalledWith(expect.objectContaining({
      sourceDocumentId,
      successful: true
    }))
  })

  it('records a failed exact-source retrieval without completing the source', async () => {
    const extraction = {
      getSourceRetrievalBoundary: jest.fn(async () => ({
        sourceDocumentId,
        knowledgebaseId: 'kb-source',
        knowledgeDocumentId: 'doc-technical-agreement',
        sourceType: 'technical_agreement',
        snapshotRevision: 'rev-1',
        recognitionConfidence: 0.95,
        sourceStatus: 'collecting'
      })),
      recordSourceRetrieval: jest.fn(async () => ({ status: 'collecting' }))
    }
    const runtime = { search: jest.fn(async () => { throw new Error('knowledge retrieval unavailable') }) }
    const service = new RequirementEvidenceRetrievalService({} as never, extraction as never)

    await expect(service.searchSource({
      caseId, baselineId, runId, sourceDocumentId, scope,
      changeSummary: '检索技术协议中的额定功率证据',
      idempotencyKey: 'search-source-failure-1',
      query: '额定功率 rated power',
      requirementKeys: ['rated_power'],
      k: 8
    }, { knowledgebase: runtime } as never)).rejects.toThrow('knowledge retrieval unavailable')

    expect(extraction.getSourceRetrievalBoundary).toHaveBeenCalledTimes(1)
    expect(extraction.recordSourceRetrieval).toHaveBeenCalledWith(expect.objectContaining({
      sourceDocumentId,
      requirementKeys: ['rated_power'],
      successful: false
    }))
  })

  it('skips visual asset processing completely when includeVisualAssets is never', async () => {
    const extraction = {
      getSourceRetrievalBoundary: jest.fn(async () => ({
        sourceDocumentId,
        knowledgebaseId: 'kb-source',
        knowledgeDocumentId: 'doc-text-only',
        sourceType: 'technical_agreement',
        snapshotRevision: 'rev-1',
        recognitionConfidence: 0.98,
        sourceStatus: 'collecting'
      })),
      recordSourceRetrieval: jest.fn(async () => ({ status: 'collecting' }))
    }
    const knowledgebase = {
      search: jest.fn(async () => ({ documents: [], diagnostics: [] }))
    }
    const visualAssets = {
      issueCandidates: jest.fn(async () => ({ candidates: [], warnings: [] }))
    }
    const service = new RequirementEvidenceRetrievalService({} as never, extraction as never)

    const result = await service.searchSource({
      caseId, baselineId, runId, sourceDocumentId, scope,
      changeSummary: '仅执行文本补检，不准备视觉候选',
      idempotencyKey: 'source-search-text-only-1',
      query: 'rated power',
      requirementKeys: ['rated_power'],
      k: 8,
      includeVisualAssets: 'never'
    }, { knowledgebase, visualAssets } as never)

    expect(visualAssets.issueCandidates).not.toHaveBeenCalled()
    expect(result.visualCandidates).toEqual([])
    expect(result.visualCandidateCount).toBe(0)
  })

  it('executes an oversized recommended key group with warnings and omits unavailable optional anchors', async () => {
    const extraction = {
      getSourceRetrievalBoundary: jest.fn(async () => ({
        sourceDocumentId,
        knowledgebaseId: 'kb-source',
        knowledgeDocumentId: 'doc-inquiry',
        sourceType: 'inquiry_form',
        snapshotRevision: null,
        recognitionConfidence: null,
        sourceStatus: 'collecting'
      })),
      recordSourceRetrieval: jest.fn(async () => ({ status: 'collecting' }))
    }
    const runtime = {
      search: jest.fn(async () => ({
        documents: [{
          pageContent: '汽车驱动电机额定功率 160 kW。',
          metadata: { documentId: 'doc-inquiry' }
        }],
        diagnostics: []
      }))
    }
    const service = new RequirementEvidenceRetrievalService({} as never, extraction as never)
    const requirementKeys = [
      ...Array.from({ length: 14 }, (_, index) => `feature_${index + 1}`),
      'feature_1'
    ]

    const result = await service.searchSource({
      caseId, baselineId, runId, sourceDocumentId, scope,
      changeSummary: '检索汽车驱动电机询价资料中的全部候选字段',
      idempotencyKey: 'search-source-large-key-set-1',
      query: '汽车驱动电机完整技术参数',
      requirementKeys,
      k: 8
    }, { knowledgebase: runtime } as never)

    expect(result.requirementKeys).toHaveLength(14)
    expect(result.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'recommended_requirement_key_count_exceeded', severity: 'warning', inputCount: 15, uniqueCount: 14 }),
      expect.objectContaining({ code: 'duplicate_requirement_keys_removed', severity: 'warning' })
    ]))
    expect(result.hits[0].snapshotRevision).toBeUndefined()
    expect(result.hits[0].page).toBeUndefined()
    expect(result.hits[0].chunkId).toBeUndefined()
    expect(result.hits[0].recognitionConfidence).toBeUndefined()
    expect(extraction.recordSourceRetrieval).toHaveBeenCalledWith(expect.objectContaining({
      requirementKeys: Array.from({ length: 14 }, (_, index) => `feature_${index + 1}`),
      successful: true
    }))
  })

  it('does not expose an automatic coordinator gap-search pass', () => {
    const service = new RequirementEvidenceRetrievalService({} as never, {} as never)
    expect((service as unknown as { searchRequiredGaps?: unknown }).searchRequiredGaps).toBeUndefined()
  })
})

function manifestDocument(knowledgeDocumentId: string, origin: 'case_specific' | 'customer_shared') {
  return {
    origin,
    knowledgebaseId: 'kb-source',
    knowledgeDocumentId,
    name: `${knowledgeDocumentId}.pdf`,
    folderPath: origin === 'case_specific' ? 'customers/AUTO-001/cases/CASE-001' : 'customers/AUTO-001/shared',
    status: 'recognized',
    platformStatus: 'finish',
    chunkCount: 1,
    snapshotRevision: 'rev-1',
    processorType: 'platform'
  }
}

function lifecycleSource(id: string, knowledgeDocumentId: string) {
  return {
    sourceDocumentId: id,
    sourceName: `${knowledgeDocumentId}.pdf`,
    sourceType: 'technical_agreement',
    knowledgebaseId: 'kb-source',
    knowledgeDocumentId,
    folderPath: 'customers/AUTO-001/shared',
    status: 'recognized',
    snapshotRevision: 'rev-1',
    chunkCount: 1,
    recognitionConfidence: 0.95
  }
}

function knowledgeDocument(documentId: string, pageContent: string, page: number) {
  return {
    pageContent,
    metadata: { documentId, chunkId: `${documentId}-chunk`, page, sourceBlockIds: [`${documentId}-block`], score: 0.92 }
  }
}
