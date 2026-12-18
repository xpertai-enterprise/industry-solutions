import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'

export type ManualFeatureValue = string | number | boolean | string[]
export type AvailableFeature = {
  key: string; name: string; unit: string; valueType: 'string' | 'number' | 'boolean' | 'enum' | 'multi_enum'
  options: { value: string; label: string }[]
}

export function availableFeature(item: JsonObject): AvailableFeature | undefined {
  const valueType = item['valueType']
  if (valueType !== 'string' && valueType !== 'number' && valueType !== 'boolean' && valueType !== 'enum' && valueType !== 'multi_enum') return undefined
  const options = Array.isArray(item['options']) ? item['options'] : []
  return { key: text(item['key']), name: text(item['name']), unit: text(item['unit']), valueType,
    options: options.flatMap(option => {
      if (!option || typeof option !== 'object' || Array.isArray(option) || option['active'] === false) return []
      const raw = option['value'] ?? option['code']
      return typeof raw === 'string' && raw.trim() ? [{ value: raw, label: text(option['label']) || raw }] : []
    }) }
}

export function usesListedOptions(feature: AvailableFeature): boolean {
  return feature.valueType === 'string' && feature.options.length > 0
}

export function listedOptionChoices(feature: AvailableFeature, current: string): AvailableFeature['options'] {
  const currentValue = current.trim()
  if (!currentValue || feature.options.some(option => option.value === currentValue)) return feature.options
  return [{ value: currentValue, label: currentValue }, ...feature.options]
}

function text(value: JsonObject[string] | undefined) { return typeof value === 'string' ? value : '' }

export function manualFeatureValue(feature: AvailableFeature, text: string, selected: string[]): ManualFeatureValue | undefined {
  if (feature.valueType === 'multi_enum') {
    const values = [...new Set([...selected, ...text.split(/[\n,，;；]+/).map(value => value.trim()).filter(Boolean)])]
    return values.length ? values : undefined
  }
  if (!text.trim()) return undefined
  if (feature.valueType === 'number') return Number.isFinite(Number(text)) ? Number(text) : undefined
  if (feature.valueType === 'boolean') return text === 'true' ? true : text === 'false' ? false : undefined
  return text.trim()
}

export function hasCustomOption(feature: AvailableFeature, value: ManualFeatureValue | undefined) {
  return value !== undefined && ['enum', 'multi_enum'].includes(feature.valueType) && (Array.isArray(value) ? value : [value]).some(item => !feature.options.some(option => option.value === item || option.label === item))
}
