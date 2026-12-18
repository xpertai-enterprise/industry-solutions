import { normalizeInquiryParameterValue } from '../domain/parameter-value-normalization'

describe('sales inquiry parameter value normalization', () => {
  it('coerces a complete finite numeric string for a number catalog field', () => {
    expect(normalizeInquiryParameterValue('number', ' 30.5 ')).toBe(30.5)
  })

  it('does not coerce numeric text that contains a unit or prose', () => {
    expect(normalizeInquiryParameterValue('number', '30 kW')).toBe('30 kW')
  })

  it('does not change text catalog values', () => {
    expect(normalizeInquiryParameterValue('string', '380')).toBe('380')
  })
})
