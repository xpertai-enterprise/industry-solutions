jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  KnowledgebaseRuntimeCapability: { id: 'platform.knowledgebase' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'XPERT_RUNTIME_CAPABILITIES'
}))

import {
  applyDrawingCandidateRiskScore,
  DrawingLibraryService,
  drawingNormalizedValueSimilarity
} from './drawing-library.service'

describe('Drawing library similarity scoring', () => {
  it('normalizes compatible dimensions before scoring', () => {
    expect(
      drawingNormalizedValueSimilarity(
        { kind: 'dimension', value: 25.4, unit: 'mm' },
        { kind: 'dimension', value: 1, unit: 'in' }
      )
    ).toBe(1)
  })

  it('scores nearby numbers by relative error', () => {
    expect(
      drawingNormalizedValueSimilarity(
        { kind: 'number', value: 100 },
        { kind: 'number', value: 95 }
      )
    ).toBeCloseTo(0.95)
  })

  it('scores tolerance ranges by overlap', () => {
    expect(
      drawingNormalizedValueSimilarity(
        { kind: 'tolerance', nominal: 10, lower: -1, upper: 1, unit: 'mm' },
        { kind: 'tolerance', nominal: 10.5, lower: -1, upper: 1, unit: 'mm' }
      )
    ).toBeCloseTo(0.6)
  })

  it('recursively compares object and list values', () => {
    expect(
      drawingNormalizedValueSimilarity(
        {
          kind: 'object',
          value: {
            grade: { kind: 'string', value: 'RoHS compliant' },
            values: { kind: 'list', items: [{ kind: 'number', value: 12 }] }
          }
        },
        {
          kind: 'object',
          value: {
            grade: { kind: 'string', value: 'rohs compliant' },
            values: { kind: 'list', items: [{ kind: 'number', value: 12 }] }
          }
        }
      )
    ).toBe(1)
  })

  it('keeps an exact SHA duplicate at a fixed score of 1 even when it needs review', () => {
    expect(applyDrawingCandidateRiskScore(0.42, 'needs_review', true, 0.85)).toBe(1)
  })

  it('applies the review penalty to non-duplicate candidates', () => {
    expect(applyDrawingCandidateRiskScore(0.8, 'needs_review', false, 0.85)).toBeCloseTo(0.68)
  })

  it('settles an index request as not configured before loading extraction data', async () => {
    const document = { id: 'document-1', latestRunId: 'run-1', similarityIndexStatus: 'queued' }
    const documentRepository = {
      findOne: jest.fn(async () => document),
      save: jest.fn(async (value) => value)
    }
    const runRepository = { findOne: jest.fn() }
    const unusedRepository = {}
    const registryService = {
      getConfig: jest.fn(() => ({ similarity: { enabled: true, knowledgebaseId: undefined } }))
    }
    const service = new DrawingLibraryService(
      documentRepository as never,
      runRepository as never,
      unusedRepository as never,
      unusedRepository as never,
      unusedRepository as never,
      unusedRepository as never,
      unusedRepository as never,
      unusedRepository as never,
      unusedRepository as never,
      registryService as never
    )

    await service.indexDocument(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'xpert-1' },
      'document-1',
      'run-1',
      'xpert-1'
    )

    expect(runRepository.findOne).not.toHaveBeenCalled()
    expect(documentRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      similarityIndexStatus: 'not_configured'
    }))
  })
})
