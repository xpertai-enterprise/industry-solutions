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
