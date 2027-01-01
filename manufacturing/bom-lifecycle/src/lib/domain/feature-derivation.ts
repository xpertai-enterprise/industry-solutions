import { z } from 'zod/v3'
import { evaluateSuperBomApplicability, superBomApplicabilitySchema, validateSuperBomValueConstraints, type SuperBomFeature } from './super-bom-characteristics'
import type { JsonValue } from './types'
import { createTerminologyValueNormalizer, type SuperBomTerm } from './super-bom-terminology'

const key = z.string().trim().min(1).max(160)
export const mappingScalarSchema = z.union([key, z.number().finite(), z.boolean()])
export type MappingScalar = z.infer<typeof mappingScalarSchema>
const decimals = z.number().int().min(0).max(6)
const base = {
  id: key, name: z.string().trim().min(1).max(240), sourceAssignmentRef: key, targetAssignmentRef: key,
  active: z.boolean(), applicability: superBomApplicabilitySchema.optional(),
  rationale: z.string().trim().min(3).max(2000), evidenceIds: z.array(key).max(100)
}
const editable = { ...base, bidirectional: z.literal(true), prompt: z.string().trim().max(4000).optional() }
export const valueMappingSchema = z.object({ ...editable, kind: z.literal('value_mapping'),
  mappings: z.array(z.object({ from: mappingScalarSchema, to: mappingScalarSchema }).strict()).min(1).max(100) }).strict()
export const numericMappingSchema = z.object({ ...editable, kind: z.literal('numeric_mapping'),
  sourceUnit: key, targetUnit: key, factor: z.number().finite().refine(v => v !== 0, '换算系数不能为 0'), offset: z.number().finite(),
  decimals, reverseDecimals: decimals }).strict()
/** Historical shapes retain their one-way behavior and serialized hashes. New mappings always run both ways. */
export const featureDerivationSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('rotation_plate'), mappings: z.array(z.object({ from: key, to: key }).strict()).min(1).max(100) }).strict(),
  z.object({ ...base, kind: z.literal('horsepower_power'), direction: z.enum(['horsepower_to_power', 'power_to_horsepower']),
    horsepowerUnit: z.enum(['PS', 'hp']), powerUnit: z.enum(['kW', 'W']), decimals }).strict(),
  valueMappingSchema, numericMappingSchema
])
export type FeatureDerivation = z.infer<typeof featureDerivationSchema>
export type BidirectionalMapping = z.infer<typeof valueMappingSchema> | z.infer<typeof numericMappingSchema>
export interface DerivationInput { featureKey: string; value: JsonValue; unit?: string; derivation?: object }
type ResultContext = { rule: FeatureDerivation; sourceFeatureKey: string; targetFeatureKey: string; sourceUnit?: string }
export type DerivationResult = ResultContext & ({ status: 'derived'; value: MappingScalar; unit?: string } |
  { status: 'consistent' | 'source_missing' | 'source_conflict' | 'condition_unresolved' | 'inapplicable' | 'unmapped' | 'ambiguous' | 'invalid_input' | 'invalid_output' })

