import { materializeDocumentBom, type EngineeringLine, type EngineeringOperation, type EngineeringPlan } from './engineering'

/** Simulate valid groups without modifying stored pending operations or approving the plan. */
export function previewDocumentPlan(reference: EngineeringLine[], plan: EngineeringPlan) {
  let lines = structuredClone(reference)
  const omitted: string[] = []
  const groups = new Map<string, EngineeringOperation[]>()
  for (const operation of plan.operations) {
    const component = plan.componentChanges?.find(c => operation.id === `component:${c.id}` || operation.id.startsWith(`component:${c.id}:feature:`))
    const key = component ? `component:${component.id}` : operation.id
    const group = groups.get(key) ?? []; group.push(operation); groups.set(key, group)
  }
  for (const [key, operations] of groups) {
    // Structural conflicts need a decision before even a simulated application is meaningful.
    if (operations.some(op => plan.blockers.some(b => b === `duplicate_change:${op.id}` || b === `conflicting_remove:${op.targetNodeKey}`)) || plan.blockers.includes(`component_task_overlap:${key.replace(/^component:/, '')}`)) { omitted.push(key); continue }
    try { lines = materializeDocumentBom(lines, operations, 'draft') }
    catch { omitted.push(key) }
  }
  return { lines, omitted, partial: plan.blockers.length > 0 || omitted.length > 0 }
}
