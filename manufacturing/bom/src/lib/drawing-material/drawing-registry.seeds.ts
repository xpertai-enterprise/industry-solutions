import type { DrawingAttributeSeed, DrawingCategorySeed } from './drawing-material.types'
import type { DrawingOutputColumnMapping } from './drawing-material.entities'

const commonAttributes: DrawingAttributeSeed[] = [
  attribute('material_no', '物料编码', 'string', true, ['物料', '物料号', '物料编码']),
  attribute('material_description', '物料描述', 'string', false, ['物料描述', '描述']),
  attribute('drawing_no', '图号', 'string', false, ['图样代号', '零件号', '产品图号']),
  attribute('drawing_revision', '图纸版本', 'string', true, ['版本', '版次', 'REV', 'revision']),
  attribute('material_name', '物料名称', 'string', false, ['名称', '零件名称']),
  attribute('quantity', '数量', 'number', false, ['QTY', '数量']),
  attribute('general_tolerance', '未注公差', 'tolerance', false, ['未注尺寸公差', '一般公差']),
  attribute('tolerance_standard', '公差标准', 'string', false, ['标准公差', '尺寸公差标准']),
  attribute('rohs_compliant', 'RoHS', 'boolean', false, ['ROHS', '环保要求']),
  attribute('notes', '图纸备注', 'list', false, ['备注', '技术要求'])
]

const shockRingAttributes: DrawingAttributeSeed[] = [
  ...commonAttributes,
  attribute('has_hole', '有无孔', 'boolean', true, ['有孔', '通孔', '无孔']),
  attribute('inner_diameter', '内径', 'dimension', false, ['ID', '内孔', '孔径'], 'mm'),
  attribute('outer_diameter', '总外径', 'dimension', true, ['OD', '最大外径', '外径（总）', '外径'], 'mm'),
  attribute('secondary_outer_diameter', '次外径', 'dimension', false, ['外径2', '台阶外径'], 'mm'),
  attribute('has_rib', '是否带筋', 'boolean', true, ['带筋', '筋位', '加强筋']),
  attribute('total_height', '总高', 'dimension', true, ['高度（总）', '总高度', 'H'], 'mm'),
  attribute('secondary_height', '次高', 'dimension', false, ['高度2', '台阶高'], 'mm'),
  attribute('series', '系列', 'enum', false, ['产品系列']),
  {
    ...attribute('hardness', '硬度', 'object', true, ['邵氏硬度', 'HA', 'Shore A']),
    rules: [
      { type: 'compare', left: 'hardness.value', operator: 'gte', right: 0, message: '硬度不得小于 0' },
      { type: 'compare', left: 'hardness.value', operator: 'lte', right: 100, message: '硬度不得大于 100' }
    ]
  },
  {
    ...attribute('hardness_scale', '硬度标尺', 'enum', false, ['邵氏A', 'Shore A', 'HA']),
    enumValues: [{ code: 'shore_a', labels: ['shore a', '邵氏a', '邵a', 'ha'] }]
  },
  {
    ...attribute('material', '材料', 'enum', true, ['材质', '胶料']),
    enumValues: [
      { code: 'cr', labels: ['氯丁', '氯丁橡胶', 'cr'] },
      { code: 'nbr', labels: ['丁腈', '丁腈橡胶', 'nbr'] },
      { code: 'epdm', labels: ['三元乙丙', 'epdm'] },
      { code: 'silicone', labels: ['硅胶', '硅橡胶', 'silicone'] }
    ]
  },
  attribute('compound_grade', '胶料牌号', 'string', false, ['配方', '胶料牌号']),
  {
    ...attribute('color', '颜色', 'enum', true, ['色泽']),
    enumValues: [
      { code: 'black', labels: ['黑', '黑色', 'bk'] },
      { code: 'white', labels: ['白', '白色', 'wh'] },
      { code: 'red', labels: ['红', '红色', 'rd'] }
    ]
  },
  attribute('marking', '标记', 'string', false, ['标识', '字样', '定位指针']),
  attribute('surface_requirement', '表面要求', 'list', false, ['表面', '外观']),
  attribute('aging_requirement', '老化要求', 'object', false, ['老化', '热老化'])
]

