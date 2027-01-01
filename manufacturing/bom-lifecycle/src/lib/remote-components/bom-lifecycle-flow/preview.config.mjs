import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../../../xpert')
const caseId = '7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21'
const baselineId = '1c94fd76-cec3-4f31-860b-31a5afd004aa'
const technicalBomId = '64cc41af-55ae-48c7-9832-501aa24c781c'
const agentExecution = {
  id: '75537b88-21af-4fe4-bfd8-e7bbdca94ae7', caseId, baselineId, workflow: 'requirement_extraction',
  agentKey: 'Agent_InquiryEngineer', requestId: '55555555-5555-4555-8555-555555555555',
  taskId: 'd8880739-9371-40a8-8e3e-3b59fa05c05f', conversationId: '804a489a-9cf2-4b23-b69d-69b7e2d0c64e',
  executionId: '4db65129-4cf8-48f0-82d8-ccdf28454392', threadId: 'a9a9701f-d399-4a3f-84e7-60e2ae0c7c0d',
  status: 'succeeded', startedAt: '2026-08-11T08:19:51.315Z', updatedAt: '2026-08-11T08:30:09.581Z', completedAt: '2026-08-11T08:30:09.581Z'
}
const agentExecutionHistory = [
  {
    ...agentExecution,
    id: '48fe8880-838b-4187-96f4-dc04fbd0d1b8',
    requestId: '612480c3-cfda-4248-a843-e20bd257bc80',
    conversationId: 'f50fc593-114a-4acb-957f-6dfc60144291',
    executionId: '7723cb3e-2b21-4aa8-bd09-f46fcacfa8f1',
    status: 'interrupted',
    startedAt: '2026-08-11T07:42:10.000Z',
    updatedAt: '2026-08-11T07:46:30.000Z',
    completedAt: '2026-08-11T07:46:30.000Z',
    errorMessage: 'The local service restarted before the execution status was finalized.'
  },
  agentExecution
]

const source = (index, name, sourceType, provider, confidence = .96) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  name, sourceType, status: 'recognized', knowledgebaseId: '272cd152-acf5-4d50-bb4b-3fb6b6f9c069',
  knowledgeDocumentId: `knowledge-document-${index}`, platformStatus: 'finish', processingProgress: 100,
  processorType: 'platform', recognitionProvider: provider, recognitionConfidence: confidence,
  chunkCount: 20 + index * 7, snapshotRevision: `snapshot-${index}`
})

const sources = [
  source(1, '01 示例汽车电动机合同 CASE-001.pdf', 'contract', 'Baidu OCR', .968),
  source(2, '02 Automotive Traction Motor Data Sheet.pdf', 'datasheet', 'PaddleOCR-VL', .942),
  source(3, '03 Automotive Motor General Specification.pdf', 'technical_agreement', 'Baidu OCR', .925),
  source(4, '04 315kW 汽车驱动电机技术数据.docx', 'datasheet', 'platform', .937),
  { ...source(5, '05 315kW 汽车驱动电机外形图.pdf', 'drawing', 'OCR + Vision', .914), status: 'reviewing', platformStatus: 'reviewing' }
]

const requirementFixtures = [
  ['ambient_temperature', 'electrical_performance', 40, '°C', 'candidate', .85, 'medium'],
  ['efficiency', 'electrical_performance', 93, '%', 'candidate', .87, 'medium'],
  ['insulation_class', 'electrical_performance', 'F', '', 'candidate', .91, 'high'],
  ['protection_grade', 'electrical_performance', 'IP54', '', 'candidate', .90, 'high'],
  ['rated_voltage', 'electrical_performance', 400, 'V', 'candidate', .90, 'critical'],
  ['rated_power', 'electrical_performance', 315, 'kW', 'confirmed', .99, 'low'],
  ['frequency', 'electrical_performance', 50, 'Hz', 'confirmed', .98, 'low'],
  ['pole_count', 'mechanical_structure', 4, '', 'confirmed', .97, 'low']
]

const requirements = requirementFixtures.map(([key, category, value, unit, status, confidence, risk], index) => ({
  id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  baselineId, requirementKey: key, category, normalizedValue: value, unit, status, riskLevel: risk,
  confidence, confidenceBand: confidence >= .92 ? 'high' : confidence >= .8 ? 'medium' : 'low', evidenceCount: 2, humanEvidenceCount: 0,
  evidence: [{ sourceDocumentId: sources[index % sources.length].id, sourceName: sources[index % sources.length].name, knowledgebaseId: sources[index % sources.length].knowledgebaseId, knowledgeDocumentId: sources[index % sources.length].knowledgeDocumentId, chunkId: `chunk-${index + 1}`, sourceType: sources[index % sources.length].sourceType, page: (index % 8) + 2, evidenceText: `示例汽车驱动电机受控资料明确列示 ${key}: ${value}${unit || ''}。`, recognitionConfidence: confidence }]
}))

const requirementFieldDefinitions = [
  ['product_configuration', '产品与配置', 100, 'platform', '平台', '按指定汽车电机平台执行，不得跨平台替代', true, true],
  ['product_configuration', '产品与配置', 100, 'machine_type', '机型', '按汽车驱动电机合同约定机型执行', true, true],
  ['product_configuration', '产品与配置', 100, 'bearing_brand', '轴承品牌', '使用产品族许可的轴承品牌', true, true],
  ['electrical_performance', '电气性能', 200, 'ambient_temperature', '环境温度', '环境温度不高于 40 °C', false, false],
  ['electrical_performance', '电气性能', 200, 'efficiency', '能效', '能效不低于 93%', false, false],
  ['electrical_performance', '电气性能', 200, 'insulation_class', '绝缘等级', '绝缘等级不低于 F', true, true],
  ['electrical_performance', '电气性能', 200, 'protection_grade', '防护等级', '防护等级不低于 IP54', true, true],
  ['electrical_performance', '电气性能', 200, 'rated_voltage', '额定电压', '额定电压为 400 V', true, true],
  ['electrical_performance', '电气性能', 200, 'rated_power', '额定功率', '额定功率为 315 kW', true, true],
  ['electrical_performance', '电气性能', 200, 'frequency', '额定频率', '额定频率为 50 Hz', true, true],
  ['mechanical_structure', '机械结构', 300, 'pole_count', '极数', '采用 4 极汽车驱动电机配置', true, true],
  ['mechanical_structure', '机械结构', 300, 'mounting', '安装方式', '安装方式必须由总装布置确认', true, true],
  ['mechanical_structure', '机械结构', 300, 'bearing_de', '驱动端轴承', '记录驱动端轴承规格', false, false],
  ['mechanical_structure', '机械结构', 300, 'bearing_nde', '非驱动端轴承', '记录非驱动端轴承规格', false, false],
  ['mechanical_structure', '机械结构', 300, 'rotation_direction', '旋转方向', '记录整车布置要求的旋转方向', false, false],
  ['environmental_protection', '环境与防护', 400, 'cooling_method', '冷却方式', '冷却方式必须适配汽车动力总成热管理', true, true],
  ['environmental_protection', '环境与防护', 400, 'operating_altitude', '工作海拔', '记录车辆目标市场的工作海拔', false, true],
  ['accessories', '附件与测温', 500, 'anti_condensation_heater', '防凝露加热器', '配置防凝露加热器', true, true],
  ['accessories', '附件与测温', 500, 'winding_temperature', '绕组测温', '记录绕组测温元件配置', false, false],
  ['certification', '认证与合规', 600, 'explosion_protection', '防爆要求', '特殊车型项目必须明确防爆要求', true, true]
]

function requirementReviewFields(state) {
  return requirementFieldDefinitions.map(([categoryCode, categoryName, categoryPosition, fieldKey, fieldName, fieldDescription, required, isBlocking], fieldPosition) => {
    const requirement = state.requirements.find((item) => item.requirementKey === fieldKey)
    return {
      id: requirement?.id ?? `missing:case:${fieldKey}`,
      requirementId: requirement?.id ?? null,
      baselineId,
      scopeId: 'case',
      fieldKey,
      fieldName,
      fieldDescription,
      fieldPosition,
      categoryCode,
      categoryName,
      categoryPosition,
      categoryOwner: 'super_bom',
      owner: 'super_bom',
      valueType: typeof requirement?.normalizedValue === 'number' ? 'number' : 'text',
      unit: requirement?.unit ?? null,
      required,
      requiredForMatch: required,
      missingPolicy: isBlocking ? 'block' : 'review',
      normalizedValue: requirement?.normalizedValue ?? null,
      status: requirement?.status ?? 'missing',
      riskLevel: requirement?.riskLevel ?? (isBlocking ? 'critical' : 'medium'),
      confidence: requirement?.confidence ?? null,
      confidenceBand: requirement?.confidenceBand ?? null,
      confidenceBreakdown: requirement?.confidenceBreakdown ?? { recognition: requirement?.confidence ?? 0 },
      evidenceCount: requirement?.evidence?.length ?? 0,
      humanEvidenceCount: 0,
      isBlocking: requirement ? ['candidate', 'conflict'].includes(requirement.status) : isBlocking,
      nextAction: requirement ? requirement.status === 'confirmed' ? 'view' : 'review' : 'supply_evidence'
    }
  })
}

