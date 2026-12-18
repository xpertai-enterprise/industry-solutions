import * as XLSX from 'xlsx'
import { emptySuperBomModel, superBomModelSchema } from '../../../domain/super-bom-model'
import { featureDerivationSchema, type FeatureDerivation } from '../../../domain/feature-derivation'
import { exportFeatureRulesExcel, importFeatureRulesExcel, FEATURE_RULE_FILE_BYTES, FEATURE_RULE_SHEET_ROWS } from './feature-derivation-excel'

const pair = featureDerivationSchema.parse({ id: 'AUTO-ROTATION', name: '汽车电机方向牌', kind: 'value_mapping', bidirectional: true,
  sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true, rationale: '汽车电机标识规则', evidenceIds: ['auto-evidence'],
  prompt: '按汽车电机方向生成标识', mappings: [{ from: '001', to: '=汽车标识' }, { from: '双', to: '双向' }],
  applicability: { all: [{ featureKey: 'condition', operator: 'in', value: ['001', '双,向'] }, { featureKey: 'condition', operator: 'exists' }] } })
const numeric = featureDerivationSchema.parse({ id: 'AUTO-POWER', name: '汽车电机功率换算', kind: 'numeric_mapping', bidirectional: true,
  sourceAssignmentRef: 'horsepower', targetAssignmentRef: 'power', sourceUnit: 'PS', targetUnit: 'kW', factor: 0.7354988,
  offset: 0, decimals: 3, reverseDecimals: 2, active: true, rationale: '标准功率换算系数', evidenceIds: [] })
function model(rules: FeatureDerivation[] = []) {
  const keys = ['rotation', 'plate', 'horsepower', 'power', 'condition', 'flag', 'count']
  return superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'motor', name: '汽车电机' }],
    featureDefinitions: keys.map(key => ({ key, name: `汽车电机 ${key}`, revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor',
      valueType: key === 'flag' ? 'boolean' : ['power', 'count'].includes(key) ? 'number' : 'string', purposes: ['configuration_input'], ...(key === 'power' ? { unit: 'kW' } : {}) })),
    featureAssignments: keys.map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })),
    sourceEvidence: [{ id: 'auto-evidence', sourceType: 'human', evidenceText: '汽车电机工程依据' }], featureDerivations: rules })
}
const bytes = (m = model(), template = false) => new Uint8Array(exportFeatureRulesExcel(m, template)).buffer
const edit = (data: ArrayBuffer, change: (book: XLSX.WorkBook) => void) => {
  const book = XLSX.read(data, { type: 'array' }); change(book)
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

it('roundtrips both mapping kinds, typed values, conditions, prompt and evidence', () => {
  const m = model([pair, numeric])
  const result = importFeatureRulesExcel(bytes(m), model())
  expect(result).toMatchObject({ rules: [pair, numeric], added: 2, updated: 0 })
  const typed = featureDerivationSchema.parse({ id: 'AUTO-FLAG', name: '汽车电机标志', active: true, rationale: '汽车电机标志规则', evidenceIds: [], bidirectional: true,
    kind: 'value_mapping', sourceAssignmentRef: 'flag', targetAssignmentRef: 'count',
    mappings: [{ from: false, to: 0 }, { from: true, to: 1 }] })
  expect(importFeatureRulesExcel(bytes(model([typed])), model()).rules).toEqual([typed])
})

it('retains historical one-way semantics without upgrading on import', () => {
  const legacy: FeatureDerivation[] = [
    { id: 'AUTO-OLD-ROTATION', name: '汽车电机旧方向', kind: 'rotation_plate', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true,
      mappings: [{ from: '双', to: '双向' }], rationale: '汽车电机历史规则', evidenceIds: [], applicability: { all: [] } },
    { id: 'AUTO-OLD-POWER', name: '汽车电机旧功率', kind: 'horsepower_power', sourceAssignmentRef: 'horsepower', targetAssignmentRef: 'power', active: true,
      direction: 'horsepower_to_power', horsepowerUnit: 'PS', powerUnit: 'kW', decimals: 2, rationale: '汽车电机历史换算', evidenceIds: [] }
  ]
  expect(importFeatureRulesExcel(bytes(model(legacy)), model()).rules).toEqual(legacy)
})

it('upserts by ID and preserves unrelated rules and the input model', () => {
  const current = model([pair, numeric]), before = JSON.stringify(current)
  const updated = { ...pair, name: '汽车电机修订标识', active: false }
  expect(importFeatureRulesExcel(bytes(model([updated])), current)).toMatchObject({ rules: [updated, numeric], added: 0, updated: 1 })
  expect(JSON.stringify(current)).toBe(before)
})

it('downloads an empty usable template with current feature and evidence references', () => {
  const current = model([pair]), data = bytes(current, true), book = XLSX.read(data, { type: 'array' })
  expect(importFeatureRulesExcel(data, current)).toMatchObject({ rules: [pair], added: 0, updated: 0 })
  expect(XLSX.utils.sheet_to_json(book.Sheets['可用特征'], { header: 1 })).toContainEqual(['rotation', '汽车电机 rotation', 'string', ''])
  expect(XLSX.utils.sheet_to_json(book.Sheets['可用证据'], { header: 1 })).toContainEqual(['auto-evidence'])
  const filled = edit(data, b => {
    XLSX.utils.sheet_add_aoa(b.Sheets['规则'], [['AUTO-NEW', '汽车方向', '取值对应表', 'rotation', 'plate', true, '汽车电机工程依据']], { origin: 'A2' })
    XLSX.utils.sheet_add_aoa(b.Sheets['对应值'], [['AUTO-NEW', '双', '双向']], { origin: 'A2' })
  })
  expect(importFeatureRulesExcel(filled, model()).rules[0]).toMatchObject({ id: 'AUTO-NEW', kind: 'value_mapping', bidirectional: true })
})

it.each([
  ['self mapping', 'E2', 'rotation', '不能相同'],
  ['duplicate rule ID', 'A3', pair.id, '重复'],
  ['missing activation', 'F2', '', 'TRUE'],
  ['missing number', 'L3', '', '数字'],
  ['wrong units', 'J3', 'W', '单位'],
  ['wrong standard factor', 'K3', 2, '系数'],
  ['zero factor', 'K3', 0, '系数'],
  ['out of range decimals', 'M3', 7, '6']
])('rejects %s atomically', (_name, address, value, message) => {
  const current = model([pair, numeric]), before = JSON.stringify(current)
  const data = edit(bytes(current), b => { b.Sheets['规则'][address] = { t: typeof value === 'number' ? 'n' : 's', v: value } })
  expect(() => importFeatureRulesExcel(data, current)).toThrow(String(message))
  expect(JSON.stringify(current)).toBe(before)
})

it('rejects dangling details, unknown evidence, duplicated pairs and existing rule conflicts', () => {
  const original = bytes(model([pair]))
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['对应值']['A2'].v = 'missing' }), model())).toThrow('不在规则表')
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['来源证据']['B2'].v = 'missing' }), model())).toThrow()
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['对应值']['B3'].v = '001'; b.Sheets['对应值']['C3'].v = '=汽车标识' }), model())).toThrow('重复')
  expect(() => importFeatureRulesExcel(original, model([{ ...pair, id: 'AUTO-CONFLICT' }]))).toThrow('派生结果')
})

