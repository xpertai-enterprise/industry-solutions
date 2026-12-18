import { UnitNormalizerService } from './unit-normalizer.service'

describe('UnitNormalizerService', () => {
  const service = new UnitNormalizerService()

  it('normalizes numeric, range, and tolerance values into the attribute standard unit', () => {
    const definition = { code: 'nominal_diameter', dataType: 'number' as const, dimensionCode: 'length', standardUnitCode: 'mm' }
    expect(service.normalizeValue(definition, '0.6 cm')).toEqual({ kind: 'number', value: 6, unitCode: 'mm' })
    expect(service.normalizeValue({ ...definition, dataType: 'range' }, '0.5..0.7 cm')).toEqual({ kind: 'range', min: 5, max: 7, unitCode: 'mm' })
    expect(service.normalizeValue({ ...definition, dataType: 'tolerance' }, '0.6 ± 0.01 cm')).toEqual({
      kind: 'tolerance', nominal: 6, plus: 0.1, minus: 0.1, unitCode: 'mm'
    })
  })

  it('rejects incompatible dimensions', () => {
    expect(() => service.normalizeValue(
      { code: 'nominal_diameter', dataType: 'number', dimensionCode: 'length', standardUnitCode: 'mm' },
      '2 kg'
    )).toThrow('Unit dimension mismatch')
  })

  it('normalizes common AC/DC voltage prefixes', () => {
    expect(service.normalizeValue({
      code: 'voltage',
      dataType: 'number',
      dimensionCode: 'voltage',
      standardUnitCode: 'V'
    }, 'DC 310V')).toEqual({ kind: 'number', value: 310, unitCode: 'V' })
  })
})
