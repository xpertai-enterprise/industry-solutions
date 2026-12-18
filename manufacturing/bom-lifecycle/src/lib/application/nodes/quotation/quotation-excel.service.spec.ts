import { Workbook } from 'exceljs'
import { QuotationExcelService } from './quotation-excel.service'

describe('QuotationExcelService', () => {
  it('exports a formal cost analysis and a separate customer quotation sheet', async () => {
    const result = await new QuotationExcelService().export({
      caseNo: 'CASE-001', projectName: '汽车驱动电机项目', customerName: '示例汽车客户', quotationNo: 'CASE-001-QT-R1', revision: 1,
      status: 'validated', currency: 'CNY', subtotalAmount: 1000, taxRate: 0.13, taxAmount: 130, totalAmount: 1130, technicalBomRevision: 1,
      lines: [{ position: 1, itemCode: 'AUTO-MOTOR-001', description: '汽车驱动电机', quantity: 1, unit: 'SET', unitPrice: 1000, lineAmount: 1000 }],
      costing: {
        revision: 1, status: 'locked', materialCost: 700, scrapCost: 21, manufacturingCost: 20, salesCost: 9, totalCost: 750, targetGrossMarginRate: 0.25,
        assumptions: { scrapRate: 0.03, laborCost: 10, depreciationCost: 5, energyCost: 3, otherManufacturingCost: 2, salesCost: 9 },
        lines: [
          { id: 'root', position: 1, lineKey: '1:ROOT', parentLineKey: null, level: 0, rowType: 'assembly', componentRole: null, materialNo: 'AUTO-MOTOR-001', materialName: '汽车驱动电机总成', specification: null, materialReferenceStatus: 'formal', quantity: 1, unit: 'SET', unitPrice: null, materialAmount: 700, scrapAmount: 21, totalAmount: 721, priceSource: 'aggregate' },
          { id: 'mat', position: 2, lineKey: '2:MAT', parentLineKey: '1:ROOT', level: 1, rowType: 'material', componentRole: null, materialNo: 'MAT-001', materialName: '铜线', specification: null, materialReferenceStatus: 'formal', quantity: 2, unit: 'KG', unitPrice: 350, materialAmount: 700, scrapAmount: 21, totalAmount: 721, priceSource: 'price_list' }
        ]
      }
    }, 'zh-Hans')
    const workbook = new Workbook()
    await workbook.xlsx.load(result.buffer)
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['成本分析表', '客户报价单'])
    const costValues = JSON.stringify(workbook.getWorksheet('成本分析表')?.getSheetValues())
    const quotationValues = JSON.stringify(workbook.getWorksheet('客户报价单')?.getSheetValues())
    expect(costValues).toContain('汽车电动机成本分析表')
    expect(costValues).toContain('MAT-001')
    expect(costValues).toContain('内部总成本')
    expect(quotationValues).toContain('客户产品报价单')
    expect(quotationValues).toContain('AUTO-MOTOR-001')
    expect(result.fileName).toContain('成本报价簿')
  })
})