const bomLines = [
  ['0000', null, 0, '汽车驱动电机总成', 'AUTO-MOTOR-315', '汽车驱动电机总成', 'formal', 1, '台'],
  ['1000', '0000', 1, '定子组件', 'AUTO-MOTOR-315-STAT', '定子组件', 'formal', 1, '套'],
  ['1100', '1000', 2, '定子铁心', 'AUTO-MOTOR-315-STC', '定子铁心', 'formal', 1, '件'],
  ['1200', '1000', 2, '定子绕组', 'AUTO-MOTOR-315-WDG', '定子绕组', 'formal', 1, '套'],
  ['2000', '0000', 1, '转子组件', 'AUTO-MOTOR-315-ROTR', '转子组件', 'formal', 1, '套'],
  ['3000', '0000', 1, '轴承系统', 'AUTO-MOTOR-315-BRG', '轴承系统', 'formal', 1, '套'],
  ['4000', '0000', 1, '冷却系统', 'AUTO-MOTOR-315-COL', '液冷系统', 'formal', 1, '套'],
  ['5000', '0000', 1, '防凝露加热器', '', '防凝露加热器（待定）', 'placeholder', 1, '台']
].map(([lineKey, parentLineKey, level, componentRole, materialNo, materialName, materialReferenceStatus, quantity, unit], index) => ({
  id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  lineKey, parentLineKey, level, componentRole, materialNo, materialName, materialReferenceStatus, quantity, unit, status: 'active'
}))

const configurationNodes = bomLines.map((line, sortIndex) => ({
  id: `40000000-0000-4000-8000-${String(sortIndex + 1).padStart(12, '0')}`,
  nodeKey: line.lineKey,
  parentNodeKey: line.parentLineKey,
  level: line.level,
  sortIndex,
  itemNumber: line.materialNo || `AUTO-MOTOR-PENDING-${line.lineKey}`,
  name: line.materialName,
  quantity: line.quantity,
  unit: line.unit,
  version: 'R1',
  material: line.materialReferenceStatus,
  dimension: line.level === 0 ? '315 kW / 400 V' : '',
  attributes: {}
}))

const configurationDifferences = [
  {
    id: '41000000-0000-4000-8000-000000000001', featureKey: 'rated_voltage', featureName: '额定电压调整', differenceType: 'update',
    pbomValue: { value: 380, unit: 'V' }, targetValue: { value: 400, unit: 'V' }, decision: 'pending',
    resolution: { action: 'update', effect: 'root_attribute', featureKey: 'rated_voltage', targetNodeKey: '0000' },
    confidence: .98, riskLevel: 'high', requiresNewMaterial: false, affectedNodeKeys: ['0000'], requirementIds: [requirements[4].id], evidenceCount: 1,
    ruleCode: 'AUTO-VOLTAGE-DERIVE', ruleName: '整机额定电压投影', ruleExplanation: '将合同额定电压投影到技术 BOM 根节点属性。'
  },
  {
    id: '41000000-0000-4000-8000-000000000002', featureKey: 'cooling_method', featureName: '冷却系统版本变更', differenceType: 'replace',
    pbomValue: { itemNumber: 'AUTO-MOTOR-315-COL', name: '液冷系统 R1' }, targetValue: { itemNumber: 'AUTO-MOTOR-315-COL-R2', name: '液冷系统 R2' }, decision: 'pending',
    resolution: { action: 'replace', effect: 'material_structure', targetNodeKey: '4000', materialNo: 'AUTO-MOTOR-315-COL-R2' },
    confidence: .94, riskLevel: 'medium', requiresNewMaterial: false, affectedNodeKeys: ['4000'], requirementIds: [], evidenceCount: 1,
    ruleCode: 'AUTO-COOLING-REPLACE', ruleName: '热管理配置替换', ruleExplanation: '整车热管理约束要求替换冷却系统受控版本。'
  },
  {
    id: '41000000-0000-4000-8000-000000000003', featureKey: 'anti_condensation_heater', featureName: '新增防凝露加热器', differenceType: 'add',
    pbomValue: null, targetValue: { voltage: '400 V', mounting: 'B3' }, decision: 'pending',
    resolution: { action: 'add', effect: 'material_structure', targetNodeKey: '5000', materialName: '防凝露加热器' },
    confidence: .91, riskLevel: 'medium', requiresNewMaterial: true, affectedNodeKeys: ['5000'], requirementIds: [], evidenceCount: 1,
    ruleCode: 'AUTO-HEATER-INCLUDE', ruleName: '环境附件配置', ruleExplanation: '环境要求命中附件新增规则，正式物料号需由主数据流程补齐。'
  },
  {
    id: '41000000-0000-4000-8000-000000000004', featureKey: 'insulation_class', featureName: '绝缘等级更新', differenceType: 'update',
    pbomValue: 'E', targetValue: 'F', decision: 'accepted', decisionComment: '按受控技术数据表确认',
    resolution: { action: 'update', effect: 'root_attribute', featureKey: 'insulation_class', targetNodeKey: '0000' },
    confidence: .97, riskLevel: 'low', requiresNewMaterial: false, affectedNodeKeys: ['0000'], requirementIds: [requirements[2].id], evidenceCount: 1
  },
  {
    id: '41000000-0000-4000-8000-000000000005', featureKey: 'bearing_de', featureName: '驱动端轴承替换', differenceType: 'replace',
    pbomValue: 'AUTO-MOTOR-315-BRG-R1', targetValue: 'AUTO-MOTOR-315-BRG-R2', decision: 'accepted', decisionComment: '采用产品族许可版本',
    resolution: { action: 'replace', effect: 'material_structure', targetNodeKey: '3000', materialNo: 'AUTO-MOTOR-315-BRG-R2' },
    confidence: .93, riskLevel: 'medium', requiresNewMaterial: false, affectedNodeKeys: ['3000'], requirementIds: [], evidenceCount: 1
  },
  {
    id: '41000000-0000-4000-8000-000000000006', featureKey: 'sensor_harness', featureName: '新增温度传感器线束', differenceType: 'add',
    pbomValue: null, targetValue: { itemNumber: 'AUTO-MOTOR-315-HAR', quantity: 1 }, decision: 'accepted', decisionComment: '采用标准线束',
    resolution: { action: 'add', effect: 'material_structure', targetNodeKey: '1000', materialNo: 'AUTO-MOTOR-315-HAR' },
    confidence: .89, riskLevel: 'medium', requiresNewMaterial: false, affectedNodeKeys: ['1000'], requirementIds: [], evidenceCount: 1
  },
  {
    id: '41000000-0000-4000-8000-000000000007', featureKey: 'mounting', featureName: '安装方式确认', differenceType: 'update',
    pbomValue: 'B35', targetValue: 'B3', decision: 'ignored', decisionComment: '保留 PBOM 安装基座并调整外部接口',
    resolution: { action: 'update', effect: 'root_attribute', featureKey: 'mounting', targetNodeKey: '0000' },
    confidence: .86, riskLevel: 'low', requiresNewMaterial: false, affectedNodeKeys: ['0000'], requirementIds: [], evidenceCount: 1
  }
].map((difference, index) => ({
  projectionId: 'configuration-projection-preview',
  ...difference,
  evidence: [{
    requirementId: difference.requirementIds[0] ?? `preview-requirement-${index + 1}`,
    requirementKey: difference.featureKey,
    sourceType: index % 2 ? 'technical_agreement' : 'contract',
    page: index + 2,
    evidenceText: `示例汽车驱动电机受控资料支持“${difference.featureName}”的目标配置。`
  }]
}))

