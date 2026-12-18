import type {
  MaterialAttributeDataType,
  MaterialMatchOperator,
  MaterialMatchRole,
  MaterialMissingPolicy
} from '../contracts'

export type MaterialOntologyCategoryManifest = {
  code: string
  parentCode?: string
  nameZh: string
  nameEn: string
  leaf?: boolean
  analogGroupCode?: string
  synonyms?: string[]
}

export type MaterialOntologyAttributeManifest = {
  code: string
  nameZh: string
  nameEn: string
  groupCode: 'identity' | 'physical' | 'functional' | 'process' | 'commercial' | 'compliance'
  dataType: MaterialAttributeDataType
  dimensionCode?: string
  standardUnitCode?: string
  codeSetCode?: string
  synonyms?: string[]
}

export type MaterialOntologyCodeSetManifest = {
  code: string
  nameZh: string
  nameEn: string
  values: Array<{
    code: string
    labelZh: string
    labelEn: string
    synonyms?: string[]
  }>
}

export type MaterialOntologyPolicyManifest = {
  categoryCode: string
  attributeCode: string
  required: boolean
  matchRole: MaterialMatchRole
  operator: MaterialMatchOperator
  weight: number
  missingPolicy: MaterialMissingPolicy
  absoluteTolerance?: number
  relativeTolerance?: number
  embeddingViews: Array<'identity' | 'specification' | 'application'>
}

