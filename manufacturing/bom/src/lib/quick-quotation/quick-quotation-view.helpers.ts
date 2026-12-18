import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type {
  JsonSchemaObjectType,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewScalar
} from '@xpert-ai/contracts'
import type {
  ConfigurationFactSourceType,
  ConfigurationFactStatus,
  QuickCostingAssumptions,
  QuickQuotationEvidenceReference,
  QuickQuotationFactValue,
  QuickQuotationScope,
  QuickQuotationSourceDocumentType,
  QuickQuoteFeatureConfirmationPolicy,
  QuickQuoteFeatureMatchMode,
  QuickQuoteFeatureMissingPolicy,
  QuickQuoteFeatureSourceKind,
  SuperBomFeatureValueType,
  SuperBomNodeType,
  SuperBomRuleAction,
  SuperBomRuleActionPayload,
  SuperBomRuleCondition
} from './quick-quotation.types'
import type { QuickQuotationCostingService } from './quick-quotation-costing.service'
import type { QuickQuotationProjectService } from './quick-quotation-project.service'
import { quickQuotationActionMessage, quickQuotationErrorDetail, quickQuotationText } from './quick-quotation-i18n'
import type { SuperBomVersionModelInput } from './super-bom.service'

const requireFromHere = createRequire(__filename)
const text = quickQuotationText

const actionInputSchema = {
  type: 'object',
  properties: {
    familyId: { type: 'string' },
    familyCode: { type: 'string' },
    familyName: { type: 'string' },
    description: { type: 'string' },
    familyStatus: { type: 'string' },
    versionId: { type: 'string' },
    targetVersionId: { type: 'string' },
    baseVersionId: { type: 'string' },
    version: { type: 'string' },
    changeSummary: { type: 'string' },
    modelJson: { type: 'string' },
    projectId: { type: 'string' },
    matchId: { type: 'string' },
    candidateKey: { type: 'string' },
    projectName: { type: 'string' },
    customerName: { type: 'string' },
    sourceProjectId: { type: 'string' },
    quantity: { type: 'number' },
    drawingDocumentId: { type: 'string' },
    sourceId: { type: 'string' },
    factKey: { type: 'string' },
    factId: { type: 'string' },
    factIdsJson: { type: 'string' },
    reviewDecision: { type: 'string' },
    valueJson: { type: 'string' },
    sourceType: { type: 'string' },
    sourceDocumentType: { type: 'string' },
    sourceReference: { type: 'string' },
    factStatus: { type: 'string' },
    confidence: { type: 'number' },
    evidenceJson: { type: 'string' },
    configurationJson: { type: 'string' },
    expectedRevision: { type: 'number' },
    technicalRevisionId: { type: 'string' },
    lineId: { type: 'string' },
    lineJson: { type: 'string' },
    lineOrderJson: { type: 'string' },
    assumptionsJson: { type: 'string' },
    manualUnitPricesJson: { type: 'string' },
    costingRevisionId: { type: 'string' },
    matchRunId: { type: 'string' },
    candidateMaterialId: { type: 'string' },
    priceConditionId: { type: 'string' },
    baseRevision: { type: 'number' },
    adjustmentRate: { type: 'number' },
    comment: { type: 'string' },
    confirmationMode: { type: 'string' },
    currency: { type: 'string' },
    quotationId: { type: 'string' },
    validDays: { type: 'number' },
    publish: { type: 'boolean' },
    locale: { type: 'string' }
  }
} satisfies JsonSchemaObjectType

export const SUPER_BOM_LIBRARY_ACTION_KEYS = new Set([
  'refresh',
  'create_super_bom_family',
  'create_super_bom_draft',
  'update_super_bom_family',
  'set_super_bom_family_status',
  'download_super_bom_template',
  'save_super_bom_model',
  'publish_super_bom_version',
  'delete_super_bom_draft'
])