const configurationProjection = {
  case: { id: caseId, caseNo: 'CASE-001', title: '示例汽车驱动电机合同附件', revision: 18, stage: 'difference_review', baselineId, technicalBomId: null },
  gate: { ready: true, reasons: [], canRecalculate: true },
  selection: { id: 'pbom-selection-preview', revision: 1, rootId: 'pbom-root-preview', featureSnapshotHash: 'feature-snapshot-preview', rootContentHash: 'pbom-root-preview-hash' },
  root: { id: 'pbom-root-preview', itemNumber: 'AUTO-MOTOR-315', name: '汽车驱动电机总成', version: 'R1', revision: 1, nodeCount: configurationNodes.length, contentHash: 'pbom-root-preview-hash', superBomVersionId: 'super-bom-preview' },
  projection: { id: 'configuration-projection-preview', revision: 1, status: 'reviewing', algorithmVersion: 'configuration-projection-v2', contentHash: 'configuration-projection-preview-hash', totalNodeCount: configurationNodes.length, unchangedNodeCount: 3, differenceCount: configurationDifferences.length, pendingCount: configurationDifferences.filter((item) => item.decision === 'pending').length, blockerCount: 0, newMaterialCount: 1 },
  nodes: configurationNodes,
  differences: configurationDifferences
}

const flowTemplates = [
  { value: 'full_lifecycle', version: 4, label: { en_US: 'Full lifecycle', zh_Hans: '全生命周期' }, description: { en_US: 'Inquiry through accepted production release', zh_Hans: '征询到报产全流程' } },
  { value: 'sales_inquiry', version: 1, label: { en_US: 'Sales inquiry', zh_Hans: '销售技术征询' }, description: { en_US: 'Inquiry intake and technical response', zh_Hans: '销售征询受理与技术响应' } },
]

const noticeCaseId = '7d4ac2c7-6c8e-43a5-a8e3-2087fca76e24'
const noticeInterpretationId = '7d4ac2c7-6c8e-43a5-a8e3-2087fca76f01'
const noticeSourceId = '7d4ac2c7-6c8e-43a5-a8e3-2087fca76f02'
const noticeSource = {
  sourceDocumentId: noticeSourceId,
  sourceType: 'technical_notice',
  contentHash: 'preview-technical-notice-content-hash',
  page: 3,
  sourceBlockIds: ['notice-paragraph-21'],
  evidenceText: '驱动电机冷却风扇由塑料风扇调整为金属风扇，提升高温工况可靠性。',
  confidence: .96,
  extractionMethod: 'text',
  sourceName: 'AUTO-MOTOR-001 技术变更通知.docx',
  knowledgebaseId: '272cd152-acf5-4d50-bb4b-3fb6b6f9c069',
  knowledgeDocumentId: '7d4ac2c7-6c8e-43a5-a8e3-2087fca76f03'
}
const noticeFeatureContracts = [
  ['model', '型号', 'string', ''], ['rated_power', '功率', 'number', 'kW'], ['protection_mark', '防护标志', 'string', ''],
  ['mounting', '安装方式', 'enum', ''], ['rated_voltage', '电压', 'number', 'V'], ['rated_frequency', '频率', 'number', 'Hz'],
  ['ingress_protection', '防护等级', 'enum', ''], ['cooling_method', '冷却方式', 'enum', ''], ['bearing_brand', '轴承品牌', 'string', ''],
  ['rotation', '转向', 'enum', ''], ['terminal_direction', '出线方式', 'string', ''], ['insulation_class', '绝缘等级', 'enum', ''],
  ...Array.from({ length: 22 }, (_, index) => [`optional_feature_${String(index + 1).padStart(2, '0')}`, `扩展特征 ${index + 1}`, 'string', ''])
].map(([featureKey, name, valueType, unit], index) => ({
  id: `7d4ac2c7-6c8e-43a5-a8e3-${String(100000000000 + index)}`,
  kind: 'contract_feature', itemKey: featureKey,
  payload: { featureKey, name, description: `${name}由锁定的超级 BOM 特征模型动态定义。`, ownerKind: 'root', ownerRef: 'root', valueType, unit: unit || undefined, required: index < 10, missingPolicy: index < 10 ? 'block' : 'warn' },
  evidenceCount: 0, evidence: [], reviewStatus: 'accepted', revision: 1
}))
const noticeExtractedValues = [
  ['model', 'AUTO-MOTOR-132S', ''], ['rated_power', 5.5, 'kW'], ['protection_mark', 'Ex db IIB T4 Gb', ''],
  ['mounting', 'B3', ''], ['rated_voltage', 380, 'V'], ['rated_frequency', 50, 'Hz'],
  ['ingress_protection', 'IP56', ''], ['cooling_method', 'IC411', ''], ['bearing_brand', 'SKF', ''], ['rotation', '双向', '']
].map(([featureKey, normalizedValue, unit], index) => ({
  id: `7d4ac2c7-6c8e-43a5-a8e3-${String(200000000000 + index)}`,
  kind: 'feature', itemKey: featureKey,
  payload: { kind: 'feature', value: { featureKey, ownerType: 'root', rawValue: normalizedValue, normalizedValue, ...(unit ? { unit } : {}), confidence: .94 } },
  evidenceCount: 1, evidence: [{ ...noticeSource, page: index < 5 ? 2 : 3, sourceBlockIds: [`notice-feature-${index + 1}`], evidenceText: `${noticeFeatureContracts[index].payload.name}：${normalizedValue}${unit ? ` ${unit}` : ''}` }],
  reviewStatus: 'candidate', revision: 1
}))
const noticeClause = {
  id: '7d4ac2c7-6c8e-43a5-a8e3-300000000001', kind: 'clause', itemKey: 'clause-fan-replacement',
  payload: { kind: 'clause', value: { clauseId: 'clause-fan-replacement', rawText: noticeSource.evidenceText, operationType: 'replace_component', sourceComponent: { materialNumber: 'AUTO-FAN-PLASTIC-01', componentRole: 'cooling_fan' }, replacementMaterial: { materialNumber: 'AUTO-FAN-METAL-01', materialName: '金属风扇' }, confidence: .96 } },
  evidenceCount: 2,
  evidence: [noticeSource, { ...noticeSource, page: 4, sourceBlockIds: ['notice-table-2-row-4'], evidenceText: '风扇组件：AUTO-FAN-METAL-01，材质为铝合金。', confidence: .93 }],
  reviewStatus: 'candidate', revision: 1
}
const noticeNonBomClause = {
  id: '7d4ac2c7-6c8e-43a5-a8e3-300000000002', kind: 'non_bom', itemKey: 'clause-paint-surface',
  payload: { kind: 'non_bom', value: { clauseId: 'clause-paint-surface', rawText: '外观涂层采用客户确认色板。', category: 'paint_surface', disposition: '移交制造工艺控制，不创建 BOM 物料行。', confidence: .91 } },
  evidenceCount: 1, evidence: [{ ...noticeSource, page: 5, sourceBlockIds: ['notice-paragraph-36'], evidenceText: '外观涂层采用客户确认色板。', confidence: .91 }],
  reviewStatus: 'accepted', revision: 1
}

