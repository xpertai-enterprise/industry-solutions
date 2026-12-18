import { objectArray, objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { ownerLabel, ownerReferenceLabel } from './model-labels'
import type { TreeI18n } from './tree-i18n'

export function applicabilityText(model: JsonObject, condition: JsonObject | undefined, i18n: TreeI18n): string {
  const terms = objectArray(condition?.['all'])
  if (!terms.length) return i18n.t('unconditional')
  return terms.map(term => {
    const assignment = objectArray(model['featureAssignments']).find(a => a['key'] === term['featureKey'])
    const definition = objectArray(model['featureDefinitions']).find(d => d['key'] === assignment?.['definitionRef'] || d['key'] === term['featureKey'])
    const name = stringValue(definition?.['name']) || stringValue(term['featureKey'])
    const value = Array.isArray(term['value']) ? term['value'].map(String).join(', ') : String(term['value'] ?? '')
    if (term['operator'] === 'exists') return i18n.t('conditionExists', { name })
    if (term['operator'] === 'in') return i18n.t('conditionIn', { name, value })
    return `${name} ${{ eq: '=', gte: '≥', lte: '≤' }[stringValue(term['operator'])] || stringValue(term['operator'])} ${value}`
  }).join(i18n.t('allConditions'))
}

function targetName(model: JsonObject, usage: JsonObject) {
  if (usage['targetOwnerKind'] !== 'structure_node') return ownerReferenceLabel({ ownerKind: usage['targetOwnerKind'], ownerRef: usage['targetOwnerRef'] }, model)
  const nodes = objectArray(model['nodes']), path: string[] = [], visited = new Set<string>()
  let key = stringValue(usage['targetOwnerRef'])
  while (key && !visited.has(key)) {
    visited.add(key)
    const node = nodes.find(n => n['nodeKey'] === key)
    path.unshift(stringValue(node?.['description']) || key)
    key = stringValue(node?.['parentNodeKey'])
  }
  return path.join(' / ')
}

/** Configuration readiness only; actual requirement values and material compatibility are checked at execution. */
export function featureUsageRows(model: JsonObject, i18n: TreeI18n) {
  const { t } = i18n, assignments = objectArray(model['featureAssignments']), definitions = objectArray(model['featureDefinitions'])
  const resolve = (key: string) => {
    const assignment = assignments.find(a => a['key'] === key)
    return { assignment, definition: definitions.find(d => d['key'] === assignment?.['definitionRef']) }
  }
  return objectArray(model['featureUsages']).map((usage, index) => {
    const sourceKey = stringValue(usage['sourceAssignmentRef']), parameterKey = stringValue(usage['targetParameterKey'])
    const source = resolve(sourceKey), parameter = resolve(parameterKey)
    const sourceName = source.assignment && source.definition
      ? `${ownerReferenceLabel(source.assignment, model)} · ${stringValue(source.definition['name'])}` : sourceKey
    const target = targetName(model, usage)
    const kind = stringValue(usage['targetOwnerKind']), ref = stringValue(usage['targetOwnerRef'])
    const targetExists = kind === 'structure_node' ? objectArray(model['nodes']).some(n => n['nodeKey'] === ref)
      : kind === 'object_class' ? objectArray(model['objectClasses']).some(n => n['key'] === ref)
      : kind === 'component_role' ? objectArray(model['componentRoles']).some(n => n['key'] === ref)
      : ['material', 'node_instance'].includes(kind) && Boolean(ref)
    const purposes = Array.isArray(usage['purposes']) ? usage['purposes'].map(String) : []
    const selection = purposes.includes('selection')
    const quantity = stringValue(usage['quantitySemantics'])
    const quantityRule = ['per_parent', 'per_product'].includes(quantity)
    const referencesValid = Boolean(source.assignment && source.definition && targetExists && (!parameterKey || parameter.assignment && parameter.definition))
    const executable = selection && referencesValid && (quantityRule ? !parameterKey : Boolean(parameterKey) && !quantity)
    const operator = stringValue(usage['operator']) || (objectValue(source.assignment?.['matchPolicy'])?.['mode'] === 'set_contains' ? 'one_of' : 'equals')
    const operatorNames: Record<string, string> = { equals: t('usageEquals'), one_of: t('usageOneOf'), gte: t('usageGte'), lte: t('usageLte'), range: t('usageRange') }
    const rule = quantityRule && !parameterKey ? t(quantity === 'per_parent' ? 'usagePerParent' : 'usagePerProduct')
      : parameterKey && !quantity ? `${stringValue(parameter.definition?.['name']) || parameterKey} · ${operatorNames[operator] || operator}${usage['tolerance'] !== undefined ? ` · ${t('usageTolerance', { value: String(usage['tolerance']) })}${stringValue(source.definition?.['unit']) ? ` ${stringValue(source.definition?.['unit'])}` : ''}` : ''}`
      : quantity && parameterKey ? t('usageConflictingRules') : t('usageNoRule')
    const condition = applicabilityText(model, objectValue(usage['applicability']) ?? objectValue(source.assignment?.['applicability']), i18n)
    const evidence = (Array.isArray(usage['evidenceIds']) ? usage['evidenceIds'].map(String) : []).map(id => {
      const entry = objectArray(model['sourceEvidence']).find(e => e['id'] === id)
      return { id, name: stringValue(entry?.['documentName']) || stringValue(entry?.['sourceFileRef']) || id,
        locator: [stringValue(entry?.['sourceLocator']), entry?.['page'] !== undefined ? t('usagePage', { page: String(entry['page']) }) : ''].filter(Boolean).join(' · '),
        quote: stringValue(entry?.['evidenceText']), missing: !entry }
    })
    const status = executable ? t('usageExecutable') : selection ? t('usageLinked') : t('usageImpactOnly')
    const purposeText = purposes.map(p => p === 'selection' ? t('usageSelection') : p === 'change_impact' ? t('usageChange') : p).join(' / ')
    return { index, usage, sourceName, targetName: target, scope: ownerLabel({ ownerKind: kind, ownerRef: ref }, model), condition,
      purposes: purposeText, executable, status, rule, evidence,
      help: !referencesValid ? t('usageMissingReference') : executable ? t('usageExecutableHelp') : t('usageLinkedHelp'),
      searchText: [JSON.stringify(usage), sourceName, target, condition, purposeText, status, rule, ...evidence.flatMap(e => [e.id, e.name, e.locator, e.quote])].join(' ').toLocaleLowerCase() }
  })
}
export type FeatureUsageRow = ReturnType<typeof featureUsageRows>[number]
