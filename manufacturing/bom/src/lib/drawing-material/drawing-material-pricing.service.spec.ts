jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  KnowledgebaseRuntimeCapability: { id: 'platform.knowledgebase' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'XPERT_RUNTIME_CAPABILITIES'
}))

import * as XLSX from 'xlsx'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  buildMaterialPriceImportTemplate,
  parseMaterialPriceWorkbook
} from './drawing-material-pricing.service'

describe('DrawingMaterialPricingService helpers', () => {
  it('creates a localized price import template with required columns, validation, and instructions', async () => {
    const workbook = buildMaterialPriceImportTemplate('zh-Hans')
    const sheet = workbook.getWorksheet('价格导入模板')!
    expect(sheet.getRow(1).values.slice(1)).toEqual([
      '物料号*', '物料描述*', '规格', '类别代码', '单位*', '币种', '未税单价*', '最小起订量', '图纸文件名', '外部引用'
    ])
    expect(sheet.views).toEqual(expect.arrayContaining([expect.objectContaining({ state: 'frozen', ySplit: 1 })]))
    expect(sheet.getCell('A2').numFmt).toBe('@')
    expect(sheet.getCell('E2').dataValidation).toMatchObject({ type: 'list', allowBlank: false })
    expect(sheet.getCell('F2').dataValidation).toMatchObject({ type: 'list', allowBlank: true })
    expect(workbook.getWorksheet('填写说明')?.getCell('A2').value).toBe('物料号')
    sheet.getRow(2).values = ['551060048100', '引出线组件', 'UL1007 22AWG', 'lead_wire_assembly', 'PC', 'CNY', 68.36]
    const parsed = parseMaterialPriceWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()))
    expect(parsed).toEqual([expect.objectContaining({ materialNo: '551060048100', unitPrice: 68.36 })])
  })

  it('parses Chinese and English material price columns from a workbook', () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([
      { 物料号: 'MAT-001', 物料描述: '减震圈', 规格: '25.5 mm', 单位: 'PC', 未税单价: '12.50', 币种: 'CNY' },
      { 'Material No.': 'MAT-002', Description: 'Lead wire', Specification: '100 mm', Unit: 'M', 'Unit Price': 2.75, Currency: 'CNY' },
      { 物料号: 'NO-PRICE', 物料描述: 'invalid row' }
    ]), 'Prices')
    const rows = parseMaterialPriceWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer)

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ materialNo: 'MAT-001', description: '减震圈', unitPrice: 12.5, unit: 'PC' })
    expect(rows[1]).toMatchObject({ materialNo: 'MAT-002', description: 'Lead wire', unitPrice: 2.75, unit: 'M' })
  })

  it('detects an embedded cost-analysis header and imports blank prices as zero-valued references', () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['40W铜线电机成本分析表'],
      [], [], [], [], [], [],
      ['序号', '物料号◆', '物料描述◆', '零件规格◆', '单位◆', '数量◆', '单价（不含税）■', '价格（不含税）'],
      [1, 'WHDA00003478', '深沟球轴承_6002ZZC3ER_NSK', '', 'PC', 2, '', 0],
      ['转子组件', 28, '', '', '', '', '', 0]
    ]), '电机成本分析表')

    const rows = parseMaterialPriceWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer)

    expect(rows).toEqual([
      expect.objectContaining({
        materialNo: 'WHDA00003478',
        description: '深沟球轴承_6002ZZC3ER_NSK',
        unit: 'PC',
        unitPrice: 0,
        defaultQuantity: 2
      })
    ])
  })

  // The public distribution excludes Office fixtures. Keep the full assertion when available.
  const workbookPath = resolve(__dirname, '../../../test/物料/物料价格导入-客户测试数据.xlsx')
  const testWithWorkbook = existsSync(workbookPath) ? it : it.skip
  testWithWorkbook('parses all rows from the customer acceptance price workbook', () => {
    const file = readFileSync(workbookPath)
    const rows = parseMaterialPriceWorkbook(file)

    expect(rows).toHaveLength(179)
    expect(rows[0]).toMatchObject({ materialNo: '875000518000', description: '绝缘膜_BLDC-S46_0.188', currency: 'CNY' })
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ materialNo: 'Test00001', unitPrice: 100 }),
      expect.objectContaining({ materialNo: 'STest0000017', description: '控制板组件_ZWF278D57A-VER1', unitPrice: 1900 })
    ]))
  })

})
