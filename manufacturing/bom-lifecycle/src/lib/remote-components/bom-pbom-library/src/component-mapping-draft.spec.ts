import { confirmedMappingBatch, mappingReady, prepareMappingDraft } from './component-mapping-draft'

const targets = [{ nodeKey: 'super-1', name: '前轴承' }, { nodeKey: 'super-2', name: '后轴承' }]

test('preselects only one valid candidate and leaves ambiguous candidates pending', () => {
  const unique = prepareMappingDraft({ nodeKey: 'a', status: 'unmapped', candidates: [{ nodeKey: 'super-1' }] }, targets)
  expect(unique).toMatchObject({ status: 'mapped', superBomNodeKey: 'super-1' })
  expect(prepareMappingDraft({ nodeKey: 'b', status: 'unmapped', candidates: targets }, targets).status).toBe('unmapped')
  expect(prepareMappingDraft({ nodeKey: 'c', status: 'unmapped', candidates: [{ nodeKey: 'missing' }] }, targets).status).toBe('unmapped')
})

test('requires a target or explicit reason before a draft is ready', () => {
  expect(mappingReady({ nodeKey: 'a', status: 'mapped', superBomNodeKey: 'super-1', evidenceFeatureKeys: [], reason: '' })).toBe(true)
  expect(mappingReady({ nodeKey: 'a', status: 'mapped', evidenceFeatureKeys: [], reason: '' })).toBe(false)
  expect(mappingReady({ nodeKey: 'a', status: 'unmodeled', evidenceFeatureKeys: [], reason: '超级 BOM 尚无该组件' })).toBe(true)
  expect(mappingReady({ nodeKey: 'a', status: 'not_required', evidenceFeatureKeys: [], reason: '' })).toBe(false)
})

test('bulk confirmation is scoped to selected rows and valid targets', () => {
  const items = [
    { nodeKey: 'a', status: 'unmapped', candidates: [{ nodeKey: 'super-1' }] },
    { nodeKey: 'b', status: 'unmapped', candidates: [{ nodeKey: 'super-2' }] },
    { nodeKey: 'c', status: 'unmapped', candidates: [{ nodeKey: 'missing' }] },
  ]
  const result = confirmedMappingBatch(items, {}, targets, new Set(['a', 'c']))
  expect(result.map(item => item.nodeKey)).toEqual(['a'])
})
