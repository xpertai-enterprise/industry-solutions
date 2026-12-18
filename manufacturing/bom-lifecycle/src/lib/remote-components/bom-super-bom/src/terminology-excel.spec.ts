import * as XLSX from 'xlsx'
import { exportTerminologyExcel, importTerminologyExcel } from './terminology-excel'
const terms = [{canonicalTerm: '汽车电动机', aliases: ['驱动电机', '电机, A型']}, {canonicalTerm: '001', aliases: ['=汽车型号']}]
const buffer = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer
it('roundtrips Chinese, embedded commas, literal formulas and leading zeroes', () => {
  const bytes = exportTerminologyExcel(terms, ['最终术语', '等价术语'])
  expect(importTerminologyExcel(buffer(bytes), [])).toEqual(terms)
})
it('upserts matching canonical terms and preserves unrelated terms', () => {
  const bytes = exportTerminologyExcel([{canonicalTerm: '001', aliases: ['AUTO-001']}], ['Canonical term', 'Equivalent terms'])
  expect(importTerminologyExcel(buffer(bytes), terms)).toEqual([terms[0], {canonicalTerm: '001', aliases: ['AUTO-001']}])
  expect(importTerminologyExcel(buffer(exportTerminologyExcel([], ['最终术语','等价术语'])), terms)).toEqual(terms)
})
it('rejects invalid headers, ambiguous imports and formula cells atomically', () => {
  const previous = JSON.stringify(terms)
  expect(() => importTerminologyExcel(buffer(exportTerminologyExcel([{canonicalTerm: '其他电机', aliases: ['驱动电机']}], ['最终术语','等价术语'])), terms)).toThrow()
  const workbook = XLSX.utils.book_new(), sheet = XLSX.utils.aoa_to_sheet([['最终术语','等价术语'],['汽车','测试']])
  sheet['A2'] = {t: 's', f: 'HYPERLINK("https://example.com")', v: '汽车'}
  XLSX.utils.book_append_sheet(workbook, sheet, 'Terms')
  expect(() => importTerminologyExcel(XLSX.write(workbook, {type:'array', bookType:'xlsx'}), terms)).toThrow('formula')
  expect(JSON.stringify(terms)).toBe(previous)
})