function noticeReviewTree(state) {
  const featureItems = state.technicalNoticeItems.filter((item) => item.kind === 'feature')
  const changeItems = state.technicalNoticeItems.filter((item) => item.kind === 'clause')
  const rootFeatures = featureItems.filter((item) => item.payload?.value?.ownerType === 'root')
  const fanChange = changeItems.filter((item) => item.payload?.value?.sourceComponent?.componentRole === 'cooling_fan')
  const nodes = [
    { nodeKey: 'AUTO-MOTOR-ROOT', nodeType: 'assembly', description: '汽车驱动电机', specification: 'AUTO-MOTOR-160M', quantity: 1, unit: 'set', position: 0, metadata: { materialNumber: 'AUTO-MOTOR-160M', componentRole: 'motor_root' }, features: rootFeatures, changes: [] },
    { nodeKey: 'STATOR-ASSEMBLY', parentNodeKey: 'AUTO-MOTOR-ROOT', nodeType: 'assembly', description: '定子组件', specification: 'AUTO-STATOR-160M', quantity: 1, unit: 'set', position: 1, metadata: { materialNumber: 'AUTO-STATOR-160M', componentRole: 'stator' }, features: [], changes: [] },
    { nodeKey: 'TERMINAL-BOX', parentNodeKey: 'AUTO-MOTOR-ROOT', nodeType: 'assembly', description: '接线盒组件', specification: 'AUTO-TBOX-IP56', quantity: 1, unit: 'set', position: 2, metadata: { materialNumber: 'AUTO-TBOX-IP56', componentRole: 'terminal_box' }, features: [], changes: [] },
    { nodeKey: 'TERMINAL-BLOCK', parentNodeKey: 'TERMINAL-BOX', nodeType: 'component', description: '接线端子排', specification: 'AUTO-TERM-06', quantity: 1, unit: 'piece', position: 2.1, metadata: { materialNumber: 'AUTO-TERM-06', componentRole: 'terminal_block' }, features: [], changes: [] },
    { nodeKey: 'CABLE-GLAND', parentNodeKey: 'TERMINAL-BOX', nodeType: 'component', description: '电缆密封套', specification: 'AUTO-GLAND-IP56', quantity: 2, unit: 'piece', position: 2.2, metadata: { materialNumber: 'AUTO-GLAND-IP56', componentRole: 'cable_gland' }, features: [], changes: [] },
    { nodeKey: 'COOLING-ASSEMBLY', parentNodeKey: 'AUTO-MOTOR-ROOT', nodeType: 'assembly', description: '风扇与风罩', specification: 'AUTO-COOLING-160M', quantity: 1, unit: 'set', position: 3, metadata: { materialNumber: 'AUTO-COOLING-160M', componentRole: 'cooling_assembly' }, features: [], changes: [] },
    { nodeKey: 'COOLING-FAN', parentNodeKey: 'COOLING-ASSEMBLY', nodeType: 'component', description: '冷却风扇', specification: 'AUTO-FAN-PLASTIC-01', quantity: 1, unit: 'piece', position: 3.1, metadata: { materialNumber: 'AUTO-FAN-PLASTIC-01', componentRole: 'cooling_fan' }, features: [], changes: fanChange },
    { nodeKey: 'FAN-COVER', parentNodeKey: 'COOLING-ASSEMBLY', nodeType: 'component', description: '风罩', specification: 'AUTO-FAN-COVER-01', quantity: 1, unit: 'piece', position: 3.2, metadata: { materialNumber: 'AUTO-FAN-COVER-01', componentRole: 'fan_cover' }, features: [], changes: [] },
    { nodeKey: 'BEARING-ASSEMBLY', parentNodeKey: 'AUTO-MOTOR-ROOT', nodeType: 'assembly', description: '轴承组件', specification: 'AUTO-BEARING-160M', quantity: 1, unit: 'set', position: 4, metadata: { materialNumber: 'AUTO-BEARING-160M', componentRole: 'bearing_assembly' }, features: [], changes: [] },
    { nodeKey: 'SHAFT', parentNodeKey: 'AUTO-MOTOR-ROOT', nodeType: 'component', description: '轴', specification: 'AUTO-SHAFT-160M', quantity: 1, unit: 'piece', position: 5, metadata: { materialNumber: 'AUTO-SHAFT-160M', componentRole: 'shaft' }, features: [], changes: [] }
  ]
  return {
    schemaVersion: 'technical-notice-review-tree@1',
    interpretationId: state.technicalNoticeInterpretation.id,
    interpretationRevision: state.technicalNoticeInterpretation.revision,
    structureSource: state.pbomMatch?.selection ? 'selected_pbom' : 'super_bom',
    superBom: { versionId: 'super-bom-version-preview', familyCode: 'AUTO-MOTOR-001', familyName: '汽车驱动电机产品族', version: '2.2.1', revision: 1, contentHash: 'preview-super-bom-hash' },
    selectedPbom: state.pbomMatch?.selection ? {
      rootId: 'pbom-root-preview',
      itemNumber: 'AUTO-MOTOR-160M',
      name: '汽车驱动电机 PBOM',
      version: 'R1',
      revision: 1,
      sourceSystem: 'preview',
      sourceFileName: 'AUTO-MOTOR-160M PBOM.xlsx'
    } : null,
    nodes,
    unlocated: []
  }
}

const lifecycleCase = {
  id: caseId, caseNo: 'CASE-001', title: '示例汽车驱动电机合同附件', customerCode: 'CUST-001',
  productFamily: '汽车驱动电机产品族', flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 4, stage: 'difference_review', status: 'reviewing', revision: 18,
  updatedAt: '2026-08-11T08:32:00.000Z'
}

const previewCases = [
  lifecycleCase,
  {
    id: '7d4ac2c7-6c8e-43a5-a8e3-2087fca76e22', caseNo: 'CASE-002', title: '汽车动力总成衍生配置', customerCode: 'CUST-001',
    productFamily: '汽车驱动电机产品族', flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 4, stage: 'inquiry_review', status: 'active', revision: 7,
    updatedAt: '2026-08-11T08:20:00.000Z'
  },
  {
    id: '7d4ac2c7-6c8e-43a5-a8e3-2087fca76e23', caseNo: 'CASE-003', title: '汽车电动机销售技术征询', customerCode: 'CUST-001',
    productFamily: '汽车电动机产品族', flowTemplateKey: 'sales_inquiry', flowTemplateVersion: 1, stage: 'technical_review', status: 'active', revision: 4,
    updatedAt: '2026-08-11T07:50:00.000Z'
  },
  {
    id: noticeCaseId, caseNo: 'CASE-004', title: '汽车驱动电机技术变更', customerCode: 'CUST-001',
    productFamily: '汽车驱动电机产品族', flowTemplateKey: 'technical_notice_bom_change', flowTemplateVersion: 5, stage: 'notice_bom_review', status: 'reviewing', revision: 15,
    updatedAt: '2026-08-11T07:30:00.000Z'
  }
]

function overview(state, selectedCaseId = caseId) {
  const selectedCase = state.cases.find((item) => item.id === selectedCaseId) ?? state.cases[0]
  const isDemoCase = selectedCase?.id === caseId
  const isNoticeCase = selectedCase?.id === noticeCaseId
  const result = {
    ...selectedCase,
    stage: isDemoCase ? state.stage : selectedCase?.stage,
    revision: isDemoCase ? state.revision : selectedCase?.revision,
    updatedAt: isDemoCase ? state.updatedAt : selectedCase?.updatedAt,
    activeAgentKey: 'Agent_LifecycleOrchestrator',
    caseKnowledgeScope: {
      status: 'active', revision: 1, validationIssues: [],
      layerFolders: Object.fromEntries(['source', 'requirement', 'domain', 'experience'].map((key) => [key, { knowledgebaseId: '272cd152-acf5-4d50-bb4b-3fb6b6f9c069', folderId: `folder-${key}`, folderPath: 'customers/CUST-001/cases/CASE-001' }]))
    },
    references: isDemoCase
      ? { baselineId, technicalBomId, pbomMatchRunId: 'pbom-run-preview', pbomSelectionId: 'pbom-selection-preview', selectedPbomRootId: 'pbom-root-preview', quotationId: null }
      : isNoticeCase
        ? { baselineId: noticeInterpretationId, technicalNoticeInterpretationId: noticeInterpretationId, pbomMatchRunId: state.pbomMatch?.run?.id ?? null, pbomSelectionId: state.pbomMatch?.selection?.id ?? null, selectedPbomRootId: state.pbomMatch?.selection?.rootId ?? null, bomChangePlanId: state.bomChangePlan?.id ?? null }
        : {},
    counts: isDemoCase ? { sourceCount: state.sources.length, requirementCount: state.requirements.length, bomLineCount: state.bomLines.length, openMaterialRequestCount: state.materialRequests.filter((item) => !['closed', 'completed', 'coded', 'cancelled'].includes(item.status)).length } : { sourceCount: 0, requirementCount: 0, bomLineCount: 0, openMaterialRequestCount: 0 },
    blockers: isDemoCase && state.materialRequests.length ? [{ code: 'material_request_open', stage: 'bom_engineering', message: '防凝露加热器等待正式物料编码' }] : [],
    versionBundle: isDemoCase ? { requirementBaselineRevision: 1, technicalBomRevision: state.technicalBom.revision, quotationRevision: 0 } : { inquiryRevision: 1 },
    baseline: isDemoCase ? { id: baselineId, revision: 1, status: state.stage === 'baseline_locked' ? 'locked' : 'draft' } : null,
    masterDataContext: isDemoCase || isNoticeCase ? { superBom: { familyCode: 'AUTO-MOTOR-001', version: '2.2.1' } } : null,
    configurationProjection: isDemoCase ? structuredClone(state.configurationProjection.projection) : null,
    technicalNoticeInterpretation: isNoticeCase ? structuredClone(state.technicalNoticeInterpretation) : null,
    bomChangePlan: isNoticeCase ? structuredClone(state.bomChangePlan) : null,
    artifacts: isDemoCase ? { technicalBom: state.technicalBom, quotation: null, contract: null, production: null, notice: null } : { technicalBom: null, quotation: null, contract: null, production: null, notice: null }
  }
  result.flow = previewFlow(result, isDemoCase)
  return result
}

