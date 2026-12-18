import { superBomTerminologySchema, terminologyProfile } from './super-bom-terminology'
import { getSuperBomFeatures } from './super-bom-model'
import { createHash } from 'node:crypto'
import { z } from 'zod/v3'
import type { EvidenceReference, EvidenceSourceType, JsonObject, JsonValue, RiskLevel } from './types'
import { parseSuperBomModel, type SuperBomModel } from './super-bom-model'

export const requirementFieldValueTypeSchema = z.enum([
  'text', 'number', 'boolean', 'enum', 'range', 'object', 'list'
])

export const requirementContractCategorySchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  position: z.number().int(),
  owner: z.enum(['super_bom', 'system'])
}).strict()

export const requirementContractFieldSchema = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  aliases: z.array(z.string()),
  category: z.string().min(1),
  position: z.number().int(),
  owner: z.enum(['super_bom', 'ontology', 'requirement_profile']),
  valueType: requirementFieldValueTypeSchema,
  unit: z.string().optional(),
  required: z.boolean(),
  requiredForMatch: z.boolean(),
  missingPolicy: z.enum(['block', 'review', 'allow']),
  riskLevel: z.enum(['low', 'medium', 'high', 'critical']),
  options: z.array(z.string()).optional(),
  authority: z.array(z.enum([
    'sales_order', 'purchase_order', 'inquiry_form', 'technical_agreement', 'quotation', 'contract', 'technical_notice', 'bom', 'drawing', 'datasheet',
    'plm', 'sap', 'human', 'other'
  ])),
  autoConfirm: z.enum(['never', 'trusted_structured']),
  applicability: z.enum(['case', 'repeatable_change', 'any']).optional()
}).strict()

export const requirementVisualExtractionRuleSchema = z.object({
  id: z.string().min(1),
  featureKey: z.string().min(1),
  sourceKind: z.literal('drawing_characteristic'),
  sourceAttributeCode: z.string().min(1),
  sourceCategoryCode: z.string().optional(),
  priority: z.number().int(),
  locator: z.object({
    scope: z.string().min(1),
    reference: z.string().min(1),
    target: z.string().min(1),
    measurement: z.enum(['radius', 'diameter', 'length', 'angle']),
    unit: z.string().min(1)
  }).strict()
}).strict()

export const requirementExtractionContractSnapshotSchema = z.object({
  contractVersion: z.string(),
  productFamily: z.string(),
  productFamilySelection: z.enum(['explicit_version', 'case_declared', 'single_published_candidate', 'single_configured_candidate']),
  masterDataContextId: z.string().optional(),
  superBomVersionId: z.string(),
  superBomContentHash: z.string(),
  ontologyVersion: z.string().optional(),
  ontologyContentHash: z.string().optional(),
  requirementProfileVersion: z.string(),
  terminology: superBomTerminologySchema,
  terminologyGuidance: z.string().optional(),
  normalizationVersion: z.string(),
  categories: z.array(requirementContractCategorySchema),
  fields: z.array(requirementContractFieldSchema),
  visualExtractionRules: z.array(requirementVisualExtractionRuleSchema).default([]),
  retrievalPolicy: z.object({
    folderScope: z.literal('customer_shared_union_current_case'),
    strategy: z.literal('field_targeted_hybrid'),
    requireProcessedDocument: z.boolean(),
    retainSnapshotIdentity: z.boolean()
  }).strict()
}).strict()

const requirementReviewContractFieldSchema = requirementContractFieldSchema
  .omit({ category: true, position: true })
  .extend({
    category: z.string().min(1).optional(),
    position: z.number().int().optional()
  })
  .strict()

const requirementReviewContractInputSchema = requirementExtractionContractSnapshotSchema
  .omit({ categories: true, fields: true })
  .extend({
    categories: z.array(requirementContractCategorySchema).optional(),
    fields: z.array(requirementReviewContractFieldSchema)
  })
  .strict()

export type RequirementContractField = z.infer<typeof requirementContractFieldSchema>
export type RequirementContractCategory = z.infer<typeof requirementContractCategorySchema>
export type RequirementVisualExtractionRule = z.infer<typeof requirementVisualExtractionRuleSchema>
export type RequirementExtractionContractSnapshot = z.infer<typeof requirementExtractionContractSnapshotSchema>

export const UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE = 'uncategorized' as const

export interface RequirementReviewContractProjection {
  snapshot: RequirementExtractionContractSnapshot
  compatibility: 'current' | 'legacy_uncategorized'
  uncategorizedFieldCount: number
}

export interface RequirementContractMasterDataInput {
  masterDataContextId: string
  selectionMode: 'explicit_version' | 'case_declared' | 'single_published_candidate'
  productFamily: string
  superBomVersionId: string
  superBomContentHash: string
  superBomModel: SuperBomModel | JsonObject
  ontologyVersion?: string
  ontologyContentHash?: string
}

export interface RequirementConfidenceBreakdown {
  recognition: number
  mapping: number
  normalization: number
  scope: number
  evidence: number
  authority: number
  consistency: number
  decision: number
}

