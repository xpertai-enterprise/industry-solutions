import { getSuperBomFeatures } from './super-bom-model'
import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from './super-bom-model'
import { assessPriorityCandidate, compareFeatureImportance, comparePriorityCandidates } from './pbom-priority-matching'

function feature(key: string, required = false, weight = 1, position = 0) {
  return getSuperBomFeatures(parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: [
    { key, name: key, requirementCategoryCode: 'auto', valueType: 'string', required, position, matchPolicy: { weight } }
  ], nodes: [], rules: [], featureBindings: [] })))[0]
}
const value = (featureKey: string, normalizedValue: import('./types').JsonValue, unit?: string) => ({ featureKey, featureName: featureKey, normalizedValue, unit })

it('orders required features before any optional weight, then descending weight and ascending model position', () => {
  const fields = [feature('paint', false, 100), feature('voltage', true, 3, 2), feature('platform', true, 8), feature('power', true, 3, 1)]
  expect(fields.sort(compareFeatureImportance).map(f => f.key)).toEqual(['platform', 'power', 'voltage', 'paint'])
  const matchRequired = feature('drive'); matchRequired.matchPolicy.requiredForMatch = true
  expect([feature('optional', false, 999), matchRequired].sort(compareFeatureImportance)[0].key).toBe('drive')
})

it('stops sequence scoring at the first difference while retaining every later diagnosis', () => {
  const fields = [feature('platform', true, 4), feature('drive', true, 2), feature('paint', false, 1)]
  const targets = fields.map(f => ({ featureKey: f.key, value: 'target' }))
  const result = assessPriorityCandidate(fields, targets, [value('platform', 'target'), value('drive', 'other'), value('paint', 'target')])
  expect(result.score).toBeCloseTo(4 / 7, 4)
  expect(result.summary).toMatchObject({ sequenceMatchedCount: 1, matchedCount: 2, firstDifferenceKey: 'drive', fullyMatched: false })
  expect(result.summary.totalScore).toBeCloseTo(5 / 7, 4)
  expect(result.comparisons.map(r => r.sequenceMatched)).toEqual([true, false, false])
  expect(result.comparisons[2].cumulativeScore).toBe(result.score)
  expect(result.comparisons[2].status).toBe('matched')
})

it('distinguishes missing Case values, missing reference values, value differences and unit differences', () => {
  const fields = ['platform', 'drive', 'paint', 'power'].map(key => feature(key, true))
  const result = assessPriorityCandidate(fields, [{ featureKey: 'drive', value: 'AWD' }, { featureKey: 'paint', value: 'blue' }, { featureKey: 'power', value: 150, unit: 'kW' }],
    [value('platform', 'EV-A'), value('paint', 'white'), value('power', 150, 'W')])
  expect(Object.fromEntries(result.comparisons.map(row => [row.featureKey, row.status]))).toEqual({ platform: 'case_missing', drive: 'reference_missing', paint: 'value_mismatch', power: 'unit_mismatch' })
  expect(result.comparisons.find(row => row.featureKey === 'power')).toMatchObject({ caseValue: '150', referenceValue: '150', caseUnit: 'kW', referenceUnit: 'W' })
})

it('omits unprovided optional fields without losing false, zero or a multi-selection', () => {
  const fields = ['heater', 'offset', 'brands', 'paint'].map(key => feature(key))
  const result = assessPriorityCandidate(fields, [{ featureKey: 'heater', value: false }, { featureKey: 'offset', value: 0 }, { featureKey: 'brands', value: ['AUTO-A', 'AUTO-B'] }],
    [value('heater', false), value('offset', 0), value('brands', ['AUTO-B', 'AUTO-A'])])
  expect(result.summary).toMatchObject({ comparedCount: 3, fullyMatched: true })
  expect(result.score).toBe(1)
  expect(result.comparisons.map(row => row.caseValue)).toEqual(expect.arrayContaining(['false', '0', '["AUTO-A","AUTO-B"]']))
  expect(assessPriorityCandidate([feature('empty')], [], []).summary.fullyMatched).toBe(false)
})

it('keeps prefix priority ahead of a larger overall score and breaks ties deterministically', () => {
  const fields = [feature('platform', true, 2), feature('drive', true, 1), feature('paint', false, 100)]
  const targets = fields.map(f => ({ featureKey: f.key, value: 'target' }))
  const a = { id: 'a', code: 'AUTO-A', version: '1', ...assessPriorityCandidate(fields, targets, [value('platform', 'target'), value('drive', 'other')]) }
  const b = { id: 'b', code: 'AUTO-B', version: '1', ...assessPriorityCandidate(fields, targets, [value('platform', 'other'), value('drive', 'target'), value('paint', 'target')]) }
  expect(a.summary.totalScore).toBeLessThan(b.summary.totalScore)
  expect([b, a].sort(comparePriorityCandidates)[0].id).toBe('a')
  expect([a, { ...a, id: 'z', code: 'AUTO-0' }].sort(comparePriorityCandidates)[0].id).toBe('z')
})
