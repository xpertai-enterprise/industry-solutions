import { Injectable } from '@nestjs/common'
import type { DrawingAttributeDefinition } from './drawing-material.entities'
import type { DrawingNormalizedValue, DrawingRegistryRule } from './drawing-material.types'

export interface DrawingNormalizationResult {
  value: DrawingNormalizedValue
  displayValue: string
  unit?: string
  warnings: string[]
}

@Injectable()
export class DrawingNormalizationService {
  normalize(definition: DrawingAttributeDefinition, rawValue: string, rawUnit?: string): DrawingNormalizationResult {
    const value = rawValue.trim()
    if (!value) throw new Error('Observation rawValue must not be empty')
    switch (definition.valueType) {
      case 'boolean':
        return normalizeBoolean(value)
      case 'number':
        return normalizeNumber(value)
      case 'enum':
        return normalizeEnum(definition, value)
      case 'dimension':
        return normalizeDimension(value, rawUnit, definition.defaultUnit)
      case 'tolerance':
        return normalizeTolerance(value, rawUnit, definition.defaultUnit)
      case 'object':
        return normalizeObject(value, rawUnit, definition.defaultUnit)
      case 'list':
        return normalizeList(value, definition.code)
      case 'string':
      default:
        return { value: { kind: 'string', value }, displayValue: value, warnings: [] }
    }
  }

  valuesEqual(left: DrawingNormalizedValue, right: DrawingNormalizedValue): boolean {
    return stableValue(left) === stableValue(right)
  }

  display(value: DrawingNormalizedValue): string {
    switch (value.kind) {
      case 'string':
        return value.value
      case 'number':
        return formatNumber(value.value)
      case 'boolean':
        return value.value ? '是' : '否'
      case 'enum':
        return value.label ?? value.code
      case 'dimension':
        return `${formatNumber(value.value)} ${value.unit}`.trim()
      case 'tolerance':
        return value.nominal === undefined
          ? `${formatSigned(value.lower)}/${formatSigned(value.upper)}${value.unit ? ` ${value.unit}` : ''}`
          : value.lower === -value.upper
            ? `${formatNumber(value.nominal)}±${formatNumber(value.upper)}${value.unit ? ` ${value.unit}` : ''}`
            : `${formatNumber(value.nominal)} ${formatSigned(value.upper)}/${formatSigned(value.lower)}${value.unit ? ` ${value.unit}` : ''}`
      case 'object':
        return Object.entries(value.value)
          .map(([key, item]) => `${key}:${this.display(item)}`)
          .join('; ')
      case 'list':
        return value.items.map((item) => this.display(item)).join('; ')
    }
  }

  validateRules(_value: DrawingNormalizedValue, rules: DrawingRegistryRule[]): string[] {
    return rules
      .filter((rule) => !['unit_conversion', 'enum_mapping', 'compare', 'count', 'sum', 'derive'].includes(rule.type))
      .map(() => 'Unsupported registry rule was ignored')
  }
}

function normalizeBoolean(value: string): DrawingNormalizationResult {
  const normalized = value.toLowerCase().replace(/\s+/g, '')
  const trueValues = ['有', '是', 'y', 'yes', 'true', '带', '有孔', '带筋', '有控', '带磁环']
  const falseValues = ['无', '否', 'n', 'no', 'false', '不带', '无孔', '不带筋', '无控', '无磁环']
  const negativeEvidence = ['不符合rohs', '不满足rohs', 'rohs不符合', 'rohs不满足', 'non-rohs', 'notrohscompliant']
  const positiveEvidence = ['符合rohs', '满足rohs', 'rohs符合', 'rohscompliant']
  if (negativeEvidence.some((item) => normalized.includes(item))) {
    return { value: { kind: 'boolean', value: false }, displayValue: '否', warnings: [] }
  }
  if (positiveEvidence.some((item) => normalized.includes(item))) {
    return { value: { kind: 'boolean', value: true }, displayValue: '是', warnings: [] }
  }
  if (falseValues.some((item) => normalized === item || normalized.startsWith(item))) {
    return { value: { kind: 'boolean', value: false }, displayValue: '否', warnings: [] }
  }
  if (trueValues.some((item) => normalized === item || normalized.startsWith(item))) {
    return { value: { kind: 'boolean', value: true }, displayValue: '是', warnings: [] }
  }
  throw new Error(`Cannot normalize boolean value '${value}'`)
}

