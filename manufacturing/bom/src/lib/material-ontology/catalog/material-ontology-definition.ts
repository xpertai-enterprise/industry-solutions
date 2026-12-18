import type {
  BomOntologyAttributeDefinition,
  BomOntologyAttributeType,
  BomOntologyCardinality,
  BomOntologyEntityTypeDefinition,
  BomOntologyManifest,
  BomOntologyRelationTypeDefinition
} from '../../ontology-projection.types'
import { MATERIAL_ONTOLOGY_MANIFEST } from './material-ontology.manifest'

export const BOM_MATERIAL_ONTOLOGY_DEFINITION_ID = 'bom.material_ontology'
export const BOM_MATERIAL_ONTOLOGY_RESOURCE_ID = 'bom-material-ontology'
export const BOM_MATERIAL_ONTOLOGY_DATASET_RESOURCE_ID = 'bom-material-master-dataset'
export const BOM_MATERIAL_ONTOLOGY_PARTITION_KEY = 'canonical-materials'
export const BOM_MATERIAL_ONTOLOGY_BASE_IRI =
  `https://xpert.ai/ontology/bom/material/${MATERIAL_ONTOLOGY_MANIFEST.version}#`

const entityTypes: BomOntologyEntityTypeDefinition[] = [
  entity('canonical_material', '标准物料', '企业审批发布后的规范物料聚合根。', '🧱', '#2563eb', [
    attribute('material_no', '物料号', 'string'),
    attribute('canonical_name', '规范名称', 'string', true),
    attribute('specification', '规格型号', 'string'),
    attribute('material_kind', '治理类型', 'string'),
    attribute('primary_category_code', '主分类代码', 'string', true),
    attribute('base_unit_code', '基本单位', 'string'),
    attribute('governance_status', '治理状态', 'string', true),
    attribute('canonical_revision', '标准物料修订', 'integer', true),
    attribute('ontology_version', '本体版本', 'string', true),
    attribute('quality_score', '质量分', 'number'),
    attribute('normalized_fingerprint', '规范指纹', 'string'),
    attribute('classification_assignments', '外部分类映射', 'json'),
    ...MATERIAL_ONTOLOGY_MANIFEST.attributes.map((item) =>
      attribute(item.code, item.nameZh, studioType(item.dataType))
    )
  ]),
  entity('material_category', '物料分类', '版本化企业功能分类树。', '🗂️', '#7c3aed', [
    attribute('code', '分类代码', 'string', true),
    attribute('path', '分类路径', 'string', true),
    attribute('name_zh', '中文名称', 'string', true),
    attribute('name_en', '英文名称', 'string', true),
    attribute('parent_code', '父分类代码', 'string'),
    attribute('analog_group_code', '类比组代码', 'string'),
    attribute('depth', '深度', 'integer', true),
    attribute('leaf', '叶子分类', 'boolean', true),
    attribute('ontology_version', '本体版本', 'string', true)
  ]),
  entity('attribute_definition', '属性定义', '稳定代码、类型、量纲和标准单位定义。', '🏷️', '#0891b2', [
    attribute('code', '属性代码', 'string', true),
    attribute('name_zh', '中文名称', 'string', true),
    attribute('name_en', '英文名称', 'string', true),
    attribute('group_code', '属性组', 'string', true),
    attribute('data_type', '数据类型', 'string', true),
    attribute('dimension_code', '量纲', 'string'),
    attribute('standard_unit_code', '标准单位', 'string'),
    attribute('code_set_code', '代码集', 'string'),
    attribute('synonyms', '同义词', 'json'),
    attribute('ontology_version', '本体版本', 'string', true)
  ]),
  entity('source_material_record', '来源物料记录', 'ERP、SAP、PLM 或 Excel 的不可变来源记录引用。', '📥', '#ea580c', [
    attribute('source_system_id', '来源系统 ID', 'string', true),
    attribute('source_object', '来源对象', 'string', true),
    attribute('external_key', '外部键', 'string', true),
    attribute('content_hash', '内容哈希', 'string', true),
    attribute('mapping_status', '映射状态', 'string', true),
    attribute('mapping_confidence', '映射置信度', 'number'),
    attribute('revision', '修订', 'integer', true)
  ]),
  entity('material_identity_decision', '物料身份决策', '来源物料创建或归并为标准物料的可审计治理决策。', '🧭', '#dc2626', [
    attribute('source_record_id', '来源记录 ID', 'string', true),
    attribute('canonical_material_id', '标准物料 ID', 'string', true),
    attribute('decision_type', '决策类型', 'string', true),
    attribute('confidence', '置信度', 'number', true),
    attribute('status', '状态', 'string', true),
    attribute('source_record_revision', '来源记录修订', 'integer', true),
    attribute('canonical_revision', '标准物料修订', 'integer'),
    attribute('rationale', '决策理由', 'string'),
    attribute('decided_by_id', '决策人 ID', 'string'),
    attribute('decided_at', '决策时间', 'datetime', true),
    attribute('revision', '修订', 'integer', true)
  ])
]

