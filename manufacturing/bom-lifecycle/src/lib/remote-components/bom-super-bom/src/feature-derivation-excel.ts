import * as XLSX from 'xlsx'
import { featureDerivationSchema, isBidirectional, type FeatureDerivation } from '../../../domain/feature-derivation'
import { prepareFeatureRuleImport, type ImportFeatureHint } from '../../../domain/feature-rule-import'
import { getSuperBomFeatures, superBomFeatureDefinitionSchema, superBomSourceEvidenceSchema, type SuperBomModel } from '../../../domain/super-bom-model'

export const FEATURE_RULE_FILE_BYTES = 10 * 1024 * 1024
export const FEATURE_RULE_SHEET_ROWS = 10_000
const columns = {
  '规则': ['规则编码', '规则名称', '映射方式', '特征A编码', '特征B编码', '启用', '规则依据', '提示词', 'A单位', 'B单位', '换算系数', '偏移量', 'B小数位数', 'A小数位数', '历史换算方向', '历史马力单位', '历史功率单位', '适用条件已配置'],
  '对应值': ['规则编码', 'A的值', 'B的值'],
  '适用条件': ['规则编码', '条件序号', '特征编码', '运算符', '条件值'],
  '来源证据': ['规则编码', '证据编码'],
  '可用特征': ['特征编码', '特征名称', '类型', '单位'],
  '证据内容': ['证据编码', '内容JSON']
} as const
type SheetName = keyof typeof columns
type Cell = string | number | boolean
type Row = { values: Cell[]; number: number }
const kinds = { value_mapping: '取值对应表', numeric_mapping: '数值换算', rotation_plate: '历史单向取值', horsepower_power: '历史单向功率' }
const blank = (value: unknown) => value === '' || value === null || value === undefined
const string = (value: unknown) => String(value ?? '').trim()
const fail = (sheet: string, row: number, message: string): never => { throw new Error(`${sheet} 第 ${row} 行：${message}`) }

function addSheet(book: XLSX.WorkBook, name: string, rows: Cell[][]) {
  if (name in columns && rows.length > FEATURE_RULE_SHEET_ROWS + 1) throw new Error(`${name} 超过 ${FEATURE_RULE_SHEET_ROWS} 行，请分批处理`)
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  sheet['!cols'] = rows[0].map(() => ({ wch: 24 }))
  XLSX.utils.book_append_sheet(book, sheet, name)
}

