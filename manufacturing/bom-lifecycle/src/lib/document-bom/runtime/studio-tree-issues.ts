import { validateTechnicalBom } from '../../domain/policies'
import { ownsPbomFeature, pbomNodeOwner } from '../../domain/pbom-feature-ownership'
import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import type { DocumentChangeIntent } from './contracts'
import type { EngineeringLine, EngineeringPlan } from './engineering'

const nodeIssueCodes = new Set(['bom_cycle', 'bom_parent_missing', 'bom_unit_unresolved', 'conflicting_remove'])
const operationIssueCodes = new Set(['duplicate_change', 'change_target_missing', 'change_target_ambiguous',
  'change_feature_unmapped', 'change_value_missing', 'change_quantity_invalid', 'old_value_mismatch',
  'cannot_remove_root', 'move_parent_invalid', 'feature_owner_mismatch', 'draft_operation_omitted'])

/** Only frozen inputs can locate a blocker; ambiguous or product-wide checks stay separate. */
export function projectStudioTreeIssues(lines: readonly EngineeringLine[], input: {
  issues: readonly string[]; plan?: EngineeringPlan; model?: SuperBomModel; intents?: readonly DocumentChangeIntent[]
}) {
  const active = lines.filter(line => line.status === 'active')
  const byKey = new Map(active.map(line => [line.key, line]))
  const structural = validateTechnicalBom(active.map(line => {
    let level = 1, parent = line.parentKey
    const visited = new Set([line.key])
    while (parent && !visited.has(parent)) { visited.add(parent); level++; parent = byKey.get(parent)?.parentKey ?? null }
    return { id: line.key, lineKey: line.key, parentLineKey: line.parentKey ?? undefined, level,
      materialNo: line.materialNo || undefined, materialName: line.name, materialReferenceStatus: line.materialStatus,
      quantity: line.quantity, unit: line.unit, status: 'active' as const }
  }), []).filter(issue => issue.severity === 'error')
  const features = input.model ? getSuperBomFeatures(input.model) : []
  const intents = [...(input.plan?.operations ?? []), ...(input.intents ?? [])]
  const components = input.plan?.componentChanges?.filter(component => !component.withdrawn) ?? []
  const issueKeys = new Set<string>(), globalIssues = new Set<string>()
  const addTargets = (targets: readonly (string | undefined)[]) => {
    const present = targets.filter((key): key is string => Boolean(key && byKey.has(key)))
    present.forEach(key => issueKeys.add(key))
    return present.length > 0
  }
  const operationTarget = (operation: DocumentChangeIntent) => {
    if (operation.type === 'add_component' && byKey.has(`change:${operation.id}`)) return `change:${operation.id}`
    if (operation.targetNodeKey || operation.parentNodeKey) return operation.targetNodeKey ?? operation.parentNodeKey
    const targets = operation.targetMaterialNo ? active.filter(line => line.materialNo === operation.targetMaterialNo) : []
    return targets.length === 1 ? targets[0].key : undefined
  }
  for (const issue of new Set([...input.issues, ...structural.map(item => item.code)])) {
    const direct = structural.filter(item => item.code === issue).map(item => item.target)
    if (addTargets(direct)) continue
    const separator = issue.indexOf(':')
    const code = separator < 0 ? issue : issue.slice(0, separator)
    const target = separator < 0 ? '' : issue.slice(separator + 1)
    if (nodeIssueCodes.has(code) && addTargets([target])) continue
    if (code.startsWith('component_')) {
      const component = components.find(item => item.id === target)
      if (component && addTargets([component.type === 'add_component' && byKey.has(`change:component:${component.id}`)
        ? `change:component:${component.id}` : component.targetNodeKey])) continue
    }
    if (operationIssueCodes.has(code)) {
      const operation = intents.find(item => item.id === target)
      if (operation && addTargets([operationTarget(operation)])) continue
      const component = code === 'draft_operation_omitted' && components.find(item => `component:${item.id}` === target)
      if (component && addTargets([component.targetNodeKey])) continue
    }
    if (/^(feature_|reference_|required_feature_|manual_change_clause_|component_feature_)/.test(code)) {
      const feature = features.filter(item => target === item.key || target.startsWith(`${item.key}:`))
        .sort((left, right) => right.key.length - left.key.length)[0]
      if (feature) {
        const owners = feature.ownerKind === 'root' ? active.filter(line => !line.parentKey)
          : active.filter(line => ownsPbomFeature(feature, pbomNodeOwner({ nodeKey: line.key, attributes: line.attributes }), input.model))
        if (owners.length === 1 && addTargets([owners[0].key])) continue
      }
    }
    globalIssues.add(issue)
  }
  return { issueKeys, globalIssues: [...globalIssues] }
}
