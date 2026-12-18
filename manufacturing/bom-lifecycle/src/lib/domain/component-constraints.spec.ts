import { checkEngineeringConstraint, engineeringConstraintSchema } from './component-constraints'

const check = (value: number | string | number[], actual: number | string | null, options: Partial<Parameters<typeof engineeringConstraintSchema.parse>[0]> = {}, unit?: string) =>
  checkEngineeringConstraint(engineeringConstraintSchema.parse({ key: 'bore', value, source: 'requirement', sourceRef: 'automotive-drawing', ...options }), { bore: actual, ...(unit ? { bore_unit: unit } : {}) })

describe('automotive engineering constraints', () => {
  it('accepts controlled equivalent units but never guesses missing or unknown units', () => {
    expect(check(10, 1, { unit: 'mm' }, 'cm').status).toBe('matched')
    expect(check(10, 10, { unit: 'mm' }).status).toBe('unknown')
    expect(check(10, 10, { unit: 'custom' }, 'custom').status).toBe('unknown')
    expect(check(10, 10, { unit: 'mm' }, 'kg').status).toBe('unknown')
  })
  it('checks inclusive limits, explicit tolerance and exact fit independently of display precision', () => {
    expect(check([9.9, 10.1], 10.1, { operator: 'range' }).status).toBe('matched')
    expect(check([9.9, 10.1], 10.1001, { operator: 'range' }).status).toBe('different')
    expect(check(10, 10.01).status).toBe('different')
    expect(check(10, 10.01, { tolerance: 0.01 }).status).toBe('matched')
    expect(check(10, 10, { operator: 'gte' }).status).toBe('matched')
    expect(check(10, 10, { operator: 'lte' }).status).toBe('matched')
    expect(check(10, null).status).toBe('unknown')
  })
})
