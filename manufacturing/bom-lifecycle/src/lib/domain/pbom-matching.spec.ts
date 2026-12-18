import { assessPbomCandidate, valuesMatch } from './pbom-matching'

describe('PBOM matching policy', () => {
  it('ranks exact and range features through the frozen match contract', () => {
    const result = assessPbomCandidate([
      { featureKey: 'platform', featureName: '平台', normalizedValue: 'S46', status: 'confirmed', requiredForMatch: true, matchPolicy: { mode: 'exact', weight: 3, missingPolicy: 'block' }, confidence: 0.98 },
      { featureKey: 'rated_power', featureName: '额定功率', normalizedValue: 315, status: 'confirmed', requiredForMatch: true, matchPolicy: { mode: 'numeric_range', weight: 2, missingPolicy: 'block' }, confidence: 0.95 }
    ], [
      { featureKey: 'platform', featureName: '平台', normalizedValue: 'S46' },
      { featureKey: 'rated_power', featureName: '额定功率', normalizedValue: { min: 300, max: 330 } }
    ])
    expect(result).toMatchObject({ eligible: true, score: 1, matchedCount: 2, mismatchCount: 0 })
  })

  it('rejects a candidate that misses a mandatory matching feature', () => {
    const result = assessPbomCandidate([
      { featureKey: 'voltage', featureName: '电压', normalizedValue: 690, status: 'confirmed', requiredForMatch: true, matchPolicy: { mode: 'exact', weight: 1, missingPolicy: 'block' } }
    ], [])
    expect(result).toMatchObject({ eligible: false, missingCount: 1, decision: 'rejected' })
    expect(result.differences[0]).toMatchObject({ featureKey: 'voltage', blocking: true })
  })

  it('keeps a missing candidate field non-blocking only for an audited development override run', () => {
    const result = assessPbomCandidate([
      { featureKey: 'platform', featureName: '平台', normalizedValue: 'S51', status: 'confirmed', requiredForMatch: true, matchPolicy: { mode: 'exact', weight: 2, missingPolicy: 'block' } },
      { featureKey: 'protection_grade', featureName: '防护等级', normalizedValue: 'IP55', status: 'confirmed', requiredForMatch: true, matchPolicy: { mode: 'exact', weight: 1, missingPolicy: 'block' } }
    ], [
      { featureKey: 'platform', featureName: '平台', normalizedValue: 'S51' }
    ], { developmentOverride: true })

    expect(result).toMatchObject({ eligible: true, decision: 'review', matchedCount: 1, missingCount: 1 })
    expect(result.differences[0]).toMatchObject({ featureKey: 'protection_grade', blocking: false })
    expect(result.scoreBreakdown).toMatchObject({ developmentOverride: true })
  })
})


describe('feature value formatting', () => {
  it.each(['exact', 'semantic', 'set_contains'] as const)('%s ignores spacing and full-width presentation', mode => {
    for (const value of ['155 (F)', '  １５５（ Ｆ ）  ', '155\u00a0( F )', '155\n(F)']) {
      expect(valuesMatch(mode, value, '155(F)')).toBe(true)
    }
    expect(valuesMatch(mode, '汽车  驱动电机', '汽车 驱动电机')).toBe(true)
  })

  it.each(['exact', 'semantic', 'set_contains'] as const)('%s preserves meaningful punctuation and content', mode => {
    for (const [left, right] of [
      ['155(F)', '180(F)'], ['155(F)', '155(H)'], ['1.5', '1/5'],
      ['-1', '1'], ['+1', '-1'], ['AB C', 'ABC'], ['A/B', 'A B'],
      ['mm²', 'mm2'], ['380V', '380kV'], ['双', '双向']
    ]) expect(valuesMatch(mode, left, right)).toBe(false)
  })

  it('normalizes individual options without changing set matching or numeric tolerance', () => {
    expect(valuesMatch('set_contains', ['155 (F)'], ['１８０（Ｈ）', '１５５（Ｆ）'])).toBe(true)
    expect(valuesMatch('set_contains', ['155 (F)', '200(C)'], ['155(F)'])).toBe(false)
    expect(valuesMatch('exact', ['155 (F)', '180(H)'], ['１８０（Ｈ）', '155(F)'])).toBe(true)
    expect(valuesMatch('exact', 2, '2')).toBe(true)
    expect(valuesMatch('numeric_range', 155, { min: 150, max: 160 })).toBe(true)
    expect(valuesMatch('numeric_range', 180, { min: 150, max: 160 })).toBe(false)
  })
})
