import { DomainRuleViolation } from '../../domain/errors'
import { getSuperBomFeatures, parseSuperBomModel, type SuperBomModel, type SuperBomFeature } from '../../domain/super-bom-model'
import type { FeatureRevision } from './feature-revision-contracts'

/** Edit only the declared definition or assignment; retain every unaffected model member. */
export function applyFeatureRevision(model: SuperBomModel, candidate: FeatureRevision, evidenceIds: string[]) {
  const assignment = model.featureAssignments.find(item => item.key === candidate.featureKey)
  const definition = model.featureDefinitions.find(item => item.key === assignment?.definitionRef)
  if (!assignment || !definition || definition.revision !== candidate.definitionRevision) throw new DomainRuleViolation('feature_definition_stale', 'Refresh the exact feature definition and its revision')
  const before = JSON.stringify({ definition, assignment })
  if (candidate.kind === 'feature_assignment_update') {
    const change = candidate.change
    if (change.field === 'required') assignment.required = change.required
    else if (change.field === 'matchPolicy') assignment.matchPolicy = change.matchPolicy
    else if (change.valueConstraint) assignment.valueConstraint = change.valueConstraint
    else delete assignment.valueConstraint
    if (before === JSON.stringify({ definition, assignment })) throw new DomainRuleViolation('feature_change_empty', 'The proposed constraint is unchanged')
    assignment.constraintValidationVersion = 1
    assignment.evidenceIds = [...new Set([...assignment.evidenceIds, ...evidenceIds])]
    return
  }
  if (candidate.kind === 'enum_option_retire') {
    if (!['enum', 'multi_enum'].includes(definition.valueType)) throw new DomainRuleViolation('enum_feature_required', 'Select an enum feature')
    if (candidate.values.some(value => !definition.options.some(option => (option['value'] ?? option['code']) === value))) throw new DomainRuleViolation('enum_option_missing', 'Only existing active options may be retired')
    definition.options = definition.options.filter(option => !candidate.values.includes(String(option['value'] ?? option['code'])))
    if (!definition.options.length) throw new DomainRuleViolation('enum_options_empty', 'Keep at least one active option')
    definition.retiredOptions = [...new Set([...(definition.retiredOptions ?? []), ...candidate.values])]
  } else {
    const change = candidate.change
    if (change.field === 'valueType') {
      if (['enum', 'multi_enum'].includes(change.valueType) !== (change.options.length > 0)) throw new DomainRuleViolation('feature_type_options_invalid', 'Enum types require options; other types must not have options')
      if (change.unit && ['n/a', 'na', '-', 'none', 'null'].includes(change.unit.toLowerCase())) throw new DomainRuleViolation('feature_unit_placeholder', 'Use a real unit or leave it empty')
      definition.valueType = change.valueType
      definition.options = change.options
      if (change.unit) definition.unit = change.unit; else delete definition.unit
      if (change.valueType !== 'number') delete definition.valueDomain
      if (definition.retiredOptions?.some(value => change.options.some(option => option.value === value))) throw new DomainRuleViolation('retired_option_reactivation_forbidden', 'Retired options cannot be reactivated by a type change')
    } else if (change.valueDomain) definition.valueDomain = change.valueDomain
    else delete definition.valueDomain
    if (before === JSON.stringify({ definition, assignment })) throw new DomainRuleViolation('feature_change_empty', 'The proposed definition is unchanged')
  }
  definition.constraintValidationVersion = 1
  definition.revision += 1
  definition.evidenceIds = [...new Set([...definition.evidenceIds, ...evidenceIds])]
  // A definition is shared within this family model. Keep all its assignments on the new revision.
  for (const item of model.featureAssignments) if (item.definitionRef === definition.key) item.definitionRevision = definition.revision
}

export function revisionAffectedFeatures(baseline: SuperBomModel, candidate: FeatureRevision): SuperBomFeature[] {
  const features = getSuperBomFeatures(baseline)
  const next = parseSuperBomModel(JSON.parse(JSON.stringify(baseline)))
  applyFeatureRevision(next, candidate, [])
  const after = getSuperBomFeatures(next)
  return features.filter(item => JSON.stringify(item) !== JSON.stringify(after.find(updated => updated.key === item.key)))
}

export function featureRevisionTitle(candidate: FeatureRevision, name: string) {
  return candidate.kind === 'enum_option_retire' ? `停用${name}的选项：${candidate.values.join('、')}`
    : candidate.kind === 'feature_definition_update' ? `修改特征定义：${name}` : `修改特征使用约束：${name}`
}
export function featureRevisionDescription(candidate: FeatureRevision): string {
  if (candidate.kind === 'enum_option_retire') return `停用选项：${candidate.values.join('、')}；历史版本保留原选项`
  const change = candidate.change
  switch (change.field) {
    case 'valueType': return `取值类型：${({ string: '文本', number: '数值', boolean: '是 / 否', enum: '单选', multi_enum: '多选' })[change.valueType]}${change.unit ? `；单位：${change.unit}` : '；无单位'}${change.options.length ? `；选项：${change.options.map(item => item.label).join('、')}` : ''}`
    case 'valueDomain': return change.valueDomain ? `定义范围：${change.valueDomain.minimum ?? '无下限'}～${change.valueDomain.maximum ?? '无上限'}；精度：${change.valueDomain.precision ?? '不限'}` : '移除定义的数值范围'
    case 'required': return change.required ? '当前使用位置必须提供该特征' : '当前使用位置允许缺少该特征'
    case 'matchPolicy': return `匹配方式：${({ exact: '精确匹配', set_contains: '集合包含', numeric_range: '数值范围', semantic: '语义匹配' })[change.matchPolicy.mode]}；权重：${change.matchPolicy.weight}；匹配必填：${change.matchPolicy.requiredForMatch ? '是' : '否'}；缺失处理：${({ block: '阻止匹配', warn: '提示', ignore: '忽略' })[change.matchPolicy.missingPolicy]}`
    case 'valueConstraint': return change.valueConstraint ? `使用范围：${change.valueConstraint.minimum ?? '无下限'}～${change.valueConstraint.maximum ?? '无上限'}${change.valueConstraint.allowedValues ? `；允许值：${change.valueConstraint.allowedValues.join('、')}` : ''}` : '移除当前使用位置的取值限制'
  }
}
