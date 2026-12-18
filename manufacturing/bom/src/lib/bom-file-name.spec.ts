import { normalizeBomUploadFileName, repairBomFileNameEncoding } from './bom-file-name'

describe('BOM file name encoding', () => {
  it('repairs a UTF-8 Chinese file name exposed as Latin-1 text', () => {
    const fileName = '客户价格主数据.xlsx'
    const mojibake = Buffer.from(fileName, 'utf8').toString('latin1')

    expect(repairBomFileNameEncoding(mojibake)).toBe(fileName)
    expect(normalizeBomUploadFileName(mojibake)).toBe(fileName)
  })

  it('repairs a Chinese file name that crossed the Latin-1 boundary twice', () => {
    const fileName = '物料价格导入-客户测试数据.xlsx'
    const once = Buffer.from(fileName, 'utf8').toString('latin1')
    const twice = Buffer.from(once, 'utf8').toString('latin1')

    expect(repairBomFileNameEncoding(twice)).toBe(fileName)
  })

  it('keeps valid Unicode and ASCII file names unchanged', () => {
    expect(repairBomFileNameEncoding('客户价格主数据.xlsx')).toBe('客户价格主数据.xlsx')
    expect(repairBomFileNameEncoding('material-prices.xlsx')).toBe('material-prices.xlsx')
  })
})
