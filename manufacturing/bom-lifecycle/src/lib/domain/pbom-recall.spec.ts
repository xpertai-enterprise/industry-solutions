import { buildPbomExactTerms, fusePbomRecall, scorePbomExactRecall } from './pbom-recall'

describe('PBOM multi-route recall', () => {
  const featureAssessment = {
    score: 0.9,
    confidence: 0.84,
    eligible: true,
    decision: 'recommended' as const,
    matchedCount: 9,
    mismatchCount: 1,
    missingCount: 0,
    differences: [],
    scoreBreakdown: { algorithmVersion: 'feature-contract-v1' }
  }

  it('keeps Feature blockers authoritative after semantic recall', () => {
    const fused = fusePbomRecall(
      { ...featureAssessment, eligible: false, decision: 'rejected' },
      [{ provider: 'knowledgebase', rank: 1, score: 0.99 }],
      ['exact', 'knowledgebase']
    )
    expect(fused.eligible).toBe(false)
    expect(fused.decision).toBe('rejected')
    expect(fused.recallProviders).toContain('knowledgebase')
  })

  it('records provider ranks and route agreement in the fused breakdown', () => {
    const fused = fusePbomRecall(featureAssessment, [
      { provider: 'feature', rank: 2, score: 0.9 },
      { provider: 'exact', rank: 1, score: 0.7 },
      { provider: 'knowledgebase', rank: 3, score: 0.82 }
    ], ['exact', 'knowledgebase'])
    expect(fused.scoreBreakdown['fusionVersion']).toBe('pbom-multi-recall-v1')
    expect(fused.scoreBreakdown['providerRanks']).toEqual({ feature: 2, exact: 1, knowledgebase: 3 })
    expect(fused.scoreBreakdown['routeAgreement']).toBe(1)
  })

  it('builds stable exact terms and matches aliases without JSON serialization', () => {
    const terms = buildPbomExactTerms({
      title: 'Automotive Traction Motor Inquiry',
      productFamily: 'AUTO_MOTOR',
      featureValues: ['liquid cooled', { value: 800, unit: 'V' }]
    })
    const result = scorePbomExactRecall(terms, ['AUTO-MOTOR-315 315kW', 'AUTO_MOTOR', '800 V', 'liquid cooled'])
    expect(result.score).toBeGreaterThan(0.4)
    expect(result.matchedTerms).toContain('liquid cooled')
  })
})
