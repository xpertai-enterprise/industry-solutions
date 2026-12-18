import { z } from 'zod/v3'
import type { JsonValue } from './types'

const scalar = z.union([z.string(), z.number().finite(), z.boolean()])
export const engineeringConstraintSchema = z.object({
  key: z.string().trim().min(1).max(160),
  operator: z.enum(['equals', 'one_of', 'gte', 'lte', 'range']).default('equals'),
  value: z.union([scalar, z.array(scalar), z.null()]),
  unit: z.string().trim().min(1).max(40).optional(),
  tolerance: z.number().finite().nonnegative().optional(),
  source: z.enum(['requirement', 'original_component', 'agent_evidence', 'assignment']),
  sourceRef: z.string().min(1).max(240),
  required: z.boolean().default(true)
}).strict()
export type EngineeringConstraint = z.infer<typeof engineeringConstraintSchema>

// Controlled engineering units only. No fuzzy aliases, inferred units or precision-derived tolerances.
const units: Record<string, { dimension: string; scale: number; offset?: number }> = {
  mm: { dimension: 'length', scale: 0.001 }, cm: { dimension: 'length', scale: 0.01 }, m: { dimension: 'length', scale: 1 },
  'in': { dimension: 'length', scale: 0.0254 }, kg: { dimension: 'mass', scale: 1 }, g: { dimension: 'mass', scale: 0.001 },
  Pa: { dimension: 'pressure', scale: 1 }, kPa: { dimension: 'pressure', scale: 1000 }, MPa: { dimension: 'pressure', scale: 1000000 },
  V: { dimension: 'voltage', scale: 1 }, mV: { dimension: 'voltage', scale: 0.001 }, A: { dimension: 'current', scale: 1 },
  W: { dimension: 'power', scale: 1 }, kW: { dimension: 'power', scale: 1000 }, Hz: { dimension: 'frequency', scale: 1 },
  '°C': { dimension: 'temperature', scale: 1, offset: 273.15 }, C: { dimension: 'temperature', scale: 1, offset: 273.15 }, K: { dimension: 'temperature', scale: 1 },
  EA: { dimension: 'count', scale: 1 }, PC: { dimension: 'count', scale: 1 }, PCS: { dimension: 'count', scale: 1 }, '件': { dimension: 'count', scale: 1 }
}
export function convertEngineeringValue(value: number, from: string | undefined, to: string): number | undefined {
  const a = from ? units[from] : undefined, b = units[to]
  if (!a || !b || a.dimension !== b.dimension) return undefined
  return (value * a.scale + (a.offset ?? 0) - (b.offset ?? 0)) / b.scale
}
export function checkEngineeringConstraint(constraint: EngineeringConstraint, attributes: Record<string, JsonValue>) {
  const actual = attributes[constraint.key] ?? null
  const unit = attributes[`${constraint.key}_unit`]
  const result = (status: 'matched' | 'different' | 'unknown', reason: string) => ({ key: constraint.key,
    expected: constraint.value, actual, ...(constraint.unit ? { unit: constraint.unit } : {}), status, reason, source: constraint.source, sourceRef: constraint.sourceRef })
  if (actual === null || constraint.value === null) return result('unknown', 'parameter_missing')
  let compared: JsonValue = actual
  if (constraint.unit) {
    if (typeof actual !== 'number' || typeof unit !== 'string') return result('unknown', 'unit_unverified')
    const converted = convertEngineeringValue(actual, unit, constraint.unit)
    if (converted === undefined) return result('unknown', 'unit_unverified')
    compared = converted
  }
  const expected = constraint.value
  // Floating point arithmetic tolerance is machine precision, never an engineering tolerance.
  const epsilon = typeof compared === 'number' ? Number.EPSILON * Math.max(1, Math.abs(compared), typeof expected === 'number' ? Math.abs(expected) : 0) * 8 : 0
  let accepted = false
  switch (constraint.operator) {
    case 'equals':
      accepted = typeof compared === 'number' && typeof expected === 'number'
        ? Math.abs(compared - expected) <= (constraint.tolerance ?? 0) + epsilon
        : JSON.stringify(compared) === JSON.stringify(expected)
      break
    case 'one_of':
      if (!Array.isArray(expected)) return result('unknown', 'constraint_invalid')
      accepted = (Array.isArray(compared) ? compared : [compared]).length > 0 && (Array.isArray(compared) ? compared : [compared]).every(v => expected.some(e => JSON.stringify(e) === JSON.stringify(v)))
      break
    case 'gte': case 'lte':
      if (typeof compared !== 'number' || typeof expected !== 'number') return result('unknown', 'numeric_value_required')
      accepted = constraint.operator === 'gte' ? compared >= expected - epsilon : compared <= expected + epsilon
      break
    case 'range':
      if (typeof compared !== 'number' || !Array.isArray(expected) || expected.length !== 2 || typeof expected[0] !== 'number' || typeof expected[1] !== 'number' || expected[0] > expected[1]) return result('unknown', 'constraint_invalid')
      accepted = compared >= expected[0] - epsilon && compared <= expected[1] + epsilon
  }
  return result(accepted ? 'matched' : 'different', accepted ? 'constraint_satisfied' : 'constraint_failed')
}
