import type { JsonValue } from '../../domain/types'

/**
 * Normalize the narrow scalar shapes produced by an LLM tool call according to
 * the immutable parameter catalog. Raw source text remains untouched. Numeric
 * strings are accepted only when the complete trimmed value is a finite number;
 * units or other prose must still be supplied separately and are never guessed.
 */
export function normalizeInquiryParameterValue(valueType: string, value: JsonValue): JsonValue {
  if (valueType === 'number' && typeof value === 'string') {
    const trimmed = value.trim()
    if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
      const parsed = Number(trimmed)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return value
}
