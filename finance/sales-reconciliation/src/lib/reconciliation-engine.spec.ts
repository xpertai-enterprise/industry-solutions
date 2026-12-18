import { computeReconciliation } from './reconciliation-engine'

describe('computeReconciliation', () => {
  it('matches by SAP reference and emits governed exceptions', () => {
    const result = computeReconciliation({
      sapRows: [
        {
          id: 'sap-1',
          businessKey: 'sap:1',
          sourceType: 'sap',
          invoiceNo: 'SAP-001',
          customerCode: 'C001',
          customerTaxNo: 'TAX-001',
          invoiceDate: '2026-06-10',
          currency: 'CNY',
          materialCode: 'M001',
          grossAmount: 1130,
          taxAmount: 130,
          netAmount: 1000
        }
      ],
      goldenRows: [
        {
          id: 'gold-1',
          businessKey: 'gold:1',
          sourceType: 'golden_tax',
          invoiceNo: 'GT-001',
          referenceInvoiceNo: 'SAP-001',
          customerTaxNo: 'TAX-001',
          invoiceDate: '2026-06-10',
          currency: 'CNY',
          grossAmount: 1130,
          taxAmount: 120,
          netAmount: 1010
        }
      ],
      customerMaster: [],
      materialMaster: [{
        entryKey: 'M001',
        data: {
          materialName: '测试物料',
          materialGroup: '成品',
          invoiceUser: '财务共享',
          incomeType: '主营业务收入'
        }
      }],
      rules: []
    })

    expect(result.updates).toEqual([
      expect.objectContaining({
        invoiceRecordId: 'sap-1',
        matchedRecordId: 'gold-1',
        status: 'difference',
        taxDifference: 10,
        materialGroup: '成品'
      })
    ])
    expect(result.exceptions).toEqual([
      expect.objectContaining({ type: 'tax_difference', severity: 'medium' })
    ])
    expect(result.totals.exceptionCount).toBe(1)
  })

  it('does not silently drop unmatched invoices', () => {
    const result = computeReconciliation({
      sapRows: [{
        id: 'sap-2',
        businessKey: 'sap:2',
        sourceType: 'sap',
        invoiceNo: 'SAP-002',
        currency: 'CNY',
        grossAmount: 100,
        taxAmount: 10,
        netAmount: 90
      }],
      goldenRows: [],
      customerMaster: [],
      materialMaster: [],
      rules: []
    })
    expect(result.updates[0]?.status).toBe('missing')
    expect(result.exceptions.map((item) => item.type)).toEqual([
      'missing_golden_invoice',
      'missing_enrichment'
    ])
    expect(result.totals.blockingCount).toBe(1)
  })
})
