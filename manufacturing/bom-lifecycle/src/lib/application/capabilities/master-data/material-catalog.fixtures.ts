import * as XLSX from 'xlsx'
import { materialCatalogTemplate } from './material-catalog-workbook'
import type { CatalogDeclaration } from '../../../domain/material-catalog'

export const autoDeclaration: CatalogDeclaration = { namespace: 'automotive-test', title: '汽车测试物料目录', plants: ['AUTO-PLANT'], materialClasses: ['bearing'], exportedAt: '2026-01-01T00:00:00Z', validUntil: '2099-01-01T00:00:00Z', expectedCount: 1, complete: true }
export function automotiveWorkbook(count = 1, bore: string = '10', alias = '前桥轴承') {
  const book = XLSX.read(materialCatalogTemplate(), { type: 'buffer' })
  const items = Array.from({ length: count }, (_, i) => [`AUTO-B-${i}`, 'R1', `汽车轮端轴承 ${i}`, 'AUTO-PLANT', 'bearing', 'EA', 'active', 'front-bearing'])
  XLSX.utils.sheet_add_aoa(book.Sheets['物料'], items, { origin: 'A2' })
  XLSX.utils.sheet_add_aoa(book.Sheets['物料特征'], items.map(r => [r[0], 'R1', 'AUTO-PLANT', 'bore', bore, 'mm']), { origin: 'A2' })
  XLSX.utils.sheet_add_aoa(book.Sheets['受控别名'], [['AUTO-B-0', 'R1', 'AUTO-PLANT', alias]], { origin: 'A2' })
  return { buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer, originalname: 'automotive-test.xlsx' }
}