export interface RequirementNormalizationResult {
  field?: RequirementContractField
  normalizedValue?: JsonValue
  unit?: string
  mappingConfidence: number
  normalizationConfidence: number
  status: 'mapped' | 'unmapped' | 'invalid'
  message?: string
}

export interface RequirementEvolutionPolicies {
  featureBindings?: Array<{
    sourceAttributeCode: string
    featureKey: string
    superBomVersionId?: string
    priority: number
    active: boolean
  }>
  normalization?: {
    valueAliases?: Array<{ featureKey: string; alias: string; value: string }>
    booleanTrueAliases: string[]
    booleanFalseAliases: string[]
    unitMappings: Array<{ sourceUnit: string; targetUnit: string; factor: number }>
    unknownUnitPolicy: 'reject' | 'review'
  }
}

const TECHNICAL_AUTHORITY: EvidenceSourceType[] = ['technical_agreement', 'datasheet', 'contract', 'drawing', 'human', 'other']
const DRAWING_AUTHORITY: EvidenceSourceType[] = ['drawing', 'technical_agreement', 'datasheet', 'contract', 'human', 'other']
const COMMERCIAL_AUTHORITY: EvidenceSourceType[] = ['contract', 'inquiry_form', 'human', 'other']
const TECHNICAL_NOTICE_AUTHORITY: EvidenceSourceType[] = ['technical_notice', 'human']

const SYSTEM_CATEGORY_CATALOG: RequirementContractCategory[] = [
  category('commercial', '商务信息', 100),
  category('product_identity', '产品识别', 200),
  category('electrical_performance', '电气性能', 300),
  category('mechanical_structure', '机械结构', 400),
  category('environmental', '环境与防护', 500),
  category('certification', '认证与合规', 600),
  category('accessories', '附件与测温', 700),
  category('delivery', '交付要求', 800)
]

const FIELD_CATALOG: RequirementContractField[] = [
  field('contract_info', '合同信息', ['contract number', 'contract no', '合同号', '卖方合同号'], 'commercial', 'requirement_profile', 'object', false, false, 'review', 'medium', COMMERCIAL_AUTHORITY),
  field('product_model', '产品型号', ['model', 'motor type', 'motor model', '电机型号', '型号'], 'product_identity', 'super_bom', 'text', true, true, 'block', 'critical', TECHNICAL_AUTHORITY),
  field('rated_power', '额定功率', ['rated power', 'output power', 'power', '额定功率', '功率'], 'electrical_performance', 'super_bom', 'number', true, true, 'block', 'critical', TECHNICAL_AUTHORITY, 'kW'),
  field('rated_voltage', '额定电压', ['rated voltage', 'voltage', '额定电压', '电压'], 'electrical_performance', 'super_bom', 'number', true, true, 'block', 'critical', TECHNICAL_AUTHORITY, 'V'),
  field('frequency', '额定频率', ['frequency', 'rated frequency', '频率', '额定频率'], 'electrical_performance', 'super_bom', 'number', true, true, 'block', 'high', TECHNICAL_AUTHORITY, 'Hz'),
  field('pole_count', '极数', ['poles', 'pole number', 'number of poles', '极数'], 'electrical_performance', 'super_bom', 'number', false, true, 'review', 'high', TECHNICAL_AUTHORITY),
  field('rated_speed', '额定转速', ['rated speed', 'speed', 'rpm', '额定转速', '转速'], 'electrical_performance', 'super_bom', 'number', false, true, 'review', 'high', TECHNICAL_AUTHORITY, 'rpm'),
  field('efficiency', '效率', ['efficiency', 'eff', '效率'], 'electrical_performance', 'ontology', 'number', false, false, 'review', 'medium', TECHNICAL_AUTHORITY, '%'),
  field('power_factor', '功率因数', ['power factor', 'cos phi', 'cosφ', '功率因数'], 'electrical_performance', 'ontology', 'number', false, false, 'review', 'medium', TECHNICAL_AUTHORITY),
  field('mounting', '安装方式', ['mounting', 'mounting arrangement', 'im code', '安装方式'], 'mechanical_structure', 'super_bom', 'enum', true, true, 'block', 'high', TECHNICAL_AUTHORITY, undefined, ['B3', 'B5', 'B35', 'V1', 'V3']),
  field('ip_rating', '防护等级', ['ip rating', 'degree of protection', 'protection', '防护等级'], 'environmental', 'super_bom', 'enum', true, true, 'block', 'high', TECHNICAL_AUTHORITY, undefined, ['IP44', 'IP54', 'IP55', 'IP56', 'IP65']),
  field('cooling_method', '冷却方式', ['cooling method', 'method of cooling', 'cooling', '冷却方式'], 'environmental', 'super_bom', 'enum', true, true, 'block', 'high', TECHNICAL_AUTHORITY, undefined, ['IC411', 'IC416', 'IC611', 'IC616', 'IC81W']),
  field('insulation_class', '绝缘等级', ['insulation class', 'insulation', '绝缘等级'], 'electrical_performance', 'ontology', 'enum', false, false, 'review', 'high', TECHNICAL_AUTHORITY, undefined, ['B', 'F', 'H']),
  field('explosion_protection', '防爆标志', ['explosion protection', 'ex marking', 'ex mark', '防爆标志', '防爆等级'], 'certification', 'super_bom', 'text', false, true, 'block', 'critical', TECHNICAL_AUTHORITY),
  field('rotation_direction', '旋转方向', ['rotation direction', 'direction of rotation', 'rotation', '旋向', '旋转方向'], 'mechanical_structure', 'super_bom', 'enum', false, true, 'review', 'high', TECHNICAL_AUTHORITY, undefined, ['CW', 'CCW', 'CW/CCW']),
  field('ambient_temperature', '环境温度', ['ambient temperature', 'design temperature', 'operating temperature', '环境温度', '设计温度'], 'environmental', 'ontology', 'range', false, false, 'review', 'medium', TECHNICAL_AUTHORITY, '°C'),
  field('bearing_de', '驱动端轴承', ['de bearing', 'bearing de', 'drive end bearing', '驱动端轴承'], 'mechanical_structure', 'super_bom', 'text', false, true, 'review', 'medium', DRAWING_AUTHORITY),
  field('bearing_nde', '非驱动端轴承', ['nde bearing', 'bearing nde', 'non drive end bearing', '非驱动端轴承'], 'mechanical_structure', 'super_bom', 'text', false, true, 'review', 'medium', DRAWING_AUTHORITY),
  field('bearing_temp_sensor', '轴承测温元件', ['bearing temperature sensor', 'bearing rtd', '轴承测温', '轴承温度传感器'], 'accessories', 'super_bom', 'enum', false, true, 'review', 'high', DRAWING_AUTHORITY, undefined, ['PT100', 'PT1000', 'NONE']),
  field('bearing_temp_setting', '轴承测温设定', ['bearing alarm trip', 'bearing temperature setting', '轴承报警跳闸', '轴承测温设定'], 'accessories', 'ontology', 'object', false, false, 'review', 'high', DRAWING_AUTHORITY, '°C'),
  field('winding_temp_setting', '绕组测温设定', ['winding alarm trip', 'winding temperature setting', '绕组报警跳闸', '绕组测温设定'], 'accessories', 'ontology', 'object', false, false, 'review', 'high', DRAWING_AUTHORITY, '°C'),
  field('anti_condensation_heater', '防凝露加热器', ['anti condensation heater', 'space heater', 'heater', '防凝露加热器', '加热器'], 'accessories', 'super_bom', 'boolean', false, true, 'review', 'medium', TECHNICAL_AUTHORITY),
  field('quantity', '数量', ['quantity', 'qty', '数量', '台数'], 'commercial', 'requirement_profile', 'number', true, false, 'block', 'high', COMMERCIAL_AUTHORITY, '台'),
  field('delivery_date', '交付日期', ['delivery date', 'delivery time', 'delivery', '交货期', '交付日期'], 'delivery', 'requirement_profile', 'text', false, false, 'review', 'medium', COMMERCIAL_AUTHORITY)
]

