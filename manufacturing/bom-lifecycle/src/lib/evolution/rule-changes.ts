import { bomEvolutionArtifactSchema, featureBindingArtifactSchema, normalizationArtifactSchema, pbomMatchingArtifactSchema, type BomEvolutionArtifact } from './evolution-artifact.schemas'

type ChangeSet = Record<string, string | number | boolean | string[]>
const token = (value: string) => value.trim().toLowerCase().replace(/[\s_.\-/:()]+/g, '')
function text(change: ChangeSet, key: string) {
  const value = change[key]
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Candidate Change Set requires '${key}'`)
  return value.trim()
}
function number(change: ChangeSet, key: string, fallback?: number) {
  const value = change[key] ?? fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Candidate Change Set requires numeric '${key}'`)
  return value
}
function strings(change: ChangeSet, key: string) {
  const value = change[key]
  if (!Array.isArray(value) || !value.length || value.some(item => !item.trim())) throw new Error(`Candidate Change Set requires nonempty '${key}'`)
  return [...new Set(value.map(item => item.trim()))]
}
function requireOne(count: number) {
  if (count !== 1) throw new Error('The exact rule must identify one baseline entry; refresh its scope before editing')
}

/** Explicit operations on immutable artifacts. No operation activates a rule. */
export function applyRuleChange(baseline: BomEvolutionArtifact, change: ChangeSet, modelFeatures?: Array<{ productFamilyId: string; superBomVersionId: string; featureKey: string }>): BomEvolutionArtifact {
  const operation = text(change, 'operation')
  if (operation === 'replace_artifact') {
    const next = bomEvolutionArtifactSchema.parse(JSON.parse(text(change, 'artifactJson')))
    if (next.kind !== baseline.kind) throw new Error('Replacement artifact target mismatch')
    return next
  }
  if (baseline.kind === 'bom.feature_binding') {
    const productFamilyId = text(change, 'productFamilyId'), superBomVersionId = text(change, 'superBomVersionId')
    if (!baseline.generatedFrom.some(item => item.familyId === productFamilyId && item.versionId === superBomVersionId)) throw new Error('Binding scope must exist in the frozen baseline')
    const featureKey = text(change, 'featureKey')
    const available = modelFeatures ?? baseline.bindings
    if (!available.some(item => item.productFamilyId === productFamilyId && item.superBomVersionId === superBomVersionId && item.featureKey === featureKey)) throw new Error('Use an existing feature in the scoped baseline')
    if (operation === 'add_alias') {
      const additions = strings(change, 'sourceAttributeCodes').map(sourceAttributeCode => ({ sourceKind: 'document_attribute' as const, sourceAttributeCode, featureKey,
        productFamilyId, superBomVersionId, priority: number(change, 'priority', 100), confirmationPolicy: 'manual' as const, conflictPolicy: 'require_review' as const, active: true }))
      if (additions.some(next => baseline.bindings.some(item => item.productFamilyId === productFamilyId && item.superBomVersionId === superBomVersionId && item.sourceKind === next.sourceKind && !item.sourceCategoryCode && token(item.sourceAttributeCode) === token(next.sourceAttributeCode)))) throw new Error('Alias already exists; update its exact binding instead')
      return featureBindingArtifactSchema.parse({ ...baseline, bindings: [...baseline.bindings, ...additions] })
    }
    const sourceAttributeCode = text(change, 'sourceAttributeCode'), sourceKind = text(change, 'sourceKind')
    const sourceCategoryCode = typeof change['sourceCategoryCode'] === 'string' ? change['sourceCategoryCode'].trim() : ''
    const matches = (item: typeof baseline.bindings[number]) => item.productFamilyId === productFamilyId && item.superBomVersionId === superBomVersionId && item.featureKey === featureKey && item.sourceKind === sourceKind && (item.sourceCategoryCode ?? '') === sourceCategoryCode && item.sourceAttributeCode === sourceAttributeCode
    requireOne(baseline.bindings.filter(matches).length)
    if (!['retarget_binding', 'update_priority', 'disable_binding'].includes(operation)) throw new Error('Unsupported binding operation')
    const target = operation === 'retarget_binding' ? text(change, 'targetFeatureKey') : featureKey
    if (!available.some(item => item.productFamilyId === productFamilyId && item.superBomVersionId === superBomVersionId && item.featureKey === target)) throw new Error('Target feature is outside the frozen model')
    return featureBindingArtifactSchema.parse({ ...baseline, bindings: baseline.bindings.map(item => !matches(item) ? item : { ...item,
      ...(operation === 'retarget_binding' ? { featureKey: target } : operation === 'update_priority' ? { priority: number(change, 'priority') } : { active: false }) }) })
  }
  if (baseline.kind === 'bom.normalization_policy') {
    if (['add_unit_mapping', 'update_unit_mapping', 'disable_unit_mapping'].includes(operation)) {
      const unit = (value: string) => value.trim().toLowerCase().replace('℃', '°c')
      const sourceUnit = unit(text(change, 'sourceUnit')), targetUnit = unit(text(change, 'targetUnit'))
      const matches = (item: typeof baseline.unitMappings[number]) => unit(item.sourceUnit) === sourceUnit && unit(item.targetUnit) === targetUnit
      const count = baseline.unitMappings.filter(matches).length
      if (operation === 'add_unit_mapping' && count) throw new Error('Unit mapping already exists; choose update')
      if (operation !== 'add_unit_mapping') requireOne(count)
      const unitMappings = baseline.unitMappings.filter(item => !matches(item))
      if (operation !== 'disable_unit_mapping') unitMappings.push({ sourceUnit, targetUnit, factor: number(change, 'factor') })
      return normalizationArtifactSchema.parse({ ...baseline, unitMappings })
    }
    if (['add_boolean_alias', 'update_boolean_alias', 'disable_boolean_alias'].includes(operation)) {
      const alias = text(change, 'alias'), booleanValue = text(change, 'booleanValue')
      if (!['true', 'false'].includes(booleanValue)) throw new Error('Choose true or false explicitly')
      const key = booleanValue === 'true' ? 'booleanTrueAliases' : 'booleanFalseAliases'
      const other = booleanValue === 'true' ? 'booleanFalseAliases' : 'booleanTrueAliases'
      if (operation === 'add_boolean_alias' && [...baseline[key], ...baseline[other]].some(item => token(item) === token(alias))) throw new Error('Boolean alias already exists or conflicts')
      if (operation === 'update_boolean_alias') {
        requireOne([...baseline[key], ...baseline[other]].filter(item => token(item) === token(alias)).length)
        return normalizationArtifactSchema.parse({ ...baseline, [key]: [...baseline[key].filter(item => token(item) !== token(alias)), alias], [other]: baseline[other].filter(item => token(item) !== token(alias)) })
      }
      if (operation === 'disable_boolean_alias') requireOne(baseline[key].filter(item => token(item) === token(alias)).length)
      return normalizationArtifactSchema.parse({ ...baseline, [key]: operation === 'add_boolean_alias' ? [...baseline[key], alias] : baseline[key].filter(item => token(item) !== token(alias)) })
    }
    if (['add_value_alias', 'update_value_alias', 'disable_value_alias'].includes(operation)) {
      const featureKey = text(change, 'featureKey'), alias = text(change, 'alias')
      const aliases = baseline.valueAliases ?? []
      const matches = (item: typeof aliases[number]) => item.featureKey === featureKey && token(item.alias) === token(alias)
      const count = aliases.filter(matches).length
      if (operation === 'add_value_alias' && count) throw new Error('Value alias already exists; choose update')
      if (operation !== 'add_value_alias') requireOne(count)
      const valueAliases = aliases.filter(item => !matches(item))
      if (operation !== 'disable_value_alias') valueAliases.push({ featureKey, alias, value: text(change, 'canonicalValue') })
      return normalizationArtifactSchema.parse({ ...baseline, valueAliases })
    }
  }
  if (baseline.kind === 'bom.pbom_matching_policy' && operation === 'update_threshold') return pbomMatchingArtifactSchema.parse({ ...baseline, recommendationThreshold: number(change, 'recommendationThreshold') })
  throw new Error(`Change operation '${operation}' is not allowed for '${baseline.kind}'`)
}
