import { buildPbomOverview, hasFeatureValue, featureOrigin, type OverviewRoot } from './pbom-overview'
const root = (id: string, extra: Partial<OverviewRoot> = {}): OverviewRoot => ({ id, itemNumber: `AUTO-MOTOR-${id}`, name: '汽车驱动电机', productFamily: '汽车电动机', sourceSystem: 'ERP', status: 'active', superBomVersionId: 'v1', ...extra })
const schema = new Map([['v1', [{ key: 'power', name: '功率' }, { key: 'heater', name: '加热器' }]], ['v2', [{ key: 'power', name: '功率' }]]])
describe('PBOM organization overview', () => {
  it('uses the linked version per root and ignores inactive revisions and unknown features', () => {
    const result = buildPbomOverview([root('1'), root('2', { superBomVersionId: 'v2' }), root('old', { status: 'inactive' })], [
      { rootId: '1', featureKey: 'power', normalizedValue: 0, valueSource: 'sync' },
      { rootId: '1', featureKey: 'heater', normalizedValue: false, valueSource: 'manual' },
      { rootId: '2', featureKey: 'power', normalizedValue: ' ', valueSource: 'agent:extraction' },
      { rootId: '2', featureKey: 'extra', normalizedValue: 'yes', valueSource: 'sync' },
      { rootId: 'old', featureKey: 'power', normalizedValue: 100, valueSource: 'sync' }
    ], schema)
    expect(result.summary).toEqual({ roots: 2, expected: 3, imported: 1, manual: 1, agent: 0, other: 0, missing: 1, extra: 1, unassessed: 0 })
    expect(result.items[0]).toMatchObject({ id: '2', missingNames: ['功率'] })
  })
  it('does not manufacture Agent attribution, and reports unknown sources', () => {
    expect(featureOrigin('agent:extraction')).toBe('agent')
    expect(featureOrigin('agent:reviewed')).toBe('agent')
    expect(featureOrigin('upload:root_fact')).toBe('imported')
    expect(featureOrigin('inferred')).toBe('other')
    const result = buildPbomOverview([root('1')], [{ rootId: '1', featureKey: 'power', normalizedValue: 75, valueSource: 'legacy' }], schema)
    expect(result.summary).toMatchObject({ other: 1, agent: 0, missing: 1 })
  })
  it('keeps unknown or empty definitions outside coverage denominator', () => {
    const result = buildPbomOverview([root('1', { superBomVersionId: 'missing' }), root('2', { superBomVersionId: 'empty' })], [], new Map([['empty', []]]))
    expect(result.summary).toMatchObject({ roots: 2, expected: 0, unassessed: 2, missing: 0 })
    expect(result.items.every(item => !item.assessed)).toBe(true)
  })
  it('aggregates all roots before paginating and keeps filter options independent of the selection', () => {
    const roots = Array.from({ length: 240 }, (_, i) => root(String(i), { sourceSystem: i < 120 ? 'ERP' : 'workbook', productFamily: i < 120 ? '汽车电动机' : '动力总成' }))
    const result = buildPbomOverview(roots, [], schema, { sourceSystem: 'ERP', productFamily: '汽车电动机', missingOnly: true, page: 2, pageSize: 10 })
    expect(result.summary).toMatchObject({ roots: 120, expected: 240, missing: 240 })
    expect(result.total).toBe(120); expect(result.items).toHaveLength(10); expect(result.page).toBe(2)
    expect(result.sources).toEqual(['ERP', 'workbook']); expect(result.familyOptions).toHaveLength(2)
    expect(result.families).toHaveLength(1)
  })
  it('handles no data and excludes completed PBOMs from missing drilldown', () => {
    expect(buildPbomOverview([], [], schema).summary.roots).toBe(0)
    const result = buildPbomOverview([root('1', { superBomVersionId: 'v2' })], [{ rootId: '1', featureKey: 'power', normalizedValue: 75, valueSource: 'agent:extraction' }], schema, { missingOnly: true })
    expect(result.total).toBe(0); expect(result.summary.agent).toBe(1)
  })
  it.each([null, undefined, '', ' ', [], [''], {}, NaN])('does not count empty or malformed values: %p', value => expect(hasFeatureValue(value)).toBe(false))
  it.each([0, false, 75, 'IP54', ['water']])('counts legitimate values including zero and false: %p', value => expect(hasFeatureValue(value)).toBe(true))
})