export function buildRequirementExtractionContract(
  productFamily?: string,
  masterData?: RequirementContractMasterDataInput
): RequirementExtractionContractSnapshot {
  if (masterData) return buildDynamicRequirementExtractionContract(masterData)
  const family = productFamily?.trim() || 'motor.general'
  const semanticSeed = JSON.stringify(FIELD_CATALOG)
  const contentHash = createHash('sha256').update(semanticSeed).digest('hex')
  return {
    contractVersion: '2.0.0',
    productFamily: family,
    productFamilySelection: productFamily?.trim() ? 'case_declared' : 'single_configured_candidate',
    superBomVersionId: `${normalizeKey(family)}.super-bom.v1`,
    superBomContentHash: contentHash,
    ontologyVersion: 'motor.ontology.v1',
    requirementProfileVersion: 'motor.requirement-profile.v1',
    ...terminologyProfile(),
    normalizationVersion: 'motor.normalization.v1',
    categories: SYSTEM_CATEGORY_CATALOG,
    fields: FIELD_CATALOG,
    visualExtractionRules: [],
    retrievalPolicy: {
      folderScope: 'customer_shared_union_current_case',
      strategy: 'field_targeted_hybrid',
      requireProcessedDocument: true,
      retainSnapshotIdentity: true
    }
  }
}

