import { normalizeImportedFileDescription, normalizeUploadedFileName } from './uploaded-file-name'

describe('normalizeUploadedFileName', () => {
  it('repairs a Chinese UTF-8 filename decoded as Latin-1', () => {
    const original = '超级BOM导入-1.2.1.xlsx'
    const mojibake = Buffer.from(original, 'utf8').toString('latin1')
    expect(normalizeUploadedFileName(mojibake)).toBe(original)
  })

  it('preserves a correctly decoded Chinese filename', () => {
    expect(normalizeUploadedFileName('超级BOM导入.xlsx')).toBe('超级BOM导入.xlsx')
  })

  it('preserves an ASCII filename', () => {
    expect(normalizeUploadedFileName('super-bom.xlsx')).toBe('super-bom.xlsx')
  })

  it('repairs the filename inside an existing imported description', () => {
    const original = '超级BOM导入.xlsx'
    const mojibake = Buffer.from(original, 'utf8').toString('latin1')
    expect(normalizeImportedFileDescription(`从 ${mojibake} 导入`)).toBe(`从 ${original} 导入`)
  })
})