export function exportFeatureRulesExcel(model: SuperBomModel, template = false): Uint8Array {
  const book = XLSX.utils.book_new()
  const rules = template ? [] : model.featureDerivations ?? []
  const pairs: Cell[][] = [], conditions: Cell[][] = [], evidence: Cell[][] = []
  const rows = rules.map(rule => {
    if (rule.kind === 'value_mapping' || rule.kind === 'rotation_plate') rule.mappings.forEach(pair => pairs.push([rule.id, pair.from, pair.to]))
    rule.applicability?.all.forEach((term, index) => {
      const values = Array.isArray(term.value) ? term.value : [term.value ?? '']
      values.forEach(value => conditions.push([rule.id, index + 1, term.featureKey, term.operator, value]))
    })
    rule.evidenceIds.forEach(id => evidence.push([rule.id, id]))
    return [rule.id, rule.name, kinds[rule.kind], rule.sourceAssignmentRef, rule.targetAssignmentRef, rule.active, rule.rationale,
      isBidirectional(rule) ? rule.prompt ?? '' : '',
      rule.kind === 'numeric_mapping' ? rule.sourceUnit : '', rule.kind === 'numeric_mapping' ? rule.targetUnit : '',
      rule.kind === 'numeric_mapping' ? rule.factor : '', rule.kind === 'numeric_mapping' ? rule.offset : '',
      rule.kind === 'numeric_mapping' || rule.kind === 'horsepower_power' ? rule.decimals : '',
      rule.kind === 'numeric_mapping' ? rule.reverseDecimals : '',
      rule.kind === 'horsepower_power' ? rule.direction : '', rule.kind === 'horsepower_power' ? rule.horsepowerUnit : '',
      rule.kind === 'horsepower_power' ? rule.powerUnit : '', Boolean(rule.applicability)]
  })
  addSheet(book, '规则', [[...columns['规则']], ...rows])
  addSheet(book, '对应值', [[...columns['对应值']], ...pairs])
  addSheet(book, '适用条件', [[...columns['适用条件']], ...conditions])
  addSheet(book, '来源证据', [[...columns['来源证据']], ...evidence])
  addSheet(book, '可用特征', [[...columns['可用特征']], ...getSuperBomFeatures(model).filter(f => f.ownerKind === 'root').map(f => [f.key, f.name, f.valueType, f.unit ?? ''])])
  const referencedEvidence = new Set(rules.flatMap(rule => rule.evidenceIds))
  addSheet(book, '证据内容', [[...columns['证据内容']], ...model.sourceEvidence.filter(e => referencedEvidence.has(e.id)).map(e => [e.id, JSON.stringify(e)])])
  addSheet(book, '可用证据', [['证据编码'], ...model.sourceEvidence.map(item => [item.id])])
  addSheet(book, '填写说明', [
    ['项目', '说明'],
    ['导入范围', '读取规则、对应值、适用条件、来源证据；可用特征提供缺失端的名称、类型与单位，证据内容提供引用依据。保留表名和表头。'],
    ['合并方式', '规则编码必填且唯一。同编码更新、新编码追加，未出现在文件中的规则保留。整份通过校验后才加入当前草稿，仍需保存模型并人工发布。'],
    ['规则必填', '规则编码、规则名称、映射方式、特征A编码、特征B编码、启用、规则依据。双向规则至少一端已存在，缺失端自动补建；单向规则来源端必须存在。可用特征表可填写缺失端名称、类型、单位；未提供名称时使用编码。已有定义不覆盖。'],
    ['映射方式', '填写“取值对应表”或“数值换算”（也支持 value_mapping / numeric_mapping）。历史单向类型用于原样导回，不能随意改成双向。'],
    ['启用', '填写 TRUE / FALSE 或 是 / 否，不能为空。'],
    ['取值对应表', '对应值表中每行填写一对 A、B 值；多对值重复规则编码。每条规则最多 100 对。数字填数字，布尔填 TRUE/FALSE，文本或 001 等编码设为文本格式。'],
    ['数值换算', '填写 A单位、B单位、换算系数、偏移量、B小数位数、A小数位数；B = A × 系数 + 偏移量。系数非零，小数位数为 0–6。零必须明确填写。'],
    ['标准单位', 'PS → kW：系数 0.7354988，偏移量 0。hp → kW：系数 0.7456999，偏移量 0。标准单位系数沿用系统校验。'],
    ['适用条件', '可选，所有条件都要满足。条件序号从 1 开始连续排列；eq 等于、in 属于、gte 大于等于、lte 小于等于、exists 有值。'],
    ['条件值', 'in 的每个候选值占一行，重复同一条件序号、特征编码和运算符；exists 留空。gte/lte 填数字，其余类型与特征一致。'],
    ['适用条件已配置', '导出兼容字段，一般留空即可；存在条件明细时自动识别，TRUE 且无明细表示不限制适用范围。'],
    ['来源证据', '可选，每行一条证据编码；不在当前模型中的依据须在证据内容表提供完整内容JSON。不得只编造编号；同编号不同内容拒绝导入。'],
    ['限制', 'Excel 文件最大 10 MiB，每张数据表最多 10000 行，模型最多 100 条规则。超限、公式或错误单元格会拒绝整个文件，不截断导入。'],
    ['示例（不导入）', '汽车电机方向：规则编码 AUTO-ROTATION；取值对应表；A=rotation，B=plate；对应值“双”→“双向”；启用 TRUE；依据“汽车电机方向标识规范”。请替换为当前版本真实特征编码。'],
    ['可选字段', '提示词、条件和来源证据留空表示该规则无这些内容；更新同编码规则时也会清空这些字段。']
  ])
  const bytes = new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }))
  if (bytes.byteLength > FEATURE_RULE_FILE_BYTES) throw new Error('导出文件超过 10 MiB，请分批处理')
  return bytes
}

