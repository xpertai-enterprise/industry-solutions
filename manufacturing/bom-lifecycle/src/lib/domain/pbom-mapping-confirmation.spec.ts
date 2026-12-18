import { mergeMappingDecisions } from './pbom-mapping-confirmation'

const nodes = [{ nodeKey: 'component-1', name: '汽车前轴承', parentNodeKey: 'root', text: '汽车前轴承\n物料号 AUTO-001\n内径 40 mm' }]
const targets = [{ nodeKey: 'super-1', name: '前轴承', path: '动力总成 / 前轴承' }]

test('accepts only an authorized target with quoted source evidence', () => {
  const result = mergeMappingDecisions(nodes, targets, [], [{
    nodeKey: 'component-1', superBomNodeKey: 'super-1', confidence: 0.9,
    reason: '物料描述明确指向前轴承', quote: '汽车前轴承'
  }])
  expect(result[0]).toMatchObject({ nodeKey: 'component-1', superBomNodeKey: 'super-1' })
})

test('rejects out of scope, low confidence, and fabricated evidence', () => {
  const base = { nodeKey: 'component-1', confidence: 0.9, reason: '说明', quote: '汽车前轴承' }
  expect(() => mergeMappingDecisions(nodes, targets, [], [{ ...base, superBomNodeKey: 'other' }])).toThrow('绑定的超级 BOM')
  expect(() => mergeMappingDecisions(nodes, targets, [], [{ ...base, superBomNodeKey: 'super-1', confidence: 0.84 }])).toThrow('置信度')
  expect(() => mergeMappingDecisions(nodes, targets, [], [{ ...base, superBomNodeKey: 'super-1', quote: '未出现在原文' }])).toThrow('证据')
})

test('allows an explicit unresolved conclusion but prevents overwriting it', () => {
  const unresolved = { nodeKey: 'component-1', superBomNodeKey: null, confidence: 0.3, reason: '存在两个可能的装配位置', quote: '' }
  const result = mergeMappingDecisions(nodes, targets, [], [unresolved])
  expect(result).toEqual([unresolved])
  expect(mergeMappingDecisions(nodes, targets, result, [unresolved])).toEqual(result)
  expect(() => mergeMappingDecisions(nodes, targets, result, [{ ...unresolved, reason: '改写结论' }])).toThrow('不能覆盖')
})