// NIST SP 811 Appendix B.8 (W per horsepower).
export const HORSEPOWER_WATTS = { PS: 735.4988, hp: 745.6999 } as const
const powerUnits: Readonly<Record<string, number>> = { ...HORSEPOWER_WATTS, W: 1, kW: 1000 }
export function standardConversion(sourceUnit: string, targetUnit: string) {
  return Object.prototype.hasOwnProperty.call(powerUnits, sourceUnit) && Object.prototype.hasOwnProperty.call(powerUnits, targetUnit)
    ? { factor: powerUnits[sourceUnit] / powerUnits[targetUnit], offset: 0 } : undefined
}
export const isBidirectional = (rule: FeatureDerivation): rule is BidirectionalMapping => rule.kind === 'value_mapping' || rule.kind === 'numeric_mapping'
export const derivationTargets = (rule: FeatureDerivation) => isBidirectional(rule) ? [rule.targetAssignmentRef, rule.sourceAssignmentRef] : [rule.targetAssignmentRef]
export function powerRuleUnits(rule: Extract<FeatureDerivation, { kind: 'horsepower_power' }>) {
  return rule.direction === 'horsepower_to_power' ? { source: rule.horsepowerUnit, target: rule.powerUnit } : { source: rule.powerUnit, target: rule.horsepowerUnit }
}
export function asBidirectionalMapping(rule: FeatureDerivation): BidirectionalMapping {
  if (isBidirectional(rule)) return rule
  const { id, name, sourceAssignmentRef, targetAssignmentRef, active, applicability, rationale, evidenceIds } = rule
  const common = { id, name, sourceAssignmentRef, targetAssignmentRef, active, ...(applicability ? { applicability } : {}), rationale, evidenceIds, bidirectional: true as const }
  if (rule.kind === 'rotation_plate') return { ...common, kind: 'value_mapping', mappings: rule.mappings }
  const units = powerRuleUnits(rule)
  return { ...common, kind: 'numeric_mapping', sourceUnit: units.source, targetUnit: units.target, ...standardConversion(units.source, units.target)!, decimals: rule.decimals, reverseDecimals: rule.decimals }
}
function conditions(rule: FeatureDerivation, features: readonly SuperBomFeature[]) {
  return [...rule.applicability?.all ?? [], ...features.find(f => f.key === rule.sourceAssignmentRef)?.applicability?.all ?? [], ...features.find(f => f.key === rule.targetAssignmentRef)?.applicability?.all ?? []]
}
export function featureDerivationInputKeys(rule: FeatureDerivation, features: readonly SuperBomFeature[], target?: string) {
  const inputs = target ? [target === rule.sourceAssignmentRef ? rule.targetAssignmentRef : rule.sourceAssignmentRef]
    : isBidirectional(rule) ? [rule.sourceAssignmentRef, rule.targetAssignmentRef] : [rule.sourceAssignmentRef]
  return [...new Set([...inputs, ...conditions(rule, features).map(c => c.featureKey)])]
}
function validValue(feature: SuperBomFeature, value: MappingScalar) {
  const type = feature.valueType === 'enum' ? 'string' : feature.valueType
  if (typeof value !== type) return false
  if (feature.valueType === 'enum' && feature.optionValidation === 'block' && feature.options.length && !feature.options.some(o => (o['value'] ?? o['code']) === value)) return false
  try { validateSuperBomValueConstraints(feature, value); return true } catch { return false }
}
export function featureDerivationErrors(rules: readonly FeatureDerivation[], features: readonly SuperBomFeature[]) {
  const errors: string[] = [], ids = new Set<string>()
  for (const rule of rules) {
    const fail = (message: string) => errors.push(`${rule.name}: ${message}`)
    if (ids.has(rule.id)) fail('规则编码重复'); ids.add(rule.id)
    const source = features.find(f => f.key === rule.sourceAssignmentRef), target = features.find(f => f.key === rule.targetAssignmentRef)
    if (!source || !target) { fail('来源或目标特征不存在'); continue }
    if ([source, target].some(f => f.ownerKind !== 'root')) fail('当前仅支持整机特征之间的映射')
    if (source.key === target.key) fail('两个特征不能相同')
    const otherTargets = new Set(rules.filter(r => r !== rule && r.active).flatMap(derivationTargets))
    if (rule.active && featureDerivationInputKeys(rule, features).some(key => otherTargets.has(key))) fail('派生结果不能作为其他规则输入或适用条件')
    if (rule.active && conditions(rule, features).some(c => derivationTargets(rule).includes(c.featureKey))) fail('适用条件不能依赖本规则的推导目标')
    for (const term of conditions(rule, features)) {
      const f = features.find(f => f.key === term.featureKey)
      if (!f || f.ownerKind !== 'root') fail('适用条件必须引用已有整机特征')
    }
    if (rule.kind === 'rotation_plate' || rule.kind === 'value_mapping') {
      if (rule.kind === 'rotation_plate' && [source, target].some(f => !['string', 'enum'].includes(f.valueType))) fail('旋转方向和方向牌必须是文本或单选特征')
      if (new Set(rule.mappings.map(m => JSON.stringify(rule.kind === 'rotation_plate' ? m.from : [m.from, m.to]))).size !== rule.mappings.length) fail('映射对应项重复')
      for (const entry of rule.mappings) {
        if (rule.kind === 'value_mapping' && !validValue(source, entry.from)) fail('特征 A 的映射值不满足取值约束')
        if (!validValue(target, entry.to)) fail('映射结果不满足目标特征的取值约束')
      }
    } else {
      if ([source, target].some(f => !['number', 'string'].includes(f.valueType))) fail('数值换算需要数值或数字文本特征')
      const units = rule.kind === 'horsepower_power' ? powerRuleUnits(rule) : { source: rule.sourceUnit, target: rule.targetUnit }
      if (source.unit && source.unit !== units.source || target.unit && target.unit !== units.target) fail('规则单位与特征定义不一致')
      if ([units.source, units.target].some(u => /^(马力|horsepower)$/i.test(u))) fail('马力单位必须明确选择 PS（公制）或 hp（机械）')
      if (rule.kind === 'numeric_mapping') {
        const standard = standardConversion(rule.sourceUnit, rule.targetUnit)
        if (standard && (Math.abs(rule.factor - standard.factor) > Math.abs(standard.factor) * 1e-12 || rule.offset !== 0)) fail('换算系数与所选标准单位不一致')
      }
    }
  }
  return [...new Set(errors)]
}
const present = (v: JsonValue) => v !== null && v !== ''
const identity = (value: JsonValue) => value
type ValueNormalizer = typeof identity
const unique = (observations: readonly DerivationInput[], key: string, normalize: ValueNormalizer = identity) => [...new Map(observations.filter(o => !o.derivation && o.featureKey === key && present(o.value)).map(o => [JSON.stringify([normalize(o.value), o.unit ?? '']), o])).values()]
const numberValue = (value: JsonValue) => typeof value === 'number' ? value : typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()) ? Number(value) : NaN