/** Template-specific contract for an independent technical-notice change Case. */
export function buildTechnicalNoticeRequirementExtractionContract(
  base: RequirementExtractionContractSnapshot
): RequirementExtractionContractSnapshot {
  const categories: RequirementContractCategory[] = [
    category('pbom_identity', 'PBOM 识别', 100),
    category('notice_change', '通知单变更', 200)
  ]
  const fields: RequirementContractField[] = [
    field('pbom_item_number', 'PBOM 编码', ['pbom item number', 'pbom code', 'pbom 编码', '产品 bom 编码'], 'pbom_identity', 'requirement_profile', 'text', true, true, 'block', 'critical', TECHNICAL_NOTICE_AUTHORITY),
    field('pbom_version', 'PBOM 版本', ['pbom version', 'pbom revision', 'pbom 版本'], 'pbom_identity', 'requirement_profile', 'text', false, true, 'review', 'high', TECHNICAL_NOTICE_AUTHORITY),
    field('product_family', '产品族提示', ['product family', 'product line', '产品族', '产品系列'], 'pbom_identity', 'requirement_profile', 'text', false, true, 'review', 'medium', TECHNICAL_NOTICE_AUTHORITY),
    field('change_action', '变更动作', ['change action', 'action', 'change type', '变更动作', '变更类型'], 'notice_change', 'requirement_profile', 'enum', true, false, 'block', 'critical', TECHNICAL_NOTICE_AUTHORITY, undefined, ['add', 'remove', 'replace', 'update']),
    field('target_node_key', '目标节点键', ['target node key', 'node key', '目标节点'], 'notice_change', 'requirement_profile', 'text', false, false, 'review', 'high', TECHNICAL_NOTICE_AUTHORITY),
    field('target_item_number', '目标物料', ['target item number', 'old item number', 'target material', '目标物料', '原物料'], 'notice_change', 'requirement_profile', 'text', true, false, 'block', 'critical', TECHNICAL_NOTICE_AUTHORITY),
    field('replacement_item_number', '替换物料', ['replacement item number', 'new item number', 'replacement material', '替换物料', '新物料'], 'notice_change', 'requirement_profile', 'text', false, false, 'review', 'high', TECHNICAL_NOTICE_AUTHORITY),
    field('replacement_item_name', '替换物料名称', ['replacement item name', 'new item name', '替换物料名称'], 'notice_change', 'requirement_profile', 'text', false, false, 'allow', 'medium', TECHNICAL_NOTICE_AUTHORITY),
    field('quantity', '变更后数量', ['new quantity', 'target quantity', 'quantity', '变更后数量', '数量'], 'notice_change', 'requirement_profile', 'number', false, false, 'review', 'high', TECHNICAL_NOTICE_AUTHORITY),
    field('unit', '单位', ['unit', 'uom', '单位'], 'notice_change', 'requirement_profile', 'text', false, false, 'allow', 'low', TECHNICAL_NOTICE_AUTHORITY),
    field('attribute_key', '技术属性键', ['attribute key', 'technical field', '技术属性', '属性键'], 'notice_change', 'requirement_profile', 'text', false, false, 'review', 'medium', TECHNICAL_NOTICE_AUTHORITY),
    field('technical_value', '技术属性值', ['technical value', 'new value', 'attribute value', '技术值', '变更后值'], 'notice_change', 'requirement_profile', 'text', false, false, 'review', 'high', TECHNICAL_NOTICE_AUTHORITY),
    field('reason', '变更原因', ['reason', 'change reason', '变更原因'], 'notice_change', 'requirement_profile', 'text', false, false, 'allow', 'medium', TECHNICAL_NOTICE_AUTHORITY)
  ]
  const scopedFields = fields.map((item): RequirementContractField => ({
    ...item,
    applicability: item.category === 'pbom_identity' ? 'case' : 'repeatable_change'
  }))
  return {
    ...base,
    contractVersion: 'technical-notice-change-v1',
    requirementProfileVersion: 'technical-notice-change-v1',
    normalizationVersion: 'technical-notice-change-v1',
    categories,
    fields: scopedFields,
    visualExtractionRules: []
  }
}

/**
 * Technical-notice identity belongs to the Case, while every executable change
 * is stored in its own non-Case scope. Older frozen v1 contracts did not carry
 * the explicit applicability property, so category inference preserves their
 * review behavior without rewriting immutable snapshots.
 */
export function requirementContractFieldAppliesToScope(
  field: RequirementContractField,
  contractVersion: string | undefined,
  scopeId: string
) {
  const applicability = field.applicability
    ?? (contractVersion === 'technical-notice-change-v1'
      ? field.category === 'pbom_identity'
        ? 'case'
        : field.category === 'notice_change' ? 'repeatable_change' : 'any'
      : 'any')
  if (applicability === 'any') return true
  return applicability === 'case' ? scopeId === 'case' : scopeId !== 'case'
}

