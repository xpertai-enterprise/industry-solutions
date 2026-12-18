import * as XLSX from 'xlsx'
import { inspectMaterialCatalog, materialCatalogTemplate } from './material-catalog-workbook'
import { autoDeclaration, automotiveWorkbook } from './material-catalog.fixtures'

it('preserves formal identity, aliases, parameter units and source rows', () => {
  const result = inspectMaterialCatalog(automotiveWorkbook(), autoDeclaration)
  expect(result.canPublish).toBe(true)
  expect(result.materials[0]).toMatchObject({ version: 'R1', row: 2, aliases: ['前桥轴承'], features: [{ key: 'bore', value: 10, unit: 'mm', row: 2 }] })
  expect(inspectMaterialCatalog(automotiveWorkbook(1, ''), autoDeclaration).materials[0].features[0].value).toBeNull()
})
it('blocks incomplete, duplicate, invalid and out-of-scope workbooks without silently dropping them', () => {
  const workbook = automotiveWorkbook(2), book = XLSX.read(workbook.buffer, { type: 'buffer' })
  expect(inspectMaterialCatalog(workbook, autoDeclaration).issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'catalog_count_mismatch' })]))
  book.Sheets['物料']['A3'].v = 'AUTO-B-0'
  const duplicate = inspectMaterialCatalog({ buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) }, { ...autoDeclaration, expectedCount: 2 })
  expect(duplicate.issues.map(i => i.code)).toContain('catalog_identity_duplicate')
  expect(inspectMaterialCatalog(automotiveWorkbook(1, 'not-json'), autoDeclaration).canPublish).toBe(false)
  expect(inspectMaterialCatalog(automotiveWorkbook(), { ...autoDeclaration, plants: ['OTHER'] }).canPublish).toBe(false)
})
