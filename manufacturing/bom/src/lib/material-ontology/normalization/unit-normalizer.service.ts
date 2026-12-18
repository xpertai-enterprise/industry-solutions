import { Injectable } from '@nestjs/common'
import type { MaterialAttributeDefinition } from '../entities'
import type { MaterialNormalizedValue } from '../contracts'

type UnitRule = { code: string; dimension: string; factor: number; offset?: number; aliases: string[] }

const UNIT_RULES: UnitRule[] = [
  { code: 'mm', dimension: 'length', factor: 1, aliases: ['mm', '毫米', 'millimeter', 'millimetre'] },
  { code: 'cm', dimension: 'length', factor: 10, aliases: ['cm', '厘米', 'centimeter', 'centimetre'] },
  { code: 'm', dimension: 'length', factor: 1000, aliases: ['m', '米', 'meter', 'metre'] },
  { code: 'in', dimension: 'length', factor: 25.4, aliases: ['in', 'inch', '英寸', '"'] },
  { code: 'g', dimension: 'mass', factor: 0.001, aliases: ['g', '克', 'gram'] },
  { code: 'kg', dimension: 'mass', factor: 1, aliases: ['kg', '千克', '公斤', 'kilogram'] },
  { code: 'V', dimension: 'voltage', factor: 1, aliases: ['v', '伏', '伏特', 'volt'] },
  { code: 'kV', dimension: 'voltage', factor: 1000, aliases: ['kv', '千伏', 'kilovolt'] },
  { code: 'A', dimension: 'current', factor: 1, aliases: ['a', '安', '安培', 'ampere'] },
  { code: 'mA', dimension: 'current', factor: 0.001, aliases: ['ma', '毫安', 'milliampere'] },
  { code: 'W', dimension: 'power', factor: 1, aliases: ['w', '瓦', '瓦特', 'watt'] },
  { code: 'kW', dimension: 'power', factor: 1000, aliases: ['kw', '千瓦', 'kilowatt'] },
  { code: 'r/min', dimension: 'rotational_speed', factor: 1, aliases: ['rpm', 'r/min', '转/分', '转每分钟'] },
  { code: 'N·m', dimension: 'torque', factor: 1, aliases: ['n·m', 'nm', '牛米', 'n-m'] },
  { code: '°C', dimension: 'temperature', factor: 1, aliases: ['°c', '℃', 'celsius', '摄氏度'] },
  { code: 'day', dimension: 'time', factor: 1, aliases: ['day', 'days', 'd', '天', '日'] },
  { code: 'PC', dimension: 'count', factor: 1, aliases: ['pc', 'pcs', 'ea', '个', '件', '只'] }
]

@Injectable()
export class UnitNormalizerService {
  normalizeUnitCode(unit: string | undefined): string | undefined {
    if (!unit?.trim()) return undefined
    const normalized = normalizeUnitAlias(unit)
    return UNIT_RULES.find((rule) => rule.aliases.some((alias) => normalizeUnitAlias(alias) === normalized))?.code
      ?? unit.trim()
  }

  normalizeValue(
    definition: Pick<MaterialAttributeDefinition, 'code' | 'dataType' | 'dimensionCode' | 'standardUnitCode'>,
    rawValue: unknown,
    rawUnit?: string
  ): MaterialNormalizedValue {
    switch (definition.dataType) {
      case 'text':
        return { kind: 'text', value: requiredText(rawValue, definition.code) }
      case 'boolean':
        return { kind: 'boolean', value: parseBoolean(rawValue, definition.code) }
      case 'enum':
        return { kind: 'enum', code: requiredText(rawValue, definition.code).toLocaleUpperCase() }
      case 'number': {
        const parsed = parseNumberAndUnit(rawValue, rawUnit)
        return {
          kind: 'number',
          value: this.convert(parsed.value, parsed.unit, definition),
          unitCode: definition.standardUnitCode
        }
      }
      case 'range': {
        const range = parseRange(rawValue)
        const unit = rawUnit ?? range.unit
        return {
          kind: 'range',
          min: range.min === undefined ? undefined : this.convert(range.min, unit, definition),
          max: range.max === undefined ? undefined : this.convert(range.max, unit, definition),
          unitCode: definition.standardUnitCode
        }
      }
      case 'tolerance': {
        const tolerance = parseTolerance(rawValue)
        const unit = rawUnit ?? tolerance.unit
        return {
          kind: 'tolerance',
          nominal: this.convert(tolerance.nominal, unit, definition),
          plus: this.convertDelta(tolerance.plus, unit, definition),
          minus: this.convertDelta(tolerance.minus, unit, definition),
          unitCode: requiredStandardUnit(definition)
        }
      }
      case 'list': {
        const values = Array.isArray(rawValue) ? rawValue : requiredText(rawValue, definition.code).split(/[,，;；]/)
        return { kind: 'list', items: values.map((value) => ({ kind: 'text', value: requiredText(value, definition.code) })) }
      }
    }
  }

