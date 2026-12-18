import type { JsonObject, JsonValue } from '../../bom-lifecycle-flow/src/bridge'
import { featureUsageRows } from './feature-usage-view'
import { createTreeI18n } from './tree-i18n'

jest.mock('../../bom-lifecycle-flow/src/bridge', () => ({
  objectArray: (value: JsonValue | undefined) => Array.isArray(value) ? value.filter(item => item && typeof item === 'object' && !Array.isArray(item)) : [],
  objectValue: (value: JsonValue | undefined) => value && typeof value === 'object' && !Array.isArray(value) ? value : undefined,
  stringValue: (value: JsonValue | undefined) => typeof value === 'string' ? value : ''
}))

const i18n = createTreeI18n('zh')
const model = (): JsonObject => ({
  featureDefinitions: [
    { key: 'power', name: '额定功率', valueType: 'number', unit: 'kW' },
    { key: 'series', name: '汽车电动机系列', valueType: 'string' },
    { key: 'capacity', name: '适配功率', valueType: 'number', unit: 'kW' }
  ],
  featureAssignments: [
    { key: 'request-power', definitionRef: 'power', ownerKind: 'root', ownerRef: 'root', matchPolicy: { mode: 'exact' } },
    { key: 'series', definitionRef: 'series', ownerKind: 'root', ownerRef: 'root' },
    { key: 'housing-capacity', definitionRef: 'capacity', ownerKind: 'structure_node', ownerRef: 'housing' }
  ],
  nodes: [{ nodeKey: 'assembly', description: '汽车电动机' }, { nodeKey: 'stator', parentNodeKey: 'assembly', description: '定子' }, { nodeKey: 'housing', parentNodeKey: 'stator', description: '机座' }],
  sourceEvidence: [0, 1, 2, 3].map(index => ({ id: `e${index}`, documentName: `汽车选型表${index + 1}.xlsx`, sourceLocator: `第 ${index + 2} 行`, evidenceText: `汽车系列 AUTO-${index + 1} 的机座选型参考额定功率。` })),
  featureUsages: [0, 1, 2, 3].map(index => ({ key: `usage-${index}`, sourceAssignmentRef: 'request-power', targetOwnerKind: 'structure_node', targetOwnerRef: 'housing', purposes: ['selection'], applicability: { all: [{ featureKey: 'series', operator: 'eq', value: `AUTO-${index + 1}` }] }, evidenceIds: [`e${index}`] }))
})

it('keeps every conditional association with resolved names, full paths and its own evidence', () => {
  const input = model(), before = JSON.stringify(input)
  const rows = featureUsageRows(input, i18n)
  expect(rows).toHaveLength(4)
  expect(rows.map(row => row.index)).toEqual([0, 1, 2, 3])
  expect(rows[0].sourceName).toBe('整机 · 额定功率')
  expect(rows[0].targetName).toBe('汽车电动机 / 定子 / 机座')
  expect(rows.map(row => row.condition)).toEqual([1, 2, 3, 4].map(n => `汽车电动机系列 = AUTO-${n}`))
  expect(rows.map(row => row.evidence[0].name)).toEqual([1, 2, 3, 4].map(n => `汽车选型表${n}.xlsx`))
  expect(rows[0].evidence[0]).toMatchObject({ locator: '第 2 行', quote: '汽车系列 AUTO-1 的机座选型参考额定功率。' })
  expect(rows.every(row => !row.executable && row.status === '已有选型关联')).toBe(true)
  expect(rows[0].searchText).toContain('汽车电动机 / 定子 / 机座')
  expect(rows[1].searchText).toContain('auto-2')
  expect(rows[1].searchText).toContain('汽车选型表2.xlsx')
  expect(JSON.stringify(input)).toBe(before)
})

it('distinguishes a parameter rule and its effective default operator from a plain association', () => {
  const input = model(), usages = input['featureUsages'] as JsonObject[]
  usages[0] = { ...usages[0], targetParameterKey: 'housing-capacity', tolerance: 0 }
  const row = featureUsageRows(input, i18n)[0]
  expect(row.executable).toBe(true)
  expect(row.status).toBe('已配置可执行规则')
  expect(row.rule).toContain('适配功率')
  expect(row.rule).toContain('等于需求值')
  expect(row.rule).toContain('±0')
  ;(input['featureAssignments'] as JsonObject[])[0]['matchPolicy'] = { mode: 'set_contains' }
  expect(featureUsageRows(input, i18n)[0].rule).toContain('属于需求集合')
})

it('supports quantity rules without a parameter and rejects conflicting or missing references', () => {
  const input = model(), usages = input['featureUsages'] as JsonObject[]
  usages[0] = { ...usages[0], quantitySemantics: 'per_parent' }
  expect(featureUsageRows(input, i18n)[0]).toMatchObject({ executable: true, rule: '每父装配数量' })
  usages[0]['targetParameterKey'] = 'housing-capacity'
  expect(featureUsageRows(input, i18n)[0].executable).toBe(false)
  delete usages[0]['quantitySemantics']
  usages[0]['targetParameterKey'] = 'missing'
  expect(featureUsageRows(input, i18n)[0].executable).toBe(false)
  usages[0]['targetParameterKey'] = 'housing-capacity'
  usages[0]['sourceAssignmentRef'] = 'missing'
  expect(featureUsageRows(input, i18n)[0].executable).toBe(false)
})

it('shows inherited conditions, unresolved evidence and change-only associations without inventing rules', () => {
  const input = model(), usages = input['featureUsages'] as JsonObject[]
  ;(input['featureAssignments'] as JsonObject[])[0]['applicability'] = { all: [{ featureKey: 'series', operator: 'in', value: ['AUTO-A', 'AUTO-B'] }] }
  delete usages[0]['applicability']
  usages[0]['evidenceIds'] = ['missing-evidence']
  usages[0]['purposes'] = ['change_impact']
  usages[0]['targetParameterKey'] = 'housing-capacity'
  const row = featureUsageRows(input, i18n)[0]
  expect(row.condition).toContain('AUTO-A, AUTO-B')
  expect(row).toMatchObject({ executable: false, status: '已有影响关联', purposes: '变更影响' })
  expect(row.evidence[0]).toMatchObject({ id: 'missing-evidence', missing: true })
  expect(featureUsageRows(input, i18n)[1].condition).toBe('汽车电动机系列 = AUTO-2')
})