const leadWireAttributes: DrawingAttributeSeed[] = [
  ...commonAttributes,
  {
    ...attribute('control_mode', '有控无控', 'enum', true, ['控制方式', '有控', '无控']),
    enumValues: [
      { code: 'controlled', labels: ['有控', '带控制'] },
      { code: 'uncontrolled', labels: ['无控', '不带控制'] }
    ]
  },
  attribute('has_magnetic_ring', '带磁环', 'boolean', false, ['磁环', '磁环组件', '无磁环']),
  attribute('wiring_sequence', '线序', 'list', true, ['接线顺序', 'PIN定义', '线序表']),
  attribute('wire.supplier', '引线供应商', 'string', false, ['导线厂家', '线材供应商']),
  attribute('wire.specification', '引线规格', 'object', true, ['线规', '导线规格', '引线规格']),
  attribute('wire.voltage_rating', '额定电压', 'dimension', false, ['电压等级'], 'V'),
  attribute('wire.total_length', '引线总长', 'dimension', true, ['L', '不带插件长度', '总长'], 'mm'),
  attribute('wire.length_tolerance', '总长公差', 'tolerance', false, ['L公差', '引线长度公差'], 'mm'),
  attribute('wire.special_requirement', '引线特殊要求', 'list', false, ['剥皮', '沾锡', '印字']),
  attribute('magnetic_ring.model', '磁环型号', 'string', false, ['磁环规格', '磁环型号']),
  ...componentAttributes('sleeve', '套管', [
    ['brand', '品牌', 'string', undefined],
    ['material', '材料', 'string', undefined],
    ['length', '长度', 'dimension', 'mm'],
    ['length_tolerance', '长度公差', 'tolerance', 'mm'],
    ['diameter', '直径', 'dimension', 'mm'],
    ['thickness', '厚度', 'dimension', 'mm'],
    ['color', '颜色', 'string', undefined],
    ['special_requirement', '特殊要求', 'list', undefined]
  ]),
  ...componentAttributes('segment', '尺寸段', [
    ['label', '标识', 'string', undefined],
    ['length', '长度', 'dimension', 'mm'],
    ['tolerance', '公差', 'tolerance', 'mm']
  ]),
  ...componentAttributes('cable_tie', '扎带', [
    ['quantity', '数量', 'number', undefined],
    ['material', '材质', 'string', undefined],
    ['color', '颜色', 'string', undefined],
    ['manufacturer', '厂家', 'string', undefined],
    ['model', '型号', 'string', undefined]
  ]),
  ...componentAttributes('rubber_band', '橡皮筋', [
    ['quantity', '数量', 'number', undefined],
    ['material', '材质', 'string', undefined],
    ['color', '颜色', 'string', undefined]
  ]),
  ...componentAttributes('connector', '连接器', [
    ['manufacturer', '厂家', 'string', undefined],
    ['model', '型号', 'string', undefined],
    ['color', '颜色', 'string', undefined],
    ['pin_count', '位数', 'number', undefined],
    ['wiring_sequence', '线序', 'list', undefined]
  ]),
  ...componentAttributes('terminal', '端子', [
    ['manufacturer', '厂家', 'string', undefined],
    ['model', '型号', 'string', undefined],
    ['material', '材料', 'string', undefined],
    ['plating', '镀层', 'string', undefined],
    ['wire_range', '适用线径', 'string', undefined],
    ['quantity', '数量', 'number', undefined]
  ]),
  ...componentAttributes('lock_plate', '锁扣/锁片', [
    ['manufacturer', '厂家', 'string', undefined],
    ['model', '型号', 'string', undefined],
    ['color', '颜色', 'string', undefined],
    ['quantity', '数量', 'number', undefined]
  ])
]