function evaluateDirection(rule: FeatureDerivation, features: readonly SuperBomFeature[], observations: readonly DerivationInput[], reverse: boolean, normalize: ValueNormalizer): DerivationResult {
  const sourceFeatureKey = reverse ? rule.targetAssignmentRef : rule.sourceAssignmentRef, targetFeatureKey = reverse ? rule.sourceAssignmentRef : rule.targetAssignmentRef
  const units = rule.kind === 'horsepower_power' ? powerRuleUnits(rule) : rule.kind === 'numeric_mapping' ? { source: reverse ? rule.targetUnit : rule.sourceUnit, target: reverse ? rule.sourceUnit : rule.targetUnit } : undefined
  const context = { rule, sourceFeatureKey, targetFeatureKey, ...(units ? { sourceUnit: units.source } : {}) }
  const result = (status: Exclude<DerivationResult['status'], 'derived'>): DerivationResult => ({ ...context, status })
  const source = features.find(f => f.key === sourceFeatureKey), target = features.find(f => f.key === targetFeatureKey)
  if (!source || !target) return result('invalid_input')
  const values = unique(observations, source.key, normalize)
  if (!values.length) return result('source_missing')
  if (values.length !== 1) return result('source_conflict')
  const conditionValues: Record<string, MappingScalar | null> = {}
  const terms = conditions(rule, features)
  for (const term of terms) {
    const candidates = unique(observations, term.featureKey)
    if (candidates.length > 1) return result('condition_unresolved')
    const value = candidates[0]?.value
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') conditionValues[term.featureKey] = value
  }
  const applies = evaluateSuperBomApplicability({ all: terms }, conditionValues)
  if (applies !== 'applicable') return result(applies === 'inapplicable' ? 'inapplicable' : 'condition_unresolved')
  const input = values[0]
  if (typeof input.value !== 'string' && typeof input.value !== 'number' && typeof input.value !== 'boolean') return result('invalid_input')
  const comparisonInput = normalize(input.value)
  if (!validValue(source, input.value) && !(typeof comparisonInput === 'string' && validValue(source, comparisonInput))) return result('invalid_input')
  let value: MappingScalar, unit: string | undefined
  if (rule.kind === 'rotation_plate' || rule.kind === 'value_mapping') {
    if (input.unit && input.unit !== source.unit) return result('invalid_input')
    // Compare aliases on both sides with the frozen glossary, without changing the saved rule or evidence.
    const matches = rule.mappings.filter(m => normalize(reverse ? m.to : m.from) === comparisonInput).map(m => reverse ? m.from : m.to)
    if (!matches.length) return result('unmapped')
    const outputs = new Set(matches.map(v => JSON.stringify(normalize(v))))
    if (outputs.size > 1) return result('ambiguous')
    // Keep the configured output. Equivalent duplicate rows use the canonical spelling, never array order.
    const canonical = normalize(matches[0])
    value = matches.every(v => v === matches[0]) || typeof canonical !== 'string' ? matches[0] : canonical
    unit = target.unit
  } else {
    if (!units || input.unit && input.unit !== units.source || source.unit && source.unit !== units.source || target.unit && target.unit !== units.target) return result('invalid_input')
    const number = numberValue(input.value)
    if (!Number.isFinite(number) || rule.kind === 'horsepower_power' && number <= 0) return result('invalid_input')
    const conversion = rule.kind === 'numeric_mapping' ? rule : standardConversion(units.source, units.target)!
    const converted = reverse ? (number - conversion.offset) / conversion.factor : number * conversion.factor + conversion.offset
    if (!Number.isFinite(converted)) return result('invalid_output')
    const rounded = Number(converted.toFixed(rule.kind === 'numeric_mapping' && reverse ? rule.reverseDecimals : rule.decimals))
    if (rule.kind === 'horsepower_power' && rounded <= 0) return result('invalid_output')
    value = target.valueType === 'string' ? String(rounded) : rounded; unit = units.target
  }
  if (!validValue(target, value)) return result('invalid_output')
  return { ...context, status: 'derived', value, ...(unit ? { unit } : {}) }
}