function readRows(book: XLSX.WorkBook, name: SheetName): Row[] {
  const sheet = book.Sheets[name]
  if (!sheet) throw new Error(`缺少工作表：${name}，请使用下载的模板`)
  const range = XLSX.utils.decode_range(sheet['!fullref'] ?? sheet['!ref'] ?? 'A1')
  if (range.e.r > FEATURE_RULE_SHEET_ROWS) throw new Error(`${name} 最多 ${FEATURE_RULE_SHEET_ROWS} 行，不会截断导入`)
  for (const [address, cell] of Object.entries(sheet)) {
    if (!address.startsWith('!') && (cell.f || cell.t === 'e')) throw new Error(`${name} ${address}：不支持公式或错误单元格，请粘贴实际值`)
  }
  const all = XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, defval: '', raw: true, blankrows: true, range: 0 })
  const header = all[0] ?? []
  if (columns[name].some((value, index) => header[index] !== value) || header.slice(columns[name].length).some(value => !blank(value))) throw new Error(`${name} 表头不匹配，请使用下载的模板`)
  return all.slice(1).map((values, index) => ({ values, number: index + 2 })).filter(row => row.values.some(value => !blank(value)))
    .map(row => {
      if (row.values.slice(columns[name].length).some(value => !blank(value))) fail(name, row.number, '存在未识别的数据列')
      return row
    })
}

function bool(value: unknown, row: number): boolean {
  if (value === true || ['true', '是'].includes(string(value).toLowerCase())) return true
  if (value === false || ['false', '否'].includes(string(value).toLowerCase())) return false
  return fail('规则', row, '启用 / 适用条件已配置必须填写 TRUE 或 FALSE')
}
function number(value: unknown, row: number): number {
  if (!blank(value) && typeof value !== 'boolean' && string(value) && Number.isFinite(Number(value))) return Number(value)
  return fail('规则', row, '数值换算字段必须填写有效数字，零也需要明确填写')
}

