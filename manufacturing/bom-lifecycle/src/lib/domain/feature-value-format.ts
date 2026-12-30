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

type EnumDefinition = { valueType: string; options?: readonly Record<string, unknown>[]; unit?: string | null }

/** Resolve only one active option of this field. Never discard punctuation in an engineering value. */
function resolveOption(feature: EnumDefinition | undefined, value: JsonValue) {
  if (!feature?.options?.length || !['enum', 'multi_enum'].includes(feature.valueType)) return
  if (typeof value !== 'string' && typeof value !== 'number') return
  const token = (s: string) => {
    const cleaned = s.trim()
    const unit = feature.unit?.trim()
    return normalizeFeatureTextFormat(unit && cleaned.endsWith(unit) ? cleaned.slice(0, -unit.length).trimEnd() + unit : cleaned)
  }
  const key = token(String(value))
  if (!key) return
  const options = feature.options.filter(o => o['active'] !== false &&
    [o['value'], o['code'], o['label']].some(v => (typeof v === 'string' || typeof v === 'number') && token(String(v)) === key))
  if (options.length !== 1) return
  const code = options[0]['value'] ?? options[0]['code']
  const label = options[0]['label']
  if (typeof code === 'string' || typeof code === 'number') return { code, label: typeof label === 'string' && label.trim() ? label : code }
  return undefined
}

export function featureOptionCode(feature: EnumDefinition | undefined, value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(item => featureOptionCode(feature, item))
  return resolveOption(feature, value)?.code ?? value
}

export function comparisonOptionValue(feature: EnumDefinition, value: JsonValue | undefined): JsonValue | undefined {
  if (value == null || feature.valueType !== 'enum') return value
  const option = resolveOption(feature, value)
  return option ? feature.unit ? option.code : option.label : value
}

export function formatFeatureUnit(value: string, unit?: string | null): string {
  const suffix = unit?.trim()
  if (!suffix) return value
  const text = value.trimEnd()
  const prefix = text.endsWith(suffix) ? text.slice(0, -suffix.length).trimEnd() : ''
  return (/\d$/.test(prefix) ? prefix : text) + ' ' + suffix
}