function previewFlow(caseOverview, isDemoCase) {
  const templateKey = caseOverview.flowTemplateKey || 'full_lifecycle'
  const selectedTemplate = flowTemplates.find((template) => template.value === templateKey) ?? flowTemplates[0]
  const noticeFlow = templateKey === 'technical_notice_bom_change'
  const noticeReviewCase = caseOverview.id === noticeCaseId
  const routeYes = isDemoCase && Number(caseOverview.configurationProjection?.newMaterialCount ?? 0) > 0
  const routeCondition = isDemoCase ? (routeYes ? 'new_material_required' : 'new_material_not_required') : undefined
  const definitions = noticeFlow
    ? [
        ['external-technical-notice', '外部技术通知单', 'technical-inquiry', 'source-package', 'file-up'],
        ['master-data-context', '主数据上下文', 'bom-engineering', 'master-data-context', 'database'],
        ['technical-notice-bom-review', '通知单解析与 BOM 变更确认', 'bom-engineering', 'technical-notice-bom-review', 'git-compare-arrows'],
        ['technical-bom-draft', '技术 BOM 草稿', 'bom-engineering', 'technical-bom', 'layers-3'],
        ['new-material-router', '是否需要新物料', null, '', 'git-branch'],
        ...(!routeCondition || routeYes ? [['new-material', '新物料处理', 'bom-engineering', 'material-request', 'package-plus']] : []),
        ['technical-bom-lock', '技术 BOM 校验与锁定', 'bom-engineering', 'technical-bom', 'lock-keyhole'],
        ['flow-complete', '完成', null, '', 'circle-check-big']
      ]
    : [
        ['source-package', '资料包', 'technical-inquiry', 'source-package', 'files'],
        ['master-data-context', '主数据上下文', 'bom-engineering', 'master-data-context', 'database'],
        ['requirement-baseline', '需求基线', 'bom-engineering', 'requirement-baseline', 'clipboard-check'],
        ['pbom-selection', 'PBOM 匹配与选择', 'bom-engineering', 'pbom-selection', 'search-check'],
        ['configuration-difference', '配置差异', 'bom-engineering', 'feature-projection', 'git-compare'],
        ['technical-bom-draft', '技术 BOM 草稿', 'bom-engineering', 'technical-bom', 'layers-3'],
        ['new-material-router', '是否需要新物料', null, '', 'git-branch'],
        ...(!routeCondition || routeYes ? [['new-material', '新物料处理', 'bom-engineering', 'material-request', 'package-plus']] : []),
        ['technical-bom-lock', '技术 BOM 校验与锁定', 'bom-engineering', 'technical-bom', 'lock-keyhole'],
        ['quotation', '报价', 'commercial', 'quotation', 'badge-dollar-sign'],
        ['contract', '合同', 'contract-fulfillment', 'contract', 'file-signature'],
        ['production-release', '报产', 'contract-fulfillment', 'production-release', 'factory'],
        ['technical-notice', '技术通知单', 'contract-fulfillment', 'technical-notice', 'wrench'],
        ['flow-complete', '完成', null, '', 'circle-check-big']
      ]
  const laneCatalog = {
    'technical-inquiry': ['技术征询', '技术工程师', 'messages-square', 'inquiry_engineering', 'Agent_InquiryEngineer', 'bom-lifecycle-inquiry-engineer', { emoji: { unified: '1f4ac' }, background: '#E6F7F2' }],
    'bom-engineering': ['BOM 工程', 'BOM 工程师', 'layers', 'bom_engineering', 'Agent_BomEngineer', 'bom-lifecycle-bom-engineer', { emoji: { unified: '1f9f1' }, background: '#EEF2FF' }],
    commercial: ['商务', '商务工程师', 'briefcase-business', 'commercial_engineering', 'Agent_CommercialEngineer', 'bom-lifecycle-commercial-engineer', { emoji: { unified: '1f4bc' }, background: '#FFF7E6' }],
    'contract-fulfillment': ['合同与履约', '合同履约角色', 'factory', 'fulfillment_coordination', 'Agent_FulfillmentCoordinator', 'bom-lifecycle-fulfillment-coordinator', { emoji: { unified: '1f69a' }, background: '#F3E8FF' }]
  }
  const openMaterials = Number(caseOverview.counts?.openMaterialRequestCount ?? 0)
  const statusFor = (nodeKey, index) => {
    if (noticeReviewCase) {
      if (['external-technical-notice', 'master-data-context'].includes(nodeKey)) return 'completed'
      if (nodeKey === 'technical-notice-bom-review') return ['confirmed', 'materialized'].includes(String(caseOverview.bomChangePlan?.status ?? '')) ? 'completed' : 'active'
      return 'not_started'
    }
    if (!isDemoCase) return index === 0 ? 'ready' : 'not_started'
    if (['source-package', 'master-data-context', 'requirement-baseline', 'pbom-selection', 'configuration-difference', 'technical-notice-change-projection', 'technical-bom-draft', 'new-material-router'].includes(nodeKey)) return 'completed'
    if (nodeKey === 'new-material') return openMaterials ? 'active' : 'completed'
    if (nodeKey === 'technical-bom-lock') return caseOverview.artifacts?.technicalBom?.status === 'locked' ? 'completed' : 'active'
    return 'not_started'
  }
  const nodes = definitions.map(([nodeKey, title, laneKey, workspaceKey, iconKey], index) => ({
    nodeKey, columnKey: nodeKey, kind: nodeKey === 'new-material-router' ? 'router' : nodeKey === 'flow-complete' ? 'terminal' : 'task',
    title: { en_US: title, zh_Hans: title }, description: { en_US: `${title} governed step`, zh_Hans: `${title}受控节点` },
    laneKey, presentationLaneKey: nodeKey === 'new-material-router' ? 'bom-engineering' : nodeKey === 'flow-complete' ? (noticeFlow ? 'bom-engineering' : 'contract-fulfillment') : laneKey,
    workspaceKey: workspaceKey || null, workspaceMode: nodeKey.includes('lock') ? 'lock' : 'review',
    accountableRoleKey: laneKey === 'technical-inquiry' ? 'technical_engineer' : laneKey === 'bom-engineering' ? 'bom_engineer' : laneKey === 'commercial' ? 'commercial_engineer' : laneKey === 'contract-fulfillment' ? 'fulfillment_coordinator' : 'flow_system',
    executionProfileKey: laneKey ? laneCatalog[laneKey][3] : 'flow_system',
    iconKey, status: statusFor(nodeKey, index), visible: true, identifier: nodeKey.toUpperCase(), meta: nodeKey === 'new-material' ? `${openMaterials} open` : 'Preview fixture',
    blockingReasons: [], allowedActions: [], executable: ['ready', 'active'].includes(statusFor(nodeKey, index)) && Boolean(workspaceKey),
    accessLevel: laneKey ? 'manage' : 'system_readonly', canOpenDetails: true, canOpenWorkspace: Boolean(workspaceKey), canExecute: false,
    runtimeBinding: laneKey ? 'orchestrator_child' : 'system',
    ...(nodeKey === 'new-material-router' && routeCondition ? { routeDecision: { conditionKey: routeCondition, factsHash: 'preview-route-facts', reason: '配置投影已确认新物料数量', decidedAt: '2026-08-11T08:31:00.000Z' } } : {})
  }))
  const mainSequence = nodes.map((node) => node.nodeKey).filter((nodeKey) => nodeKey !== 'new-material')
  const routerIndex = mainSequence.indexOf('new-material-router')
  const mainEdges = mainSequence.slice(0, -1).map((from, index) => ({ from, to: mainSequence[index + 1], routeState: 'unconditional' }))
  mainEdges.splice(routerIndex, 1,
    { from: 'new-material-router', to: 'technical-bom-lock', conditionKey: 'new_material_not_required', routeState: !routeCondition ? 'candidate' : routeCondition === 'new_material_not_required' ? 'selected' : 'not_applicable' }
  )
  if (nodes.some((node) => node.nodeKey === 'new-material')) {
    mainEdges.push(
      { from: 'new-material-router', to: 'new-material', conditionKey: 'new_material_required', routeState: !routeCondition ? 'candidate' : routeCondition === 'new_material_required' ? 'selected' : 'not_applicable' },
      { from: 'new-material', to: 'technical-bom-lock', routeState: routeCondition === 'new_material_not_required' ? 'not_applicable' : 'unconditional' }
    )
  }
  const laneKeys = [...new Set(nodes.filter((node) => node.kind === 'task').map((node) => node.laneKey))]
  return {
    templateKey, templateVersion: selectedTemplate.version, accessModel: 'lane_owned',
    templateTitle: selectedTemplate.label,
    routeRevision: routeYes ? 1 : 0, flowStatus: nodes.some((node) => node.status === 'blocked') ? 'blocked' : 'active',
    columns: nodes.map((node, order) => ({ columnKey: node.columnKey, order, title: node.title, iconKey: node.iconKey, kind: node.kind })),
    lanes: laneKeys.map((laneKey, order) => ({
      laneKey, order, title: { en_US: laneCatalog[laneKey][0], zh_Hans: laneCatalog[laneKey][0] }, subtitle: { en_US: laneCatalog[laneKey][1], zh_Hans: laneCatalog[laneKey][1] },
      iconKey: laneCatalog[laneKey][2], executionProfileKey: laneCatalog[laneKey][3], accountableRoleKey: laneCatalog[laneKey][1], agentKey: laneCatalog[laneKey][4],
      assistantTemplateKey: laneCatalog[laneKey][5], assistantAvatar: laneCatalog[laneKey][6], accessLevel: 'manage', runtimeBinding: 'orchestrator_child'
    })),
    nodes,
    edges: mainEdges,
    decisions: routeCondition ? { 'new-material-router': { conditionKey: routeCondition, factsHash: 'preview-route-facts', reason: 'Preview projection route decision', decidedAt: '2026-08-11T08:31:00.000Z' } } : {},
    executableNodes: nodes.filter((node) => node.executable).map((node) => ({ nodeKey: node.nodeKey, workspaceKey: node.workspaceKey, workspaceMode: node.workspaceMode }))
  }
}

