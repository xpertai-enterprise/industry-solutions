import { buildCostAnalysisLines } from './cost-analysis'

describe('buildCostAnalysisLines', () => {
  it('preserves the Technical BOM hierarchy and rolls leaf costs into assemblies', () => {
    const result = buildCostAnalysisLines([
      { lineKey: '1:ROOT', level: 0, materialNo: 'AUTO-MOTOR-001', materialName: '汽车驱动电机总成', materialReferenceStatus: 'formal', quantity: 1, unit: 'SET' },
      { lineKey: '2:ASM', parentLineKey: '1:ROOT', level: 1, materialNo: 'ASM-001', materialName: '定子组件', materialReferenceStatus: 'formal', quantity: 1, unit: 'SET' },
      { lineKey: '3:MAT', parentLineKey: '2:ASM', level: 2, materialNo: 'MAT-001', materialName: '铜线', materialReferenceStatus: 'formal', quantity: 2, unit: 'KG' }
    ], [{
      id: 'cost-1', lineKey: '3:MAT', materialNo: 'MAT-001', materialName: '铜线', quantity: 2, unit: 'KG', unitPrice: '10',
      materialAmount: '20', scrapAmount: '0.6', totalAmount: '20.6', priceSource: 'price_list'
    }])
    expect(result.map((line) => [line.lineKey, line.rowType, line.totalAmount])).toEqual([
      ['1:ROOT', 'assembly', 20.6], ['2:ASM', 'assembly', 20.6], ['3:MAT', 'material', 20.6]
    ])
    expect(result[2]).toMatchObject({ unitPrice: 10, priceSource: 'price_list' })
  })
})
