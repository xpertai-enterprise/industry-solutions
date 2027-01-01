import { featureOptionCode } from './feature-value-format'
import { valuesMatch } from './pbom-matching'
import { createTerminologyValueNormalizer, type SuperBomTerm } from './super-bom-terminology'
import type { SuperBomFeature } from './super-bom-model'
import type { JsonValue } from './types'

/** Matching and change planning share the bound glossary and scalar representation rules.
 * Units and reference provenance are checked separately; this never rewrites either input.
 */
export function createFeatureValueMatcher(terminology: readonly SuperBomTerm[] = []) {
  const normalizeTerm = createTerminologyValueNormalizer(terminology)
  return (feature: Pick<SuperBomFeature, 'valueType'> & Partial<Pick<SuperBomFeature, 'options' | 'unit'>> | undefined, expected: JsonValue, actual: JsonValue, mode: Parameters<typeof valuesMatch>[0] = 'exact') => {
    if (expected === null || actual === null) return false
    const textual = feature && ['string', 'enum', 'multi_enum'].includes(feature.valueType)
    const normalize = (value: JsonValue): JsonValue => {
      if (Array.isArray(value)) return value.map(normalize)
      value = featureOptionCode(feature, value)
      // Exact change detection must not inherit the score matcher's numeric rounding.
      if (mode === 'exact' && typeof value === 'number') return String(value)
      if (mode === 'exact' && feature?.valueType === 'number' && typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return String(Number(value))
      return textual ? normalizeTerm(value) : value
    }
    return valuesMatch(mode, normalize(expected), normalize(actual))
  }
}