function normalizeNumber(value: string): DrawingNormalizationResult {
  const number = readFirstNumber(value)
  if (number === undefined) throw new Error(`Cannot normalize number value '${value}'`)
  return { value: { kind: 'number', value: number }, displayValue: formatNumber(number), warnings: [] }
}

function normalizeEnum(definition: DrawingAttributeDefinition, value: string): DrawingNormalizationResult {
  const normalized = normalizeText(value)
  for (const item of definition.enumValues ?? []) {
    if (normalizeText(item.code) === normalized || item.labels.some((label) => normalizeText(label) === normalized)) {
      return {
        value: { kind: 'enum', code: item.code, label: value, rawValue: value },
        displayValue: value,
        warnings: []
      }
    }
  }
  return {
    value: { kind: 'enum', code: normalized.replace(/\s+/g, '_'), label: value, rawValue: value },
    displayValue: value,
    warnings: ['Enum value is not registered and requires review']
  }
}

function normalizeDimension(value: string, rawUnit?: string, defaultUnit?: string): DrawingNormalizationResult {
  const number = readFirstNumber(value)
  if (number === undefined) throw new Error(`Cannot normalize dimension value '${value}'`)
  const sourceUnit = normalizeUnit(rawUnit) ?? detectUnit(value) ?? normalizeUnit(defaultUnit)
  if (!sourceUnit) throw new Error(`Dimension '${value}' has no unit and the attribute has no registered default unit`)
  const targetUnit =
    sourceUnit === 'cm' || sourceUnit === 'm' || sourceUnit === 'in' ? 'mm' : sourceUnit === 'kV' ? 'V' : sourceUnit
  const converted = convertUnit(number, sourceUnit, targetUnit)
  return {
    value: { kind: 'dimension', value: converted, unit: targetUnit },
    displayValue: `${formatNumber(converted)} ${targetUnit}`,
    unit: targetUnit,
    warnings: []
  }
}

function normalizeTolerance(value: string, rawUnit?: string, defaultUnit?: string): DrawingNormalizationResult {
  const unit = normalizeUnit(rawUnit) ?? detectUnit(value) ?? normalizeUnit(defaultUnit)
  const compact = value.replace(/\s+/g, '')
  const plusMinus = /(-?\d+(?:\.\d+)?)?±(\d+(?:\.\d+)?)/.exec(compact)
  if (plusMinus) {
    const nominal = plusMinus[1] === undefined ? undefined : Number(plusMinus[1])
    const delta = Number(plusMinus[2])
    const normalized: DrawingNormalizedValue = {
      kind: 'tolerance',
      nominal,
      lower: -delta,
      upper: delta,
      unit
    }
    return { value: normalized, displayValue: compact, unit, warnings: [] }
  }
  const upperLower = /(-?\d+(?:\.\d+)?)?\+(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(compact)
  if (upperLower) {
    const nominal = upperLower[1] === undefined ? undefined : Number(upperLower[1])
    const upper = Number(upperLower[2])
    const lower = Number(upperLower[3])
    if (lower > upper) throw new Error(`Tolerance lower deviation is greater than upper deviation in '${value}'`)
    return {
      value: { kind: 'tolerance', nominal, lower, upper, unit },
      displayValue: compact,
      unit,
      warnings: []
    }
  }
  throw new Error(`Cannot normalize tolerance value '${value}'`)
}

function normalizeObject(value: string, rawUnit?: string, defaultUnit?: string): DrawingNormalizationResult {
  const unit = normalizeUnit(rawUnit) ?? normalizeUnit(defaultUnit)
  const parsed = parseJsonObject(value)
  return {
    value: {
      kind: 'object',
      value: parsed
        ? { ...parsed, ...(unit && !parsed['unit'] ? { unit: { kind: 'string', value: unit } as const } : {}) }
        : { raw: { kind: 'string', value }, ...(unit ? { unit: { kind: 'string', value: unit } as const } : {}) }
    },
    displayValue: value,
    unit,
    warnings: []
  }
}

function parseJsonObject(value: string): Record<string, DrawingNormalizedValue> | undefined {
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return Object.fromEntries(
      Object.entries(parsed)
        .filter(([, item]) => item !== null && item !== undefined)
        .map(([key, item]) => [key, normalizeJsonValue(item)])
    )
  } catch {
    return undefined
  }
}