export const MATERIAL_ONTOLOGY_MANIFEST = {
  schema: 'bom.material_ontology',
  version: '1.3.0',
  categories: [
    category('ASSEMBLY', '成品与组件', 'Assembly'),
    category('RAW_METAL', '金属原材料', 'Raw metal'),
    category('POLYMER_ELASTOMER', '高分子与弹性体', 'Polymer and elastomer'),
    category('CHEMICAL', '化工材料', 'Chemical'),
    category('MECHANICAL_COMPONENT', '机械标准件', 'Mechanical component'),
    category('ELECTRICAL_ELECTRONIC', '电气与电子', 'Electrical and electronic'),
    category('FABRICATED_PART', '制造件', 'Fabricated part'),
    category('PACKAGING_CONSUMABLE', '包装与耗材', 'Packaging and consumable'),
    category('TOOLING_MRO', '工装与备件', 'Tooling and MRO'),
    category('ASSEMBLY.FINISHED_PRODUCT', '成品', 'Finished product', 'ASSEMBLY', true, 'FINISHED_PRODUCT', ['整机', '产成品']),
    category('ASSEMBLY.SUBASSEMBLY', '半成品组件', 'Subassembly', 'ASSEMBLY', true, 'SUBASSEMBLY', ['部件', '组件', '半成品']),
    category('MECHANICAL_COMPONENT.RETAINING_RING', '挡圈', 'Retaining ring', 'MECHANICAL_COMPONENT', true, 'RETAINING_RING', ['卡簧', '开口挡圈', '弹性挡圈']),
    category('MECHANICAL_COMPONENT.FASTENER', '紧固件', 'Fastener', 'MECHANICAL_COMPONENT', true, 'FASTENER', ['螺栓', '螺钉', '螺母']),
    category('MECHANICAL_COMPONENT.BEARING', '轴承', 'Bearing', 'MECHANICAL_COMPONENT', true, 'BEARING', ['滚珠轴承', '滚针轴承']),
    category('MECHANICAL_COMPONENT.SPRING', '弹簧', 'Spring', 'MECHANICAL_COMPONENT', true, 'SPRING', ['压簧', '拉簧', '扭簧']),
    category('MECHANICAL_COMPONENT.SEAL', '密封件', 'Seal', 'MECHANICAL_COMPONENT', true, 'SEAL', ['油封', '密封圈', 'O形圈']),
    category('ELECTRICAL_ELECTRONIC.CONTROL_BOARD', '控制板', 'Control board', 'ELECTRICAL_ELECTRONIC', true, 'CONTROL_BOARD', ['控制器', '控制PCB', '电控板']),
    category('ELECTRICAL_ELECTRONIC.MOTOR', '电机', 'Motor', 'ELECTRICAL_ELECTRONIC', true, 'MOTOR', ['马达', '永磁直流电机', 'motor_assembly_bom', 'motor_wiring_nameplate']),
    category('ELECTRICAL_ELECTRONIC.CONNECTOR', '连接器', 'Connector', 'ELECTRICAL_ELECTRONIC', true, 'CONNECTOR', ['接插件', '插头', '端子']),
    category('ELECTRICAL_ELECTRONIC.PCB', '印制电路板', 'Printed circuit board', 'ELECTRICAL_ELECTRONIC', true, 'PCB', ['PCB', '线路板']),
    category('ELECTRICAL_ELECTRONIC.CABLE', '线缆', 'Cable', 'ELECTRICAL_ELECTRONIC', true, 'CABLE', ['电缆', '导线', '线束']),
    category('ELECTRICAL_ELECTRONIC.SENSOR', '传感器', 'Sensor', 'ELECTRICAL_ELECTRONIC', true, 'SENSOR', ['检测器', '变送器']),
    category('FABRICATED_PART.MACHINED_PART', '机加工件', 'Machined part', 'FABRICATED_PART', true, 'MACHINED_PART', ['车削件', '铣削件']),
    category('FABRICATED_PART.STAMPED_PART', '冲压件', 'Stamped part', 'FABRICATED_PART', true, 'STAMPED_PART', ['钣金冲压件']),
    category('FABRICATED_PART.CAST_PART', '铸件', 'Cast part', 'FABRICATED_PART', true, 'CAST_PART', ['铸造件']),
    category('FABRICATED_PART.FORGED_PART', '锻件', 'Forged part', 'FABRICATED_PART', true, 'FORGED_PART', ['锻造件']),
    category('FABRICATED_PART.INJECTION_MOLDED_PART', '注塑件', 'Injection molded part', 'FABRICATED_PART', true, 'INJECTION_MOLDED_PART', ['塑胶件', '注射成型件']),
    category('RAW_METAL.STEEL', '钢材', 'Steel', 'RAW_METAL', true, 'STEEL', ['钢板', '钢棒', '钢带']),
    category('RAW_METAL.ALUMINUM', '铝材', 'Aluminum', 'RAW_METAL', true, 'ALUMINUM', ['铝板', '铝棒', '铝合金']),
    category('RAW_METAL.COPPER', '铜材', 'Copper', 'RAW_METAL', true, 'COPPER', ['铜排', '铜棒', '铜线']),
    category('RAW_METAL.MAGNETIC_MATERIAL', '磁性材料', 'Magnetic material', 'RAW_METAL', true, 'MAGNETIC_MATERIAL', ['磁钢', '硅钢片']),
    category('POLYMER_ELASTOMER.RUBBER', '橡胶', 'Rubber', 'POLYMER_ELASTOMER', true, 'RUBBER', ['胶料', '弹性体']),
    category('POLYMER_ELASTOMER.PLASTIC', '塑料', 'Plastic', 'POLYMER_ELASTOMER', true, 'PLASTIC', ['塑胶', '树脂']),
    category('POLYMER_ELASTOMER.INSULATION', '绝缘材料', 'Insulation material', 'POLYMER_ELASTOMER', true, 'INSULATION', ['绝缘纸', '绝缘膜']),
    category('CHEMICAL.ADHESIVE', '胶黏剂', 'Adhesive', 'CHEMICAL', true, 'ADHESIVE', ['粘合剂', '胶水']),
    category('CHEMICAL.COATING', '涂料', 'Coating', 'CHEMICAL', true, 'COATING', ['油漆', '防护漆']),
    category('CHEMICAL.LUBRICANT', '润滑剂', 'Lubricant', 'CHEMICAL', true, 'LUBRICANT', ['润滑油', '润滑脂']),
    category('PACKAGING_CONSUMABLE.PACKAGING', '包装材料', 'Packaging material', 'PACKAGING_CONSUMABLE', true, 'PACKAGING', ['纸箱', '托盘', '包装袋']),
    category('PACKAGING_CONSUMABLE.CONSUMABLE', '生产耗材', 'Production consumable', 'PACKAGING_CONSUMABLE', true, 'CONSUMABLE', ['辅料', '低值易耗品']),
    category('TOOLING_MRO.TOOLING', '工装夹具', 'Tooling and fixture', 'TOOLING_MRO', true, 'TOOLING', ['夹具', '模具', '刀具']),
    category('TOOLING_MRO.SPARE_PART', '备品备件', 'Spare part', 'TOOLING_MRO', true, 'SPARE_PART', ['维修备件', 'MRO备件'])
  ] satisfies MaterialOntologyCategoryManifest[],
  codeSets: [
    {
      code: 'SURFACE_TREATMENT',
      nameZh: '表面处理',
      nameEn: 'Surface treatment',
      values: [
        { code: 'NONE', labelZh: '无处理', labelEn: 'None', synonyms: ['本色', '原色', 'raw'] },
        { code: 'BLACK_OXIDE', labelZh: '发黑', labelEn: 'Black oxide', synonyms: ['黑色氧化', 'blackening'] },
        { code: 'ZINC_PLATED', labelZh: '镀锌', labelEn: 'Zinc plated', synonyms: ['电镀锌', 'galvanized'] },
        { code: 'NICKEL_PLATED', labelZh: '镀镍', labelEn: 'Nickel plated', synonyms: ['电镀镍'] },
        { code: 'ANODIZED', labelZh: '阳极氧化', labelEn: 'Anodized', synonyms: ['阳极处理'] },
        { code: 'POWDER_COATED', labelZh: '粉末喷涂', labelEn: 'Powder coated', synonyms: ['喷粉'] },
        { code: 'PAINTED', labelZh: '油漆', labelEn: 'Painted', synonyms: ['喷漆', '涂漆'] }
      ]
    },
    {
      code: 'COMPLIANCE_STATUS',
      nameZh: '合规状态',
      nameEn: 'Compliance status',
      values: [
        { code: 'COMPLIANT', labelZh: '合规', labelEn: 'Compliant', synonyms: ['符合', 'yes', '是'] },
        { code: 'NON_COMPLIANT', labelZh: '不合规', labelEn: 'Non-compliant', synonyms: ['不符合', 'no', '否'] },
        { code: 'UNKNOWN', labelZh: '未知', labelEn: 'Unknown', synonyms: ['未声明', '无数据'] }
      ]
    },
    {
      code: 'FLAMMABILITY_RATING',
      nameZh: '阻燃等级',
      nameEn: 'Flammability rating',
      values: [
        { code: 'UL94_HB', labelZh: 'UL94 HB', labelEn: 'UL94 HB', synonyms: ['HB'] },
        { code: 'UL94_V2', labelZh: 'UL94 V-2', labelEn: 'UL94 V-2', synonyms: ['V2', 'V-2'] },
        { code: 'UL94_V1', labelZh: 'UL94 V-1', labelEn: 'UL94 V-1', synonyms: ['V1', 'V-1'] },
        { code: 'UL94_V0', labelZh: 'UL94 V-0', labelEn: 'UL94 V-0', synonyms: ['V0', 'V-0'] }
      ]
    },
    {
      code: 'INSULATION_CLASS',
      nameZh: '绝缘等级',
      nameEn: 'Insulation class',
      values: [
        { code: 'B', labelZh: 'B级', labelEn: 'Class B', synonyms: ['CLASS B'] },
        { code: 'F', labelZh: 'F级', labelEn: 'Class F', synonyms: ['CLASS F'] },
        { code: 'H', labelZh: 'H级', labelEn: 'Class H', synonyms: ['CLASS H'] }
      ]
    }
  ] satisfies MaterialOntologyCodeSetManifest[],
  attributes: [
    attr('brand', '品牌', 'Brand', 'identity', 'text', undefined, undefined, ['牌子', '商标']),
    attr('model', '型号', 'Model', 'identity', 'text', undefined, undefined, ['规格型号', '产品型号']),
    attr('series', '系列', 'Series', 'identity', 'text', undefined, undefined, ['产品系列', '家族']),
    attr('manufacturer_part_number', '制造商料号', 'Manufacturer part number', 'identity', 'text', undefined, undefined, ['MPN', '厂家料号']),
    attr('drawing_number', '图号', 'Drawing number', 'identity', 'text', undefined, undefined, ['零件图号']),
    attr('drawing_revision', '图纸版本', 'Drawing revision', 'identity', 'text', undefined, undefined, ['图纸版次', '版本号']),
    attr('material_grade', '材质牌号', 'Material grade', 'physical', 'text', undefined, undefined, ['材质', '材料牌号']),
    attr('nominal_diameter', '公称直径', 'Nominal diameter', 'physical', 'number', 'length', 'mm', ['直径', '公称径', 'DN']),
    attr('length', '长度', 'Length', 'physical', 'number', 'length', 'mm', ['长']),
    attr('width', '宽度', 'Width', 'physical', 'number', 'length', 'mm', ['宽']),
    attr('height', '高度', 'Height', 'physical', 'number', 'length', 'mm', ['高']),
    attr('thickness', '厚度', 'Thickness', 'physical', 'number', 'length', 'mm', ['厚', '壁厚']),
    attr('weight', '重量', 'Weight', 'physical', 'number', 'mass', 'kg', ['质量', '净重']),
    attr('color', '颜色', 'Color', 'physical', 'text', undefined, undefined, ['色号', '外观颜色']),
    attr('dimensional_tolerance', '尺寸公差', 'Dimensional tolerance', 'physical', 'tolerance', 'length', 'mm', ['公差', '尺寸偏差']),
    attr('surface_treatment', '表面处理', 'Surface treatment', 'process', 'enum', undefined, undefined, ['表处', '涂层'], 'SURFACE_TREATMENT'),
    attr('manufacturing_process', '制造工艺', 'Manufacturing process', 'process', 'text', undefined, undefined, ['加工工艺', '工艺']),
    attr('voltage', '电压', 'Voltage', 'functional', 'number', 'voltage', 'V', ['额定电压']),
    attr('current', '电流', 'Current', 'functional', 'number', 'current', 'A', ['额定电流']),
    attr('power', '功率', 'Power', 'functional', 'number', 'power', 'W', ['额定功率']),
    attr('speed', '转速', 'Speed', 'functional', 'number', 'rotational_speed', 'r/min', ['额定转速', 'RPM']),
    attr('torque', '扭矩', 'Torque', 'functional', 'number', 'torque', 'N·m', ['转矩']),
    attr('ip_rating', '防护等级', 'IP rating', 'functional', 'text', undefined, undefined, ['IP等级']),
    attr('insulation_class', '绝缘等级', 'Insulation class', 'functional', 'enum', undefined, undefined, ['绝缘级别'], 'INSULATION_CLASS'),
    attr('temperature_range', '工作温度范围', 'Operating temperature range', 'functional', 'range', 'temperature', '°C', ['温度范围', '环境温度']),
    attr('function_use_context', '功能与用途', 'Function and use context', 'functional', 'text', undefined, undefined, ['用途', '应用场景']),
    attr('base_unit', '基本单位', 'Base unit', 'commercial', 'text', undefined, undefined, ['计量单位', '基本计量单位']),
    attr('procurement_unit', '采购单位', 'Procurement unit', 'commercial', 'text', undefined, undefined, ['订购单位', '采购计量单位']),
    attr('packaging_quantity', '包装量', 'Packaging quantity', 'commercial', 'number', 'count', 'PC', ['包装数量', '每包数量']),
    attr('moq', '最小订购量', 'Minimum order quantity', 'commercial', 'number', 'count', 'PC', ['MOQ', '起订量']),
    attr('lead_time', '交期', 'Lead time', 'commercial', 'number', 'time', 'day', ['采购周期', '提前期']),
    attr('rohs', 'RoHS', 'RoHS', 'compliance', 'enum', undefined, undefined, ['RoHS合规'], 'COMPLIANCE_STATUS'),
    attr('reach', 'REACH', 'REACH', 'compliance', 'enum', undefined, undefined, ['REACH合规'], 'COMPLIANCE_STATUS'),
    attr('flammability_rating', '阻燃等级', 'Flammability rating', 'compliance', 'enum', undefined, undefined, ['防火等级', 'UL94'], 'FLAMMABILITY_RATING')
  ] satisfies MaterialOntologyAttributeManifest[],
  policies: [
    policy('MECHANICAL_COMPONENT.RETAINING_RING', 'material_grade', false, 'hard_filter', 'exact', 1.4, 'penalize'),
    policy('MECHANICAL_COMPONENT.RETAINING_RING', 'nominal_diameter', false, 'hard_filter', 'numeric_tolerance', 2, 'penalize', 0.05, 0.01),
    policy('MECHANICAL_COMPONENT.RETAINING_RING', 'surface_treatment', false, 'similarity', 'enum_equal', 0.6, 'ignore'),
    policy('MECHANICAL_COMPONENT.BEARING', 'model', false, 'identity', 'text_semantic', 2, 'penalize', undefined, undefined, ['identity']),
    policy('MECHANICAL_COMPONENT.BEARING', 'nominal_diameter', false, 'hard_filter', 'numeric_tolerance', 1.5, 'penalize', 0.05, 0.01),
    policy('ELECTRICAL_ELECTRONIC.CONTROL_BOARD', 'model', false, 'identity', 'text_semantic', 2, 'penalize', undefined, undefined, ['identity']),
    policy('ELECTRICAL_ELECTRONIC.CONTROL_BOARD', 'voltage', false, 'hard_filter', 'numeric_tolerance', 1.5, 'penalize', 0.1, 0.01),
    policy('ELECTRICAL_ELECTRONIC.CONTROL_BOARD', 'function_use_context', false, 'similarity', 'text_semantic', 1, 'penalize', undefined, undefined, ['application']),
    policy('ELECTRICAL_ELECTRONIC.MOTOR', 'model', false, 'identity', 'text_semantic', 1.5, 'penalize', undefined, undefined, ['identity']),
    policy('ELECTRICAL_ELECTRONIC.MOTOR', 'voltage', false, 'hard_filter', 'numeric_tolerance', 2, 'block', 1, 0.02),
    policy('ELECTRICAL_ELECTRONIC.MOTOR', 'power', false, 'similarity', 'numeric_tolerance', 1.5, 'penalize', 5, 0.05),
    policy('ELECTRICAL_ELECTRONIC.MOTOR', 'speed', false, 'similarity', 'numeric_tolerance', 1.2, 'penalize', 20, 0.05),
    policy('ELECTRICAL_ELECTRONIC.MOTOR', 'ip_rating', false, 'hard_filter', 'exact', 1.2, 'block'),
    policy('ELECTRICAL_ELECTRONIC.MOTOR', 'insulation_class', false, 'hard_filter', 'enum_equal', 1, 'penalize'),
    policy('ELECTRICAL_ELECTRONIC.CONNECTOR', 'model', false, 'identity', 'exact', 2, 'penalize', undefined, undefined, ['identity']),
    policy('ELECTRICAL_ELECTRONIC.CONNECTOR', 'voltage', false, 'hard_filter', 'numeric_tolerance', 1.2, 'penalize', 0.1, 0.01),
    policy('ELECTRICAL_ELECTRONIC.CONNECTOR', 'current', false, 'hard_filter', 'numeric_tolerance', 1.2, 'penalize', 0.1, 0.02),
    policy('FABRICATED_PART.MACHINED_PART', 'material_grade', false, 'hard_filter', 'exact', 1.5, 'penalize'),
    policy('FABRICATED_PART.MACHINED_PART', 'manufacturing_process', false, 'similarity', 'text_semantic', 1, 'penalize', undefined, undefined, ['application']),
    policy('FABRICATED_PART.STAMPED_PART', 'material_grade', false, 'hard_filter', 'exact', 1.5, 'penalize'),
    policy('FABRICATED_PART.STAMPED_PART', 'thickness', true, 'hard_filter', 'numeric_tolerance', 1.5, 'block', 0.05, 0.02),
    policy('RAW_METAL.STEEL', 'material_grade', false, 'hard_filter', 'exact', 2, 'penalize'),
    policy('RAW_METAL.STEEL', 'thickness', false, 'similarity', 'numeric_tolerance', 1, 'penalize', 0.1, 0.03),
    policy('POLYMER_ELASTOMER.PLASTIC', 'material_grade', false, 'hard_filter', 'exact', 2, 'penalize'),
    policy('POLYMER_ELASTOMER.PLASTIC', 'flammability_rating', false, 'hard_filter', 'enum_equal', 1.2, 'penalize')
  ] satisfies MaterialOntologyPolicyManifest[]
} as const

