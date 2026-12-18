import { buildPbomFacetCascade, PBOM_FACET_CONTRACT_VERSION } from './pbom-facets'
import type { SuperBomFeature } from './super-bom-model'

const definitions: SuperBomFeature[] = [
  feature('platform', '平台', true, 'identity', 10, ['S51', 'S56']),
  feature('machine_type', '整机类型', false, 'core', 20, ['indoor', 'outdoor']),
  feature('bearing_brand', '轴承品牌', false, 'configuration', 30, ['C&U', 'NSK'])
]

describe('buildPbomFacetCascade', () => {
  it('locks baseline values and narrows later options by accepted manual filters', () => {
    const result = buildPbomFacetCascade({
      definitions,
      roots: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }],
      candidateFeatures: [
        candidate('r1', 'platform', 'S51'), candidate('r1', 'machine_type', 'indoor'), candidate('r1', 'bearing_brand', 'C&U'),
        candidate('r2', 'platform', 'S51'), candidate('r2', 'machine_type', 'outdoor'), candidate('r2', 'bearing_brand', 'NSK'),
        candidate('r3', 'platform', 'S56'), candidate('r3', 'machine_type', 'indoor'), candidate('r3', 'bearing_brand', 'NSK')
      ],
      caseFeatures: [{ featureKey: 'platform', normalizedValue: 'S51', status: 'confirmed', requiredForMatch: true }],
      manualFilters: { machine_type: 'outdoor', bearing_brand: 'NSK' }
    })

    expect(result).toMatchObject({
      contractVersion: PBOM_FACET_CONTRACT_VERSION,
      totalPbomCount: 3,
      baselineEligiblePbomCount: 2,
      remainingPbomCount: 1,
      remainingRootIds: ['r2'],
      acceptedManualFilters: { machine_type: 'outdoor', bearing_brand: 'NSK' }
    })
    expect(result.steps.map((item) => item.featureKey)).toEqual(['platform', 'machine_type', 'bearing_brand'])
    expect(result.steps[0]).toMatchObject({ locked: true, source: 'baseline', remainingAfter: 2 })
    expect(result.steps[2].options).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: 'NSK', count: 1, available: true })
    ]))
  })

  it('clears a downstream selection when an earlier choice makes it unavailable', () => {
    const result = buildPbomFacetCascade({
      definitions,
      roots: [{ id: 'r1' }, { id: 'r2' }],
      candidateFeatures: [
        candidate('r1', 'platform', 'S51'), candidate('r1', 'machine_type', 'indoor'), candidate('r1', 'bearing_brand', 'C&U'),
        candidate('r2', 'platform', 'S51'), candidate('r2', 'machine_type', 'outdoor'), candidate('r2', 'bearing_brand', 'NSK')
      ],
      caseFeatures: [{ featureKey: 'platform', normalizedValue: 'S51', status: 'confirmed', requiredForMatch: true }],
      manualFilters: { machine_type: 'indoor', bearing_brand: 'NSK' }
    })

    expect(result.acceptedManualFilters).toEqual({ machine_type: 'indoor' })
    expect(result.clearedManualFilters).toContainEqual({ featureKey: 'bearing_brand', reason: 'no_remaining_pbom' })
    expect(result.remainingRootIds).toEqual(['r1'])
  })

  it('does not allow a manual filter to override a locked baseline value', () => {
    const result = buildPbomFacetCascade({
      definitions,
      roots: [{ id: 'r1' }],
      candidateFeatures: [candidate('r1', 'platform', 'S51')],
      caseFeatures: [{ featureKey: 'platform', normalizedValue: 'S51', status: 'confirmed', requiredForMatch: true }],
      manualFilters: { platform: 'S56' }
    })

    expect(result.acceptedManualFilters).toEqual({})
    expect(result.clearedManualFilters).toContainEqual({ featureKey: 'platform', reason: 'baseline_locked' })
  })

  it('keeps a missing required baseline Feature locked instead of using a manual filter as a requirement fact', () => {
    const result = buildPbomFacetCascade({
      definitions,
      roots: [{ id: 'r1' }],
      candidateFeatures: [candidate('r1', 'platform', 'S51')],
      caseFeatures: [{ featureKey: 'platform', normalizedValue: null, status: 'missing', requiredForMatch: true }],
      manualFilters: { platform: 'S51' }
    })

    expect(result.acceptedManualFilters).toEqual({})
    expect(result.clearedManualFilters).toContainEqual({ featureKey: 'platform', reason: 'baseline_locked' })
    expect(result.steps[0]).toMatchObject({ locked: true, source: 'unselected', selectedValue: null })
  })

  it('unlocks missing required Features only in development mode and keeps PBOMs with unmaintained test fields', () => {
    const developmentDefinitions = [
      feature('platform', '平台', true, 'identity', 10, ['S51', 'S56']),
      feature('protection_grade', '防护等级', true, 'core', 20, ['IP55', 'IP66']),
      feature('rated_voltage', '额定电压', true, 'core', 30, ['690'])
    ]
    const result = buildPbomFacetCascade({
      definitions: developmentDefinitions,
      roots: [{ id: 'r1' }, { id: 'r2' }],
      candidateFeatures: [candidate('r1', 'platform', 'S51'), candidate('r2', 'platform', 'S56')],
      caseFeatures: [
        { featureKey: 'platform', normalizedValue: null, status: 'missing', requiredForMatch: true },
        { featureKey: 'protection_grade', normalizedValue: null, status: 'missing', requiredForMatch: true },
        { featureKey: 'rated_voltage', normalizedValue: '690', status: 'confirmed', requiredForMatch: true }
      ],
      manualFilters: { platform: 'S51', protection_grade: 'IP55' },
      developmentOverride: true
    })

    expect(result).toMatchObject({
      developmentOverride: true,
      workingSetPbomCount: 2,
      remainingRootIds: ['r1'],
      acceptedDevelopmentOverrides: { platform: 'S51', protection_grade: 'IP55' },
      unresolvedRequiredFeatureKeys: []
    })
    expect(result.steps[0]).toMatchObject({ locked: false, developmentOverrideAvailable: true, source: 'development_override' })
    expect(result.steps[1].options).toContainEqual(expect.objectContaining({ value: 'IP55', count: 0, available: true }))
    expect(result.steps[2]).toMatchObject({ locked: true, source: 'baseline', selectedValue: '690' })
  })

  it('accepts an audited free-form development value when a required string Feature has no option dictionary', () => {
    const freeFormFeature: SuperBomFeature = {
      key: 'protection_grade',
      name: '防护等级',
      valueType: 'string',
      required: true,
      matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' },
      selectionPolicy: { visible: true, group: 'core', priority: 10, widget: 'text' },
      position: 10,
      options: []
    }
    const result = buildPbomFacetCascade({
      definitions: [freeFormFeature],
      roots: [{ id: 'r1' }],
      candidateFeatures: [],
      caseFeatures: [{ featureKey: 'protection_grade', normalizedValue: null, status: 'missing', requiredForMatch: true }],
      manualFilters: { protection_grade: 'IP55' },
      developmentOverride: true
    })

    expect(result).toMatchObject({
      acceptedDevelopmentOverrides: { protection_grade: 'IP55' },
      unresolvedRequiredFeatureKeys: [],
      remainingRootIds: ['r1']
    })
    expect(result.steps[0]).toMatchObject({ widget: 'text', source: 'development_override', selectedValue: 'IP55', options: [] })
  })
})