function normalizeJsonValue(value: unknown): DrawingNormalizedValue {
  if (typeof value === 'number' && Number.isFinite(value)) return { kind: 'number', value }
  if (typeof value === 'boolean') return { kind: 'boolean', value }
  if (Array.isArray(value)) return { kind: 'list', items: value.map(normalizeJsonValue) }
  if (value && typeof value === 'object') {
    return {
      kind: 'object',
      value: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizeJsonValue(item)]))
    }
  }
  return { kind: 'string', value: String(value) }
}

function normalizeList(value: string, attributeCode: string): DrawingNormalizationResult {
  const indexedSequence = (value.match(/(?:^|[,，;；])\s*\d+\s*[:：-]/g) ?? []).length >= 2
  const positionalSequence = attributeCode === 'wiring_sequence' || attributeCode === 'connector.wiring_sequence'
  const items = value
    .split(indexedSequence || positionalSequence ? /[,，;；\n]+/ : /[;；\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  return {
    value: { kind: 'list', items: items.map((item) => ({ kind: 'string', value: item })) },
    displayValue: items.join('; '),
    warnings: []
  }
}

function readFirstNumber(value: string): number | undefined {
  const match = /-?\d+(?:\.\d+)?/.exec(value.replace(/,/g, ''))
  if (!match) return undefined
  const number = Number(match[0])
  return Number.isFinite(number) ? number : undefined
}

function detectUnit(value: string): string | undefined {
  if (/\b(?:mm)\b|毫米/i.test(value)) return 'mm'
  if (/\b(?:cm)\b|厘米/i.test(value)) return 'cm'
  if (/\b(?:inch|in)\b|英寸|[″”]/i.test(value)) return 'in'
  if (/\bkv\b/i.test(value)) return 'kV'
  if (/\bv\b/i.test(value)) return 'V'
  if (/\bm\b|米/i.test(value)) return 'm'
  return undefined
}

function normalizeUnit(value?: string): string | undefined {
  if (!value?.trim()) return undefined
  const normalized = value.trim().toLowerCase()
  if (['mm', '毫米'].includes(normalized)) return 'mm'
  if (['cm', '厘米'].includes(normalized)) return 'cm'
  if (['m', '米'].includes(normalized)) return 'm'
  if (['in', 'inch', '英寸'].includes(normalized)) return 'in'
  if (normalized === 'kv') return 'kV'
  if (normalized === 'v') return 'V'
  return value.trim()
}

function convertUnit(value: number, source: string, target: string): number {
  if (source === target) return value
  if (source === 'cm' && target === 'mm') return value * 10
  if (source === 'm' && target === 'mm') return value * 1000
  if (source === 'in' && target === 'mm') return value * 25.4
  if (source === 'kV' && target === 'V') return value * 1000
  throw new Error(`Unsupported unit conversion '${source}' to '${target}'`)
}

function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[（）()：:，,。]/g, '')
    .replace(/\s+/g, ' ')
}

function stableValue(value: DrawingNormalizedValue): string {
  switch (value.kind) {
    case 'object':
      return `object:{${Object.entries(value.value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => `${key}:${stableValue(item)}`)
        .join(',')}}`
    case 'list':
      return `list:[${value.items.map(stableValue).join(',')}]`
    case 'enum':
      return `enum:${value.code}`
    case 'tolerance':
      return `tolerance:${value.nominal ?? ''}:${value.lower}:${value.upper}:${value.unit ?? ''}`
    case 'dimension':
      return `dimension:${value.value}:${value.unit}`
    case 'string':
      return `string:${value.value}`
    case 'number':
      return `number:${value.value}`
    case 'boolean':
      return `boolean:${value.value}`
  }
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)))
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${formatNumber(value)}` : formatNumber(value)
}
