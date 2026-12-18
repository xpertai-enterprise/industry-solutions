import { investigationNavigation } from './investigation-navigation'

it('returns distant scope and continuation despite many intervening subheadings in a large source', () => {
  const chunks = [
    { text: '# Automotive traction motor\n技术附件\n# 1 范围\n适用于汽车驱动电机。' },
    { text: '1.2 仅用于汽车动力总成。' },
    ...Array.from({ length: 12 }, (_, i) => ({ text: `## 4.${i} Technical clause\nMotor requirement` })),
    { text: 'Use connector A.' },
    { text: '# Automotive auxiliary motor\n技术附件\n# 1 范围' },
    { text: '1.1 本附件适用于汽车辅助电机。' },
    ...Array.from({ length: 12 }, (_, i) => ({ text: `## 4.${i} Technical clause\nMotor requirement` })),
    { text: 'Use connector B.' },
    ...Array.from({ length: 500 }, () => ({ text: 'Administrative terms' }))
  ]
  const a = investigationNavigation(chunks, 14)
  const b = investigationNavigation(chunks, 29)
  expect(a.scopeAnchors).toEqual([0, 1])
  expect(b.scopeAnchors).toEqual([15, 16])
  expect(b.indices).not.toContain(0)
  expect(b.indices).not.toContain(1)
  expect(b.indices.length).toBeLessThanOrEqual(8)
  expect(Math.max(...b.indices)).toBe(30)
})
it('reports no anchors when text has no discoverable scope, without inventing applicability', () => {
  expect(investigationNavigation([{ text: 'Connector A' }, { text: 'Connector B' }], 1).scopeAnchors).toEqual([])
})