function feature(
  key: string,
  name: string,
  requiredForMatch: boolean,
  group: 'identity' | 'core' | 'configuration' | 'advanced',
  priority: number,
  options: string[]
): SuperBomFeature {
  return {
    key,
    name,
    valueType: 'enum',
    required: requiredForMatch,
    matchPolicy: { mode: 'exact', requiredForMatch, weight: 1, missingPolicy: requiredForMatch ? 'block' : 'warn' },
    selectionPolicy: { visible: true, group, priority, widget: 'select' },
    position: priority,
    options: options.map((value, position) => ({ code: value, label: value, value, active: true, position }))
  }
}

function candidate(rootId: string, featureKey: string, normalizedValue: string) {
  return { rootId, featureKey, normalizedValue }
}


it('keeps an equivalent formatted PBOM in the locked baseline filter', () => {
  const result = buildPbomFacetCascade({
    definitions: [feature('thermal', '汽车电机热分级', true, 'identity', 1, ['155(F)'])],
    roots: [{ id: 'r1' }, { id: 'r2' }],
    candidateFeatures: [candidate('r1', 'thermal', '155(F)'), candidate('r2', 'thermal', '180(H)')],
    caseFeatures: [{ featureKey: 'thermal', normalizedValue: '１５５ （Ｆ）', status: 'confirmed', requiredForMatch: true }],
    manualFilters: {}
  })
  expect(result.remainingRootIds).toEqual(['r1'])
  expect(result.steps[0].selectedValue).toBe('１５５ （Ｆ）')
})
