import { createPreviewDocuments } from './preview-documents'
import { documentBomBlueprint } from './blueprints'
import { studioSnapshotSchema, text, type DocumentBomKind, type StudioProduct, type StudioSnapshot } from './contracts'

export const previewCaseId = (kind: DocumentBomKind) => `preview-${kind}-001`

/** Neutral, immutable fixture adapter. It never queries or writes production Cases. */
export function createDocumentBomPreview(kind: DocumentBomKind): StudioSnapshot {
  const blueprint = documentBomBlueprint(kind)
  const caseId = previewCaseId(kind)
  const sourceName = kind === 'contract' ? text('汽车驱动电机合同及技术协议.pdf', 'Automotive motor contract and technical agreement.pdf')
    : kind === 'sales_order' ? text('汽车驱动电机销售订单.xlsx', 'Automotive motor sales order.xlsx')
      : text('汽车驱动电机技术通知单.pdf', 'Automotive motor technical notice.pdf')
  const evidence = { sourceId: 'source-001', page: 2, excerpt: text('产品行 01：汽车驱动电机，额定功率 150 kW，电压 400 V，防护等级 IP67。', 'Product line 01: automotive traction motor, rated power 150 kW, voltage 400 V, protection IP67.') }
  const base: StudioProduct = {
    id: 'product-001', caseId, lineNo: '01', name: text('汽车驱动电机', 'Automotive traction motor'), model: 'AUTO-MOTOR-001', orderQuantity: 20, unit: 'EA', revision: 3,
    sourceEvidence: [evidence], sourceIds: ['source-001'], sourceLineReferences: ['source-001:page-2:line-01'],
    masterDataContextId: 'context-001', baselineId: 'baseline-001', featureSnapshotId: 'features-001', pbomSelectionId: 'selection-001', bomChangePlanId: 'plan-001', technicalBomId: null,
    outcome: 'change', nextTab: 'changes', referenceBom: 'PBOM-AUTO-001 · R3',
    featureGroups: [
      { code: 'performance', name: text('性能要求', 'Performance requirements'), position: 0, fields: [
        { key: 'rated_power', name: text('额定功率', 'Rated power'), description: '', unit: 'kW', required: true, position: 0, issues: [] },
        { key: 'rated_voltage', name: text('额定电压', 'Rated voltage'), description: '', unit: 'V', required: true, position: 1, issues: [] }
      ] },
      { code: 'configuration', name: text('配置要求', 'Configuration requirements'), position: 1, fields: [
        { key: 'protection', name: text('防护等级', 'Protection'), description: '', unit: '', required: true, position: 0, issues: [] },
        { key: 'cooling', name: text('冷却方式', 'Cooling'), description: '', unit: '', required: false, position: 1, issues: [] }
      ] }
    ],
    features: [
      { key: 'rated_power', name: text('额定功率', 'Rated power'), value: '150', unit: 'kW', confidence: .99, status: 'confirmed', evidence },
      { key: 'rated_voltage', name: text('额定电压', 'Rated voltage'), value: '400', unit: 'V', confidence: .98, status: 'confirmed', evidence },
      { key: 'protection', name: text('防护等级', 'Protection'), value: 'IP67', unit: '', confidence: .94, status: 'review', evidence },
      { key: 'cooling', name: text('冷却方式', 'Cooling'), value: 'Liquid', unit: '', confidence: .97, status: 'confirmed', evidence }
    ],
    candidates: [
      { id: 'candidate-001', code: 'PBOM-AUTO-001', version: 'R3', score: 98, eligible: true, selected: true, reason: text('型号与关键特征匹配；按稳定排序自动选择。', 'Model and key features match; automatically selected by stable ranking.') },
      { id: 'candidate-002', code: 'PBOM-AUTO-002', version: 'R2', score: 91, eligible: true, selected: false, reason: text('可用参考版本，关键特征覆盖度较低。', 'Eligible reference with lower key-feature coverage.') },
      { id: 'candidate-003', code: 'PBOM-AUTO-003', version: 'R1', score: 72, eligible: false, selected: false, reason: text('额定电压不满足约束，不能自动选择。', 'Rated voltage violates a hard constraint; cannot be selected.') }
    ],
    operations: [
      { id: 'operation-001', targetKey: 'housing', type: 'update_component_attribute', featureKey: 'protection', title: text('更新壳体防护等级', 'Update housing protection'), before: 'IP65', after: 'IP67', status: 'pending', evidence },
      { id: 'operation-002', targetKey: 'housing', parentKey: 'housing', type: 'add_component', materialName: '密封组件', materialNo: 'AUTO-SEAL-001', quantity: 1, unit: 'EA', title: text('增加密封组件', 'Add seal assembly'), before: '—', after: 'AUTO-SEAL-001 × 1', status: 'accepted', evidence }
    ],
    referenceTree: [],
    bom: [
      { key: 'motor', parentKey: null, name: text('驱动电机总成', 'Traction motor assembly'), materialNo: 'AUTO-MOTOR-001', quantity: 1, unit: 'EA', change: 'unchanged' },
      { key: 'stator', parentKey: 'motor', name: text('定子组件', 'Stator assembly'), materialNo: 'AUTO-STATOR-001', quantity: 1, unit: 'EA', change: 'unchanged' },
      { key: 'rotor', parentKey: 'motor', name: text('转子组件', 'Rotor assembly'), materialNo: 'AUTO-ROTOR-001', quantity: 1, unit: 'EA', change: 'unchanged' },
      { key: 'housing', parentKey: 'motor', name: text('电机壳体', 'Motor housing'), materialNo: 'AUTO-HOUSING-001', quantity: 1, unit: 'EA', change: 'updated' },
      { key: 'seal', parentKey: 'housing', name: text('密封组件', 'Seal assembly'), materialNo: 'AUTO-SEAL-001', quantity: 1, unit: 'EA', change: 'added' }
    ],
    materials: [{ id: 'material-001', name: text('密封组件', 'Seal assembly'), status: 'pending' }],
    checks: [
      { key: 'structure', label: text('结构与层级完整', 'Structure and hierarchy are valid'), passed: true },
      { key: 'features', label: text('必填特征有来源证据', 'Required features have source evidence'), passed: true },
      { key: 'review', label: text('变更计划已确认', 'Change plan is approved'), passed: false },
      { key: 'materials', label: text('新物料已完成处理', 'New materials are resolved'), passed: false }
    ],
    blockers: [text('1 项变更待审核，1 项新物料待处理。', 'One change awaits review and one material awaits resolution.')],
    history: [
      { id: 'history-001', title: text('来源资料识别快照', 'Source extraction snapshot'), revision: 'DOC-R1' },
      { id: 'history-002', title: text('产品特征基线', 'Product feature baseline'), revision: 'FEATURE-R2' },
      { id: 'history-003', title: text('参考 BOM 自动选择', 'Automatic reference selection'), revision: 'PBOM-R3' },
      { id: 'history-004', title: text('变更计划草稿', 'Change plan draft'), revision: 'PLAN-R1' }
    ]
  }
  const reused: StudioProduct = { ...base, id: 'product-002', lineNo: '02', name: text('汽车辅助电机', 'Automotive auxiliary motor'), model: 'AUTO-MOTOR-002', orderQuantity: 12, outcome: 'reused', nextTab: 'history', bomChangePlanId: null, referenceBom: 'PBOM-AUTO-002 · R2', operations: [], materials: [], blockers: [], checks: base.checks.map((check) => ({ ...check, passed: true })), history: [...base.history.slice(0, 3), { id: 'reuse-001', title: text('确认复用既有 BOM，无需创建新修订', 'Approved reference BOM reuse; no new revision'), revision: 'REUSE-R1' }] }
  const blocked: StudioProduct = { ...base, id: 'product-003', lineNo: '03', name: text('汽车冷却电机', 'Automotive cooling motor'), model: 'AUTO-MOTOR-003', orderQuantity: 8, outcome: 'blocked', nextTab: 'features', baselineId: null, featureSnapshotId: null, pbomSelectionId: null, bomChangePlanId: null, referenceBom: '—', candidates: [], operations: [], materials: [], bom: [], history: base.history.slice(0, 1), features: base.features.map((feature) => feature.key === 'rated_voltage' ? { ...feature, value: '—', confidence: 0, status: 'missing' } : feature), blockers: [text('额定电压缺失，不能开始匹配；其他产品行可继续。', 'Rated voltage is missing. Matching is blocked; other product lines can continue.')] }
  const locked: StudioProduct = { ...base, id: 'product-004', lineNo: '04', name: text('汽车动力总成电机', 'Automotive powertrain motor'), model: 'AUTO-MOTOR-004', orderQuantity: 6, outcome: 'locked', nextTab: 'validation', technicalBomId: 'technical-bom-004', operations: base.operations.map((operation) => ({ ...operation, status: 'accepted' })), materials: base.materials.map((material) => ({ ...material, status: 'resolved' })), blockers: [], checks: base.checks.map((check) => ({ ...check, passed: true })), history: [...base.history, { id: 'lock-004', title: text('技术 BOM 已锁定', 'Technical BOM locked'), revision: 'TBOM-R1' }] }
  const documents = createPreviewDocuments(kind, sourceName, [base, reused, blocked, locked].map(scopeSampleProduct))
  return studioSnapshotSchema.parse({
    mode: 'preview', blueprint: { ...blueprint, releaseStage: 'preview' },
    case: { id: caseId, caseNo: 'CASE-001', title: text('汽车电动机资料到 BOM · 示例', 'Automotive document to BOM · Sample'), revision: 3, status: 'preview' },
    ...documents,
    actions: blueprint.tasks.map((task) => ({ key: task.actionKey, available: false, reason: 'not_implemented' }))
  })
}

