import { utils, type WorkBook } from 'xlsx'
import { convertWorkbookData, findSheetQuoteMatches, findSheetTermMatches } from './sheet-workbook'

function fixtureBook(): WorkBook {
  const sheet = utils.aoa_to_sheet([
    ['报产单'],
    [],
    ['出卖人:', '示例电气客户F有限公司'],
    ['买受人:', '示例能源客户E有限公司']
  ])
  sheet['!cols'] = [{ wpx: 110 }, { wpx: 320 }]
  sheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]
  const detail = utils.aoa_to_sheet([['序号', '型号'], [1, 'YBX4-200L-4 30kW']])
  return { SheetNames: ['封面', '明细'], Sheets: { 封面: sheet, 明细: detail } }
}

describe('sheet workbook conversion', () => {
  it('maps values, merged cells, column widths and row heights into the Univer model', () => {
    const data = convertWorkbookData(fixtureBook())
    expect(data.sheetOrder).toEqual(['sheet-0', 'sheet-1'])
    const cover = data.sheets['sheet-0'] as Record<string, any>
    expect(cover.name).toBe('封面')
    expect(cover.cellData[2][1]).toEqual({ v: '示例电气客户F有限公司' })
    expect(cover.mergeData).toEqual([{ startRow: 0, startColumn: 0, endRow: 0, endColumn: 1 }])
    expect(cover.columnData[1]).toEqual({ w: 320 })
    expect((data.sheets['sheet-1'] as Record<string, any>).cellData[1][1]).toEqual({ v: 'YBX4-200L-4 30kW' })
  })
  it('keeps numeric values as numbers and reuses the original number pattern', () => {
    const sheet = utils.aoa_to_sheet([['单价', 12.5]])
    sheet['C1'] = { t: 'n', v: 0.18, z: '0.00%' }
    sheet['!ref'] = 'A1:C1'
    const data = convertWorkbookData({ SheetNames: ['S'], Sheets: { S: sheet } })
    const cells = (data.sheets['sheet-0'] as Record<string, any>).cellData
    expect(cells[0][1]).toEqual({ v: 12.5 })
    expect(cells[0][2].v).toBe(0.18)
    expect((cells[0][2].s as any).n.pattern).toBe('0.00%')
  })
  it('finds quote and term matches across sheets with positions', () => {
    const book = fixtureBook()
    expect(findSheetQuoteMatches(book, '示例电气客户F有限公司')).toEqual([{ sheet: '封面', row: 2, column: 1 }])
    expect(findSheetTermMatches(book, 'ybx4')).toEqual([{ sheet: '明细', row: 1, column: 1 }])
    expect(findSheetTermMatches(book, '不存在的词')).toEqual([])
  })
})
