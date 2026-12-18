import type { ComponentChangeRecord } from './component-change-contracts'
import type { EngineeringMatch, EngineeringOperation } from './engineering'
import type { DocumentFeatureObservation } from './contracts'
import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import { isKnownComponentUnit } from './component-requirements'

export function appendComponentChanges(model: SuperBomModel, observations: DocumentFeatureObservation[], match: EngineeringMatch, components: ComponentChangeRecord[], operations: EngineeringOperation[], blockers: string[]) {
  const root = match.lines.find(n => !n.parentKey)
  components = components.filter(c => !c.withdrawn)
  for (const component of components) {
    const target = match.lines.find(n => n.key === component.targetNodeKey && n.status === 'active')
    if (!target) { blockers.push(`component_target_missing:${component.id}`); continue }
    if (component.featureKeys.some(key => !observations.some(o => o.featureKey === key && JSON.stringify(o.value) === JSON.stringify(component.requirements[key])))) {
      blockers.push(`component_requirement_stale:${component.id}`); continue
    }
    if (component.type === 'remove_component') {
      // Deleting a component does not establish that its product requirements are satisfied.
      for (const key of component.featureKeys) blockers.push(`feature_change_unresolved:${key}`)
      operations.push({ id: `component:${component.id}`, type: 'remove_component', targetNodeKey: target.key,
        oldValue: target.materialNo, materialName: target.name, quantity: target.quantity, unit: target.unit,
        evidence: component.evidence, status: 'pending', origin: 'explicit_clause' })
      continue
    }
    if (component.baseline === 'unknown') blockers.push(`component_baseline_unknown:${component.id}`)
    if (component.structureDecision?.status === 'needs_verification') blockers.push(`component_structure_unverified:${component.id}`)
    if (component.schemaVersion === 2 && component.materialDecision?.status === 'needs_verification') blockers.push(`component_selection_unverified:${component.id}`)
    if (!component.candidate) blockers.push(`component_material_unresolved:${component.id}`)
    if (component.candidate && component.candidate.status !== 'compatible') blockers.push(`component_constraints_unverified:${component.id}`)
    if (component.unresolved.length) blockers.push(`component_requirements_unresolved:${component.id}`)
    if (component.type === 'reuse_component') {
      if (component.candidate?.materialNo !== target.materialNo || component.quantity !== target.quantity || component.unit !== target.unit) blockers.push(`component_reuse_mismatch:${component.id}`)
      continue
    }
    if (!isKnownComponentUnit(component.unit)) blockers.push(`component_unit_unresolved:${component.id}`)
    if (component.type === 'replace_component' && match.lines.some(n => n.parentKey === target.key)) { blockers.push(`component_assembly_recipe_required:${component.id}`); continue }
    for (const key of component.featureKeys) {
      if (components.some(c => c.id !== component.id && c.featureKeys.includes(key) && c.targetNodeKey === component.targetNodeKey)) blockers.push(`component_task_overlap:${component.id}`)
      const observation = observations.find(o => o.featureKey === key)
      if (!observation || JSON.stringify(observation.value) !== JSON.stringify(component.requirements[key])) { blockers.push(`component_requirement_stale:${component.id}`); continue }
      const contract = getSuperBomFeatures(model).find(f => f.key === key)
      if (root && contract?.ownerKind === 'root' && !operations.some(o => o.featureKey === key && o.type === 'update_root_attribute') && JSON.stringify(match.features.find(f => f.featureKey === key)?.normalizedValue ?? null) !== JSON.stringify(observation.value)) {
        operations.push({ id: `component:${component.id}:feature:${key}`, type: 'update_root_attribute', targetNodeKey: root.key, featureKey: key, oldValue: match.features.find(f => f.featureKey === key)?.normalizedValue ?? null, newValue: observation.value, evidence: component.evidence, status: 'pending', origin: 'explicit_clause' })
      }
    }
    operations.push({ id: `component:${component.id}`, type: component.type, targetNodeKey: target.key,
      ...(component.type === 'add_component' ? { parentNodeKey: target.key } : {}),
      oldValue: component.type === 'add_component' ? null : component.type === 'update_quantity' ? target.quantity : target.materialNo,
      ...(component.type === 'update_quantity' ? { newValue: component.quantity } : {}),
      ...(component.candidate ? { materialNo: component.candidate.materialNo } : {}), materialName: component.candidate?.name ?? component.materialName,
      ...(component.schemaVersion === 2 && ['add_component', 'replace_component'].includes(component.type) ? {
        materialAttributes: { ...(component.candidate?.attributes ?? {}), ...componentPosition(model, component) },
        ...(component.candidate?.materialIdentity ? { materialIdentity: component.candidate.materialIdentity } : {})
      } : {}),
      quantity: component.quantity, unit: component.unit, evidence: component.evidence, status: 'pending', origin: 'explicit_clause' })
  }
}

function componentPosition(model: SuperBomModel, component: ComponentChangeRecord) {
  const task = component.investigations?.length === 1 ? component.investigations[0] : undefined
  const node = task?.ownerKind === 'structure_node' ? model.nodes.find(n => n.nodeKey === task.ownerRef) : undefined
  return { ...(node ? { superBomNodeKey: node.nodeKey } : {}), ...(node?.objectClassRef ? { objectClassRef: node.objectClassRef } : {}), ...(node?.componentRoleRef ? { componentRole: node.componentRoleRef } : {}) }
}