function paged(items, message, meta = {}) {
  const page = Number(message.query?.page ?? 1)
  const pageSize = Number(message.query?.pageSize ?? 20)
  const search = String(message.query?.search ?? '').toLowerCase()
  const filtered = search ? items.filter((item) => JSON.stringify(item).toLowerCase().includes(search)) : items
  return { data: { items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length, meta: { table: { key: message.query?.parameters?.table, total: filtered.length, page, pageSize }, ...meta } } }
}

function filteredRequirements(items, message) {
  const parameters = message.query?.parameters ?? {}
  return items.filter((item) => {
    if (parameters.sourceDocumentId && !item.evidence?.some((evidence) => evidence.sourceDocumentId === parameters.sourceDocumentId)) return false
    if (parameters.status && item.status !== parameters.status) return false
    if (parameters.confidenceBand && item.confidenceBand !== parameters.confidenceBand) return false
    if (parameters.riskLevel && item.riskLevel !== parameters.riskLevel) return false
    if (parameters.category && item.category !== parameters.category) return false
    return true
  })
}

function requirementSummary(state) {
  const counts = Object.fromEntries(['candidate', 'confirmed', 'conflict', 'rejected'].map((status) => [status, state.requirements.filter((item) => item.status === status).length]))
  const pending = counts.conflict
  const missingBlockers = requirementReviewFields(state).filter((item) => item.status === 'missing' && item.isBlocking)
  return {
    baselineId, baselineRevision: 1, baselineStatus: state.stage === 'baseline_locked' ? 'locked' : 'draft',
    total: state.requirements.length, ...counts, pending,
    highConfidenceEligible: state.requirements.filter((item) => item.status === 'candidate' && item.confidenceBand === 'high' && item.riskLevel === 'low').length,
    evidenceCovered: state.requirements.filter((item) => item.evidence?.length).length,
    categories: [...new Set(state.requirements.map((item) => item.category))].sort(),
    blockingIssues: [
      ...state.requirements.filter((item) => item.status === 'conflict').map((item) => ({ code: 'requirement_conflict', severity: 'error', target: item.id, message: `${item.requirementKey} contains conflicting extracted values` })),
      ...missingBlockers.map((item) => ({ code: 'required_field_missing', severity: 'error', target: `case:${item.fieldKey}`, message: `${item.fieldKey} requires evidence` }))
    ],
    canLock: state.stage === 'difference_review' && pending === 0
  }
}