export const QUICK_QUOTATION_ACTION_KEYS = new Set([
  'refresh',
  'create_quick_quotation_project',
  'copy_quick_quotation_project',
  'create_quick_quotation_project_revision',
  'upsert_configuration_fact',
  'review_configuration_fact',
  'review_configuration_facts',
  'save_product_configuration',
  'link_quick_quotation_drawing',
  'sync_quick_quotation_source_material_features',
  'upload_quick_quotation_source',
  'resolve_quick_quotation_source_file',
  'stop_quick_quotation_source_extraction',
  'restart_quick_quotation_source_extraction',
  'match_standard_pbom_candidates',
  'select_standard_pbom_candidate',
  'generate_technical_bom',
  'add_technical_bom_line',
  'update_technical_bom_line',
  'delete_technical_bom_line',
  'reorder_technical_bom_lines',
  'create_technical_bom_adjustment_revision',
  'validate_technical_bom',
  'lock_technical_bom',
  'preview_costing_revision',
  'start_material_price_match',
  'confirm_material_price_analogy',
  'create_costing_revision',
  'lock_costing_revision',
  'create_quotation_revision',
  'lock_quotation_revision',
  'publish_quick_quotation_ontology',
  'export_quick_quotation_excel'
])

export function remoteView(entry: string): XpertExtensionViewManifest['view'] {
  return {
    type: 'remote_component',
    runtime: 'react',
    protocolVersion: 1,
    component: { isolation: 'iframe', entry },
    dataSource: { mode: 'platform' }
  }
}

export function superBomLibraryActions(): XpertExtensionViewManifest['actions'] {
  return [
    action('refresh', 'Refresh', '刷新', 'refresh', 'ri-refresh-line'),
    action('create_super_bom_family', 'Create Super BOM Family', '创建超级 BOM 产品族', 'invoke', 'ri-folder-add-line'),
    action('create_super_bom_draft', 'Create Super BOM Draft', '创建超级 BOM 草稿', 'invoke', 'ri-git-branch-line'),
    action('update_super_bom_family', 'Update Super BOM Family', '更新超级 BOM 产品族', 'invoke', 'ri-edit-line'),
    action(
      'set_super_bom_family_status',
      'Set Super BOM Family Status',
      '设置超级 BOM 产品族状态',
      'invoke',
      'ri-archive-line'
    ),
    {
      ...action(
        'import_super_bom_workbook',
        'Import Super BOM Workbook',
        '导入超级 BOM 工作簿',
        'invoke',
        'ri-file-excel-2-line'
      ),
      transport: 'file'
    },
    action(
      'download_super_bom_template',
      'Download Import Template',
      '下载导入模板',
      'invoke',
      'ri-file-download-line'
    ),
    action('save_super_bom_model', 'Save Super BOM Model', '保存超级 BOM 模型', 'invoke', 'ri-save-line'),
    action(
      'publish_super_bom_version',
      'Publish Super BOM Version',
      '发布超级 BOM 版本',
      'invoke',
      'ri-git-commit-line'
    ),
    action('delete_super_bom_draft', 'Delete Super BOM Draft', '删除超级 BOM 草稿', 'invoke', 'ri-delete-bin-line')
  ]
}