const motorAssemblyBomAttributes: DrawingAttributeSeed[] = [
  ...commonAttributes,
  attribute('product_model', '产品型号', 'string', false, ['型号', '机型', 'MODEL', 'TYPE']),
  attribute('rated_output', '额定输出', 'string', false, ['RATED OUTPUT', '额定功率', '功率']),
  attribute('rated_voltage', '额定电压', 'string', false, ['RATED VOLTAGE', '电压']),
  attribute('rated_speed', '额定转速', 'string', false, ['RATED SPEED', '转速']),
  attribute('insulation_class', '绝缘等级', 'string', false, ['INSULATION CLASS', '绝缘等级']),
  attribute('protection_grade', '防护等级', 'string', false, ['PROTECTION', 'IP等级']),
  attribute(
    'bom_item',
    '零部件明细项',
    'object',
    false,
    ['PARTS LIST', 'BOM', '零部件明细', '部品表'],
    undefined,
    'bom_item'
  )
]

const motorWiringNameplateAttributes: DrawingAttributeSeed[] = [
  attribute('lead_wire_count', '有效引线数量', 'number', false, ['引线数量', '有效引线数', '接线数量']),
  {
    ...attribute('circuit_mode', '线路模式', 'enum', false, ['线路模式', '接线模式', 'L型', 'D型', 'S型']),
    enumValues: [
      { code: 'L', labels: ['L', 'L型', '3L'] },
      { code: 'D', labels: ['D', 'D型', '5D'] },
      { code: 'S', labels: ['S', 'S型'] }
    ]
  },
  attribute('effective_terminal_positions', '有效端子位置', 'list', false, ['有效端子', '接线端子位置']),
  ...componentAttributes('connector', '连接器', [
    ['pin_count', '位数', 'number', undefined],
    ['wiring_sequence', '线序', 'list', undefined]
  ]),
  ...componentAttributes('terminal', '端子', [
    ['position', '位置', 'number', undefined],
    ['color', '引线颜色', 'string', undefined],
    ['function', '功能', 'string', undefined],
    ['wire_present', '是否有引线', 'boolean', undefined]
  ]),
  {
    ...attribute('insulation_class', '绝缘等级', 'enum', false, ['绝缘等级', 'INS.CL.', 'INSULATION CLASS']),
    enumValues: [
      { code: 'B', labels: ['B', 'B级', 'CLASS B'] },
      { code: 'F', labels: ['F', 'F级', 'CLASS F'] },
      { code: 'H', labels: ['H', 'H级', 'CLASS H'] }
    ]
  },
  attribute('pole_count', '极数', 'string', false, ['极数', 'POLES', 'P']),
  attribute('rated_power', '额定功率', 'dimension', false, ['功率', 'RATED POWER', 'OUTPUT'], 'W'),
  attribute('rated_voltage', '额定电压', 'dimension', false, ['电压', 'RATED VOLTAGE', 'VOLTAGE'], 'V'),
  attribute('rated_speed', '额定转速', 'dimension', false, ['转速', 'RATED SPEED', 'SPEED'], 'rpm'),
  attribute('protection_grade', '防护等级', 'string', false, ['防护等级', 'IP等级', 'PROTECTION']),
  attribute('duty_type', '工作制', 'string', false, ['工作制', 'DUTY', 'RATING'])
]

export const DRAWING_CATEGORY_SEEDS: DrawingCategorySeed[] = [
  {
    code: 'shock_absorbing_ring',
    name: '减震圈',
    purpose: 'material_standardization',
    version: '1.0.0',
    classificationHints: ['减震圈', '橡胶圈', '橡胶件', '内径', '外径', '硬度', 'Shore A'],
    attributes: withImageGuidance('shock_absorbing_ring', shockRingAttributes)
  },
  {
    code: 'lead_wire_assembly',
    name: '引出线组件',
    purpose: 'material_standardization',
    version: '1.0.0',
    classificationHints: ['引出线', '线束', '线序', '连接器', '端子', '套管', '扎带'],
    attributes: withImageGuidance('lead_wire_assembly', leadWireAttributes)
  },
  {
    code: 'motor_assembly_bom',
    name: '电机总成物料清单',
    purpose: 'quotation_support',
    version: '1.0.0',
    classificationHints: ['CAD/BOM', 'PARTS LIST', '部品', '电机总成', '报价用', 'MOTOR'],
    attributes: withImageGuidance('motor_assembly_bom', motorAssemblyBomAttributes)
  },
  {
    code: 'motor_wiring_nameplate',
    name: '电机端子接线与铭牌资料',
    purpose: 'quotation_support',
    version: '1.0.0',
    classificationHints: ['端子标号', '引线颜色', '接线表', '铭牌', '额定电压', '绝缘等级'],
    attributes: withImageGuidance('motor_wiring_nameplate', motorWiringNameplateAttributes)
  }
]

