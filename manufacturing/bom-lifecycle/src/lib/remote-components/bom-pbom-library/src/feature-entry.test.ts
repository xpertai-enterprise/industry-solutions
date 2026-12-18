import { availableFeature, hasCustomOption, listedOptionChoices, manualFeatureValue, usesListedOptions } from './feature-entry'

it('sends typed values instead of display strings and preserves empty vs false/zero', () => {
  const number = availableFeature({ key: 'power', valueType: 'number' })!
  const bool = availableFeature({ key: 'heater', valueType: 'boolean' })!
  expect(manualFeatureValue(number, '0', [])).toBe(0)
  expect(manualFeatureValue(number, '', [])).toBeUndefined()
  expect(manualFeatureValue(number, 'bad', [])).toBeUndefined()
  expect(manualFeatureValue(bool, 'false', [])).toBe(false)
  expect(manualFeatureValue(bool, '', [])).toBeUndefined()
})

it('keeps active specification values so a missing string feature is chosen from a list', () => {
  const feature = availableFeature({ key: 'model', valueType: 'string', options: [{ value: 'HPD', label: 'HPD' }, { code: 'NEH' }, { value: 'OLD', active: false }] })!
  expect(feature.options).toEqual([{ value: 'HPD', label: 'HPD' }, { value: 'NEH', label: 'NEH' }])
  expect(usesListedOptions(feature)).toBe(true)
  expect(usesListedOptions(availableFeature({ key: 'note', valueType: 'string', options: [] })!)).toBe(false)
  expect(listedOptionChoices(feature, '')).toEqual(feature.options)
  expect(listedOptionChoices(feature, 'CUSTOM')).toEqual([{ value: 'CUSTOM', label: 'CUSTOM' }, ...feature.options])
})

it('combines multi-select choices and free input without reducing them to a scalar', () => {
  const feature = availableFeature({ key: 'automotive_suppliers', valueType: 'multi_enum', options: [{ value: 'AUTO-A', label: '供应商 A' }] })!
  const result = manualFeatureValue(feature, 'AUTO-B，AUTO-C\nAUTO-A', ['AUTO-A'])
  expect(result).toEqual(['AUTO-A', 'AUTO-B', 'AUTO-C'])
  expect(hasCustomOption(feature, result)).toBe(true)
  expect(hasCustomOption(feature, ['AUTO-A'])).toBe(false)
  expect(manualFeatureValue(feature, '', [])).toBeUndefined()
})