export function quickQuotationActions(): XpertExtensionViewManifest['actions'] {
  return [
    action('refresh', 'Refresh', '刷新', 'refresh', 'ri-refresh-line'),
    action(
      'create_quick_quotation_project',
      'Create Quotation Project',
      '创建报价项目',
      'invoke',
      'ri-add-circle-line'
    ),
    action(
      'copy_quick_quotation_project',
      'Copy as New Quotation Project',
      '复制为新报价项目',
      'invoke',
      'ri-file-copy-2-line'
    ),
    action(
      'create_quick_quotation_project_revision',
      'Create Quotation Revision',
      '创建报价修订',
      'invoke',
      'ri-git-branch-line'
    ),
    action('upsert_configuration_fact', 'Save Configuration Fact', '保存配置事实', 'invoke', 'ri-equalizer-line'),
    action('review_configuration_fact', 'Review Configuration Fact', '审核配置事实', 'invoke', 'ri-shield-check-line'),
    action(
      'review_configuration_facts',
      'Accept Configuration Facts',
      '批量接受配置事实',
      'invoke',
      'ri-check-double-line'
    ),
    action('save_product_configuration', 'Save Product Configuration', '保存产品配置', 'invoke', 'ri-settings-3-line'),
    action('link_quick_quotation_drawing', 'Link Drawing', '关联图纸', 'invoke', 'ri-attachment-line'),
    action(
      'sync_quick_quotation_source_material_features',
      'Sync Material Features',
      '同步物料特性',
      'invoke',
      'ri-refresh-line'
    ),
    {
      ...action('upload_quick_quotation_source', 'Upload Source', '上传资料', 'invoke', 'ri-upload-cloud-2-line'),
      transport: 'file'
    },
    action(
      'resolve_quick_quotation_source_file',
      'Open Source Evidence',
      '打开来源证据',
      'invoke',
      'ri-file-search-line'
    ),
    action(
      'stop_quick_quotation_source_extraction',
      'Stop Source Extraction',
      '停止资料解析',
      'invoke',
      'ri-stop-circle-line'
    ),
    action('restart_quick_quotation_source_extraction', 'Reparse Source', '重新解析资料', 'invoke', 'ri-restart-line'),
    action('match_standard_pbom_candidates', 'Match Standard PBOM', '匹配标准 PBOM', 'invoke', 'ri-search-eye-line'),
    action(
      'select_standard_pbom_candidate',
      'Select Standard PBOM Candidate',
      '选择标准 PBOM 候选',
      'invoke',
      'ri-checkbox-circle-line'
    ),
    action('generate_technical_bom', 'Generate Technical BOM', '生成技术 BOM', 'invoke', 'ri-node-tree'),
    action('add_technical_bom_line', 'Add Technical BOM Line', '新增技术 BOM 行', 'invoke', 'ri-add-line'),
    action('update_technical_bom_line', 'Save Technical BOM Line', '保存技术 BOM 行', 'invoke', 'ri-edit-line'),
    action('delete_technical_bom_line', 'Delete Technical BOM Line', '删除技术 BOM 行', 'invoke', 'ri-delete-bin-line'),
    action(
      'reorder_technical_bom_lines',
      'Reorder Technical BOM Lines',
      '调整技术 BOM 行顺序',
      'invoke',
      'ri-drag-move-2-line'
    ),
    action(
      'create_technical_bom_adjustment_revision',
      'Create Technical BOM Adjustment Revision',
      '创建技术 BOM 调整修订',
      'invoke',
      'ri-git-branch-line'
    ),
    action('validate_technical_bom', 'Validate Technical BOM', '校验技术 BOM', 'invoke', 'ri-check-line'),
    action('lock_technical_bom', 'Lock Technical BOM', '锁定技术 BOM', 'invoke', 'ri-lock-line'),
    action('preview_costing_revision', 'Preview Costing Prices', '预览成本价格', 'invoke', 'ri-search-dollar-line'),
    action('start_material_price_match', 'Match Similar Material', '匹配相似物料', 'invoke', 'ri-git-merge-line'),
    action('confirm_material_price_analogy', 'Confirm Analog Price', '确认类比价格', 'invoke', 'ri-user-follow-line'),
    action('create_costing_revision', 'Calculate Cost', '计算成本', 'invoke', 'ri-calculator-line'),
    action('lock_costing_revision', 'Lock Costing', '锁定成本', 'invoke', 'ri-lock-line'),
    action('create_quotation_revision', 'Create Quotation Revision', '生成报价版本', 'invoke', 'ri-file-list-3-line'),
    action('lock_quotation_revision', 'Lock Quotation', '锁定报价', 'invoke', 'ri-lock-line'),
    action(
      'publish_quick_quotation_ontology',
      'Publish Semantic Snapshot',
      '发布语义快照',
      'invoke',
      'ri-share-forward-line'
    ),
    action(
      'export_quick_quotation_excel',
      'Download Quotation Excel',
      '下载报价 Excel',
      'invoke',
      'ri-file-download-line'
    )
  ]
}

