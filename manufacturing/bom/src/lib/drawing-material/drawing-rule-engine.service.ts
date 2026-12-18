import { Injectable } from '@nestjs/common'
import type {
  DrawingAttributeDefinition,
  DrawingMaterialCharacteristic
} from './drawing-material.entities'
import type { DrawingNormalizedValue, DrawingRegistryRule } from './drawing-material.types'

export interface DrawingRuleViolation {
  attributeCode: string
  componentPath?: string
  characteristicIds: string[]
  message: string
  rule: DrawingRegistryRule
}

export interface DrawingDerivedCharacteristic {
  attributeCode: string
  componentPath?: string
  value: DrawingNormalizedValue
  displayValue: string
  unit?: string
  sourceCharacteristicIds: string[]
  sourceObservationIds: string[]
  rule: Extract<DrawingRegistryRule, { type: 'derive' }>
}

@Injectable()
export class DrawingRuleEngineService {
  evaluate(
    definitions: DrawingAttributeDefinition[],
    characteristics: DrawingMaterialCharacteristic[]
  ): { violations: DrawingRuleViolation[]; derived: DrawingDerivedCharacteristic[] } {
    const violations: DrawingRuleViolation[] = []
    const derived: DrawingDerivedCharacteristic[] = []
    for (const definition of definitions) {
      for (const rule of definition.rules) {
        if (rule.type === 'compare') {
          const left = resolveNumeric(rule.left, characteristics)
          const rightCharacteristic =
            typeof rule.right === 'number' ? undefined : resolveNumeric(rule.right, characteristics)
          const rightValue = typeof rule.right === 'number' ? rule.right : rightCharacteristic?.value
          if (left && rightValue !== undefined && !compare(left.value, rule.operator, rightValue)) {
            violations.push({
              attributeCode: definition.code,
              componentPath: left.characteristic.componentPath,
              characteristicIds: compactIds([left.characteristic.id, rightCharacteristic?.characteristic.id]),
              message: rule.message,
              rule
            })
          }
        }
        if (rule.type === 'sum') {
          const sources = rule.sources.map((source) => resolveNumeric(source, characteristics))
          const target = resolveNumeric(rule.target, characteristics)
          if (target && sources.every((source) => Boolean(source))) {
            const total = sources.reduce((sum, source) => sum + (source?.value ?? 0), 0)
            if (Math.abs(total - target.value) > (rule.tolerance ?? 0.000001)) {
              violations.push({
                attributeCode: definition.code,
                componentPath: target.characteristic.componentPath,
                characteristicIds: compactIds([
                  target.characteristic.id,
                  ...sources.map((source) => source?.characteristic.id)
                ]),
                message: rule.message,
                rule
              })
            }
          }
        }
        if (rule.type === 'count') {
          const paths = new Set(
            characteristics
              .filter((item) => item.componentPath?.startsWith(`${rule.componentType}[`))
              .map((item) => item.componentPath)
          )
          const expected = resolveNumeric(rule.expectedAttribute, characteristics)
          if (expected && !compare(paths.size, rule.operator, expected.value)) {
            violations.push({
              attributeCode: definition.code,
              characteristicIds: compactIds([expected.characteristic.id]),
              message: rule.message,
              rule
            })
          }
        }
        if (rule.type === 'derive' && !resolveCharacteristic(rule.target, characteristics)) {
          const next = deriveValue(rule, characteristics)
          if (next) derived.push(next)
        }
      }
    }
    return { violations, derived }
  }
}