export const SHOCK_RING_EXCEL_COLUMNS: DrawingOutputColumnMapping[] = [
  column('A', '物料', 'material_no'),
  column('B', '物料描述', 'material_description'),
  externalColumn('C', '工厂', 'factory'),
  externalColumn('D', '负责人', 'owner'),
  column('E', '图纸版本', 'drawing_revision'),
  column('F', '有无孔', 'has_hole', 'boolean_cn'),
  column('G', '内径', 'inner_diameter', 'dimension'),
  column('H', '外径（总）', 'outer_diameter', 'dimension'),
  column('I', '外径2（注意方向）', 'secondary_outer_diameter', 'dimension'),
  column('J', '是否带筋', 'has_rib', 'boolean_cn'),
  column('K', '高度（总）', 'total_height', 'dimension'),
  column('L', '高度2（注意方向）', 'secondary_height', 'dimension'),
  column('M', '系列', 'series'),
  column('N', '硬度', 'hardness'),
  column('O', '材质', 'material'),
  column('P', '颜色', 'color'),
  column('Q', '备注(如带定位指针等）', 'notes', 'joined_notes'),
  externalColumn('R', '创建时间', 'createdAt')
]

const leadHeaders = [
  '物料编码',
  '物料描述',
  '图纸版本',
  '有控无控',
  '带磁环',
  '线序（连接器1）',
  '线序（连接器2）',
  '引线材料供应商',
  '备注',
  '引线规格',
  '特殊要求',
  '引线L（不带插件）',
  '公差',
  '套管品牌',
  '特殊要求',
  '套管L1',
  '套管L1公差',
  '套管材料1',
  '套管直径1',
  '套管厚度1',
  '套管颜色1',
  '套管L2',
  '套管L2公差',
  '套管材料2',
  '套管直径2',
  '套管厚度2',
  '套管颜色2',
  '套管材料3',
  '套管L3',
  '套管L3公差',
  '套管直径3',
  '套管厚度3',
  '套管颜色3',
  '套管材料4',
  '套管L4',
  '套管L4公差',
  '套管直径4',
  '套管厚度4',
  '套管颜色4',
  'A',
  'B',
  'C',
  'D',
  'D公差',
  'E',
  'E公差',
  '扎带数1',
  '扎带材质1',
  '扎带颜色1',
  '厂家',
  '扎带数2',
  '扎带材质2',
  '扎带颜色2',
  '厂家',
  '橡皮筋数',
  '颜色',
  '连接器（厂家1）',
  '接线盒、塑壳、插件（连接器）1',
  '颜色1',
  '',
  '连接器（厂家2）',
  '接线盒、塑壳、插件（连接器）2',
  '颜色2',
  '连接器（厂家3）',
  '接线盒、塑壳、插件（连接器）3',
  '颜色3',
  '连接器（厂家4）',
  '接线盒、塑壳、插件（连接器）4',
  '颜色4',
  '连接器（厂家5）',
  '接线盒、塑壳、插件（连接器）5',
  '颜色5',
  '连接器（厂家6）',
  '接线盒、塑壳、插件（连接器）6',
  '颜色6',
  '端子1厂家',
  '端子1型号',
  '',
  '端子2厂家',
  '端子2型号',
  '端子3型号',
  '端子3厂家',
  '端子4厂家',
  '端子4型号',
  '端子5厂家',
  '端子5型号',
  '端子6厂家',
  '端子6型号',
  '锁扣、锁片(厂家1)',
  '锁扣、锁片（保持器）1',
  '颜色',
  '锁扣、锁片(厂家2)',
  '锁扣、锁片（保持器）2',
  '颜色',
  '锁扣、锁片(厂家3)',
  '锁扣、锁片（保持器）3',
  '颜色',
  '备注',
  '备注'
]