export function action(
  key: string,
  en: string,
  zh: string,
  actionType: 'refresh' | 'invoke',
  icon: string,
  permissions?: string[]
): NonNullable<XpertExtensionViewManifest['actions']>[number] {
  return {
    key,
    label: text(en, zh),
    icon,
    placement: 'toolbar',
    actionType,
    ...(actionType === 'invoke' ? { inputSchema: actionInputSchema } : {}),
    ...(permissions ? { permissions } : {})
  }
}

export function scopeFromContext(context: XpertResolvedViewHostContext): QuickQuotationScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId ?? undefined,
    userId: context.userId
  }
}

export function tableResult(
  key: string,
  items: object[],
  total: number,
  page: number,
  pageSize: number
): XpertViewDataResult {
  return {
    items,
    total,
    summary: { tableKey: key },
    meta: { tableKey: key, table: { key, items, total, page, pageSize } }
  }
}

export function getStringParameter(
  parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined,
  key: string
): string | undefined {
  const value = parameters?.[key]
  const normalized = Array.isArray(value) ? value[0] : value
  return typeof normalized === 'string' && normalized.trim() ? normalized.trim() : undefined
}

export function requireStringParameter(
  parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined,
  key: string
): string {
  const value = getStringParameter(parameters, key)
  if (!value) throw new Error(`${key} is required`)
  return value
}

export function getInputString(request: XpertViewActionRequest, key: string): string | undefined {
  const value = request.input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function requireInputString(request: XpertViewActionRequest, key: string): string {
  const value = getInputString(request, key)
  if (!value) throw new Error(`${key} is required`)
  return value
}

export function getInputNumber(request: XpertViewActionRequest, key: string): number | undefined {
  const value = request.input?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function getInputBoolean(request: XpertViewActionRequest, key: string): boolean | undefined {
  const value = request.input?.[key]
  return typeof value === 'boolean' ? value : undefined
}

export function readFactInput(
  request: XpertViewActionRequest
): Parameters<QuickQuotationProjectService['upsertFact']>[2] {
  return {
    key: requireInputString(request, 'factKey'),
    value: parseFactValue(requireInputString(request, 'valueJson')),
    sourceType: parseFactSourceType(getInputString(request, 'sourceType')),
    sourceReference: getInputString(request, 'sourceReference'),
    status: parseFactStatus(getInputString(request, 'factStatus')),
    confidence: getInputNumber(request, 'confidence'),
    evidence: getInputString(request, 'evidenceJson')
      ? parseEvidence(requireInputString(request, 'evidenceJson'))
      : undefined,
    expectedRevision: getInputNumber(request, 'expectedRevision')
  }
}

export function readCostingInput(
  request: XpertViewActionRequest
): Parameters<QuickQuotationCostingService['createCostingRevision']>[2] {
  const assumptions = getInputString(request, 'assumptionsJson')
    ? (parseRecord(
        requireInputString(request, 'assumptionsJson'),
        'assumptionsJson'
      ) as Partial<QuickCostingAssumptions>)
    : undefined
  const manualUnitPrices = getInputString(request, 'manualUnitPricesJson')
    ? parseNumberRecord(requireInputString(request, 'manualUnitPricesJson'))
    : undefined
  return { assumptions, manualUnitPrices }
}

export function parseFactSourceType(value?: string): ConfigurationFactSourceType | undefined {
  if (!value) return undefined
  if (
    value === 'manual' ||
    value === 'project_copy' ||
    value === 'drawing' ||
    value === 'image' ||
    value === 'technical_agreement' ||
    value === 'excel' ||
    value === 'default_rule' ||
    value === 'derived_rule'
  )
    return value
  throw new Error('sourceType is invalid')
}

export function parseSourceDocumentType(value: string): QuickQuotationSourceDocumentType {
  if (
    value === 'drawing' ||
    value === 'technical_agreement' ||
    value === 'excel' ||
    value === 'image' ||
    value === 'other'
  )
    return value
  throw new Error('sourceDocumentType is invalid')
}

export function parseFactStatus(value?: string): ConfigurationFactStatus | undefined {
  if (!value) return undefined
  if (value === 'candidate' || value === 'confirmed' || value === 'conflict' || value === 'rejected') return value
  throw new Error('factStatus is invalid')
}

export function parseProductConfiguration(value: string): Record<string, QuickQuotationFactValue> {
  const record = parseRecord(value, 'configurationJson')
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [key, jsonFactValue(item, `configurationJson.${key}`)])
  )
}

