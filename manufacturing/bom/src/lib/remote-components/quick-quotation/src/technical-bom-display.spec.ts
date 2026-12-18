import { projectionStatusLabel, technicalIssueSummary } from './technical-bom-display'

describe('Technical BOM display labels', () => {
  it('aggregates repeated unmapped PBOM warnings into one Chinese summary', () => {
    expect(technicalIssueSummary([
      { code: 'unmapped_pbom_node', message: 'first row' },
      { code: 'unmapped_pbom_node', message: 'second row' },
      { code: 'unmapped_pbom_node', message: 'third row' }
    ], 'zh-Hans')).toBe('共 3 行未映射，已安全保留')
  })

  it('keeps other validation issues alongside the aggregated warning', () => {
    expect(technicalIssueSummary([
      { code: 'unmapped_pbom_node' },
      { code: 'invalid_quantity' }
    ], 'zh-Hans')).toBe('共 1 行未映射，已安全保留；物料行数量无效')
  })

  it.each([
    ['matched', '已匹配'],
    ['ancestor', '祖先节点'],
    ['unmapped', '未映射']
  ])('localizes projection status %s in Chinese', (status, expected) => {
    expect(projectionStatusLabel(status, 'zh-Hans')).toBe(expected)
  })

  it.each([
    ['matched', 'Matched'],
    ['ancestor', 'Ancestor'],
    ['unmapped', 'Unmapped']
  ])('localizes projection status %s in English', (status, expected) => {
    expect(projectionStatusLabel(status, 'en-US')).toBe(expected)
  })

  it('falls back safely for a future projection status', () => {
    expect(projectionStatusLabel('future_status', 'en-US')).toBe('future status')
  })
})