export const LEAD_WIRE_EXCEL_COLUMNS: DrawingOutputColumnMapping[] = leadHeaders.map((header, index) => ({
  column: excelColumn(index + 1),
  header,
  ...leadWireColumnSource(index + 1)
}))

function attribute(
  code: string,
  label: string,
  valueType: DrawingAttributeSeed['valueType'],
  required: boolean,
  aliases: string[],
  defaultUnit?: string,
  componentType?: string
): DrawingAttributeSeed {
  return { code, label, valueType, required, aliases, defaultUnit, componentType }
}

function withImageGuidance(
  categoryCode: DrawingCategorySeed['code'],
  attributes: DrawingAttributeSeed[]
): DrawingAttributeSeed[] {
  return attributes.map((definition) => ({
    ...definition,
    ...imageGuidance(categoryCode, definition)
  }))
}

function imageGuidance(
  categoryCode: DrawingCategorySeed['code'],
  definition: DrawingAttributeSeed
): Pick<DrawingAttributeSeed, 'preciseLocation' | 'imageLookupMethod'> {
  const code = definition.code
  const titleLocations: { [code: string]: string } = {
    material_no: 'upright 页标题栏中标注“物料号、料号、MATERIAL NO. 或 PART CODE”的值格',
    material_description: 'upright 页标题栏或零部件明细栏中的物料描述/Description 值格',
    drawing_no: 'upright 页右下或侧边标题栏中标注图号、Drawing No.、Drawing Mark 的值格',
    drawing_revision: 'upright 页标题栏中紧邻 Version、Revision、版本或版次标签的值格',
    material_name: 'upright 页标题栏中的名称、Description 或零件名称值格'
  }
  if (titleLocations[code]) {
    return {
      preciseLocation: titleLocations[code],
      imageLookupMethod:
        '查看 title 裁剪，先定位明确的字段标签，再只读取同一单元格或同一行对应的印刷值；不要使用文件名、修订记录序号或相邻公差基准。'
    }
  }
  if (code === 'notes' || code === 'rohs_compliant' || code === 'general_tolerance' || code === 'tolerance_standard') {
    return {
      preciseLocation: 'upright 页技术要求/备注区域（requirements 裁剪）中对应条款或未注公差说明',
      imageLookupMethod:
        '查看 requirements 裁剪，按条款序号逐行查找属性关键词和标准编号，保留完整印刷原文；不要从几何尺寸或常识推断。'
    }
  }
  if (code === 'quantity') {
    return {
      preciseLocation: 'upright 页零部件明细表或 BOM/PARTS 表中当前物料行的 QTY/数量列',
      imageLookupMethod: '在对应表格行内先确认物料/零件标识，再横向读取 QTY/数量列，避免串行或读取标题栏页数。'
    }
  }
  if (categoryCode === 'shock_absorbing_ring') return shockRingImageGuidance(code)
  if (categoryCode === 'lead_wire_assembly') return leadWireImageGuidance(code)
  if (categoryCode === 'motor_wiring_nameplate') return motorWiringNameplateImageGuidance(code)
  return motorAssemblyImageGuidance(code)
}

function motorWiringNameplateImageGuidance(
  code: string
): Pick<DrawingAttributeSeed, 'preciseLocation' | 'imageLookupMethod'> {
  if (code.startsWith('terminal.') || code.startsWith('connector.') || code === 'effective_terminal_positions') {
    return {
      preciseLocation: '原图端子标号表或接线表中，对应端子位置同一行的颜色、功能和接线标记',
      imageLookupMethod: '逐行检查端子位置；横杠、空白或明确无引线符号记为 wire_present=false，不计入有效端子。保留位置、颜色和功能的逐项证据。'
    }
  }
  if (code === 'lead_wire_count' || code === 'circuit_mode') {
    return {
      preciseLocation: '原图完整端子标号表及其所有位置行',
      imageLookupMethod: '先列出全部端子位置和 wire_present，再统计有效引线数；线路模式只按注册表枚举与当前版本映射规则输出，不从连接器总位数直接猜测。'
    }
  }
  return {
    preciseLocation: '原图电机铭牌或参数标注区中与字段标签同一行或相邻值格',
    imageLookupMethod: '定位明确标签后读取完整印刷值及单位；不要从文件名、机型常识或其他图片补值。'
  }
}

