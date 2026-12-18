import { Buffer } from 'node:buffer'
import { normalizeSourceReadiness } from './reconciliation-view-model'

describe('normalizeSourceReadiness', () => {
  it('repairs legacy persisted source file names without mutating the stored JSON', () => {
    const mojibake = Buffer.from('01-SAP销售发票样例.xlsx', 'utf8').toString('latin1')
    const readiness = {
      golden_tax: { ready: false },
      sap_invoice: { ready: true, fileName: mojibake, rowCount: 8 },
      customer_master: { ready: false },
      material_master: { ready: false }
    }

    const normalized = normalizeSourceReadiness(readiness)

    expect(normalized.sap_invoice.fileName).toBe('01-SAP销售发票样例.xlsx')
    expect(readiness.sap_invoice.fileName).toBe(mojibake)
  })
})