  private convert(
    value: number,
    rawUnit: string | undefined,
    definition: Pick<MaterialAttributeDefinition, 'code' | 'dimensionCode' | 'standardUnitCode'>
  ) {
    if (!definition.standardUnitCode) return value
    const sourceCode = this.normalizeUnitCode(rawUnit) ?? definition.standardUnitCode
    const source = UNIT_RULES.find((item) => item.code === sourceCode)
    const target = UNIT_RULES.find((item) => item.code === definition.standardUnitCode)
    if (!source || !target) {
      if (sourceCode === definition.standardUnitCode) return value
      throw new Error(`Unit ${rawUnit ?? sourceCode} cannot be converted for ${definition.code}`)
    }
    if (source.dimension !== target.dimension || (definition.dimensionCode && target.dimension !== definition.dimensionCode)) {
      throw new Error(`Unit dimension mismatch for ${definition.code}: ${source.dimension} -> ${target.dimension}`)
    }
    const base = (value + (source.offset ?? 0)) * source.factor
    return roundUnit(base / target.factor - (target.offset ?? 0))
  }

  private convertDelta(
    value: number,
    rawUnit: string | undefined,
    definition: Pick<MaterialAttributeDefinition, 'code' | 'dimensionCode' | 'standardUnitCode'>
  ) {
    return this.convert(value, rawUnit, definition)
  }
}

function parseNumberAndUnit(value: unknown, explicitUnit?: string) {
  if (typeof value === 'number' && Number.isFinite(value)) return { value, unit: explicitUnit }
  const text = requiredText(value, 'number')
  const match = text.replace(/,/g, '').replace(/^(?:AC|DC)\s*/i, '').match(/^([-+]?\d+(?:\.\d+)?)\s*([^\d\s].*)?$/)
  if (!match) throw new Error(`Invalid numeric value: ${text}`)
  return { value: Number(match[1]), unit: explicitUnit ?? match[2]?.trim() }
}

function parseRange(value: unknown) {
  if (typeof value === 'object' && value && !Array.isArray(value)) {
    const item = value as { min?: unknown; max?: unknown; unitCode?: unknown }
    return {
      min: optionalNumber(item.min),
      max: optionalNumber(item.max),
      unit: typeof item.unitCode === 'string' ? item.unitCode : undefined
    }
  }
  const text = requiredText(value, 'range')
  const match = text.match(/^\s*([-+]?\d+(?:\.\d+)?)?\s*(?:~|～|至|\.\.)\s*([-+]?\d+(?:\.\d+)?)?\s*([^\d\s].*)?$/)
  if (!match || (!match[1] && !match[2])) throw new Error(`Invalid range value: ${text}`)
  return { min: match[1] ? Number(match[1]) : undefined, max: match[2] ? Number(match[2]) : undefined, unit: match[3]?.trim() }
}

function parseTolerance(value: unknown) {
  if (typeof value === 'object' && value && !Array.isArray(value)) {
    const item = value as { nominal?: unknown; plus?: unknown; minus?: unknown; unitCode?: unknown }
    return {
      nominal: requiredNumber(item.nominal, 'nominal'),
      plus: Math.abs(requiredNumber(item.plus, 'plus')),
      minus: Math.abs(requiredNumber(item.minus, 'minus')),
      unit: typeof item.unitCode === 'string' ? item.unitCode : undefined
    }
  }
  const text = requiredText(value, 'tolerance')
  const symmetric = text.match(/^\s*([-+]?\d+(?:\.\d+)?)\s*±\s*(\d+(?:\.\d+)?)\s*([^\d\s].*)?$/)
  if (symmetric) return { nominal: Number(symmetric[1]), plus: Number(symmetric[2]), minus: Number(symmetric[2]), unit: symmetric[3]?.trim() }
  const asymmetric = text.match(/^\s*([-+]?\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)\s*\/\s*-\s*(\d+(?:\.\d+)?)\s*([^\d\s].*)?$/)
  if (!asymmetric) throw new Error(`Invalid tolerance value: ${text}`)
  return { nominal: Number(asymmetric[1]), plus: Number(asymmetric[2]), minus: Number(asymmetric[3]), unit: asymmetric[4]?.trim() }
}

function parseBoolean(value: unknown, code: string) {
  if (typeof value === 'boolean') return value
  const normalized = requiredText(value, code).toLocaleLowerCase()
  if (['true', 'yes', 'y', '1', '是', '合规'].includes(normalized)) return true
  if (['false', 'no', 'n', '0', '否', '不合规'].includes(normalized)) return false
  throw new Error(`Invalid boolean value for ${code}`)
}

function requiredText(value: unknown, code: string) {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  throw new Error(`A non-empty value is required for ${code}`)
}

function requiredNumber(value: unknown, code: string) {
  const result = optionalNumber(value)
  if (result === undefined) throw new Error(`A number is required for ${code}`)
  return result
}

function optionalNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

function requiredStandardUnit(definition: Pick<MaterialAttributeDefinition, 'code' | 'standardUnitCode'>) {
  if (!definition.standardUnitCode) throw new Error(`Tolerance attribute ${definition.code} requires a standard unit`)
  return definition.standardUnitCode
}

function normalizeUnitAlias(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, '')
}

function roundUnit(value: number) {
  return Math.round((value + Number.EPSILON) * 1_000_000_000) / 1_000_000_000
}
