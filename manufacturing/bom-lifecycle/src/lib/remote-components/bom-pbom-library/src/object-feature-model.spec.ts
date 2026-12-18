import { objectFeatureRows } from './object-feature-model'
const detail = { root: { name: '汽车电驱总成' }, nodes: [
  { nodeKey: 'R', name: '汽车电驱总成', level: 0 }, { nodeKey: 'F', parentNodeKey: 'R', name: '前轴承', level: 1 }, { nodeKey: 'B', parentNodeKey: 'R', name: '后轴承', level: 1 }
], workspace: { definitions: [{ key: 'bearing.bore', name: '轴承内径', ownerKind: 'object_class', categoryKey: 'geometry' }], nodeFeatureKeys: [{ nodeKey: 'F', featureKeys: ['bearing.bore'] }, { nodeKey: 'B', featureKeys: ['bearing.bore'] }], candidates: [{ id: 'candidate', nodeKey: 'B', featureKey: 'bearing.bore', value: 45, status: 'pending' }] }, features: [], nodeFeatures: [{ nodeKey: 'F', featureKey: 'bearing.bore', normalizedValue: 40 }, { nodeKey: 'B', featureKey: 'bearing.bore', normalizedValue: 42 }] }
it('keeps occurrence values and review candidates independent', () => {
  const rows = objectFeatureRows(detail, new Set(), '', 'all', false).filter(r => r.kind === 'feature')
  expect(rows).toHaveLength(2)
  expect(rows[0].key).not.toBe(rows[1].key)
  expect(rows[0].kind === 'feature' && rows[0].fact?.['normalizedValue']).toBe(40)
  expect(rows[1].kind === 'feature' && rows[1].fact?.['normalizedValue']).toBe(42)
  expect(rows[1].kind === 'feature' && rows[1].candidates[0]['value']).toBe(45)
})
it('attaches mapping review state to the PBOM object rows', () => {
  const rows = objectFeatureRows({ ...detail, workspace: { ...detail.workspace,
    componentMapping: { items: [
      { nodeKey: 'F', status: 'mapped', targetName: '前轴承节点' },
      { nodeKey: 'B', status: 'unmapped', targetName: '' },
    ] }
  } }, new Set(), '', 'all', false).filter(r => r.kind === 'object')
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'F', mapping: expect.objectContaining({ status: 'mapped', targetName: '前轴承节点' }) }),
    expect.objectContaining({ key: 'B', mapping: expect.objectContaining({ status: 'unmapped' }) }),
  ]))
})
it('projects mapped target-owned and referenced definitions into the Tree draft', () => {
  const withMapping = { ...detail, workspace: { ...detail.workspace,
    definitions: [...detail.workspace.definitions, { key: 'power', name: '总成功率', ownerKind: 'root', categoryKey: 'geometry' }],
    componentMapping: { items: [{ nodeKey: 'F', status: 'mapped', superBomNodeKey: 'super-bearing' }], targets: [{ nodeKey: 'super-bearing', ownFeatureKeys: ['bearing.bore'], rootReferences: [{ featureKey: 'power', name: '总成功率' }] }] }
  } }
  const rows = objectFeatureRows(withMapping, new Set(), '', 'all', false).filter(r => r.kind === 'feature' && r.nodeKey === 'F')
  expect(rows.map(row => row.kind === 'feature' ? row.definition['key'] : '')).toEqual(expect.arrayContaining(['bearing.bore', 'power']))
  expect(rows.find(row => row.kind === 'feature' && row.definition['key'] === 'power')).toMatchObject({ reference: { sourceNodeKey: '', sourceResolved: true } })
})
it('filters with the ancestor path and ignores collapsed state for search results', () => {
  const rows = objectFeatureRows(detail, new Set(['R']), '后轴承', 'geometry', true)
  expect(rows.map(r => r.kind === 'object' ? r.key : r.nodeKey)).toEqual(['R', 'B', 'B'])
})
it('keeps unresolvable existing facts visible instead of dropping them', () => {
  const rows = objectFeatureRows({ ...detail, workspace: {} }, new Set(), '', 'all', false)
  expect(rows.filter(r => r.kind === 'feature' && r.orphan)).toHaveLength(2)
})
it('displays referenced source facts without creating a writable node fact or choosing an ambiguous source', () => {
  const withRefs = { ...detail, features: [{ featureKey: 'power', normalizedValue: 150 }], workspace: { ...detail.workspace,
    definitions: [...detail.workspace.definitions, { key: 'power', name: '总成功率', ownerKind: 'root', categoryKey: 'geometry' }],
    featureReferences: [{ nodeKey: 'F', featureKey: 'power', sourceResolved: true, sourceNodeKey: '' }, { nodeKey: 'B', featureKey: 'power', sourceResolved: false, sourceNodeKey: null }],
  } }
  const read = () => objectFeatureRows(withRefs, new Set(), '', 'all', false).filter(r => r.kind === 'feature' && r.reference)
  expect(read()).toHaveLength(2)
  expect(read()[0]).toMatchObject({ reference: { sourceNodeKey: '' }, fact: { normalizedValue: 150 } })
  expect(read()[1]).toHaveProperty('fact', undefined)
  withRefs.features[0].normalizedValue = 160
  expect(read()[0]).toMatchObject({ fact: { normalizedValue: 160 } })
  expect(withRefs.nodeFeatures).toHaveLength(2)
})