function category(
  code: string,
  nameZh: string,
  nameEn: string,
  parentCode?: string,
  leaf = false,
  analogGroupCode?: string,
  synonyms: string[] = []
): MaterialOntologyCategoryManifest {
  return { code, parentCode, nameZh, nameEn, leaf, analogGroupCode, synonyms }
}

function attr(
  code: string,
  nameZh: string,
  nameEn: string,
  groupCode: MaterialOntologyAttributeManifest['groupCode'],
  dataType: MaterialAttributeDataType,
  dimensionCode?: string,
  standardUnitCode?: string,
  synonyms: string[] = [],
  codeSetCode?: string
): MaterialOntologyAttributeManifest {
  return { code, nameZh, nameEn, groupCode, dataType, dimensionCode, standardUnitCode, codeSetCode, synonyms }
}

function policy(
  categoryCode: string,
  attributeCode: string,
  required: boolean,
  matchRole: MaterialMatchRole,
  operator: MaterialMatchOperator,
  weight: number,
  missingPolicy: MaterialMissingPolicy,
  absoluteTolerance?: number,
  relativeTolerance?: number,
  embeddingViews: Array<'identity' | 'specification' | 'application'> = ['specification']
): MaterialOntologyPolicyManifest {
  return {
    categoryCode,
    attributeCode,
    required,
    matchRole,
    operator,
    weight,
    missingPolicy,
    absoluteTolerance,
    relativeTolerance,
    embeddingViews
  }
}