function shockRingImageGuidance(
  code: string
): Pick<DrawingAttributeSeed, 'preciseLocation' | 'imageLookupMethod'> {
  const geometryCodes = new Set([
    'has_hole',
    'inner_diameter',
    'outer_diameter',
    'secondary_outer_diameter',
    'has_rib',
    'total_height',
    'secondary_height'
  ])
  if (geometryCodes.has(code)) {
    return {
      preciseLocation: 'upright 页减震圈主视图/剖视图（geometry 裁剪）中与目标轮廓直接相连的尺寸线、引出线或可见结构',
      imageLookupMethod:
        '查看 geometry 裁剪，沿尺寸箭头和尺寸界线回溯到被测轮廓：中心孔为内径、完整最外轮廓为总外径、轴向完整厚度为总高；只有可见孔/筋结构才能判断布尔值。'
    }
  }
  return {
    preciseLocation: 'upright 页技术要求（requirements 裁剪）或标题栏材料说明中与该属性同一条款/值格的位置',
    imageLookupMethod:
      '优先查看 requirements 裁剪，按硬度、材料、颜色、系列、老化、表面或公差标准关键词定位；材料栏明确存在时再交叉核对 title 裁剪，禁止由外观颜色或类别常识推断。'
  }
}

function leadWireImageGuidance(
  code: string
): Pick<DrawingAttributeSeed, 'preciseLocation' | 'imageLookupMethod'> {
  if (code === 'wire.total_length' || code === 'wire.length_tolerance' || code.startsWith('segment.')) {
    return {
      preciseLocation: 'upright 页引出线装配几何视图（geometry 裁剪）中总长尺寸或明确标注 A/B/C/D/E 的尺寸段',
      imageLookupMethod:
        '查看 geometry 裁剪，沿尺寸界线确认起止端；仅把明确的总长标注映射到 wire.total_length，把印刷 A-E 标签的尺寸映射到对应 segment，公差读取同一尺寸标注。'
    }
  }
  if (code.startsWith('sleeve.') && /length|diameter|thickness/.test(code)) {
    return {
      preciseLocation: 'upright 页几何视图（geometry 裁剪）中引出线指向对应套管的尺寸标注',
      imageLookupMethod:
        '先按引出线或零件序号确认 sleeve[n]，再沿尺寸箭头读取长度、直径、厚度及同一标注的公差；不要误写为 A-E 尺寸段。'
    }
  }
  if (code === 'control_mode' || code === 'wire.supplier' || code === 'wire.special_requirement') {
    return {
      preciseLocation: 'upright 页技术要求/接线要求区域（requirements 裁剪）中对应的控制、供应商或加工条款',
      imageLookupMethod:
        '查看 requirements 裁剪，逐条查找“有控/无控”、供应商、剥皮、沾锡、印字等明确关键词，读取整条印刷要求，不从物料型号推断。'
    }
  }
  if (code === 'wiring_sequence' || code.endsWith('.wiring_sequence') || code.endsWith('.pin_count')) {
    return {
      preciseLocation: 'upright 页接插件针脚示意、线序表或连接器旁标注（lead_wiring 裁剪）',
      imageLookupMethod:
        '查看 lead_wiring 裁剪，先确认连接器编号和针脚方向，再按印刷针脚号逐项转写线色/线号；同一连接器的字段复用相同 componentPath。'
    }
  }
  if (code === 'has_magnetic_ring' || code === 'magnetic_ring.model') {
    return {
      preciseLocation: 'upright 页零部件明细表（lead_parts 裁剪）或装配图中磁环对应的物料行/引出标号',
      imageLookupMethod:
        '先在 lead_parts 裁剪的明细表查找“磁环”行及型号，再用 geometry 裁剪确认装配图是否存在对应标号；没有明确行或结构时不要推断。'
    }
  }
  const componentType = code.split('.')[0]
  const componentLabels: { [componentType: string]: string } = {
    wire: '引线',
    sleeve: '套管',
    cable_tie: '扎带',
    rubber_band: '橡皮筋',
    connector: '连接器/插件',
    terminal: '端子',
    lock_plate: '锁扣/锁片'
  }
  const componentLabel = componentLabels[componentType]
  if (componentLabel) {
    return {
      preciseLocation: `upright 页零部件明细表（lead_parts 裁剪）中“${componentLabel}”对应物料行`,
      imageLookupMethod:
        '先按零件名称或序号定位明细行，再在该行内区分厂家、型号、材料、颜色、数量和规格；保留原始料号，并用稳定的 componentPath 关联同一零件的多个字段。'
    }
  }
  return {
    preciseLocation: 'upright 页与该引出线属性标签直接相邻的标题栏、明细表、技术要求或几何标注',
    imageLookupMethod: '按属性名称和同义词依次检查 title、requirements、geometry 裁剪，只记录标签、表格行或尺寸引线能明确绑定的值。'
  }
}

