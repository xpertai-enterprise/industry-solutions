import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { cashbook } from '../domain/cashbook.js'
import type { Book, CashInput, Locale } from '../domain/types.js'
import { Cashbook } from './cashbook.js'
import {
  batchCommand,
  cashExport,
  cashView,
  defaultFilters,
  monthBounds,
  previewCsv,
  template
} from './cashbook.model.js'
import type { FinanceProps } from './view-types.js'

const sample = demoBook('zh-CN')
const period = sample.periods[1]
const sheet = cashbook(sample, period, '1002')
const receipt: CashInput = {
  account: '1002',
  date: '2026-11-14',
  counter: '5001',
  category: '服务费',
  summary: '到账',
  party: '甲公司',
  income: 12345,
  expense: 0,
  flow: 'sales',
  document: 'R-1'
}

function render(book: Book, index: number, locale: Locale, focus?: string) {
  const props: FinanceProps = {
    book,
    period: book.periods[index],
    locale,
    focus,
    page: 'cashbook',
    notify() {},
    go() {},
    run() {
      throw Error('Rendering must not mutate any ledger')
    }
  }
  return renderToStaticMarkup(createElement(Cashbook, props))
}
function preview(text: string, account = '1002', locale: Locale = 'zh-CN') {
  return previewCsv(text, sample, period, account, locale)
}

describe('Cashbook view', () => {
  it('uses carried balances through hidden transactions and computes filtered totals independently', () => {
    const view = cashView(
      sheet,
      { from: '2026-11-10', to: '2026-11-20', status: 'posted', search: '领航信息' },
      period.id
    )
    expect(view).toMatchObject({ opening: 4300000, income: 350000, expense: 0, closing: 5650000, filtered: true })
    expect(view.rows.map((r) => r.balance)).toEqual([5650000])
    const noMatch = cashView(sheet, { ...defaultFilters(period.id), search: 'no-match' }, period.id)
    expect(noMatch).toMatchObject({ rows: [], income: 0, expense: 0, closing: 5590000 })
    expect(cashView(sheet, { ...defaultFilters(period.id), from: '2026-10-01' }, period.id).invalid).toBe(true)
    expect(monthBounds('2028-02').to).toBe('2028-02-29')
  })
  it('keeps unposted transfers on both accounts without changing posted totals', () => {
    const record: CashInput = { ...receipt, flow: 'transfer', income: 0, expense: 333, counter: '1001' }
    const added = execute(sample, period.id, { type: 'cashAdd', records: [record] })
    if (!added.ok) throw new Error(added.message)
    const cash = render(added.book, 1, 'en-US', '1001')
    expect(cash).toContain('¥3.33')
    expect(cash).toContain('Unlinked')
    expect(cash).not.toContain('¥55,900.00')
    expect(render(added.book, 1, 'zh-CN', '1002')).toContain('¥55,896.67')
    const created = execute(added.book, period.id, {
      type: 'cashGenerate',
      recordIds: [added.book.periods[1].cashRecords![0].id]
    })
    if (!created.ok) throw new Error(created.message)
    const pending = render(created.book, 1, 'zh-CN', '1002')
    expect(pending).toContain('解除关联')
    expect(pending).toContain('查看草稿')
    const linked = cashbook(created.book, created.book.periods[1], '1001')
    const view = cashView(linked, defaultFilters(period.id), period.id)
    const reference = linked.rows[0].voucher!.id
    const csv = cashExport('账簿', '', view, 'zh-CN', 'csv')
    expect(csv).toContain('"未编号","草稿"')
    expect(csv).not.toContain('"' + reference + '"')
    expect(batchCommand(linked.rows, 'delete', '')).toBeNull()
  })
  it('previews only selected unlinked records, retaining revisions and both sides of transfers', () => {
    const transfer: CashInput = {
      ...receipt,
      flow: 'transfer',
      counter: '1001',
      income: 0,
      expense: 5100,
      document: 'T-02'
    }
    const added = execute(sample, period.id, { type: 'cashAdd', records: [receipt, transfer] })
    if (!added.ok) throw Error(added.message)
    const month = added.book.periods[1]
    const mirrored = cashbook(added.book, month, '1001').rows
    const unlinked = cashbook(added.book, month, '1002').rows.filter((r) => r.record)
    const expected = month.cashRecords!.map(({ id, revision }) => ({ id, revision }))
    expect(batchCommand(unlinked, 'summary', '  收款及取现  ')).toEqual({
      type: 'cashBatch',
      rows: expected,
      change: { type: 'summary', value: '收款及取现' }
    })
    expect(batchCommand(mirrored, 'delete', '')).toEqual({
      type: 'cashBatch',
      rows: [expected[1]],
      change: { type: 'delete' }
    })
    expect(batchCommand(unlinked, 'party', '')).toBeNull()
    expect(batchCommand(unlinked, 'party', '', true)?.change).toEqual({ type: 'party', value: '' })
    expect(batchCommand(unlinked, 'category', '服务费')).toBeNull()
    expect(batchCommand(unlinked, 'category', '费'.repeat(121))).toBeNull()
    expect(batchCommand([...unlinked, ...mirrored], 'delete', '')).toBeNull()
    expect(batchCommand(sheet.rows, 'delete', '')).toBeNull()
    expect(batchCommand([], 'delete', '')).toBeNull()
  })
  it('keeps closed months read only and reports the actual posted amount', () => {
    const html = render(sample, 0, 'zh-CN')
    expect(html).toContain('本期只读')
    expect(html).toContain('¥47,000.00')
    expect(html).not.toContain('生成凭证')
    expect(html).not.toContain('导入')
    expect(html).toContain('导出 CSV')
  })
})

