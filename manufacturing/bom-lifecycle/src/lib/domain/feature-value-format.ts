import type { JsonValue } from './types'

/** Comparison-only presentation normalization; never rewrite persisted values or evidence. */
export function normalizeFeatureTextFormat(value: string): string {
  return value.normalize('NFC')
    // Fold full-width ASCII only. NFKC would also conflate units such as mm² and mm2.
    .replace(/[\uFF01-\uFF5E]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xFEE0))
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*([()])\s*/g, '$1')
}

export function normalizeFeatureValueFormat(value: JsonValue): JsonValue {
  if (typeof value === 'string') return normalizeFeatureTextFormat(value)
  if (Array.isArray(value)) return value.map(normalizeFeatureValueFormat)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizeFeatureValueFormat(item)]))
  }
  return value
}