const relationTypes: BomOntologyRelationTypeDefinition[] = [
  relation('parent_category', '分类父子关系', 'material_category', 'material_category', 'many_to_one'),
  relation('classified_as', '归类为', 'canonical_material', 'material_category', 'many_to_one'),
  relation('governs_attribute', '分类约束属性', 'material_category', 'attribute_definition', 'many_to_many', [
    attribute('required', '必填', 'boolean', true),
    attribute('match_role', '匹配角色', 'string', true),
    attribute('operator', '比较算子', 'string', true),
    attribute('weight', '权重', 'number', true),
    attribute('missing_policy', '缺失策略', 'string', true),
    attribute('absolute_tolerance', '绝对容差', 'number'),
    attribute('relative_tolerance', '相对容差', 'number'),
    attribute('embedding_views', '向量视图', 'json')
  ]),
  relation('represents', '来源记录表示标准物料', 'source_material_record', 'canonical_material', 'many_to_one'),
  relation('has_identity_decision', '来源记录具有身份决策', 'source_material_record', 'material_identity_decision', 'one_to_many'),
  relation('resolves_identity_as', '身份决策归并为标准物料', 'material_identity_decision', 'canonical_material', 'many_to_one'),
  ...(['substitutable_by', 'quote_analog_of', 'variant_of', 'supersedes'] as const).map((code) =>
    relation(code, code, 'canonical_material', 'canonical_material', 'many_to_many', [
      attribute('status', '状态', 'string', true),
      attribute('confidence', '置信度', 'number', true),
      attribute('application_conditions', '应用条件', 'json'),
      attribute('rationale', '理由', 'string'),
      attribute('revision', '修订', 'integer', true)
    ])
  )
]

export const BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST: BomOntologyManifest = {
  adapterId: BOM_MATERIAL_ONTOLOGY_DEFINITION_ID,
  version: {
    semanticVersion: MATERIAL_ONTOLOGY_MANIFEST.version,
    notes: 'ISO 8000 aligned enterprise material ontology and rebuildable Canonical Material read model.'
  },
  entityTypes,
  relationTypes,
  actionTypes: [],
  states: [{ code: 'active', name: '有效' }],
  rules: [],
  metrics: [],
  policies: []
}

export function buildMaterialOntologyDefinitionDraft() {
  return {
    entityTypes: entityTypes.map((item) => ({
      ...item,
      attributes: item.attributes.map((attributeItem) => ({ ...attributeItem }))
    })),
    relationTypes: relationTypes.map((item) => ({
      ...item,
      attributes: item.attributes.map((attributeItem) => ({ ...attributeItem }))
    })),
    actionTypes: [] as [],
    dataBindings: [] as [],
    instances: [],
    relations: [],
    layout: {
      entityTypePositions: Object.fromEntries(entityTypes.map((item, index) => [item.code, {
        x: 160 + (index % 3) * 340,
        y: 120 + Math.floor(index / 3) * 260
      }])),
      instancePositions: {},
      viewport: { x: 0, y: 0, zoom: 0.8 }
    }
  }
}

/** Build-time artifact kept for RDF/Studio export consumers. Runtime publication uses the draft above. */
export function buildMaterialOntologyStudioDefinition() {
  return {
    definitionId: BOM_MATERIAL_ONTOLOGY_RESOURCE_ID,
    semanticVersion: MATERIAL_ONTOLOGY_MANIFEST.version,
    name: '企业物料本体',
    description: 'Generated from the executable BOM material ontology TypeScript manifest.',
    ...buildMaterialOntologyDefinitionDraft()
  }
}

function entity(
  code: string,
  name: string,
  description: string,
  icon: string,
  color: string,
  attributes: BomOntologyAttributeDefinition[]
): BomOntologyEntityTypeDefinition {
  return { code, name, description, icon, color, defaultStateCode: 'active', attributes }
}

function attribute(
  code: string,
  name: string,
  valueType: BomOntologyAttributeType,
  required = false
): BomOntologyAttributeDefinition {
  return { code, name, valueType, required, repeated: false }
}

function relation(
  code: string,
  name: string,
  sourceEntityTypeCode: string,
  targetEntityTypeCode: string,
  cardinality: BomOntologyCardinality,
  attributes: BomOntologyAttributeDefinition[] = []
): BomOntologyRelationTypeDefinition {
  return { code, name, sourceEntityTypeCode, targetEntityTypeCode, cardinality, attributes }
}

function studioType(
  dataType: typeof MATERIAL_ONTOLOGY_MANIFEST.attributes[number]['dataType']
): BomOntologyAttributeType {
  if (dataType === 'number') return 'number'
  if (dataType === 'boolean') return 'boolean'
  if (dataType === 'range' || dataType === 'tolerance' || dataType === 'list') return 'json'
  return 'string'
}