function motorAssemblyImageGuidance(
  code: string
): Pick<DrawingAttributeSeed, 'preciseLocation' | 'imageLookupMethod'> {
  if (code === 'bom_item') {
    return {
      preciseLocation: 'upright 页布局检测选中的 assembly_parts_top/bottom 或 assembly_parts_right 裁剪内，对应 PARTS/BOM 表的单独物料行',
      imageLookupMethod:
        '只查看分类工具指定的部品表裁剪，按行定位 itemNo/partNo/name/quantity/material/specification/remark；每行单独紧框并使用稳定 bom_item[n]，不要跨重叠裁剪重复保存。'
    }
  }
  return {
    preciseLocation: 'upright 页外层标题栏（title 裁剪）中与产品型号、额定参数或防护/绝缘标签同一值格的位置',
    imageLookupMethod:
      '查看 title 裁剪，先定位明确的字段标签，再读取相邻值格；外层标题数据不得从嵌入的部品图标题栏或 BOM 行推断。'
  }
}

function componentAttributes(
  componentType: string,
  label: string,
  properties: [string, string, DrawingAttributeSeed['valueType'], string | undefined][]
): DrawingAttributeSeed[] {
  return properties.map(([property, propertyLabel, valueType, unit]) =>
    attribute(
      `${componentType}.${property}`,
      `${label}${propertyLabel}`,
      valueType,
      false,
      [propertyLabel],
      unit,
      componentType
    )
  )
}

function column(
  columnName: string,
  header: string,
  attributeCode: string,
  formatter: DrawingOutputColumnMapping['formatter'] = 'plain'
): DrawingOutputColumnMapping {
  return { column: columnName, header, attributeCode, formatter }
}

function externalColumn(columnName: string, header: string, externalContextKey: string): DrawingOutputColumnMapping {
  return { column: columnName, header, externalContextKey, formatter: 'plain' }
}

function leadWireColumnSource(index: number): Partial<DrawingOutputColumnMapping> {
  const direct: { [index: number]: string } = {
    1: 'material_no',
    2: 'material_description',
    3: 'drawing_revision',
    4: 'control_mode',
    5: 'has_magnetic_ring',
    8: 'wire.supplier',
    9: 'notes',
    10: 'wire.specification',
    11: 'wire.special_requirement',
    12: 'wire.total_length',
    13: 'wire.length_tolerance',
    55: 'rubber_band.quantity',
    56: 'rubber_band.color',
    98: 'notes',
    99: 'notes'
  }
  if (direct[index]) return { attributeCode: direct[index] }
  if (index === 6 || index === 7)
    return { attributeCode: 'connector.wiring_sequence', componentPath: `connector[${index - 5}]` }
  if (index >= 14 && index <= 39) return sleeveColumn(index)
  if (index >= 40 && index <= 46) return segmentColumn(index)
  if (index >= 47 && index <= 54) return cableTieColumn(index)
  if (index >= 57 && index <= 75) return connectorColumn(index)
  if (index >= 76 && index <= 88) return terminalColumn(index)
  if (index >= 89 && index <= 97) return lockPlateColumn(index)
  return {}
}