/** Evaluate both directions from independent inputs only; derived values never feed back into the pair. */
export function evaluateFeatureDerivations(rules: readonly FeatureDerivation[], features: readonly SuperBomFeature[], observations: readonly DerivationInput[], terminology: readonly SuperBomTerm[] = []): DerivationResult[] {
  const normalizeTerm = createTerminologyValueNormalizer(terminology)
  return rules.filter(r => r.active).flatMap(rule => {
    // Numeric values and units retain their explicit conversion contract.
    const normalize = rule.kind === 'value_mapping' || rule.kind === 'rotation_plate' ? normalizeTerm : identity
    const forward = evaluateDirection(rule, features, observations, false, normalize)
    if (!isBidirectional(rule)) return [forward]
    const reverse = evaluateDirection(rule, features, observations, true, normalize)
    const left = unique(observations, rule.sourceAssignmentRef, normalize), right = unique(observations, rule.targetAssignmentRef, normalize)
    if (left.length === 1 && right.length === 1) {
      // A partial lookup defines no relationship for an unlisted source. Its inverse can fill
      // an absent source, but cannot contradict a documented source outside the mapping.
      if (rule.kind === 'value_mapping' && forward.status === 'unmapped' && reverse.status === 'derived') return [forward]
      const matches = (r: DerivationResult, input: DerivationInput) => r.status === 'derived' &&
        (rule.kind === 'numeric_mapping' ? numberValue(r.value) === numberValue(input.value) : r.value === input.value)
      // Numeric conversion is consistent if either rounded direction matches. Do not amplify rounding on the inverse.
      const consistent = rule.kind === 'numeric_mapping'
        ? forward.status === 'derived' && reverse.status === 'derived' && (matches(forward, right[0]) || matches(reverse, left[0]))
        : rule.mappings.some(m => normalize(m.from) === normalize(left[0].value) && normalize(m.to) === normalize(right[0].value)) &&
          ![forward.status, reverse.status].some(s => ['invalid_input', 'invalid_output', 'condition_unresolved', 'inapplicable'].includes(s))
      if (consistent) return [forward, reverse].map(r => ({ rule: r.rule, sourceFeatureKey: r.sourceFeatureKey, targetFeatureKey: r.targetFeatureKey, status: 'consistent' as const }))
    }
    return [forward, reverse]
  })
}
