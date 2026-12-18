import { projectStudioTreePage } from './studio-tree-page'
import type { EngineeringLine } from './engineering'

const line = (key: string, parentKey: string | null, overrides: Partial<EngineeringLine> = {}): EngineeringLine => ({ key, parentKey, name: `汽车电机 ${key}`, materialNo: `AUTO-${key}`, quantity: 1, unit: 'EA', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal', ...overrides })

it('loads roots and a bounded first child page without hiding branch changes or material issues', () => {
  const lines = [line('root', null), ...Array.from({ length: 60 }, (_, index) => line(`child-${index}`, 'root')), line('nested', 'child-0', { change: 'updated', materialStatus: 'placeholder' })]
  const first = projectStudioTreePage(lines, { artifactId: 'version-1' })
  expect(first.nodes).toHaveLength(51)
  expect(first.nodes.find(node => node.key === 'nested')).toBeUndefined()
  expect(first.nodes.find(node => node.key === 'child-0')).toMatchObject({ childCount: 1, descendantChanges: 1, descendantIssues: 1 })
  expect(first).toMatchObject({ artifactId: 'version-1', total: 62, matching: 60, hasMore: true })
  const expanded = projectStudioTreePage(lines, { artifactId: 'version-1', parentKey: 'child-0' })
  expect(expanded.nodes.map(node => node.key)).toEqual(['root', 'child-0', 'nested'])
  const remaining = projectStudioTreePage(lines, { artifactId: 'version-1', parentKey: 'root', page: 2 })
  expect(remaining.nodes).toHaveLength(11)
  expect(remaining.hasMore).toBe(false)
})

it('searches unloaded descendants and includes every ancestor of each hit', () => {
  const lines = [line('root', null), line('assembly', 'root'), line('drive-motor', 'assembly'), line('other', 'root')]
  const result = projectStudioTreePage(lines, { artifactId: 'frozen-version', search: 'drive-motor' })
  expect(result.nodes.map(node => node.key)).toEqual(['root', 'assembly', 'drive-motor'])
  expect(result).toMatchObject({ artifactId: 'frozen-version', matching: 1, hasMore: false })
})

it('refuses missing parents, duplicate keys and cycles rather than flattening an invalid tree', () => {
  expect(() => projectStudioTreePage([line('child', 'missing')], { artifactId: 'v' })).toThrow('BOM parent is missing')
  expect(() => projectStudioTreePage([line('root', null), line('root', null)], { artifactId: 'v' })).toThrow('BOM node keys must be unique')
  expect(() => projectStudioTreePage([line('a', 'b'), line('b', 'a')], { artifactId: 'v' })).toThrow('BOM contains a cycle')
})
