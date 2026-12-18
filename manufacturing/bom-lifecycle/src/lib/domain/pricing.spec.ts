import { calculateCosting } from './pricing'

describe('calculateCosting', () => {
  it('separates internal cost, margin and tax while preserving unpriced blockers', () => {
    const result = calculateCosting([
      { lineKey: 'a', materialNo: 'M-1', materialName: '轴承', quantity: 2, unit: 'EA', unitPrice: 100, priceSource: 'price_list' },
      { lineKey: 'b', materialNo: 'M-2', materialName: '加热器', quantity: 1, unit: 'EA', priceSource: 'unpriced' }
    ], { scrapRate: 0.05, laborCost: 20, targetGrossMarginRate: 0.2, taxRate: 0.13 })

    expect(result.summary).toMatchObject({ materialCost: 200, scrapCost: 10, manufacturingCost: 20, totalCost: 230, quotationSubtotal: 287.5, taxAmount: 37.375, quotationTotal: 324.875 })
    expect(result.issues).toEqual([expect.objectContaining({ code: 'material_price_missing', target: 'b' })])
  })
})