export function importFeatureRulesExcel(bytes: ArrayBuffer, current: SuperBomModel): { rules: FeatureDerivation[]; model: SuperBomModel; added: number; updated: number } {
  if (bytes.byteLength > FEATURE_RULE_FILE_BYTES) throw new Error('文件超过 10 MiB，请分批导入')
  const book = XLSX.read(bytes, { type: 'array', sheetRows: FEATURE_RULE_SHEET_ROWS + 2 })
  const ruleRows = readRows(book, '规则')
  const ids = new Set<string>()
  for (const row of ruleRows) {
    const id = string(row.values[0])
    if (!id || ids.has(id)) fail('规则', row.number, '规则编码不能为空或重复')
    ids.add(id)
  }
  const details = (name: SheetName) => {
    const groups = new Map<string, Row[]>()
    for (const row of readRows(book, name)) {
      const id = string(row.values[0])
      if (!ids.has(id)) fail(name, row.number, `规则编码 ${id || '（空）'} 不在规则表中`)
      groups.set(id, [...groups.get(id) ?? [], row])
    }
    return groups
  }
  const pairs = details('对应值'), conditions = details('适用条件'), evidence = details('来源证据')
  const imported = ruleRows.map(({ values: r, number: row }) => {
    const id = string(r[0]), kind = Object.entries(kinds).find(([key, label]) => r[2] === key || r[2] === label)?.[0]
    if (!kind) fail('规则', row, '映射方式无效')
    const terms: NonNullable<FeatureDerivation['applicability']>['all'] = []
    for (const { values: c, number: line } of conditions.get(id) ?? []) {
      const index = Number(c[1]) - 1, operator = string(c[3]), featureKey = string(c[2])
      if (!Number.isInteger(index) || index < 0 || index > terms.length) fail('适用条件', line, '条件序号必须从 1 开始连续排列')
      const value = c[4] ?? ''
      const existing = terms[index]
      if (existing) {
        if (operator !== 'in' || existing.operator !== operator || existing.featureKey !== featureKey || !Array.isArray(existing.value)) fail('适用条件', line, '仅 in 条件可用相同序号填写多个值，特征和运算符必须一致')
        ;(existing.value as Cell[]).push(value)
      } else {
        if (operator === 'exists' && !blank(value)) fail('适用条件', line, 'exists 条件不填写条件值')
        terms.push({ featureKey, operator: operator as typeof terms[number]['operator'], ...(operator === 'exists' ? {} : { value: operator === 'in' ? [value] : value }) })
      }
    }
    const configured = !blank(r[17]) && bool(r[17], row)
    const common = { id, name: string(r[1]), kind, sourceAssignmentRef: string(r[3]), targetAssignmentRef: string(r[4]), active: bool(r[5], row), rationale: string(r[6]),
      evidenceIds: (evidence.get(id) ?? []).map(item => string(item.values[1])),
      ...(terms.length || configured ? { applicability: { all: terms } } : {}) }
    const modern = kind === 'value_mapping' || kind === 'numeric_mapping'
    if (!modern && !blank(r[7])) fail('规则', row, '历史单向规则不支持提示词')
    const data: Record<string, unknown> = { ...common, ...(modern ? { bidirectional: true, ...(!blank(r[7]) ? { prompt: string(r[7]) } : {}) } : {}) }
    const allowed = kind === 'numeric_mapping' ? [8, 9, 10, 11, 12, 13] : kind === 'horsepower_power' ? [12, 14, 15, 16] : []
    for (let i = 8; i <= 16; i++) if (!allowed.includes(i) && !blank(r[i])) fail('规则', row, `当前映射方式不使用“${columns['规则'][i]}”`)
    if (kind === 'value_mapping' || kind === 'rotation_plate') data['mappings'] = (pairs.get(id) ?? []).map(pair => ({ from: pair.values[1] ?? '', to: pair.values[2] ?? '' }))
    else {
      if (pairs.has(id)) fail('规则', row, '数值换算不能同时填写对应值表')
      if (kind === 'numeric_mapping') Object.assign(data, { sourceUnit: string(r[8]), targetUnit: string(r[9]), factor: number(r[10], row), offset: number(r[11], row), decimals: number(r[12], row), reverseDecimals: number(r[13], row) })
      else Object.assign(data, { decimals: number(r[12], row), direction: string(r[14]), horsepowerUnit: string(r[15]), powerUnit: string(r[16]) })
    }
    const result = featureDerivationSchema.safeParse(data)
    if (!result.success) return fail('规则', row, result.error.issues.map(issue => `${issue.path.join('.')}：${issue.message}`).join('；'))
    return result.data
  })
  const rules = [...current.featureDerivations ?? []]
  let added = 0, updated = 0
  for (const rule of imported) {
    const index = rules.findIndex(item => item.id === rule.id)
    if (index < 0) { rules.push(rule); added++ } else { rules[index] = rule; updated++ }
  }
  const referencedFeatures = new Set(imported.flatMap(rule => [rule.sourceAssignmentRef, rule.targetAssignmentRef]))
  const features: ImportFeatureHint[] = [], dependencyEvidence: SuperBomModel['sourceEvidence'] = []
  if (book.Sheets['可用特征']) for (const row of readRows(book, '可用特征')) {
    const [key, name, valueType, unit] = row.values.map(string)
    if (!referencedFeatures.has(key)) continue
    if (features.some(f => f.key === key)) fail('可用特征', row.number, '特征编码重复')
    const hint = superBomFeatureDefinitionSchema.pick({ key: true, name: true, valueType: true, unit: true }).safeParse({ key, name, valueType, ...(unit ? { unit } : {}) })
    if (!hint.success) fail('可用特征', row.number, '特征名称、类型或单位无效')
    features.push(hint.data!)
  }
  if (book.Sheets['证据内容']) for (const row of readRows(book, '证据内容')) {
    const id = string(row.values[0])
    if (dependencyEvidence.some(e => e.id === id)) fail('证据内容', row.number, '证据编码重复')
    let raw: unknown
    try { raw = JSON.parse(string(row.values[1])) } catch { fail('证据内容', row.number, '内容JSON无效') }
    const evidence = superBomSourceEvidenceSchema.safeParse(raw)
    if (!evidence.success || evidence.data.id !== id) fail('证据内容', row.number, '证据内容不完整或编码不一致')
    dependencyEvidence.push(evidence.data!)
  }
  try {
    const model = prepareFeatureRuleImport({ ...current, featureDerivations: rules }, { features, evidence: dependencyEvidence })
    return { rules: model.featureDerivations ?? [], model, added, updated }
  } catch (error) {
    if (error instanceof Error && 'issues' in error) throw new Error((error as { issues: { message: string }[] }).issues.map(issue => issue.message).join('；'))
    throw error
  }
}
