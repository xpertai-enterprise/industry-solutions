import { MaterialPriceImportService } from './material-price-import.service'

describe('MaterialPriceImportService', () => {
  it('persists an approved SAP standard cost as a Canonical-linked typed price condition', async () => {
    const savedEntries: unknown[] = []
    const listRepository = {
      findOne: jest.fn(async () => null),
      create: jest.fn((value) => ({ id: 'list-1', ...value })),
      save: jest.fn(async (value) => value)
    }
    const priceRepository = {
      findOne: jest.fn(async () => null),
      create: jest.fn((value) => ({ id: 'price-1', ...value })),
      save: jest.fn(async (value) => { savedEntries.push(value); return value })
    }
    const sourceRepository = {
      findOne: jest.fn(async () => ({ id: 'source-1', code: 'SAP', name: 'SAP S/4', kind: 'sap_odata', status: 'active' }))
    }
    const service = new MaterialPriceImportService(listRepository as never, priceRepository as never, sourceRepository as never)
    const record = {
      id: 'record-1',
      sourceSystemId: 'source-1',
      materialMasterId: 'canonical-1',
      externalKey: '000000000000100001',
      rawRecord: { MATNR: '000000000000100001', STPRS: '125.50', WAERS: 'CNY', PEINH: '100', MEINS: 'PC', DATAB: '20260801' },
      normalizedDraft: { canonicalName: '测试物料', materialNo: '000000000000100001', baseUnitCode: 'PC' }
    }
    const proposals = [
      proposal('STPRS', 'standard_cost'),
      proposal('WAERS', 'currency'),
      proposal('PEINH', 'price_base_quantity'),
      proposal('MEINS', 'price_unit'),
      proposal('DATAB', 'effective_from')
    ]

    const result = await service.importApprovedSourcePrice({}, record as never, proposals as never)

    expect(result).toEqual(expect.objectContaining({
      materialMasterId: 'canonical-1',
      sourceMaterialRecordId: 'record-1',
      mappingStatus: 'mapped',
      priceType: 'standard_cost',
      unitPrice: 125.5,
      priceBaseQuantity: 100,
      priceUnit: 'PC',
      currency: 'CNY'
    }))
    expect((result as { effectiveFrom: Date }).effectiveFrom.toISOString()).toBe('2026-08-01T00:00:00.000Z')
    expect(savedEntries).toHaveLength(1)
  })
})

function proposal(sourceField: string, targetCode: string) {
  return { sourceField, targetKind: 'price', targetCode, status: 'auto_accepted' }
}
