import { requirementValue } from './requirement-value'

it('preserves source text, including codes and quotation marks', () => {
  expect(requirementValue('string', ' AUTO-MOTOR-001 ')).toBe('AUTO-MOTOR-001')
  expect(requirementValue('string', '"blue"')).toBe('"blue"')
})
it('keeps false and zero as valid business values', () => {
  expect(requirementValue('boolean', 'false')).toBe(false)
  expect(requirementValue('number', '0')).toBe(0)
})
it.each([['number', ''], ['number', 'not a number'], ['number', 'Infinity'], ['boolean', 'yes'], ['string', '  ']])('rejects invalid or missing %s values', (type, value) => {
  expect(requirementValue(type, value)).toBeNull()
})
