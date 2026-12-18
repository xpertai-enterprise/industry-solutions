import { Buffer } from 'node:buffer'
import { normalizeUploadedFileName, repairUtf8Mojibake } from './file-names'

describe('normalizeUploadedFileName', () => {
  it('restores UTF-8 names decoded as Latin-1 by multipart parsers', () => {
    const expected = '01-SAP销售发票样例.xlsx'
    const mojibake = Buffer.from(expected, 'utf8').toString('latin1')

    expect(normalizeUploadedFileName(mojibake)).toBe(expected)
    expect(normalizeUploadedFileName(expected)).toBe(expected)
  })

  it('restores UTF-8 names decoded through Windows-1252 display characters', () => {
    const expected = '02-金税发票明细样例.xlsx'
    const mojibake = Buffer.from(expected, 'utf8')
      .toString('latin1')
      .replace(/\u0087/g, '‡')
      .replace(/\u0091/g, '‘')
      .replace(/\u008e/g, 'Ž')
      .replace(/\u0098/g, '˜')
      .replace(/\u0086/g, '†')

    expect([...mojibake].some((character) => character.codePointAt(0)! > 0xff)).toBe(true)
    expect(normalizeUploadedFileName(mojibake)).toBe(expected)
  })

  it('repairs mojibake inside audit text without changing path characters', () => {
    const expected = '导入金税发票明细样例：02-金税发票明细样例.xlsx'
    const mojibake = Buffer.from(expected, 'utf8').toString('latin1')

    expect(repairUtf8Mojibake(mojibake)).toBe(expected)
  })

  it('removes path separators from untrusted upload names', () => {
    expect(normalizeUploadedFileName('../demo\\source.xlsx')).toBe('..-demo-source.xlsx')
  })
})