/** Separate all artifact identifiers and evidence per product, just like the future read model. */
function scopeSampleProduct(product: StudioProduct, index: number): StudioProduct {
  const page = index + 2
  const prefix = `${product.caseId}:${product.id}`
  const excerpt = product.outcome === 'blocked'
    ? text(`产品行 ${product.lineNo}：${product.name.zh_Hans}，型号 ${product.model}；额定电压未提供。`, `Product line ${product.lineNo}: ${product.name.en_US}, model ${product.model}; rated voltage is missing.`)
    : text(`产品行 ${product.lineNo}：${product.name.zh_Hans}，型号 ${product.model}，额定功率 150 kW，电压 400 V，防护等级 IP67，液冷。`, `Product line ${product.lineNo}: ${product.name.en_US}, model ${product.model}, rated power 150 kW, voltage 400 V, IP67, liquid cooling.`)
  const reference = product.referenceBom.split(' · ')
  const scopedId = (value: string | null) => value ? `${prefix}:${value.split('-')[0]}` : null
  return {
    ...product, sourceLineReferences: [`source-001:page-${page}:line-${product.lineNo}`],
    masterDataContextId: scopedId(product.masterDataContextId), baselineId: scopedId(product.baselineId),
    featureSnapshotId: scopedId(product.featureSnapshotId), pbomSelectionId: scopedId(product.pbomSelectionId),
    bomChangePlanId: scopedId(product.bomChangePlanId), technicalBomId: scopedId(product.technicalBomId),
    features: product.features.map((feature) => ({ ...feature, evidence: feature.evidence ? { ...feature.evidence, page, excerpt } : undefined })),
    candidates: product.candidates.map((candidate, candidateIndex) => ({ ...candidate, id: `${prefix}:candidate-${candidateIndex}`, ...(candidate.selected ? { code: reference[0], version: reference[1] } : { code: `PBOM-ALT-${product.lineNo}-${candidateIndex}` }) })),
    operations: product.operations.map((operation) => ({ ...operation, id: `${prefix}:${operation.id}`, evidence: operation.evidence ? { ...operation.evidence, page, excerpt } : undefined })),
    referenceTree: product.bom.filter((node) => node.change !== 'added').map((node) => ({ ...node, change: 'unchanged' as const, ...(node.parentKey === null ? { materialNo: product.model, name: product.name } : {}) })),
    bom: product.bom.map((node) => ({ ...node, ...(node.parentKey === null ? { materialNo: product.model, name: product.name } : {}), ...(product.outcome === 'reused' ? { change: 'unchanged' as const } : {}) })),
    materials: product.materials.map((material) => ({ ...material, id: `${prefix}:${material.id}` })),
    checks: product.checks.map((check) => ({ ...check, passed: product.outcome === 'blocked' ? false : check.passed })),
    history: product.history.map((event) => ({ ...event, id: `${prefix}:${event.id}` }))
  }
}
