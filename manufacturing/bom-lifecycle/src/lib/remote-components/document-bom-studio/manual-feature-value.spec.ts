import { parseManualFeatureValue as parse } from './manual-feature-value'
it('preserves false and zero, rejects invalid numbers, and supports multi-select text', () => {
  expect(parse('number', '0')).toBe(0)
  expect(parse('number', '150.5')).toBe(150.5)
  expect(parse('number', '')).toBeUndefined()
  expect(parse('number', 'Infinity')).toBeUndefined()
  expect(parse('boolean', 'false')).toBe(false)
  expect(parse('boolean', 'other')).toBeUndefined()
  expect(parse('multi_enum', 'PTC，PT100\nPTC')).toEqual(['PTC', 'PT100'])
  expect(parse('enum', ' IP67 ')).toBe('IP67')
})
