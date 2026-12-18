import { isKnownComponentUnit } from './component-requirements'
import { validateEngineeringTree, type EngineeringLine, type EngineeringPlan } from './engineering'

/** Draft creation preserves uncertainty; only final validation consumes these checks. */
export function technicalDraftChecks(lines: EngineeringLine[], plan: EngineeringPlan, omitted: string[] = []) {
  const checks = plan.blockers.filter(check => {
    const separator = check.indexOf(':')
    const code = check.slice(0, separator)
    const id = check.slice(separator + 1)
    const component = plan.componentChanges?.find(c => c.id === id)
    const line = component && lines.find(l => l.key === (component.type === 'add_component' ? `change:component:${id}` : component.targetNodeKey) && l.status === 'active')
    // Coding a placeholder resolves its material check without rewriting the plan.
    if (code === 'component_material_unresolved' && line?.materialStatus === 'formal' && line.materialNo) return false
    if (code === 'component_unit_unresolved' && line && isKnownComponentUnit(line.unit)) return false
    return true
  })
  return [...new Set([...checks, ...omitted.map(id => `draft_operation_omitted:${id}`), ...validateEngineeringTree(lines),
    ...lines.filter(l => l.status === 'active' && l.change === 'added' && !isKnownComponentUnit(l.unit) && !checks.some(c => c.startsWith('component_unit_unresolved:') && l.key === `change:component:${c.slice('component_unit_unresolved:'.length)}`)).map(l => `bom_unit_unresolved:${l.key}`)])]
}