function deriveValue(
  rule: Extract<DrawingRegistryRule, { type: 'derive' }>,
  characteristics: DrawingMaterialCharacteristic[]
): DrawingDerivedCharacteristic | undefined {
  const target = parseReference(rule.target)
  if (rule.operation === 'copy') {
    const source = resolveCharacteristic(rule.sources[0], characteristics)
    if (!source) return undefined
    return derivedResult(target, source.normalizedValue, source.displayValue, source.unit, [source], rule)
  }
  if (rule.operation === 'count') {
    const componentType = rule.sources[0]
    const source = characteristics.filter((item) => item.componentPath?.startsWith(`${componentType}[`))
    if (!source.length) return undefined
    const count = new Set(source.map((item) => item.componentPath)).size
    return derivedResult(target, { kind: 'number', value: count }, String(count), undefined, source, rule)
  }
  const sources = rule.sources.map((source) => resolveNumeric(source, characteristics))
  if (!sources.length || sources.some((source) => !source)) return undefined
  const total = sources.reduce((sum, source) => sum + (source?.value ?? 0), 0)
  const sourceCharacteristics = sources
    .map((source) => source?.characteristic)
    .filter((item): item is DrawingMaterialCharacteristic => Boolean(item))
  const unit = rule.unit ?? sourceCharacteristics.find((item) => item.unit)?.unit
  const value: DrawingNormalizedValue = unit
    ? { kind: 'dimension', value: total, unit }
    : { kind: 'number', value: total }
  return derivedResult(target, value, unit ? `${total} ${unit}` : String(total), unit, sourceCharacteristics, rule)
}

function derivedResult(
  target: { attributeCode: string; componentPath?: string },
  value: DrawingNormalizedValue,
  displayValue: string,
  unit: string | undefined,
  sources: DrawingMaterialCharacteristic[],
  rule: Extract<DrawingRegistryRule, { type: 'derive' }>
): DrawingDerivedCharacteristic {
  return {
    ...target,
    value,
    displayValue,
    unit,
    sourceCharacteristicIds: compactIds(sources.map((item) => item.id)),
    sourceObservationIds: [...new Set(sources.flatMap((item) => item.sourceObservationIds))],
    rule
  }
}

function resolveNumeric(
  reference: string,
  characteristics: DrawingMaterialCharacteristic[]
): { value: number; characteristic: DrawingMaterialCharacteristic } | undefined {
  const parsed = parseReference(reference)
  const characteristic = characteristics.find(
    (item) => item.attributeCode === parsed.attributeCode && item.componentPath === parsed.componentPath
  )
  if (!characteristic) {
    const rootCode = reference.split('.')[0]
    const root = characteristics.find((item) => item.attributeCode === rootCode && !item.componentPath)
    const nested = root ? nestedNumeric(root.normalizedValue, reference.split('.').slice(1)) : undefined
    return nested === undefined || !root ? undefined : { value: nested, characteristic: root }
  }
  const value = directNumeric(characteristic.normalizedValue)
  return value === undefined ? undefined : { value, characteristic }
}

function resolveCharacteristic(
  reference: string,
  characteristics: DrawingMaterialCharacteristic[]
): DrawingMaterialCharacteristic | undefined {
  const parsed = parseReference(reference)
  return characteristics.find(
    (item) => item.attributeCode === parsed.attributeCode && item.componentPath === parsed.componentPath
  )
}

function parseReference(reference: string): { attributeCode: string; componentPath?: string } {
  const match = /^([a-z][a-z0-9_]*)\[([1-9]\d*)\]\.(.+)$/.exec(reference)
  if (!match) return { attributeCode: reference }
  return { attributeCode: `${match[1]}.${match[3]}`, componentPath: `${match[1]}[${match[2]}]` }
}

function directNumeric(value: DrawingNormalizedValue): number | undefined {
  return value.kind === 'number' || value.kind === 'dimension' ? value.value : undefined
}

function nestedNumeric(value: DrawingNormalizedValue, path: string[]): number | undefined {
  let current = value
  for (const key of path) {
    if (current.kind !== 'object' || !current.value[key]) return undefined
    current = current.value[key]
  }
  return directNumeric(current)
}

function compare(left: number, operator: 'lt' | 'lte' | 'eq' | 'gte' | 'gt', right: number): boolean {
  if (operator === 'lt') return left < right
  if (operator === 'lte') return left <= right
  if (operator === 'eq') return Math.abs(left - right) <= 0.000001
  if (operator === 'gte') return left >= right
  return left > right
}

function compactIds(ids: (string | undefined)[]): string[] {
  return ids.filter((id): id is string => Boolean(id))
}