export function parseSuperBomModel(value: string): SuperBomVersionModelInput {
  const record = parseRecord(value, 'modelJson')
  const features = record['features']
  const featureBindings = record['featureBindings']
  const nodes = record['nodes']
  const rules = record['rules']
  if (!Array.isArray(features) || !Array.isArray(nodes) || !Array.isArray(rules)) {
    throw new Error('modelJson must contain valid features, nodes and rules arrays')
  }
  if (featureBindings !== undefined && !Array.isArray(featureBindings)) {
    throw new Error('modelJson.featureBindings must be an array')
  }
  return {
    expectedRevision: optionalJsonNumber(record, 'expectedRevision'),
    features: features.map((item, index) => parseFeature(item, index)),
    featureBindings: featureBindings?.map((item, index) => parseFeatureBinding(item, index)),
    nodes: nodes.map((item, index) => parseNode(item, index)),
    rules: rules.map((item, index) => parseRule(item, index))
  }
}

export function isJsonRecord(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return Boolean(value) && !Array.isArray(value) && typeof value === 'object'
}

export function parseFeature(item: JsonValue, index: number): SuperBomVersionModelInput['features'][number] {
  const record = requireJsonRecord(item, `features[${index}]`)
  const valueType = requireJsonText(record, 'valueType')
  if (!isFeatureValueType(valueType)) throw new Error(`features[${index}].valueType is invalid`)
  const options = record['options']
  const matchPolicyValue = record['matchPolicy']
  if (options !== undefined && !Array.isArray(options)) throw new Error(`features[${index}].options must be an array`)
  const matchPolicy =
    matchPolicyValue === undefined || matchPolicyValue === null
      ? undefined
      : parseFeatureMatchPolicy(matchPolicyValue, `features[${index}].matchPolicy`)
  return {
    key: requireJsonText(record, 'key'),
    name: requireJsonText(record, 'name'),
    description: optionalJsonText(record, 'description'),
    valueType,
    required: optionalJsonBoolean(record, 'required'),
    matchPolicy,
    position: optionalJsonNumber(record, 'position'),
    options: options?.map((option, optionIndex) => {
      const optionRecord = requireJsonRecord(option, `features[${index}].options[${optionIndex}]`)
      return {
        code: requireJsonText(optionRecord, 'code'),
        label: requireJsonText(optionRecord, 'label'),
        value: jsonFactValue(optionRecord['value'], `features[${index}].options[${optionIndex}].value`),
        position: optionalJsonNumber(optionRecord, 'position'),
        active: optionalJsonBoolean(optionRecord, 'active')
      }
    })
  }
}

export function parseFeatureMatchPolicy(
  value: JsonValue,
  label: string
): NonNullable<SuperBomVersionModelInput['features'][number]['matchPolicy']> {
  const record = requireJsonRecord(value, label)
  const mode = optionalJsonText(record, 'mode')
  if (mode !== undefined && !isFeatureMatchMode(mode)) throw new Error(`${label}.mode is invalid`)
  const missingPolicy = optionalJsonText(record, 'missingPolicy')
  if (missingPolicy !== undefined && !isFeatureMissingPolicy(missingPolicy)) {
    throw new Error(`${label}.missingPolicy is invalid`)
  }
  return {
    mode,
    requiredForMatch: optionalJsonBoolean(record, 'requiredForMatch'),
    weight: optionalJsonNumber(record, 'weight'),
    missingPolicy
  }
}