function buildDynamicRequirementExtractionContract(input: RequirementContractMasterDataInput): RequirementExtractionContractSnapshot {
  const model = parseSuperBomModel(input.superBomModel)
  const catalogByKey = new Map(FIELD_CATALOG.map((item) => [normalizeKey(item.key), item]))
  const bindingsByFeature = new Map<string, string[]>()
  for (const binding of model.featureBindings.filter((item) => item.active)) {
    const aliases = bindingsByFeature.get(binding.featureKey) ?? []
    aliases.push(binding.sourceAttributeCode)
    if (binding.sourceCategoryCode) aliases.push(binding.sourceCategoryCode)
    bindingsByFeature.set(binding.featureKey, aliases)
  }
  const superBomFields = getSuperBomFeatures(model)
    .slice()
    .sort((left, right) => left.position - right.position || left.key.localeCompare(right.key))
    .map((feature): RequirementContractField => {
      const fallback = catalogByKey.get(normalizeKey(feature.key))
      const requiredForMatch = feature.matchPolicy.requiredForMatch
      const options = optionValues(feature.options)
      return {
        key: feature.key,
        name: feature.name,
        description: feature.description,
        aliases: uniqueStrings([
          ...(fallback?.aliases ?? []),
          ...(bindingsByFeature.get(feature.key) ?? []),
          ...(feature.description ? [feature.description] : [])
        ]),
        category: feature.requirementCategoryCode,
        position: feature.position,
        owner: 'super_bom',
        valueType: featureValueType(feature.valueType),
        unit: fallback?.unit,
        required: feature.required,
        requiredForMatch,
        missingPolicy: feature.matchPolicy.missingPolicy === 'block'
          ? 'block'
          : feature.matchPolicy.missingPolicy === 'ignore' ? 'allow' : 'review',
        riskLevel: fallback?.riskLevel ?? (requiredForMatch ? 'high' : 'medium'),
        options: options.length ? options : fallback?.options,
        authority: fallback?.authority ?? TECHNICAL_AUTHORITY,
        autoConfirm: model.featureBindings.some((binding) =>
          binding.active && binding.featureKey === feature.key && binding.confirmationPolicy === 'trusted_source'
        ) ? 'trusted_structured' : 'never'
      }
    })
  const dynamicKeys = new Set(superBomFields.map((item) => normalizeKey(item.key)))
  const ontologyEnabled = Boolean(input.ontologyVersion)
  const governedCommonFields = FIELD_CATALOG.filter((item) =>
    (ontologyEnabled || item.owner !== 'ontology')
    && item.owner !== 'super_bom'
    && !dynamicKeys.has(normalizeKey(item.key))
  )
  const productCategories: RequirementContractCategory[] = model.requirementCategories.map((item) => ({
    code: item.code,
    name: item.name,
    description: item.description,
    position: item.position,
    owner: 'super_bom'
  }))
  const productCategoryCodes = new Set(productCategories.map((item) => item.code))
  const commonCategoryCodes = new Set(governedCommonFields.map((item) => item.category))
  const systemCategories = SYSTEM_CATEGORY_CATALOG.filter((item) =>
    commonCategoryCodes.has(item.code) && !productCategoryCodes.has(item.code)
  )
  const visualExtractionRules = model.featureBindings
    .filter((binding) => binding.active && binding.sourceKind === 'drawing_characteristic' && binding.drawingLocator)
    .map((binding): RequirementVisualExtractionRule => {
      const locator = binding.drawingLocator!
      return {
        id: visualExtractionRuleId(input, binding.featureKey, binding.sourceAttributeCode, binding.sourceCategoryCode, binding.priority, locator),
        featureKey: binding.featureKey,
        sourceKind: 'drawing_characteristic',
        sourceAttributeCode: binding.sourceAttributeCode,
        sourceCategoryCode: binding.sourceCategoryCode,
        priority: binding.priority,
        locator: {
          scope: locator.scope,
          reference: locator.reference,
          target: locator.target,
          measurement: locator.measurement,
          unit: locator.unit
        }
      }
    })
    .sort((left, right) => left.priority - right.priority || left.featureKey.localeCompare(right.featureKey) || left.id.localeCompare(right.id))
  return {
    contractVersion: '5.0.0',
    masterDataContextId: input.masterDataContextId,
    productFamily: input.productFamily,
    productFamilySelection: input.selectionMode,
    superBomVersionId: input.superBomVersionId,
    superBomContentHash: input.superBomContentHash,
    ...(input.ontologyVersion ? { ontologyVersion: input.ontologyVersion } : {}),
    ...(input.ontologyContentHash ? { ontologyContentHash: input.ontologyContentHash } : {}),
    requirementProfileVersion: 'motor.requirement-profile.v2',
    ...terminologyProfile(model.terminology),
    normalizationVersion: 'motor.normalization.v2',
    categories: [...productCategories, ...systemCategories]
      .sort((left, right) => left.position - right.position || left.code.localeCompare(right.code)),
    fields: [...superBomFields, ...governedCommonFields],
    visualExtractionRules,
    retrievalPolicy: {
      folderScope: 'customer_shared_union_current_case',
      strategy: 'field_targeted_hybrid',
      requireProcessedDocument: true,
      retainSnapshotIdentity: true
    }
  }
}

export function visualExtractionRulesForFields(
  contract: RequirementExtractionContractSnapshot,
  requirementKeys: string[]
): RequirementVisualExtractionRule[] {
  const keys = new Set(requirementKeys.map(normalizeKey))
  return contract.visualExtractionRules.filter((rule) => keys.has(normalizeKey(rule.featureKey)))
}

export function requireVisualExtractionRule(
  contract: RequirementExtractionContractSnapshot,
  ruleId: string,
  featureKey?: string
): RequirementVisualExtractionRule {
  const rule = contract.visualExtractionRules.find((item) => item.id === ruleId)
  if (!rule) throw new Error(`Visual extraction rule '${ruleId}' is not part of the frozen requirement contract`)
  if (featureKey && normalizeKey(rule.featureKey) !== normalizeKey(featureKey)) {
    throw new Error(`Visual extraction rule '${ruleId}' does not apply to requirement field '${featureKey}'`)
  }
  return rule
}

