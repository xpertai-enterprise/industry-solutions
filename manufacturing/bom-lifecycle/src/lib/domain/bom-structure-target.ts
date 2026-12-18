import { evaluateSuperBomApplicability, superBomApplicabilitySchema } from './super-bom-characteristics'
import type { SuperBomModel, SuperBomNode } from './super-bom-model'
import { structureText, type StructureNode } from './bom-structure'
import type { ObjectObservation } from './pbom-object-comparison'
import { convertEngineeringValue } from './component-constraints'

export interface QuantityStructureNode extends StructureNode { quantity: number; unit: string; quantityUnknown?: boolean }
export function modelStructureNode(node: SuperBomNode): QuantityStructureNode {
  return { nodeKey: node.nodeKey, parentNodeKey: node.parentNodeKey, quantity: node.quantity, unit: node.unit,
    attributes: { ...node.metadata, superBomNodeKey: node.nodeKey, objectClassRef: node.objectClassRef ?? null, componentRole: node.componentRoleRef ?? null } }
}
export function structureIdentity(node: StructureNode): string {
  return structureText(node.attributes, 'superBomNodeKey') ?? node.nodeKey
}

/** Only typed, explicit conditions can alter the expected structure. */
export function buildStructureTarget(model: SuperBomModel, observations: ObjectObservation[]) {
  const values: Record<string, string | number | boolean | null> = {}
  for (const o of observations) if (o.value === null || typeof o.value === 'string' || typeof o.value === 'number' || typeof o.value === 'boolean') values[o.featureKey] = o.value
  const warnings: string[] = [], included = new Set<string>(), unknown = new Set<string>()
  for (const node of model.nodes) {
    const decisions: boolean[] = []
    for (const rule of model.rules.filter(r => r.active && r.targetNodeKey === node.nodeKey)) {
      const parsed = superBomApplicabilitySchema.safeParse(rule.condition)
      const applies = parsed.success ? evaluateSuperBomApplicability(parsed.data, values) : 'unresolved'
      if (applies === 'inapplicable') continue
      if (applies === 'unresolved' || !['include', 'exclude'].includes(rule.action)) { unknown.add(node.nodeKey); warnings.push(`rule_unresolved:${rule.code}`); continue }
      decisions.push(rule.action === 'include')
    }
    if (new Set(decisions).size > 1) { unknown.add(node.nodeKey); warnings.push(`rule_conflict:${node.nodeKey}`) }
    if (!unknown.has(node.nodeKey) && (decisions[0] ?? node.baseIncluded)) included.add(node.nodeKey)
  }
  // A child cannot silently become a new root when its parent is excluded or unknown.
  for (let changed = true; changed;) {
    changed = false
    for (const n of model.nodes) if (included.has(n.nodeKey) && n.parentNodeKey && !included.has(n.parentNodeKey)) {
      included.delete(n.nodeKey); unknown.add(n.nodeKey); warnings.push(`parent_unresolved:${n.nodeKey}`); changed = true
    }
  }
  const nodes = model.nodes.filter(n => included.has(n.nodeKey)).map(modelStructureNode)
  const assignedQuantities = new Map<string, number>()
  for (const usage of model.featureUsages.filter(u => u.quantitySemantics)) {
    const applies = evaluateSuperBomApplicability(usage.applicability, values)
    if (applies === 'inapplicable') continue
    const targets = nodes.filter(n => usage.targetOwnerKind === 'structure_node' ? n.nodeKey === usage.targetOwnerRef
      : usage.targetOwnerKind === 'object_class' ? n.attributes['objectClassRef'] === usage.targetOwnerRef
      : usage.targetOwnerKind === 'component_role' ? n.attributes['componentRole'] === usage.targetOwnerRef : !n.parentNodeKey && usage.targetOwnerKind === 'root')
    const inputs = observations.filter(o => o.featureKey === usage.sourceAssignmentRef), input = inputs[0]
    if (applies === 'unresolved' || targets.length !== 1 || inputs.length !== 1 || typeof input?.value !== 'number' || input.value <= 0) {
      targets.forEach(n => { n.quantityUnknown = true }); warnings.push(`quantity_unresolved:${usage.key}`); continue
    }
    const target = targets[0]
    let quantity = convertEngineeringValue(input.value, input.unit, target.unit)
    if (usage.quantitySemantics === 'per_product' && quantity !== undefined) {
      const seen = new Set([target.nodeKey]); let parentKey = target.parentNodeKey, parentQuantity = 1
      while (parentKey) {
        const parent = nodes.find(n => n.nodeKey === parentKey)
        // Dependent quantity mappings are not resolved from array iteration order.
        const dependent = parent && model.featureUsages.some(u => u.quantitySemantics && (u.targetOwnerRef === parent.nodeKey || u.targetOwnerRef === parent.attributes['objectClassRef'] || u.targetOwnerRef === parent.attributes['componentRole']))
        if (!parent || seen.has(parentKey) || parent.quantityUnknown || dependent) { quantity = undefined; break }
        seen.add(parentKey); parentQuantity *= parent.quantity; parentKey = parent.parentNodeKey
      }
      if (quantity !== undefined) quantity /= parentQuantity
    }
    if (quantity === undefined) { target.quantityUnknown = true; warnings.push(`quantity_unit_unresolved:${usage.key}`) }
    else if (assignedQuantities.has(target.nodeKey) && assignedQuantities.get(target.nodeKey) !== quantity) { target.quantityUnknown = true; warnings.push(`quantity_conflict:${target.nodeKey}`) }
    else { target.quantity = quantity; assignedQuantities.set(target.nodeKey, quantity) }
  }
  return { nodes, warnings, unknownNodes: unknown.size }
}