export function parseFeatureBinding(
  item: JsonValue,
  index: number
): NonNullable<SuperBomVersionModelInput['featureBindings']>[number] {
  const record = requireJsonRecord(item, `featureBindings[${index}]`)
  const sourceKind = requireJsonText(record, 'sourceKind')
  if (!isFeatureSourceKind(sourceKind)) throw new Error(`featureBindings[${index}].sourceKind is invalid`)
  const confirmationPolicy = optionalJsonText(record, 'confirmationPolicy')
  if (confirmationPolicy !== undefined && !isFeatureConfirmationPolicy(confirmationPolicy)) {
    throw new Error(`featureBindings[${index}].confirmationPolicy is invalid`)
  }
  return {
    featureKey: requireJsonText(record, 'featureKey'),
    sourceKind,
    sourceCategoryCode: optionalJsonText(record, 'sourceCategoryCode'),
    sourceAttributeCode: requireJsonText(record, 'sourceAttributeCode'),
    priority: optionalJsonNumber(record, 'priority'),
    confirmationPolicy,
    active: optionalJsonBoolean(record, 'active')
  }
}

export function parseNode(item: JsonValue, index: number): SuperBomVersionModelInput['nodes'][number] {
  const record = requireJsonRecord(item, `nodes[${index}]`)
  const rawNodeType = optionalJsonText(record, 'nodeType')
  const nodeType =
    rawNodeType === undefined ? undefined : isNodeType(rawNodeType) ? rawNodeType : invalidNodeType(index)
  const metadata = record['metadata']
  if (metadata !== undefined && !isJsonRecord(metadata)) throw new Error(`nodes[${index}].metadata must be an object`)
  return {
    nodeKey: requireJsonText(record, 'nodeKey'),
    parentNodeKey: optionalJsonText(record, 'parentNodeKey'),
    nodeType,
    description: requireJsonText(record, 'description'),
    specification: optionalJsonText(record, 'specification'),
    quantity: optionalJsonNumber(record, 'quantity'),
    unit: optionalJsonText(record, 'unit'),
    baseIncluded: optionalJsonBoolean(record, 'baseIncluded'),
    position: optionalJsonNumber(record, 'position'),
    metadata: metadata ? scalarRecord(metadata, `nodes[${index}].metadata`) : undefined
  }
}

export function parseRule(item: JsonValue, index: number): SuperBomVersionModelInput['rules'][number] {
  const record = requireJsonRecord(item, `rules[${index}]`)
  const action = requireJsonText(record, 'action')
  if (!isRuleAction(action)) throw new Error(`rules[${index}].action is invalid`)
  return {
    code: requireJsonText(record, 'code'),
    name: requireJsonText(record, 'name'),
    priority: optionalJsonNumber(record, 'priority'),
    targetNodeKey: requireJsonText(record, 'targetNodeKey'),
    action,
    condition: parseRuleCondition(record['condition'], `rules[${index}].condition`),
    payload:
      record['payload'] === undefined || record['payload'] === null
        ? undefined
        : parseRulePayload(record['payload'], `rules[${index}].payload`),
    active: optionalJsonBoolean(record, 'active'),
    explanation: optionalJsonText(record, 'explanation')
  }
}

