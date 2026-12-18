import { isBidirectional, powerRuleUnits, type FeatureDerivation } from './feature-derivation'
import { superBomFeatureAssignmentSchema, superBomFeatureDefinitionSchema, superBomModelSchema, superBomSourceEvidenceSchema, type SuperBomModel } from './super-bom-model'

export type ImportFeatureHint = Pick<SuperBomModel['featureDefinitions'][number], 'key' | 'name' | 'valueType' | 'unit'>
type Dependencies = { features?: ImportFeatureHint[]; evidence?: SuperBomModel['sourceEvidence'] }

/** Complete import dependencies before applying the unchanged storage and execution constraints. */
export function prepareFeatureRuleImport(input: unknown, dependencies: Dependencies = {}): SuperBomModel {
  const model = superBomModelSchema.innerType().parse(input)
  const original = new Map(model.featureAssignments.map(a => [a.key, a]))
  const definitions = new Map(model.featureDefinitions.map(d => [d.key, d]))
  const hints = new Map(dependencies.features?.map(f => [f.key, f]))
  const rules = model.featureDerivations ?? []
  for (const rule of rules) {
    const source = original.get(rule.sourceAssignmentRef), target = original.get(rule.targetAssignmentRef)
    if (isBidirectional(rule) ? !source && !target : !source) {
      throw new Error(`${rule.name}: ${isBidirectional(rule) ? '两端特征都不存在，至少需要一个已有特征' : '单向规则的来源特征不存在'}`)
    }
    for (const assignment of [source, target]) {
      if (assignment && (assignment.ownerKind !== 'root' || !definitions.has(assignment.definitionRef))) throw new Error(`${rule.name}: 必须引用已有整机特征`)
    }
  }
  for (const rule of rules) {
    for (const side of ['source', 'target'] as const) {
      const key = side === 'source' ? rule.sourceAssignmentRef : rule.targetAssignmentRef
      const assignment = model.featureAssignments.find(a => a.key === key)
      const hint = hints.get(key)
      if (assignment) {
        const definition = definitions.get(assignment.definitionRef)!
        if (hint && (hint.valueType !== definition.valueType || (hint.unit ?? '') !== (definition.unit ?? ''))) throw new Error(`${key}: 文件中的特征类型或单位与已有定义冲突`)
        continue
      }
      const other = original.get(side === 'source' ? rule.targetAssignmentRef : rule.sourceAssignmentRef)!
      const base = definitions.get(other.definitionRef)!
      let definition = definitions.get(key)
      if (!definition) {
        const shape = inferredShape(rule, side)
        definition = superBomFeatureDefinitionSchema.parse({
          key, name: hint?.name || key, revision: 1, valueType: hint?.valueType ?? shape.valueType, unit: hint?.unit ?? shape.unit,
          categoryKey: base.categoryKey, requirementCategoryCode: base.requirementCategoryCode,
          purposes: ['configuration_input', 'derived_output', 'display'], optionValidation: 'warn', evidenceIds: rule.evidenceIds
        })
        model.featureDefinitions.push(definition)
        definitions.set(key, definition)
      } else if (hint && (hint.valueType !== definition.valueType || (hint.unit ?? '') !== (definition.unit ?? ''))) {
        throw new Error(`${key}: 文件中的特征类型或单位与已有定义冲突`)
      }
      model.featureAssignments.push(superBomFeatureAssignmentSchema.parse({ key, definitionRef: definition.key, definitionRevision: definition.revision,
        ownerKind: 'root', ownerRef: 'root', required: false, matchPolicy: { mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'ignore' }, evidenceIds: rule.evidenceIds }))
    }
  }
  const referenced = new Set(rules.flatMap(rule => rule.evidenceIds))
  for (const raw of dependencies.evidence ?? []) {
    if (!referenced.has(raw.id)) continue
    const evidence = superBomSourceEvidenceSchema.parse(raw)
    const existing = model.sourceEvidence.find(e => e.id === evidence.id)
    if (existing && JSON.stringify(existing) !== JSON.stringify(evidence)) throw new Error(`${evidence.id}: 证据编号相同但内容冲突`)
    if (!existing) model.sourceEvidence.push(evidence)
  }
  return superBomModelSchema.parse(model)
}

function inferredShape(rule: FeatureDerivation, side: 'source' | 'target'): Pick<ImportFeatureHint, 'valueType' | 'unit'> {
  if (rule.kind === 'numeric_mapping') return { valueType: 'number', unit: side === 'source' ? rule.sourceUnit : rule.targetUnit }
  if (rule.kind === 'horsepower_power') return { valueType: 'number', unit: powerRuleUnits(rule)[side] }
  const types = new Set(rule.mappings.map(pair => typeof (side === 'source' ? pair.from : pair.to)))
  if (types.size !== 1) throw new Error(`${rule.name}: 缺失特征的对应值类型不一致，无法自动建立定义`)
  return { valueType: [...types][0] as 'string' | 'number' | 'boolean' }
}
