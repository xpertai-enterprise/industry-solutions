import { DRAWING_CATEGORY_SEEDS, LEAD_WIRE_EXCEL_COLUMNS, SHOCK_RING_EXCEL_COLUMNS } from './drawing-registry.seeds'

describe('drawing registry seeds', () => {
  it('contains the built-in drawing categories and critical attributes', () => {
    expect(DRAWING_CATEGORY_SEEDS.map((item) => item.code)).toEqual([
      'shock_absorbing_ring',
      'lead_wire_assembly',
      'motor_assembly_bom',
      'motor_wiring_nameplate'
    ])
    const ring = DRAWING_CATEGORY_SEEDS[0]
    const lead = DRAWING_CATEGORY_SEEDS[1]
    const assembly = DRAWING_CATEGORY_SEEDS[2]
    const wiringNameplate = DRAWING_CATEGORY_SEEDS[3]
    expect([ring.purpose, lead.purpose, assembly.purpose, wiringNameplate.purpose]).toEqual([
      'material_standardization',
      'material_standardization',
      'quotation_support',
      'quotation_support'
    ])
    expect(ring.attributes.map((item) => item.code)).toEqual(
      expect.arrayContaining(['inner_diameter', 'outer_diameter', 'total_height', 'hardness', 'material', 'color'])
    )
    expect(lead.attributes.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'tolerance_standard',
        'wire.specification',
        'wire.total_length',
        'connector.model',
        'terminal.model',
        'lock_plate.model'
      ])
    )
    expect(lead.attributes.find((item) => item.code === 'drawing_no')?.required).toBe(false)
    expect(lead.attributes.find((item) => item.code === 'has_magnetic_ring')?.required).toBe(false)
    expect(assembly.attributes).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'bom_item', componentType: 'bom_item', valueType: 'object' })])
    )
    expect(wiringNameplate.attributes.map((item) => item.code)).toEqual(expect.arrayContaining([
      'lead_wire_count',
      'circuit_mode',
      'terminal.position',
      'terminal.color',
      'terminal.function',
      'terminal.wire_present',
      'insulation_class',
      'rated_power',
      'rated_voltage',
      'rated_speed'
    ]))
  })

  it('uses component paths only at output expansion time', () => {
    const connectorSix = LEAD_WIRE_EXCEL_COLUMNS.find((item) => item.column === 'BV')
    expect(connectorSix).toMatchObject({ componentPath: 'connector[6]' })
    expect(LEAD_WIRE_EXCEL_COLUMNS.find((item) => item.column === 'BH')).toEqual({ column: 'BH', header: '' })
    expect(LEAD_WIRE_EXCEL_COLUMNS.find((item) => item.column === 'BI')).toMatchObject({
      attributeCode: 'connector.manufacturer',
      componentPath: 'connector[2]'
    })
    expect(LEAD_WIRE_EXCEL_COLUMNS.find((item) => item.column === 'BW')).toMatchObject({
      attributeCode: 'connector.color',
      componentPath: 'connector[6]'
    })
    expect(LEAD_WIRE_EXCEL_COLUMNS.some((item) => item.componentPath === 'connector[7]')).toBe(false)
    expect(DRAWING_CATEGORY_SEEDS[1].attributes.some((item) => /connector\d/.test(item.code))).toBe(false)
  })

  it('seeds fixed A:R and A:CU mappings with external context boundaries', () => {
    expect(SHOCK_RING_EXCEL_COLUMNS).toHaveLength(18)
    expect(LEAD_WIRE_EXCEL_COLUMNS).toHaveLength(99)
    expect(LEAD_WIRE_EXCEL_COLUMNS.at(-1)?.column).toBe('CU')
    expect(
      SHOCK_RING_EXCEL_COLUMNS.filter((item) => item.externalContextKey).map((item) => item.externalContextKey)
    ).toEqual(['factory', 'owner', 'createdAt'])
  })

  it('keeps category and attribute codes unique and covers every mapped sample-workbook attribute', () => {
    const categoryCodes = DRAWING_CATEGORY_SEEDS.map((item) => item.code)
    expect(new Set(categoryCodes).size).toBe(categoryCodes.length)

    for (const category of DRAWING_CATEGORY_SEEDS) {
      const codes = category.attributes.map((item) => item.code)
      expect(new Set(codes).size).toBe(codes.length)
      expect(category.attributes.every((item) => item.preciseLocation?.trim())).toBe(true)
      expect(category.attributes.every((item) => item.imageLookupMethod?.trim())).toBe(true)
    }

    const shockRingCodes = new Set(DRAWING_CATEGORY_SEEDS[0].attributes.map((item) => item.code))
    const leadWireCodes = new Set(DRAWING_CATEGORY_SEEDS[1].attributes.map((item) => item.code))
    expect(SHOCK_RING_EXCEL_COLUMNS.filter((item) => item.attributeCode).every((item) => shockRingCodes.has(item.attributeCode!))).toBe(true)
    expect(LEAD_WIRE_EXCEL_COLUMNS.filter((item) => item.attributeCode).every((item) => leadWireCodes.has(item.attributeCode!))).toBe(true)
  })
})