it('rejects formulas, error cells, wrong headers, missing sheets and mismatched rule detail columns', () => {
  const original = bytes(model([pair]))
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['对应值']['B2'].f = '1+1' }), model())).toThrow('公式')
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['对应值']['B2'] = { t: 'e', v: 7 } }), model())).toThrow('错误单元格')
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['规则']['A1'].v = 'unknown' }), model())).toThrow('表头')
  expect(() => importFeatureRulesExcel(edit(original, b => { delete b.Sheets['适用条件']; b.SheetNames = b.SheetNames.filter(n => n !== '适用条件') }), model())).toThrow('缺少工作表')
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['规则']['I2'] = { t: 's', v: 'kW' } }), model())).toThrow('不使用')
})

it('rejects oversized files and long sheets instead of importing a truncated prefix', () => {
  expect(() => importFeatureRulesExcel(new ArrayBuffer(FEATURE_RULE_FILE_BYTES + 1), model())).toThrow('10 MiB')
  const original = bytes(model([pair]))
  const oversized = edit(original, b => { XLSX.utils.sheet_add_aoa(b.Sheets['对应值'], [['AUTO-ROTATION', '尾行', '不能遗漏']], { origin: `A${FEATURE_RULE_SHEET_ROWS + 2}` }) })
  expect(() => importFeatureRulesExcel(oversized, model())).toThrow('10000')
})

it('applies the model rule limit to the merged result, not just the uploaded rows', () => {
  const current = model(Array.from({ length: 100 }, (_, i) => ({ ...pair, id: `AUTO-${i}`, active: false })))
  expect(() => importFeatureRulesExcel(bytes(model([{ ...pair, active: false }])), current)).toThrow('100')
  expect(current.featureDerivations).toHaveLength(100)
})


it.each(['rotation', 'plate'])('imports a rule when only %s exists and carries missing feature and evidence definitions', key => {
  const current = model()
  current.featureAssignments = current.featureAssignments.filter(a => !['rotation', 'plate'].includes(a.key) || a.key === key)
  current.featureDefinitions = current.featureDefinitions.filter(d => !['rotation', 'plate'].includes(d.key) || d.key === key)
  current.sourceEvidence = []
  const before = JSON.stringify(current), imported = importFeatureRulesExcel(bytes(model([pair])), current)
  expect(imported.model.featureAssignments).toHaveLength(7)
  expect(imported.model.featureDefinitions.find(d => d.key !== key && ['rotation', 'plate'].includes(d.key))?.name).toMatch('汽车电机')
  expect(imported.model.sourceEvidence[0]).toMatchObject({ id: 'auto-evidence', evidenceText: '汽车电机工程依据' })
  expect(superBomModelSchema.parse(imported.model)).toEqual(imported.model)
  expect(JSON.stringify(current)).toBe(before)
  expect(importFeatureRulesExcel(bytes(model([pair])), imported.model)).toMatchObject({ added: 0, updated: 1 })
})
it('rejects an Excel rule with neither endpoint, despite both being listed in available features', () => {
  const current = model()
  current.featureAssignments = current.featureAssignments.filter(a => !['rotation', 'plate'].includes(a.key))
  current.featureDefinitions = current.featureDefinitions.filter(d => !['rotation', 'plate'].includes(d.key))
  expect(() => importFeatureRulesExcel(bytes(model([pair])), current)).toThrow('两端特征都不存在')
})
it('rejects conflicting feature metadata and evidence payloads atomically', () => {
  const original = bytes(model([pair])), current = model()
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['可用特征']['C2'].v = 'number' }), current)).toThrow('冲突')
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['证据内容']['B2'].v = JSON.stringify({ id: 'auto-evidence', sourceType: 'human', evidenceText: '其他依据' }) }), current)).toThrow('冲突')
  expect(() => importFeatureRulesExcel(edit(original, b => { b.Sheets['证据内容']['B2'].f = '1+1' }), current)).toThrow('公式')
})
