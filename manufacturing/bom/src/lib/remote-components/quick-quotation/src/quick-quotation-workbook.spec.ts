jest.mock('@univerjs/preset-sheets-core/lib/index.css', () => ({}), { virtual: true })
jest.mock('@univerjs/core', () => ({
  LocaleType: { EN_US: 'enUS', ZH_CN: 'zhCN' },
  mergeLocales: (locale: unknown) => locale
}))
jest.mock('@univerjs/preset-sheets-core', () => ({ UniverSheetsCorePreset: () => ({ plugins: [] }) }))
jest.mock('@univerjs/preset-sheets-core/locales/en-US', () => ({}))
jest.mock('@univerjs/preset-sheets-core/locales/zh-CN', () => ({}))
jest.mock('@univerjs/themes', () => ({
  defaultTheme: {
    primary: { 500: '#111111', 600: '#111111' }, gray: { 50: '#ffffff', 100: '#fafafa', 200: '#eeeeee', 600: '#666666', 900: '#111111' },
    green: { 500: '#008000', 600: '#008000' }, orange: { 500: '#ff8800', 600: '#ff8800' }, red: { 500: '#cc0000', 600: '#cc0000' }
  }
}))
jest.mock('./univer-oss', () => ({ createQuickQuotationUniver: jest.fn() }))

import { createQuickQuotationWorkbookData, type QuickQuotationWorkbookModel } from './quick-quotation-workbook'

describe('Quick Quotation Univer workbook', () => {
  const model: QuickQuotationWorkbookModel = {
    id: 'quotation-1',
    versionKey: 'quotation-1:costing-1',
    projectNo: 'QQ-001',
    projectName: 'Motor quotation',
    customerName: 'ExampleIndustrialCustomer',
    quotationNo: 'Q-001',
    revisionNo: 2,
    statusLabel: '已定价',
    quotationDate: '2026-07-19T10:00:00.000Z',
    validUntil: '2026-08-19',
    currency: 'CNY',
    grossMarginRate: 0.2,
    lines: [{
      id: 'line-1', position: 1, materialNo: 'MAT-001', description: 'Bearing', specification: '6205', unit: 'PC',
      quantity: 2, unitPrice: 10, materialCost: 20, scrapCost: 1, totalCost: 21, priceSource: 'price_list'
    }],
    summary: {
      materialCost: 20,
      scrapCost: 1,
      manufacturingCost: 4,
      salesCost: 2,
      grossMarginAmount: 7,
      subtotal: 34,
      taxAmount: 4.42,
      total: 38.42
    }
  }

  it('uses native Quick Quotation costing and quotation fields in the Chinese workbook', () => {
    const workbook = createQuickQuotationWorkbookData(model, 'zh-Hans')
    const sheet = workbook.sheets['quotation']
    expect(sheet.cellData?.[0]?.[0]?.v).toBe('快速报价单')
    expect(sheet.cellData?.[6]?.[1]?.v).toBe('MAT-001')
    expect(sheet.cellData?.[6]?.[3]?.v).toBe('6205')
    expect(sheet.cellData?.[6]?.[7]?.v).toBe(20)
    expect(sheet.cellData?.[6]?.[8]?.v).toBe(1)
    expect(sheet.cellData?.[6]?.[9]?.v).toBe(21)
    expect(sheet.cellData?.[6]?.[10]?.v).toBe('价格表匹配')
  })

  it('shows the complete quote composition rather than treating line cost as quotation subtotal', () => {
    const workbook = createQuickQuotationWorkbookData(model, 'en-US')
    const sheet = workbook.sheets['quotation']
    const renderedValues = Object.values(sheet.cellData ?? {}).flatMap((row) => Object.values(row).map((cell) => cell.v))
    expect(renderedValues).toEqual(expect.arrayContaining([
      'Material cost', 'Scrap cost', 'Manufacturing cost', 'Sales cost', 'Gross margin amount',
      'Quotation subtotal', 'Tax', 'Quotation total', 34, 4.42, 38.42
    ]))
  })
})
