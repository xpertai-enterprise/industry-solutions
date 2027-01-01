import { featureOptionCode, formatFeatureUnit } from './feature-value-format'
import { createFeatureValueMatcher } from './feature-value-comparison'

it('uses exact values for changes and does not apply match tolerances or invent aliases', () => {
  const equivalent = createFeatureValueMatcher([{ canonicalTerm: '双向', aliases: ['双'] }])
  expect(equivalent({ valueType: 'string' }, '50', 50)).toBe(true)
  expect(equivalent({ valueType: 'number' }, '50.0', 50)).toBe(true)
  expect(equivalent({ valueType: 'number' }, 1.00001, 1.00002)).toBe(false)
  expect(equivalent({ valueType: 'string' }, '001', 1)).toBe(false)
  expect(equivalent({ valueType: 'string' }, '双', '双向')).toBe(true)
  expect(equivalent({ valueType: 'string' }, '双向制动', '双向')).toBe(false)
  expect(equivalent({ valueType: 'string' }, 'mm²', 'mm2')).toBe(false)
  expect(equivalent({ valueType: 'string' }, null, null)).toBe(false)
  expect(equivalent({ valueType: 'multi_enum' }, ['双', 'F'], ['F', '双向'])).toBe(true)
})

it('uses unique active option labels only and prints units once without rewriting unrelated strings', () => {
  const f = { valueType: 'enum', unit: 'V', options: [{ label: '380V', value: '380' }, { label: '660V', value: '660', active: false }] }
  expect(featureOptionCode(f, '380 V')).toBe('380')
  expect(featureOptionCode(f, '660V')).toBe('660V')
  expect(featureOptionCode(f, '38.0V')).toBe('38.0V')
  expect(featureOptionCode({ ...f, options: [...f.options, { label: '380V', value: 'other' }] }, '380V')).toBe('380V')
  expect(formatFeatureUnit('380V', 'V')).toBe('380 V')
  expect(formatFeatureUnit('50 Hz', 'Hz')).toBe('50 Hz')
  expect(formatFeatureUnit('380/660V', 'V')).toBe('380/660 V')
  expect(formatFeatureUnit('380kV', 'V')).toBe('380kV V')
  expect(formatFeatureUnit('4P', null)).toBe('4P')
})