function visualExtractionRuleId(
  input: RequirementContractMasterDataInput,
  featureKey: string,
  sourceAttributeCode: string,
  sourceCategoryCode: string | undefined,
  priority: number,
  locator: { scope: string; reference: string; target: string; measurement: string; unit: string }
) {
  const digest = createHash('sha256').update(JSON.stringify([
    input.superBomVersionId,
    input.superBomContentHash,
    featureKey,
    sourceAttributeCode,
    sourceCategoryCode ?? null,
    priority,
    locator.scope,
    locator.reference,
    locator.target,
    locator.measurement,
    locator.unit
  ])).digest('hex')
  return `visual_rule_${digest}`
}

export function contractSnapshotToJson(snapshot: RequirementExtractionContractSnapshot): JsonObject {
  return JSON.parse(JSON.stringify(snapshot)) as JsonObject
}

export function parseRequirementExtractionContract(value: JsonObject): RequirementExtractionContractSnapshot {
  return requirementExtractionContractSnapshotSchema.parse(value)
}

export function tryParseRequirementExtractionContract(value: JsonObject): RequirementExtractionContractSnapshot | undefined {
  const result = requirementExtractionContractSnapshotSchema.safeParse(value)
  return result.success ? result.data : undefined
}

/**
 * Builds a read-only review projection for snapshots created before product-level
 * requirement categories and field positions were mandatory. The projection is
 * never persisted and never changes extraction or matching semantics.
 */
export function projectRequirementExtractionContractForReview(
  value: JsonObject
): RequirementReviewContractProjection | undefined {
  const result = requirementReviewContractInputSchema.safeParse(value)
  if (!result.success) return undefined
  const input = result.data
  const categories = input.categories ?? []
  const categoryCodes = new Set(categories.map((category) => category.code))
  let uncategorizedFieldCount = 0
  const fields = input.fields.map((field, index) => {
    const category = field.category && categoryCodes.has(field.category)
      ? field.category
      : UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE
    if (category === UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE) uncategorizedFieldCount += 1
    return { ...field, category, position: field.position ?? index }
  })
  const projectedCategories = uncategorizedFieldCount
    ? [
        ...categories.filter((category) => category.code !== UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE),
        {
          code: UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE,
          name: 'Uncategorized',
          description: 'Legacy requirement fields without a product-level category definition.',
          position: 900_000,
          owner: 'system' as const
        }
      ]
    : categories
  const snapshot = requirementExtractionContractSnapshotSchema.parse({
    ...input,
    categories: projectedCategories,
    fields
  })
  return {
    snapshot,
    compatibility: uncategorizedFieldCount ? 'legacy_uncategorized' : 'current',
    uncategorizedFieldCount
  }
}

export function normalizeObservation(
  contract: RequirementExtractionContractSnapshot,
  input: { rawAttribute: string; suggestedRequirementKey?: string; rawValue: JsonValue; rawUnit?: string; agentMappingConfidence?: number },
  policies: RequirementEvolutionPolicies = {}
): RequirementNormalizationResult {
  const match = matchContractField(contract, input.rawAttribute, input.suggestedRequirementKey, policies.featureBindings)
  if (!match) {
    return { mappingConfidence: 0, normalizationConfidence: 0, status: 'unmapped', message: 'No published contract field matches this observation' }
  }
  try {
    const normalized = normalizeRequirementValue(match.field, input.rawValue, input.rawUnit, policies.normalization)
    return {
      field: match.field,
      normalizedValue: normalized.value,
      unit: normalized.unit,
      mappingConfidence: Math.min(match.confidence, input.agentMappingConfidence ?? 1),
      normalizationConfidence: normalized.confidence,
      status: 'mapped'
    }
  } catch (error) {
    return {
      field: match.field,
      mappingConfidence: Math.min(match.confidence, input.agentMappingConfidence ?? 1),
      normalizationConfidence: 0.2,
      status: 'invalid',
      message: error instanceof Error ? error.message : 'Value normalization failed'
    }
  }
}

export function buildConfidenceBreakdown(input: {
  recognitionConfidence?: number
  mappingConfidence: number
  normalizationConfidence: number
  scopeId: string
  evidence: EvidenceReference
  field: RequirementContractField
  consistency: number
}): RequirementConfidenceBreakdown {
  const recognition = clamp(input.recognitionConfidence ?? input.evidence.recognitionConfidence ?? 0.65)
  const scope = input.scopeId === 'case' ? 0.88 : 0.96
  const evidence = clamp(
    0.55 +
    (input.evidence.evidenceText.trim().length >= 12 ? 0.15 : 0) +
    (input.evidence.page || input.evidence.chunkId ? 0.15 : 0) +
    (input.evidence.knowledgeDocumentId ? 0.15 : 0)
  )
  const authority = sourceAuthority(input.field, input.evidence.sourceType)
  const values = {
    recognition,
    mapping: clamp(input.mappingConfidence),
    normalization: clamp(input.normalizationConfidence),
    scope,
    evidence,
    authority,
    consistency: clamp(input.consistency)
  }
  const weighted =
    values.recognition * 0.14 + values.mapping * 0.2 + values.normalization * 0.18 +
    values.scope * 0.12 + values.evidence * 0.14 + values.authority * 0.12 + values.consistency * 0.1
  const evidenceCap = input.evidence.knowledgeDocumentId ? 1 : 0.79
  return { ...values, decision: round(clamp(Math.min(weighted, evidenceCap))) }
}