describe('Cashbook CSV and print copy', () => {
  const header = template('zh-CN')
  const row = '2026-11-14,到账,服务费,甲公司,123.45,,5001,,sales,R-1'
  it('accepts exact fen values, escaped quotes, multiline summaries and localized flow labels', () => {
    const text = template('en-US', [
      '2026-11-14',
      'Service, "A"\nwork',
      'Service',
      'John',
      '1,230.01',
      '',
      '5001',
      '',
      'Customer receipts',
      'Q-1'
    ])
    expect(preview(text).lines[0]).toMatchObject({
      input: { summary: 'Service, "A"\nwork', income: 123001, expense: 0, flow: 'sales', document: 'Q-1' },
      error: ''
    })
    const pasted = (header + '\n' + row).replaceAll(',', '\t')
    expect(preview(pasted).lines[0]).toMatchObject({ input: receipt, error: '' })
  })
  it('reports invalid money, month, flow, dimension, column count and duplicate documents before submission', () => {
    const extra = [
      row.replace('R-1', 'ｒ-１'),
      row.replace('123.45', '123.455'),
      row.replace('-11-', '-10-'),
      row.replace('sales', 'invalid'),
      row.replace('5001', '1122'),
      row + ',extra'
    ]
    const lines = preview([header, row, ...extra].join('\r\n')).lines
    expect(lines[0].error).toBe('')
    expect(lines[1].error).toContain('重复')
    expect(lines.slice(1).every((l) => l.error)).toBe(true)
    expect(preview(header + '\n"broken').error).toBeTruthy()
    expect(preview(header + '\n' + (row + '\n').repeat(501)).error).toBeTruthy()
    expect(preview('new,header\n' + row).error).toBeTruthy()
    expect(period.cashRecords ?? []).toHaveLength(0)
  })
  it('rejects duplicate transfer documents on the other side too', () => {
    const result = execute(sample, period.id, {
      type: 'cashAdd',
      records: [{ ...receipt, counter: '1001', flow: 'transfer' }]
    })
    if (!result.ok) throw new Error(result.message)
    const check = previewCsv(header + '\n' + row, result.book, result.book.periods[1], '1001', 'en-US')
    expect(check.lines[0].error).toContain('Duplicate')
  })
  it('escapes data in printable HTML and neutralizes formula cells in CSV', () => {
    const view = cashView(sheet, defaultFilters(period.id), period.id)
    const html = cashExport('<script>x</script>', 'Note', view, 'zh-CN', 'html')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('55900.00')
    const csv = cashExport('=DANGER', 'Note', view, 'en-US', 'csv')
    expect(csv).toContain('"\'=DANGER"')
    expect(csv).toContain('55900.00')
  })
})