export function parseRuleCondition(value: JsonValue | undefined, label: string): SuperBomRuleCondition {
  const record = requireJsonRecord(value, label)
  if (typeof record['factKey'] === 'string') {
    const operator = requireJsonText(record, 'operator')
    if (!['eq', 'neq', 'in', 'not_in', 'exists', 'not_exists', 'gte', 'lte', 'contains'].includes(operator)) {
      throw new Error(`${label}.operator is invalid`)
    }
    return {
      factKey: requireJsonText(record, 'factKey'),
      operator: operator as 'eq' | 'neq' | 'in' | 'not_in' | 'exists' | 'not_exists' | 'gte' | 'lte' | 'contains',
      value: record['value'] === undefined ? undefined : jsonFactValue(record['value'], `${label}.value`)
    }
  }
  const all = parseConditionList(record['all'], `${label}.all`)
  const any = parseConditionList(record['any'], `${label}.any`)
  const not = record['not'] === undefined ? undefined : parseRuleCondition(record['not'], `${label}.not`)
  if (!all?.length && !any?.length && !not) throw new Error(`${label} must define factKey, all, any or not`)
  return { all, any, not }
}

export function parseConditionList(value: JsonValue | undefined, label: string): SuperBomRuleCondition[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`)
  return value.map((item, index) => parseRuleCondition(item, `${label}[${index}]`))
}

export function parseRulePayload(value: JsonValue, label: string): SuperBomRuleActionPayload {
  const record = requireJsonRecord(value, label)
  const derivedFacts = record['derivedFacts']
  if (derivedFacts !== undefined && !Array.isArray(derivedFacts))
    throw new Error(`${label}.derivedFacts must be an array`)
  return {
    replacementNodeKey: optionalJsonText(record, 'replacementNodeKey'),
    description: optionalJsonText(record, 'description'),
    specification: optionalJsonText(record, 'specification'),
    quantity: optionalJsonNumber(record, 'quantity'),
    unit: optionalJsonText(record, 'unit'),
    derivedFacts: derivedFacts?.map((item, index) => {
      const fact = requireJsonRecord(item, `${label}.derivedFacts[${index}]`)
      return {
        key: requireJsonText(fact, 'key'),
        value: jsonFactValue(fact['value'], `${label}.derivedFacts[${index}].value`)
      }
    })
  }
}

export function jsonFactValue(value: JsonValue | undefined, label: string): QuickQuotationFactValue {
  if (value === undefined) throw new Error(`${label} is required`)
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return value
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value
  throw new Error(`${label} must be a scalar or string array`)
}

export function requireJsonRecord(value: JsonValue | undefined, label: string): { [key: string]: JsonValue } {
  if (!isJsonRecord(value)) throw new Error(`${label} must be an object`)
  return value
}

export function requireJsonText(record: { [key: string]: JsonValue }, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} is required`)
  return value.trim()
}

export function optionalJsonText(record: { [key: string]: JsonValue }, key: string): string | undefined {
  const value = record[key]
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new Error(`${key} must be a string`)
  return value.trim() || undefined
}

