import { createDocumentBomPreview } from './preview'
import { text, type StudioBomNode } from './contracts'
import { projectPlanOperation } from './runtime/plan-view'
import type { EngineeringOperation } from './runtime/engineering'

/** Neutral fixture adapter for visual acceptance of the production tree view. */
export function createChangeTreePreview() {
  const snapshot = createDocumentBomPreview('contract')
  const product = snapshot.products[0]
  const node = (key: string, parentKey: string | null, name: string, materialNo: string, quantity = 1): StudioBomNode => ({ key, parentKey, name: text(name, name), materialNo, quantity, unit: 'EA', change: 'unchanged' })
  product.referenceBom = 'AUTO-MOTOR-001 · R1'
  product.referenceTree = [
    node('motor', null, '汽车驱动电机', 'AUTO-MOTOR-001'),
    node('stator', 'motor', '定子总成', 'AUTO-STATOR-010'),
    node('winding', 'stator', '定子绕组', 'AUTO-WINDING-011'),
    node('rotor', 'motor', '转子总成', 'AUTO-ROTOR-020'),
    node('bearing', 'rotor', '驱动端轴承', 'AUTO-BEARING-021'),
    node('cap', 'rotor', '旧防护盖', 'AUTO-CAP-022'),
    node('ring', 'rotor', '轴用挡圈', 'AUTO-RING-023'),
    node('box', 'motor', '接线盒总成', 'AUTO-BOX-030'),
    node('fastener', 'motor', '紧固件组', 'AUTO-FASTENER-040', 8)
  ]
  const base = { status: 'pending' as const, origin: 'feature_delta' as const, evidence: [] }
  const operations: EngineeringOperation[] = [
    { ...base, id: 'duty', targetNodeKey: 'motor', type: 'update_root_attribute', featureKey: 'duty', oldValue: null, newValue: 'S1' },
    { ...base, id: 'sensor', targetNodeKey: 'stator', parentNodeKey: 'stator', type: 'add_component', materialName: '定子测温组件', materialNo: 'AUTO-SENSOR-012', quantity: 6, unit: 'EA', newValue: 'PT100' },
    { ...base, id: 'bearing', targetNodeKey: 'bearing', type: 'replace_component', materialName: '驱动端轴承', materialNo: 'AUTO-BEARING-NEW', oldValue: '品牌 A', newValue: '品牌 B' },
    { ...base, id: 'cap', targetNodeKey: 'cap', type: 'remove_component', oldValue: '旧防护盖' },
    { ...base, id: 'quantity', targetNodeKey: 'fastener', type: 'update_quantity', oldValue: 8, newValue: 10 }
  ]
  product.operations = operations.map(operation => ({ ...projectPlanOperation(operation), evidence: { sourceId: snapshot.sources[0].id, page: 2, excerpt: text('技术要求：驱动端轴承采用品牌 B，配置定子测温组件。', 'Technical requirement: use bearing brand B and add stator temperature sensors.') } }))
  product.features.push({ key: 'duty', name: text('工作制', 'Duty'), value: 'S1', unit: '', confidence: 1, status: 'confirmed' })
  product.blockers = [text('接线位置尚未定位到组件。', 'Terminal location needs a target component.'), text('附件配置需确认实际父装配。', 'Accessory configuration needs a parent assembly.')]
  product.proposedTree = []
  return snapshot
}
