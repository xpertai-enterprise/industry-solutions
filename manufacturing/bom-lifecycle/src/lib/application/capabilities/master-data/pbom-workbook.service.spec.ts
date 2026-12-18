import * as XLSX from 'xlsx'
import { PbomWorkbookService } from './pbom-workbook.service'

describe('PbomWorkbookService', () => {
  const service = new PbomWorkbookService()

  it('reads legacy PBOM matching facts from the root remark when the feature sheet is absent', () => {
    const inspection = service.inspect(workbookFile([
      ['结构级别', '编号', '名称', '备注'],
      [0, 'AUTO-MOTOR-001', '汽车驱动电机', '测试场景事实：platform=EV-A；machine_type=traction；bearing_brand=BRAND-A；lead_wire_count=3；circuit_mode=L；role=MOTOR_ROOT'],
      [1, 'CHILD-1', '子件', 'role=STATOR']
    ]))

    expect(inspection.canCommit).toBe(true)
    expect(inspection.features).toEqual([
      expect.objectContaining({ featureKey: 'platform', normalizedValue: 'EV-A', source: 'root_fact' }),
      expect.objectContaining({ featureKey: 'machine_type', normalizedValue: 'traction', source: 'root_fact' }),
      expect.objectContaining({ featureKey: 'bearing_brand', normalizedValue: 'BRAND-A', source: 'root_fact' }),
      expect.objectContaining({ featureKey: 'lead_wire_count', normalizedValue: 3, source: 'root_fact' }),
      expect.objectContaining({ featureKey: 'circuit_mode', normalizedValue: 'L', source: 'root_fact' })
    ])
    expect(inspection.features.some((feature) => feature.featureKey === 'role')).toBe(false)
    expect(inspection.validationIssues).toContainEqual(expect.objectContaining({ code: 'pbom_features_inferred_from_root_fact' }))
    expect(inspection.validationIssues.some((issue) => issue.code === 'pbom_features_missing')).toBe(false)
  })

  it('keeps explicit feature sheet values authoritative and only supplements missing keys', () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['结构级别', '编号', '名称', '备注'],
      [0, 'AUTO-MOTOR-002', '汽车驱动电机', 'platform=EV-B；machine_type=traction']
    ]), '标准PBOM')
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['特征编码', '特征名称', '规范值', '单位'],
      ['platform', '平台', 'EV-A', '']
    ]), 'PBOM特征')

    const inspection = service.inspect({
      buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
      originalname: 'standard-pbom.xlsx'
    })

    expect(inspection.features).toEqual([
      expect.objectContaining({ featureKey: 'platform', normalizedValue: 'EV-A', source: 'feature_sheet' }),
      expect.objectContaining({ featureKey: 'machine_type', normalizedValue: 'traction', source: 'root_fact' })
    ])
  })

  it('preserves separately sourced raw attributes without treating them as mapped features', () => {
    const inspection = service.inspect(workbookFile([
      ['结构级别', '编号', '名称', '属性'],
      [0, 'AUTO-MOTOR-001', '汽车驱动电机', JSON.stringify({ paint_color: 'RAL7035', rated_power: 150, rated_power_unit: 'kW' })]
    ]))
    expect(inspection.canCommit).toBe(true)
    expect(inspection.nodes[0].attributes.paint_color).toBe('RAL7035')
    expect(inspection.features).toEqual([])
    expect(service.inspect(workbookFile([['结构级别', '编号', '属性'], [0, 'AUTO-MOTOR-001', '[150]']])).canCommit).toBe(false)
  })

  it('generates a raw structure template with no prefilled features', () => {
    const created = service.createTemplate('zh-Hans')
    const workbook = XLSX.read(created.buffer, { type: 'buffer' })

    expect(workbook.SheetNames).toEqual(['标准PBOM', 'PBOM特征', '填写说明', '导入配置'])
    expect(XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['PBOM特征'], { header: 1 })[0])
      .toEqual(['特征编码', '特征名称', '规范值', '单位'])
    expect(service.inspect(created)).toMatchObject({ canCommit: true, importMode: 'structure_only', features: [] })
  })

  it('preserves original text, source rows and unknown units without inferring remark features', () => {
    const file = rawFile()
    const parsed = service.inspect(file)
    expect(parsed).toMatchObject({ canCommit: true, importMode: 'structure_only', features: [] })
    expect(parsed.nodes[0]).toMatchObject({ unit: 'UNKNOWN', remark: 'rated_power=75', attributes: { sourceRawText: '额定输出功率 75 kW', pbomImportMode: 'structure_only' } })
    expect(parsed.nodes[1]).toMatchObject({ nodeKey: '4:AUTO-SENSOR', parentNodeKey: '2:AUTO-MOTOR', quantity: 0.125, unit: 'UNKNOWN' })
  })
  it.each(['features', 'schema', 'quantity'] as const)('rejects invalid raw import %s without extracting facts', problem => {
    const workbook = XLSX.read(rawFile().buffer, { type: 'buffer' })
    if (problem === 'features') XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['特征编码', '规范值'], ['rated_power', 75]]), 'PBOM特征')
    if (problem === 'schema') workbook.Sheets['导入配置'].B1.v = 'unknown-profile'
    if (problem === 'quantity') delete workbook.Sheets['标准PBOM'].D2
    const parsed = service.inspect({ buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) })
    expect(parsed.canCommit).toBe(false)
    expect(parsed.features).toEqual([])
  })
})

function rawFile() {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['结构级别', '编号', '名称', '数量', '备注', '原始信息'],
    [0, 'AUTO-MOTOR', '汽车驱动电机', 1, 'rated_power=75', '额定输出功率 75 kW'],
    [], [1, 'AUTO-SENSOR', '汽车组件', 0.125]
  ]), '标准PBOM')
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['schema', 'pbom-raw-structure-v1']]), '导入配置')
  return { buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer }
}

function workbookFile(rows: unknown[][]) {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), '标准PBOM')
  return {
    buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    originalname: 'legacy-pbom.xlsx'
  }
}