export function optionalJsonNumber(record: { [key: string]: JsonValue }, key: string): number | undefined {
  const value = record[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be a number`)
  return value
}

export function optionalJsonBoolean(record: { [key: string]: JsonValue }, key: string): boolean | undefined {
  const value = record[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'boolean') throw new Error(`${key} must be a boolean`)
  return value
}

export function scalarRecord(
  record: { [key: string]: JsonValue },
  label: string
): Record<string, string | number | boolean | null> {
  const result: Record<string, string | number | boolean | null> = {}
  for (const [key, value] of Object.entries(record)) {
    if (value !== null && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      throw new Error(`${label}.${key} must be a scalar`)
    }
    result[key] = value
  }
  return result
}

export function isFeatureValueType(value: string): value is SuperBomFeatureValueType {
  return ['string', 'number', 'boolean', 'enum', 'multi_enum'].includes(value)
}

export function isFeatureMatchMode(value: string): value is QuickQuoteFeatureMatchMode {
  return ['exact', 'set_contains', 'numeric_range', 'semantic'].includes(value)
}

export function isFeatureMissingPolicy(value: string): value is QuickQuoteFeatureMissingPolicy {
  return ['block', 'warn', 'ignore'].includes(value)
}

export function isFeatureSourceKind(value: string): value is QuickQuoteFeatureSourceKind {
  return ['drawing_characteristic', 'document_attribute', 'excel_attribute'].includes(value)
}

export function isFeatureConfirmationPolicy(value: string): value is QuickQuoteFeatureConfirmationPolicy {
  return value === 'manual' || value === 'trusted_source'
}

export function isNodeType(value: string): value is SuperBomNodeType {
  return value === 'assembly' || value === 'material' || value === 'operation'
}

export function invalidNodeType(index: number): never {
  throw new Error(`nodes[${index}].nodeType is invalid`)
}

export function isRuleAction(value: string): value is SuperBomRuleAction {
  return value === 'include' || value === 'exclude' || value === 'replace' || value === 'derive'
}

export function parseTechnicalLine(
  value: string,
  update: true
): Parameters<QuickQuotationProjectService['updateTechnicalLine']>[3]
export function parseTechnicalLine(
  value: string,
  update: false
): Parameters<QuickQuotationProjectService['addTechnicalLine']>[2]
export function parseTechnicalLine(value: string, update: boolean) {
  const record = parseRecord(value, 'lineJson')
  if (!update && (typeof record['description'] !== 'string' || !record['description'].trim())) {
    throw new Error('lineJson.description is required')
  }
  return record
}

export function parseFactValue(value: string): QuickQuotationFactValue {
  const parsed = parseJson(value, 'valueJson')
  if (parsed === null || typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean') {
    return parsed
  }
  if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) return parsed
  throw new Error('valueJson must be a string, number, boolean, null, or string array')
}

export function parseEvidence(value: string): QuickQuotationEvidenceReference {
  return parseRecord(value, 'evidenceJson') as QuickQuotationEvidenceReference
}

export function parseNumberRecord(value: string): Record<string, number> {
  const record = parseRecord(value, 'manualUnitPricesJson')
  const result: Record<string, number> = {}
  for (const [key, item] of Object.entries(record)) {
    if (typeof item !== 'number' || !Number.isFinite(item) || item < 0) {
      throw new Error(`manualUnitPricesJson.${key} must be a non-negative number`)
    }
    result[key] = item
  }
  return result
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

export function parseJson(value: string, label: string): JsonValue {
  try {
    return JSON.parse(value) as JsonValue
  } catch {
    throw new Error(`${label} must be valid JSON`)
  }
}

export function parseRecord(value: string, label: string): { [key: string]: JsonValue } {
  const parsed = parseJson(value, label)
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error(`${label} must be a JSON object`)
  return parsed
}

export function parseStringArray(value: string, label: string): string[] {
  const parsed = parseJson(value, label)
  if (!Array.isArray(parsed) || !parsed.length || parsed.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new Error(`${label} must be a non-empty JSON string array`)
  }
  return parsed.map((item) => String(item).trim())
}

export function success(message: string): XpertViewActionResult {
  return {
    success: true,
    refresh: true,
    message: quickQuotationActionMessage(message)
  }
}

export function failure(message: string, data?: Record<string, string>): XpertViewActionResult {
  return {
    success: false,
    message: quickQuotationActionMessage(message),
    data
  }
}

export function safeError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 2000) : 'Unknown quick quotation error'
}

export function localizedErrorDetail(error: unknown, locale?: string): string {
  const detail = quickQuotationErrorDetail(error)
  return (locale?.toLowerCase().replace(/_/g, '-').startsWith('zh') ? detail.zh_Hans : detail.en_US) ?? safeError(error)
}

export function unsupportedEntry(): XpertRemoteComponentEntry {
  return {
    html: '<!doctype html><html><body>Unsupported quick quotation component.</body></html>',
    contentType: 'text/html; charset=utf-8'
  }
}

export async function readPackageFile(packageName: string, relativePath: string): Promise<string> {
  const packageJsonPath = requireFromHere.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJsonPath), relativePath), 'utf8')
}
