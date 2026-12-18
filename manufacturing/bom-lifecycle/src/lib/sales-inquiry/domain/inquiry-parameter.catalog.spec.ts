import {
  SALES_INQUIRY_PARAMETER_CATALOG_VERSION,
  SALES_INQUIRY_PARAMETER_DEFINITIONS,
  requireInquiryParameterDefinition
} from './inquiry-parameter.catalog'

describe('sales inquiry parameter catalog', () => {
  it('is versioned, stable and ordered with unique parameter keys', () => {
    expect(SALES_INQUIRY_PARAMETER_CATALOG_VERSION).toBe('motor-sales-inquiry-v1')
    expect(new Set(SALES_INQUIRY_PARAMETER_DEFINITIONS.map((definition) => definition.key)).size)
      .toBe(SALES_INQUIRY_PARAMETER_DEFINITIONS.length)
    expect(SALES_INQUIRY_PARAMETER_DEFINITIONS.map((definition) => definition.order))
      .toEqual([...SALES_INQUIRY_PARAMETER_DEFINITIONS].map((definition) => definition.order).sort((left, right) => left - right))
    expect(SALES_INQUIRY_PARAMETER_DEFINITIONS.filter((definition) => definition.required).map((definition) => definition.key))
      .toEqual(expect.arrayContaining(['application_duty', 'rated_power_kw', 'rated_voltage_v', 'mounting_method', 'protection_rating']))
  })

  it('rejects parameters outside the governed catalog', () => {
    expect(requireInquiryParameterDefinition('rated_power_kw')).toMatchObject({ valueType: 'number', unit: 'kW', required: true })
    expect(() => requireInquiryParameterDefinition('free_form_script')).toThrow('Unknown sales inquiry parameter')
  })
})