export default {
  title: 'BOM Lifecycle Flow Preview', workspaceRoot, instanceId: 'bom-lifecycle-flow-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'bom_lifecycle_flow' }, payload: {}, initialQuery: { page: 1, pageSize: 20, parameters: {} },
    locale: 'zh-Hans', theme: { mode: 'light', density: 'compact', tokens: {} }, debug: { enabled: false, production: true }
  },
  state: {
    requestCount: 0, mutationCount: 0, actionLog: [], stage: 'difference_review', revision: 18,
    cases: structuredClone(previewCases),
    updatedAt: lifecycleCase.updatedAt, sources: structuredClone(sources), requirements: structuredClone(requirements),
    agentExecution: structuredClone(agentExecution), agentExecutionHistory: structuredClone(agentExecutionHistory),
    configurationProjection: structuredClone(configurationProjection),
    technicalNoticeInterpretation: {
      id: noticeInterpretationId, targetId: noticeInterpretationId, caseId: noticeCaseId, revision: 13,
      status: 'confirmed', contractSnapshotHash: 'preview-notice-contract-hash', sourceDocumentIds: [noticeSourceId],
      counts: { features: 10, dynamicFeatures: 34, clauses: 1, nonBomClauses: 1, blockers: 0 }, blockers: []
    },
    technicalNoticeItems: [
      ...structuredClone(noticeFeatureContracts),
      ...structuredClone(noticeExtractedValues),
      { ...structuredClone(noticeClause), reviewStatus: 'accepted', revision: 2 },
      structuredClone(noticeNonBomClause)
    ],
    pbomMatch: {
      gate: { stage: 'notice_bom_review', selected: true, canRun: false },
      run: {
        id: 'pbom-run-preview', caseId: noticeCaseId, revision: 1, status: 'completed',
        algorithmVersion: 'pbom-multi-match-v3', candidateCount: 2, selectedCandidateId: 'pbom-candidate-preview-1'
      },
      selection: {
        id: 'pbom-selection-preview', caseId: noticeCaseId, matchRunId: 'pbom-run-preview',
        candidateId: 'pbom-candidate-preview-1', rootId: 'pbom-root-preview', revision: 1,
        featureSnapshotHash: 'preview-notice-contract-hash', rootContentHash: 'pbom-root-preview-hash',
        selectionMode: 'auto_best_eligible', selectionPolicyVersion: 'pbom-selection-policy@2', selectedById: null,
        justification: '系统按精确 BOM 标识、兼容分、置信度、修订、同步时间和稳定 ID 自动冻结最优合格 PBOM。'
      },
      candidates: [
        {
          id: 'pbom-candidate-preview-1', rootId: 'pbom-root-preview', rank: 1, score: .97, confidence: .96,
          eligible: true, decision: 'selected', matchedCount: 10, mismatchCount: 0, missingCount: 0,
          root: { id: 'pbom-root-preview', itemNumber: 'AUTO-MOTOR-160M', name: '汽车驱动电机 PBOM', version: 'R1', revision: 1, contentHash: 'pbom-root-preview-hash' }
        },
        {
          id: 'pbom-candidate-preview-2', rootId: 'pbom-root-preview-2', rank: 2, score: .84, confidence: .82,
          eligible: false, decision: 'rejected', matchedCount: 8, mismatchCount: 1, missingCount: 1,
          root: { id: 'pbom-root-preview-2', itemNumber: 'AUTO-MOTOR-160M-R0', name: '汽车驱动电机历史 PBOM', version: 'R0', revision: 1, contentHash: 'pbom-root-preview-2-hash' }
        }
      ],
      total: 2, page: 1, pageSize: 20
    },
    bomChangePlan: {
      id: 'bom-change-plan-preview', caseId: noticeCaseId, revision: 1, status: 'review_ready',
      interpretationId: noticeInterpretationId, pbomSelectionId: 'pbom-selection-preview', selectedPbomRevisionId: 'pbom-root-preview-r1',
      selectedPbomContentHash: 'pbom-root-preview-hash', superBomContentHash: 'preview-super-bom-hash',
      compilerVersion: 'technical-notice-change-v1', operationCount: 1, conflictCount: 0, newMaterialCount: 0,
      pendingReviewCount: 1, acceptedOperationCount: 0,
      excludedClauseCount: 0, conflicts: [], contentHash: 'bom-change-plan-preview-hash', technicalBomId: null,
      operations: [{
        id: 'bom-change-operation-preview-1', operationKey: 'replace-cooling-fan', clauseId: noticeClause.id,
        sourceClauseId: noticeClause.id, reviewStatus: 'candidate', matchMode: 'material_number+parent_path',
        type: 'replace_component', targetNodeKey: 'COOLING-FAN', targetItemNumber: 'AUTO-FAN-PLASTIC-01',
        targetPath: ['AUTO-MOTOR-160M', 'AUTO-COOLING-MODULE', 'AUTO-FAN-PLASTIC-01'],
        replacementItemNumber: 'AUTO-FAN-METAL-01', replacementName: '金属风扇', quantity: 1, unit: 'piece', confidence: .96,
        evidence: structuredClone(noticeClause.evidence)
      }]
    },
    technicalBom: { id: technicalBomId, caseId, baselineId, revision: 1, status: 'reviewing', changeSummary: 'Agent generated Technical BOM draft', validationIssues: [{ code: 'material_reference_placeholder', severity: 'error', message: '防凝露加热器等待正式物料编码' }] },
    bomLines: structuredClone(bomLines), materialRequests: [{ id: '30000000-0000-4000-8000-000000000001', technicalBomId, placeholderKey: '5000', proposedName: '防凝露加热器', characteristics: { voltage: '690V', mounting: 'B3' }, status: 'submitted', materialNo: null, externalRequestId: 'MR-2026-0811-003', createdAt: '2026-08-11T08:30:00.000Z' }]
  },
  async handleRequest(message, { state }) {
    state.requestCount += 1
    if (message.type === 'invokeClientCommand') return { result: { success: true } }
    if (message.type === 'executeAction') {
      state.mutationCount += 1
      state.actionLog.push({ actionKey: message.actionKey, input: message.input })
      const input = message.input ?? {}
      if (message.actionKey === 'create_case') {
        const createdCase = { id: crypto.randomUUID(), caseNo: input.caseNo, title: input.title, customerCode: input.customerCode, productFamily: input.productFamily, flowTemplateKey: input.flowTemplateKey, flowTemplateVersion: 3, stage: 'inquiry_draft', status: 'draft', revision: 1, updatedAt: new Date(Date.parse(state.updatedAt) + 60_000).toISOString() }
        state.cases.push(createdCase)
        return { result: { success: true, refresh: true, data: { receipt: { aggregateId: createdCase.id, caseId: createdCase.id, revision: 1, status: 'draft', stage: 'inquiry_draft' } } } }
      }
      if (message.actionKey === 'review_notice_interpretation_item') {
        const item = state.technicalNoticeItems.find((candidate) => candidate.id === input.itemId)
        if (!item || input.targetId !== state.technicalNoticeInterpretation.targetId) {
          return { result: { success: false, error: { code: 'notice_item_not_found', message: 'Preview interpretation item was not found.' } } }
        }
        if (input.correctedItem) item.payload = structuredClone(input.correctedItem)
        item.reviewStatus = input.decision
        item.revision += 1
        state.technicalNoticeInterpretation.revision += 1
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: state.technicalNoticeInterpretation.revision, affectedIds: [item.id] } } } }
      }
      if (message.actionKey === 'confirm_notice_interpretation') {
        const pending = state.technicalNoticeItems.filter((item) => item.kind === 'clause' && item.reviewStatus !== 'accepted')
        if (pending.length) return { result: { success: false, error: { code: 'notice_review_pending', message: 'Accept or correct all BOM changes first.' } } }
        state.technicalNoticeInterpretation.status = 'confirmed'
        state.technicalNoticeInterpretation.revision += 1
        const previewCase = state.cases.find((item) => item.id === noticeCaseId)
        if (previewCase) { previewCase.revision += 1; previewCase.stage = 'pbom_matching'; previewCase.updatedAt = new Date(Date.parse(previewCase.updatedAt) + 60_000).toISOString() }
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: previewCase?.revision ?? 14 } } } }
      }
      if (message.actionKey === 'run_pbom_match') {
        state.pbomMatch.run = { ...state.pbomMatch.run, id: crypto.randomUUID(), selectedCandidateId: null }
        state.pbomMatch.selection = null
        const previewCase = state.cases.find((item) => item.id === noticeCaseId)
        if (previewCase) previewCase.revision += 1
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: previewCase?.revision ?? 16 } } } }
      }
      if (message.actionKey === 'prepare_notice_bom_review') {
        const selected = state.pbomMatch.candidates.find((candidate) => candidate.eligible && candidate.root.itemNumber === 'AUTO-MOTOR-160M')
        if (!selected) return { result: { success: false, error: { code: 'reference_pbom_not_found', message: 'No exact eligible PBOM is available in the frozen Super BOM context.' } } }
        const matchRunId = crypto.randomUUID()
        state.technicalNoticeInterpretation = {
          ...state.technicalNoticeInterpretation,
          status: 'confirmed',
          confirmationMode: 'system_preparation',
          revision: state.technicalNoticeInterpretation.revision + 1
        }
        state.pbomMatch.run = {
          ...state.pbomMatch.run,
          id: matchRunId,
          revision: state.pbomMatch.run.revision + 1,
          status: 'selected',
          selectedCandidateId: selected.id
        }
        state.pbomMatch.selection = {
          id: crypto.randomUUID(), caseId: noticeCaseId, matchRunId,
          candidateId: selected.id, rootId: selected.rootId, revision: 1,
          featureSnapshotHash: 'preview-notice-contract-hash', rootContentHash: selected.root.contentHash,
          selectionMode: 'auto_best_eligible', selectionPolicyVersion: 'pbom-selection-policy@2', selectedById: null,
          justification: '系统按精确 BOM 标识、兼容分、置信度、修订、同步时间和稳定 ID 自动冻结最优合格 PBOM。'
        }
        state.bomChangePlan = {
          ...state.bomChangePlan,
          id: crypto.randomUUID(), revision: 1, status: 'review_ready',
          pbomSelectionId: state.pbomMatch.selection.id,
          operations: state.bomChangePlan.operations.map((operation) => ({ ...operation, reviewStatus: 'candidate' })),
          pendingReviewCount: state.bomChangePlan.operations.length,
          acceptedOperationCount: 0
        }
        const previewCase = state.cases.find((item) => item.id === noticeCaseId)
        if (previewCase) previewCase.revision += 1
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: previewCase?.revision ?? 16 } } } }
      }
      if (message.actionKey === 'select_pbom_candidate') {
        const candidate = state.pbomMatch.candidates.find((item) => item.id === input.candidateId)
        if (!candidate) return { result: { success: false, error: { code: 'pbom_candidate_not_found', message: 'Preview PBOM candidate not found.' } } }
        state.pbomMatch.run.selectedCandidateId = candidate.id
        state.pbomMatch.selection = {
          id: crypto.randomUUID(), caseId: noticeCaseId, matchRunId: state.pbomMatch.run.id,
          candidateId: candidate.id, rootId: candidate.rootId, revision: 1,
          featureSnapshotHash: 'preview-notice-contract-hash', rootContentHash: candidate.root.contentHash,
          justification: input.justification
        }
        const previewCase = state.cases.find((item) => item.id === noticeCaseId)
        if (previewCase) previewCase.revision += 1
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: previewCase?.revision ?? 16 } } } }
      }
      if (message.actionKey === 'generate_bom_change_plan') {
        state.bomChangePlan = { ...state.bomChangePlan, id: crypto.randomUUID(), revision: 1, status: 'review_ready' }
        const previewCase = state.cases.find((item) => item.id === noticeCaseId)
        if (previewCase) previewCase.revision += 1
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: previewCase?.revision ?? 16 } } } }
      }
      if (message.actionKey === 'plan_update' && Array.isArray(input.operationKeys) && input.decision) {
        const selectedKeys = new Set(input.operationKeys)
        if (input.decision === 'accepted') {
          state.bomChangePlan.operations = state.bomChangePlan.operations.map((operation) => selectedKeys.has(operation.operationKey)
            ? { ...operation, reviewStatus: 'accepted' }
            : operation)
        } else {
          state.bomChangePlan.operations = state.bomChangePlan.operations.filter((operation) => !selectedKeys.has(operation.operationKey))
          state.bomChangePlan.excludedClauseCount += selectedKeys.size
        }
        state.bomChangePlan.operationCount = state.bomChangePlan.operations.length
        state.bomChangePlan.pendingReviewCount = state.bomChangePlan.operations.filter((operation) => operation.reviewStatus !== 'accepted').length
        state.bomChangePlan.acceptedOperationCount = state.bomChangePlan.operations.filter((operation) => operation.reviewStatus === 'accepted').length
        state.bomChangePlan.revision += 1
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: state.bomChangePlan.revision } } } }
      }
      if (message.actionKey === 'plan_confirm') {
        const pending = state.bomChangePlan.operations.filter((operation) => operation.reviewStatus !== 'accepted')
        if (pending.length || state.bomChangePlan.conflicts.length) {
          return { result: { success: false, error: { code: 'bom_change_plan_review_incomplete', message: 'Review every effective operation and resolve every conflict before confirmation.' } } }
        }
        state.bomChangePlan.status = 'confirmed'
        state.bomChangePlan.revision += 1
        const previewCase = state.cases.find((item) => item.id === noticeCaseId)
        if (previewCase) previewCase.revision += 1
        return { result: { success: true, refresh: true, data: { receipt: { caseId: noticeCaseId, revision: previewCase?.revision ?? 16 } } } }
      }
      state.revision += 1
      state.updatedAt = new Date(Date.parse(state.updatedAt) + 60_000).toISOString()
      if (message.actionKey === 'sync_source') {
        const item = state.sources.find((sourceItem) => sourceItem.id === input.sourceDocumentId)
        if (item) { item.status = 'recognized'; item.platformStatus = 'finish'; item.processingProgress = 100 }
      }
      if (message.actionKey === 'start_baseline') state.stage = 'difference_review'
      if (message.actionKey === 'update_requirement_value') {
        const item = state.requirements.find((requirement) => requirement.id === input.requirementId)
        if (item) { item.status = 'confirmed'; item.normalizedValue = input.normalizedValue; item.humanEvidenceCount = 1 }
      }
      if (message.actionKey === 'review_configuration_difference') {
        const item = state.configurationProjection.differences.find((difference) => difference.id === input.differenceId)
        if (item) {
          item.decision = input.decision
          item.decisionComment = input.comment
          item.resolution = input.resolution ?? item.resolution
        }
        state.configurationProjection.projection.pendingCount = state.configurationProjection.differences.filter((difference) => difference.decision === 'pending').length
        state.configurationProjection.projection.blockerCount = state.configurationProjection.differences.filter((difference) => difference.decision === 'conflict').length
      }
      if (message.actionKey === 'lock_baseline') {
        state.stage = 'baseline_locked'
        state.requirements.filter((item) => item.status === 'candidate').forEach((item) => { item.status = 'confirmed'; item.humanEvidenceCount = 1 })
      }
      if (message.actionKey === 'upsert_bom_line') state.bomLines.push({ id: crypto.randomUUID(), ...input })
      if (message.actionKey === 'create_material_request') state.materialRequests.push({ id: crypto.randomUUID(), externalRequestId: `MR-${state.materialRequests.length + 1}`, status: 'submitted', createdAt: state.updatedAt, ...input })
      if (message.actionKey === 'validate_technical_bom') state.technicalBom = { ...state.technicalBom, status: 'validated' }
      if (message.actionKey === 'lock_technical_bom') state.technicalBom = { ...state.technicalBom, status: 'locked' }
      if (message.actionKey === 'run_inquiry_agent') {
        state.agentExecution = {
          ...state.agentExecution, id: crypto.randomUUID(), requestId: input.idempotencyKey, taskId: crypto.randomUUID(),
          conversationId: crypto.randomUUID(), executionId: crypto.randomUUID(), threadId: crypto.randomUUID(),
          status: 'running', startedAt: state.updatedAt, updatedAt: state.updatedAt, completedAt: null
        }
        state.agentExecutionHistory.push(structuredClone(state.agentExecution))
        return { result: { success: true, refresh: false, data: { task: state.agentExecution } } }
      }
      if (message.actionKey === 'refresh_agent_execution') {
        state.agentExecution = { ...state.agentExecution, status: 'succeeded', updatedAt: state.updatedAt, completedAt: state.updatedAt }
        const historyIndex = state.agentExecutionHistory.findIndex((item) => item.id === state.agentExecution.id)
        if (historyIndex >= 0) state.agentExecutionHistory[historyIndex] = structuredClone(state.agentExecution)
        return { result: { success: true, refresh: false, data: { agentExecution: state.agentExecution } } }
      }
      return { result: { success: true, refresh: true, data: { receipt: { caseId, revision: state.revision } } } }
    }
    if (message.type === 'executeFileAction') {
      state.mutationCount += 1
      state.sources.push(source(state.sources.length + 1, message.file?.name ?? 'uploaded.pdf', message.input?.sourceType ?? 'other', message.input?.processor ?? 'platform', .9))
      state.revision += 1
      return { result: { success: true, refresh: true, data: { receipt: { caseId, revision: state.revision } } } }
    }
    if (message.type !== 'requestData') throw new Error(`Unsupported preview request '${message.type}'`)
    const table = message.query?.parameters?.table ?? 'cases'
    const selectedCaseId = message.query?.parameters?.caseId
    if (table === 'case_project') return { data: { item: { projectId: null, projectName: null, case: null, status: 'personal' }, meta: { tableKey: table } } }
    if (table === 'cases') return paged(
      state.cases
        .map((item) => item.id === caseId ? { ...item, stage: state.stage, revision: state.revision, updatedAt: state.updatedAt } : item)
        .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)),
      message,
      { flowTemplates }
    )
    if (table === 'create_case_options') return { data: { item: {
      customerProjectCodes: [{ value: 'CUST-001', label: 'CUST-001', caseCount: 1, hasKnowledgeFolder: true }],
      productFamilies: [{ value: 'AUTO-MOTOR-001', label: 'AUTO-MOTOR-001 · Automotive motor', description: 'v1.0 · R1' }],
      flowTemplates
    }, meta: { tableKey: table } } }
    if (table === 'flow_case') return { data: { item: { overview: overview(state, selectedCaseId) }, meta: { tableKey: table } } }
    if (table === 'case_overview') return { data: { item: overview(state, selectedCaseId), meta: { tableKey: table } } }
    if (table === 'sources') return paged(state.sources, message)
    if (table === 'requirement_review_fields') return paged(requirementReviewFields(state), message)
    if (table === 'requirements') return paged(filteredRequirements(state.requirements, message).map(({ evidence, ...item }) => ({ ...item, evidenceCount: evidence.length })), message)
    if (table === 'requirement_summary') return { data: { item: requirementSummary(state), meta: { tableKey: table } } }
    if (table === 'requirement_extraction') return { data: { item: null, meta: { tableKey: table } } }
    if (table === 'requirement_detail') return { data: { item: state.requirements.find((item) => item.id === message.query?.parameters?.requirementId || item.requirementKey === message.query?.parameters?.fieldKey) ?? null, meta: { tableKey: table } } }
    if (table === 'technical_notice_interpretation') return { data: { item: selectedCaseId === noticeCaseId ? state.technicalNoticeInterpretation : null, meta: { tableKey: table } } }
    if (table === 'technical_notice_review_tree') return { data: { item: selectedCaseId === noticeCaseId ? noticeReviewTree(state) : null, meta: { tableKey: table } } }
    if (table === 'pbom_match') return { data: { item: selectedCaseId === noticeCaseId ? state.pbomMatch : null, meta: { tableKey: table } } }
    if (table === 'bom_change_plan') return { data: { item: selectedCaseId === noticeCaseId ? state.bomChangePlan : null, meta: { tableKey: table } } }
    if (table === 'bom_change_operations') return paged(selectedCaseId === noticeCaseId ? (state.bomChangePlan?.operations ?? []) : [], message)
    if (table === 'technical_notice_items') {
      const requestedKind = message.query?.parameters?.kind ?? 'features'
      const kinds = requestedKind === 'features' ? ['contract_feature', 'feature'] : requestedKind === 'clauses' ? ['clause', 'non_bom'] : ['source_failure']
      return paged(state.technicalNoticeItems.filter((item) => kinds.includes(item.kind)), message, { revision: state.technicalNoticeInterpretation.revision })
    }
    if (table === 'agent_execution') return { data: { item: state.agentExecution ?? null, meta: { tableKey: table } } }
    if (table === 'agent_executions') return paged([...state.agentExecutionHistory].reverse(), message)
    if (table === 'configuration_projection') return { data: { item: state.configurationProjection, meta: { tableKey: table } } }
    if (table === 'technical_bom') return { data: { item: state.technicalBom, meta: { tableKey: table } } }
    if (table === 'bom_lines') return paged(state.bomLines, message)
    if (table === 'material_requests') return paged(state.materialRequests, message)
    if (table === 'source_catalog') return paged(state.sources.map((item) => ({ ...item, id: item.knowledgeDocumentId, knowledgebaseId: item.knowledgebaseId })), message)
    if (table === 'learning_events') return paged([], message)
    throw new Error(`Unsupported preview table '${table}'`)
  }
}