export function confidenceBreakdownToJson(value: RequirementConfidenceBreakdown): JsonObject {
  return { ...value }
}

export function stableJson(value: JsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
}

export function extractionKey(parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex')
}

function field(
  key: string,
  name: string,
  aliases: string[],
  category: string,
  owner: RequirementContractField['owner'],
  valueType: RequirementContractField['valueType'],
  required: boolean,
  requiredForMatch: boolean,
  missingPolicy: RequirementContractField['missingPolicy'],
  riskLevel: RiskLevel,
  authority: EvidenceSourceType[],
  unit?: string,
  options?: string[]
): RequirementContractField {
  return { key, name, aliases, category, position: 0, owner, valueType, required, requiredForMatch, missingPolicy, riskLevel, authority, unit, options, autoConfirm: 'never' }
}

function category(code: string, name: string, position: number): RequirementContractCategory {
  return { code, name, position, owner: 'system' }
}

function featureValueType(value: 'string' | 'number' | 'boolean' | 'enum' | 'multi_enum'): RequirementContractField['valueType'] {
  if (value === 'string') return 'text'
  if (value === 'multi_enum') return 'list'
  return value
}

function optionValues(options: Array<Record<string, unknown>>): string[] {
  return uniqueStrings(options.flatMap((option) => {
    const value = option['value'] ?? option['code'] ?? option['label']
    return typeof value === 'string' || typeof value === 'number' ? [String(value)] : []
  }))
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function matchContractField(
  contract: RequirementExtractionContractSnapshot,
  rawAttribute: string,
  suggested?: string,
  bindings: RequirementEvolutionPolicies['featureBindings'] = []
) {
  const fields = contract.fields
  const normalizedRaw = normalizeKey(rawAttribute)
  const policyBinding = bindings
    .filter((item) => item.active && (!item.superBomVersionId || item.superBomVersionId === contract.superBomVersionId))
    .sort((left, right) => left.priority - right.priority)
    .find((item) => normalizeKey(item.sourceAttributeCode) === normalizedRaw)
  if (policyBinding) {
    const field = fields.find((item) => normalizeKey(item.key) === normalizeKey(policyBinding.featureKey))
    if (field) return { field, confidence: 0.97 }
  }
  const normalizedSuggested = normalizeKey(suggested ?? '')
  if (normalizedSuggested) {
    const exact = fields.find((item) => normalizeKey(item.key) === normalizedSuggested)
    if (exact) return { field: exact, confidence: 1 }
  }
  const key = fields.find((item) => normalizeKey(item.key) === normalizedRaw)
  if (key) return { field: key, confidence: 0.98 }
  for (const item of fields) {
    if ([item.name, ...item.aliases].some((alias) => normalizeKey(alias) === normalizedRaw)) {
      return { field: item, confidence: 0.94 }
    }
  }
  return undefined
}

export function normalizeRequirementValue(
  field: Pick<RequirementContractField, 'key' | 'valueType' | 'unit' | 'options'>,
  rawValue: JsonValue,
  rawUnit?: string,
  policy?: RequirementEvolutionPolicies['normalization']
): { value: JsonValue; unit?: string; confidence: number } {
  const alias = policy?.valueAliases?.find(item => item.featureKey === field.key && normalizeKey(item.alias) === normalizeKey(stringify(rawValue)))
  if (alias) rawValue = alias.value
  if (field.valueType === 'text') {
    const raw = stringify(rawValue).trim()
    const normalizedDate = field.key.endsWith('_date') ? normalizeDateText(raw) : undefined
    return { value: normalizedDate ?? raw, unit: field.unit, confidence: normalizedDate ? 0.99 : 0.96 }
  }
  if (field.valueType === 'object') {
    if (rawValue !== null && typeof rawValue === 'object' && !Array.isArray(rawValue)) return { value: rawValue, unit: field.unit, confidence: 0.98 }
    const parsed = parseSerializedObject(stringify(rawValue))
    if (parsed) return { value: parsed, unit: field.unit, confidence: 0.96 }
    return { value: { value: stringify(rawValue).trim() }, unit: field.unit, confidence: 0.78 }
  }
  if (field.valueType === 'list') {
    const parsed = Array.isArray(rawValue) ? rawValue : parseSerializedList(stringify(rawValue))
    const values = parsed ?? stringify(rawValue).split(/[,;、/]/).map((item) => item.trim()).filter(Boolean)
    return { value: values, unit: field.unit, confidence: Array.isArray(rawValue) || parsed ? 0.98 : 0.85 }
  }
  if (field.valueType === 'boolean') {
    if (typeof rawValue === 'boolean') return { value: rawValue, confidence: 1 }
    const normalized = normalizeKey(stringify(rawValue))
    const trueAliases = policy?.booleanTrueAliases ?? ['true', 'yes', 'required', 'included', 'provided', '1', '是', '需要', '配置']
    const falseAliases = policy?.booleanFalseAliases ?? ['false', 'no', 'notrequired', 'none', '0', '否', '不需要', '无']
    if (trueAliases.map(normalizeKey).includes(normalized)) return { value: true, confidence: 0.95 }
    if (falseAliases.map(normalizeKey).includes(normalized)) return { value: false, confidence: 0.95 }
    throw new Error(`Cannot parse '${stringify(rawValue)}' as boolean`)
  }
  if (field.valueType === 'enum') {
    const raw = stringify(rawValue).trim().toUpperCase().replace(/\s+/g, '')
    const option = field.options?.find((item) => item.toUpperCase().replace(/\s+/g, '') === raw)
    if (!option) throw new Error(`Value '${stringify(rawValue)}' is outside the published code set`)
    return { value: option, confidence: 1 }
  }
  if (field.valueType === 'range') {
    if (rawValue !== null && typeof rawValue === 'object' && !Array.isArray(rawValue)) return { value: rawValue, unit: field.unit, confidence: 0.96 }
    const numbers = stringify(rawValue).match(/[-+]?\d+(?:\.\d+)?/g)?.map(Number) ?? []
    if (!numbers.length) throw new Error(`Cannot parse '${stringify(rawValue)}' as range`)
    return {
      value: numbers.length === 1 ? { value: numbers[0] } : { min: numbers[0], max: numbers[1] },
      unit: field.unit ?? rawUnit,
      confidence: numbers.length > 1 ? 0.94 : 0.78
    }
  }
  const parsed = typeof rawValue === 'number' ? rawValue : Number(stringify(rawValue).match(/[-+]?\d+(?:\.\d+)?/)?.[0])
  if (!Number.isFinite(parsed)) throw new Error(`Cannot parse '${stringify(rawValue)}' as number`)
  const converted = convertUnit(parsed, rawUnit ?? inferUnit(stringify(rawValue)), field.unit, policy)
  return { value: converted.value, unit: field.unit ?? rawUnit, confidence: converted.confidence }
}

function parseSerializedList(value: string): JsonValue[] | undefined {
  const trimmed = value.trim()
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (!Array.isArray(parsed) || !parsed.every(isJsonScalar)) return undefined
    return parsed
  } catch {
    return undefined
  }
}