function sleeveColumn(index: number): Partial<DrawingOutputColumnMapping> {
  if (index === 14) return { attributeCode: 'sleeve.brand', componentPath: 'sleeve[1]' }
  if (index === 15) return { attributeCode: 'sleeve.special_requirement', componentPath: 'sleeve[1]' }
  const groups = [
    {
      start: 16,
      component: 1,
      properties: ['length', 'length_tolerance', 'material', 'diameter', 'thickness', 'color']
    },
    {
      start: 22,
      component: 2,
      properties: ['length', 'length_tolerance', 'material', 'diameter', 'thickness', 'color']
    },
    {
      start: 28,
      component: 3,
      properties: ['material', 'length', 'length_tolerance', 'diameter', 'thickness', 'color']
    },
    {
      start: 34,
      component: 4,
      properties: ['material', 'length', 'length_tolerance', 'diameter', 'thickness', 'color']
    }
  ]
  const group = groups.find((item) => index >= item.start && index < item.start + item.properties.length)
  if (!group) return {}
  return {
    attributeCode: `sleeve.${group.properties[index - group.start]}`,
    componentPath: `sleeve[${group.component}]`
  }
}

function segmentColumn(index: number): Partial<DrawingOutputColumnMapping> {
  const positions: { [index: number]: [number, string] } = {
    40: [1, 'length'],
    41: [2, 'length'],
    42: [3, 'length'],
    43: [4, 'length'],
    44: [4, 'tolerance'],
    45: [5, 'length'],
    46: [5, 'tolerance']
  }
  const position = positions[index]
  return position ? { attributeCode: `segment.${position[1]}`, componentPath: `segment[${position[0]}]` } : {}
}

function cableTieColumn(index: number): Partial<DrawingOutputColumnMapping> {
  const offset = index - 47
  const component = offset < 4 ? 1 : 2
  const property = ['quantity', 'material', 'color', 'manufacturer'][offset % 4]
  return { attributeCode: `cable_tie.${property}`, componentPath: `cable_tie[${component}]` }
}

function connectorColumn(index: number): Partial<DrawingOutputColumnMapping> {
  if (index === 60) return {}
  const offset = index < 60 ? index - 57 : index - 58
  const component = Math.floor(offset / 3) + 1
  const property = ['manufacturer', 'model', 'color'][offset % 3]
  return { attributeCode: `connector.${property}`, componentPath: `connector[${component}]` }
}

function terminalColumn(index: number): Partial<DrawingOutputColumnMapping> {
  const sequence: [number, string][] = [
    [1, 'manufacturer'],
    [1, 'model'],
    [1, 'model'],
    [2, 'manufacturer'],
    [2, 'model'],
    [3, 'model'],
    [3, 'manufacturer'],
    [4, 'manufacturer'],
    [4, 'model'],
    [5, 'manufacturer'],
    [5, 'model'],
    [6, 'manufacturer'],
    [6, 'model']
  ]
  const [component, property] = sequence[index - 76]
  return { attributeCode: `terminal.${property}`, componentPath: `terminal[${component}]` }
}

function lockPlateColumn(index: number): Partial<DrawingOutputColumnMapping> {
  const offset = index - 89
  const component = Math.floor(offset / 3) + 1
  const property = ['manufacturer', 'model', 'color'][offset % 3]
  return { attributeCode: `lock_plate.${property}`, componentPath: `lock_plate[${component}]` }
}

function excelColumn(index: number): string {
  let value = index
  let result = ''
  while (value > 0) {
    value -= 1
    result = String.fromCharCode(65 + (value % 26)) + result
    value = Math.floor(value / 26)
  }
  return result
}
