import { DrawingAttributeDefinition } from './drawing-material.entities'
import { DrawingNormalizationService } from './drawing-normalization.service'

function definition(input: Partial<DrawingAttributeDefinition>): DrawingAttributeDefinition {
  return Object.assign(new DrawingAttributeDefinition(), {
    categoryCode: 'shock_absorbing_ring',
    version: '1.0.0',
    code: 'test',
    label: '测试',
    valueType: 'string',
    required: false,
    active: true,
    aliases: [],
    rules: [],
    origin: 'builtin',
    ...input
  })
}

describe('DrawingNormalizationService', () => {
  const service = new DrawingNormalizationService()

  it('normalizes controlled dimensions and units', () => {
    const result = service.normalize(
      definition({ code: 'outer_diameter', valueType: 'dimension', defaultUnit: 'mm' }),
      '2 in'
    )
    expect(result.value).toEqual({ kind: 'dimension', value: 50.8, unit: 'mm' })
  })

  it('normalizes symmetric tolerances', () => {
    const result = service.normalize(definition({ valueType: 'tolerance', defaultUnit: 'mm' }), '100±5')
    expect(result.value).toEqual({ kind: 'tolerance', nominal: 100, lower: -5, upper: 5, unit: 'mm' })
  })

  it.each([
    ['各零部件材料符合RoHS要求', true],
    ['材料不符合 RoHS 要求', false],
    ['RoHS compliant', true]
  ])('normalizes semantic compliance evidence %s', (rawValue, expected) => {
    const result = service.normalize(definition({ valueType: 'boolean' }), rawValue)
    expect(result.value).toEqual({ kind: 'boolean', value: expected })
  })

  it('normalizes registered enums and preserves the raw label', () => {
    const result = service.normalize(
      definition({
        valueType: 'enum',
        enumValues: [{ code: 'black', labels: ['黑', '黑色'] }]
      }),
      '黑色'
    )
    expect(result.value).toEqual({ kind: 'enum', code: 'black', label: '黑色', rawValue: '黑色' })
    expect(result.warnings).toEqual([])
  })

  it.each(['40±3 Shore A', '邵尔A 40±3', '规格→α/β 🧪'])(
    'preserves object text without inferring fields from %s',
    (rawValue) => {
      const result = service.normalize(definition({ code: 'hardness', valueType: 'object' }), rawValue)
      expect(result.value).toEqual({
        kind: 'object',
        value: { raw: { kind: 'string', value: rawValue } }
      })
      expect(result.displayValue).toBe(rawValue)
      expect(result.warnings).toEqual([])
    }
  )

  it('preserves the configured unit separately from object text', () => {
    const result = service.normalize(definition({ valueType: 'object', defaultUnit: 'mm' }), 'arbitrary value')
    expect(result.value).toEqual({
      kind: 'object',
      value: {
        raw: { kind: 'string', value: 'arbitrary value' },
        unit: { kind: 'string', value: 'mm' }
      }
    })
    expect(result.unit).toBe('mm')
  })

  it('normalizes generic JSON objects without assuming domain-specific keys or delimiters', () => {
    const result = service.normalize(
      definition({ code: 'bom_item', valueType: 'object' }),
      '{"itemNo":"17","name":"连接器","quantity":1,"approved":true,"aliases":["JST","XARP-05V"]}'
    )
    expect(result.value).toEqual({
      kind: 'object',
      value: {
        itemNo: { kind: 'string', value: '17' },
        name: { kind: 'string', value: '连接器' },
        quantity: { kind: 'number', value: 1 },
        approved: { kind: 'boolean', value: true },
        aliases: {
          kind: 'list',
          items: [
            { kind: 'string', value: 'JST' },
            { kind: 'string', value: 'XARP-05V' }
          ]
        }
      }
    })
    expect(result.displayValue).toContain('连接器')
  })

  it('splits comma-separated indexed wiring positions without changing generic comma text', () => {
    const wiring = service.normalize(
      definition({ code: 'connector.wiring_sequence', valueType: 'list' }),
      '1:红, 2:_, 3:黑, 4:白, 5:黄, 6:蓝'
    )
    expect(wiring.value).toEqual({
      kind: 'list',
      items: ['1:红', '2:_', '3:黑', '4:白', '5:黄', '6:蓝'].map((value) => ({ kind: 'string', value }))
    })
    expect(service.normalize(definition({ valueType: 'list' }), 'JST, TE').value).toEqual({
      kind: 'list',
      items: [{ kind: 'string', value: 'JST, TE' }]
    })
    expect(service.normalize(
      definition({ code: 'wiring_sequence', valueType: 'list' }),
      '红, _, 黑, 白, 黄, 蓝'
    ).value).toEqual({
      kind: 'list',
      items: ['红', '_', '黑', '白', '黄', '蓝'].map((value) => ({ kind: 'string', value }))
    })
  })

  it('rejects unsupported or unitless dimensions without a registered default', () => {
    expect(() => service.normalize(definition({ valueType: 'dimension' }), '12')).toThrow('has no unit')
  })
})