function parseSerializedObject(value: string): JsonObject | undefined {
  const trimmed = value.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return parsed as JsonObject
  } catch {
    return undefined
  }
}

function isJsonScalar(value: unknown): value is string | number | boolean | null {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value)
}

function normalizeDateText(value: string) {
  const iso = value.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (iso) return validIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const short = value.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/)
  if (!short) return undefined
  const first = Number(short[1])
  const second = Number(short[2])
  if (first <= 12 && second <= 12) return undefined
  const month = second > 12 ? first : second
  const day = second > 12 ? second : first
  const parsedYear = Number(short[3])
  const year = short[3].length === 2 ? (parsedYear <= 69 ? 2000 + parsedYear : 1900 + parsedYear) : parsedYear
  return validIsoDate(year, month, day)
}

function validIsoDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function convertUnit(value: number, sourceUnit?: string, targetUnit?: string, policy?: RequirementEvolutionPolicies['normalization']) {
  const source = normalizeUnit(sourceUnit)
  const target = normalizeUnit(targetUnit)
  if (!target || !source || source === target) return { value, confidence: source || !target ? 1 : 0.82 }
  const mapping = policy?.unitMappings.find((item) => normalizeUnit(item.sourceUnit) === source && normalizeUnit(item.targetUnit) === target)
  if (mapping) return { value: value * mapping.factor, confidence: 1 }
  if (policy?.unknownUnitPolicy === 'review') return { value, confidence: 0.55 }
  if (policy?.unknownUnitPolicy === 'reject') throw new Error(`Unsupported unit conversion from '${sourceUnit}' to '${targetUnit}'`)
  if (source === 'w' && target === 'kw') return { value: value / 1000, confidence: 1 }
  if (source === 'mw' && target === 'kw') return { value: value * 1000, confidence: 1 }
  if (source === 'kv' && target === 'v') return { value: value * 1000, confidence: 1 }
  if (source === 'v' && target === 'kv') return { value: value / 1000, confidence: 1 }
  throw new Error(`Unsupported unit conversion from '${sourceUnit}' to '${targetUnit}'`)
}

function sourceAuthority(field: RequirementContractField, sourceType: EvidenceSourceType) {
  const index = field.authority.indexOf(sourceType)
  if (index < 0) return 0.5
  return round(Math.max(0.62, 1 - index * 0.08))
}

function inferUnit(value: string) {
  const match = value.match(/\b(kW|MW|W|kV|V|Hz|rpm|%)\b/i)
  return match?.[1]
}

function normalizeUnit(value?: string) {
  return value?.trim().toLowerCase().replace('℃', '°c')
}

function stringify(value: JsonValue) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function normalizeKey(value: string) {
  return value.trim().toLowerCase().replace(/[\s_.\-/:()]+/g, '')
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
}

function round(value: number) {
  return Math.round(value * 10_000) / 10_000
}
