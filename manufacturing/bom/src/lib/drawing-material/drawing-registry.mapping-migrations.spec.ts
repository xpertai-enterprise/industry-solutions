import type { DrawingOutputColumnMapping } from './drawing-material.entities'
import { repairLegacyLeadWireConnectorColumns } from './drawing-registry.mapping-migrations'

describe('drawing registry mapping migrations', () => {
  it('repairs the legacy connector mapping shifted by the blank BH column', () => {
    const untouched = { column: 'CU', header: '备注', attributeCode: 'notes' }
    const legacy: DrawingOutputColumnMapping[] = [
      {
        column: 'BH',
        header: '',
        attributeCode: 'connector.manufacturer',
        componentPath: 'connector[2]'
      },
      {
        column: 'BI',
        header: '连接器（厂家2）',
        attributeCode: 'connector.model',
        componentPath: 'connector[2]'
      },
      {
        column: 'BW',
        header: '颜色6',
        attributeCode: 'connector.manufacturer',
        componentPath: 'connector[7]'
      },
      untouched
    ]

    const result = repairLegacyLeadWireConnectorColumns(legacy)

    expect(result.repaired).toBe(true)
    expect(result.columns.find((column) => column.column === 'BH')).toEqual({ column: 'BH', header: '' })
    expect(result.columns.find((column) => column.column === 'BI')).toMatchObject({
      attributeCode: 'connector.manufacturer',
      componentPath: 'connector[2]'
    })
    expect(result.columns.find((column) => column.column === 'BW')).toMatchObject({
      attributeCode: 'connector.color',
      componentPath: 'connector[6]'
    })
    expect(result.columns.find((column) => column.column === 'CU')).toBe(untouched)
  })

  it('leaves an already corrected mapping unchanged', () => {
    const corrected: DrawingOutputColumnMapping[] = [
      { column: 'BH', header: '' },
      { column: 'BW', header: '颜色6', attributeCode: 'connector.color', componentPath: 'connector[6]' }
    ]

    expect(repairLegacyLeadWireConnectorColumns(corrected)).toEqual({ columns: corrected, repaired: false })
  })
})
