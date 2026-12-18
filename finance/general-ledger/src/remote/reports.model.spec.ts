import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { statement, value } from '../domain/ledger'
import type { Book, Command } from '../domain/types'
import {
  amount,
  cashBridge,
  compareStatement,
  csv,
  detailLedger,
  groupedLedger,
  periodsTo,
  reportRows,
  trace,
  trialBalance,
  type Report
} from './reports.model'
import { labels, metricName, version } from './reports.locale'

function finish(book: Book) {
  const apply = (command: Command) => {
    const result = execute(book, '2026-11', command)
    if (!result.ok) throw Error(result.message)
    book = result.book
  }
  apply({ type: 'closing' })
  const ids = book.periods[1].vouchers.filter((v) => v.kind === 'closing').map((v) => v.id)
  apply({ type: 'approve', ids })
  apply({ type: 'post', ids })
  apply({ type: 'close' })
  apply({ type: 'publish' })
  return book
}

describe('Book and period scoped accounting views', () => {
  it('preserves the October receivable after November receipts and distinguishes both customers', () => {
    const book = demoBook('zh-CN')
    const [oct, nov] = book.periods
    expect(periodsTo(book, oct).map((p) => p.id)).toEqual(['2026-10'])
    expect(groupedLedger(book, oct, '1122')).toEqual([
      { name: '青禾文化', opening: 0, debit: 1200000, credit: 0, closing: 1200000 }
    ])
    expect(groupedLedger(book, nov, '1122')).toEqual([
      { name: '领航信息', opening: 0, debit: 900000, credit: 350000, closing: 550000 },
      { name: '青禾文化', opening: 1200000, debit: 0, credit: 1200000, closing: 0 }
    ])
    const detail = detailLedger(book, nov, '1122', '领航信息')
    expect(detail.lines.map((r) => [r.voucher.source, r.closing])).toEqual([
      ['R03', 900000],
      ['R03-P', 550000]
    ])
    expect(detail.lines[1].voucher.evidence).toContain('银行回单')
    expect(groupedLedger(book, nov, '2202')[0]).toMatchObject({ name: '苏盛外包', opening: -200000, closing: -120000 })
  })

  it('opens prior documents from both opening cells and cumulative columns without adding a second opening', () => {
    const book = demoBook('zh-CN')
    const nov = book.periods[1]
    const ar = reportRows.assets.find((row) => row.id === 'ar')!
    const [opening] = trace(book, nov, 'assets', ar, true)
    expect(opening.entries).toHaveLength(0)
    expect(opening.previous.map((p) => p.voucher.id)).toEqual(['2026-10-1', '2026-10-2'])
    expect(opening.contribution).toBe(1200000)
    const revenue = reportRows.income.find((row) => row.id === 'revenue')!
    const [cumulative] = trace(book, nov, 'income', revenue, true)
    expect(cumulative.entries.map((p) => p.voucher.source)).toEqual(['R01', 'R02', 'R03'])
    expect(cumulative.previous).toHaveLength(0)
    expect(cumulative.contribution).toBe(2100000)
  })

  it('takes only posted entries and carries the approved opening once', () => {
    const book = demoBook('zh-CN')
    const nov = book.periods[1]
    const base = trialBalance(book, nov)
    expect(base.find((r) => r.account.code === '1002')).toMatchObject({
      opening: 4700000,
      debit: 1550000,
      credit: 660000,
      debitToDate: 1550000,
      creditToDate: 960000,
      closing: 5590000
    })
    expect(base.reduce((n, r) => n + r.debit, 0)).toBe(4070000)
    expect(base.reduce((n, r) => n + r.creditToDate, 0)).toBe(8170000)
    nov.vouchers.push({ ...nov.vouchers[0], id: 'not-posted', status: 'approved' })
    expect(trialBalance(book, nov)).toEqual(base)
    expect(detailLedger(book, nov, '1002').closing).toBe(5590000)
  })

  it('links expense to the replacement and preserves the original and reversal', () => {
    const book = demoBook('zh-CN')
    const nov = book.periods[1]
    const row = reportRows.income.find((x) => x.id === 'cost')!
    const [cost] = trace(book, nov, 'income', row, false)
    expect(cost.contribution).toEqual(180000)
    expect(cost.entries).toHaveLength(1)
    const replacement = cost.entries[0].voucher
    expect(replacement.source).toBe('C01-B')
    expect(
      nov.vouchers
        .filter((v) => v.id === replacement.corrects || v.corrects === replacement.corrects)
        .map((v) => v.source)
    ).toEqual(['P11', 'C01-A', 'C01-B'])
  })

  it('reconciles every clickable cell and its evidence before and after closing', () => {
    const current = demoBook('zh-CN')
    for (const book of [current, finish(current)]) {
      for (const period of book.periods) {
        const reports: Report[] = ['assets', 'income', 'cash']
        for (const report of reports)
          for (const compare of [true, false]) {
            const s = compare ? compareStatement(book, period, report) : statement(book, period)
            for (const row of reportRows[report]) {
              const collected = trace(book, period, report, row, compare)
              expect(
                collected.reduce((n, a) => n + a.contribution, 0),
                [period.id, report, row.id, compare].join(' ')
              ).toBe(amount(s, row.id))
              for (const account of collected) {
                const sources = [...account.initial, ...account.previous.map((p) => p.entry)]
                expect(sources.reduce((n, line) => n + value(line), 0)).toBe(account.opening)
              }
              if (row.basis === 'cash' || row.basis === 'activity') {
                expect(collected.flatMap((a) => a.entries).some((e) => e.voucher.kind === 'closing')).toBe(false)
              }
              expect(metricName('zh-CN', row.id, report === 'cash')).toBeTruthy()
              expect(metricName('en-US', row.id, report === 'cash')).toBeTruthy()
            }
          }
      }
    }
    const closed = finish(current)
    const nov = closed.periods[1]
    expect(trialBalance(closed, nov).reduce((n, r) => n + r.debit, 0)).toBe(5570000)
    expect(statement(closed, nov)).toMatchObject({ profit: 300000, cashChange: 890000, assets: 6140000 })
    expect(compareStatement(closed, nov, 'income').profit).toBe(800000)
    expect(compareStatement(closed, nov, 'cash')).toMatchObject({
      bankOpening: 5000000,
      bank: 5590000,
      cashChange: 590000
    })
    expect(compareStatement(closed, nov, 'assets').assets).toBe(5900000)
    expect(version(labels['zh-CN'], current.periods[1])).toContain('草表')
    expect(version(labels['zh-CN'], nov)).toContain('v1')
  })

  it('only explains the profit-to-cash gap when the three supported adjustments reconcile', () => {
    const book = demoBook('zh-CN')
    const nov = book.periods[1]
    expect(cashBridge(book, nov, statement(book, nov))).toEqual({
      receivables: 650000,
      payables: -80000,
      payroll: 20000,
      gap: 590000
    })
    nov.vouchers.push({
      ...nov.vouchers[0],
      id: 'other',
      entries: [
        { code: '1601', debit: 50000, credit: 0 },
        { code: '1002', debit: 0, credit: 50000, flow: 'investOut' }
      ]
    })
    expect(cashBridge(book, nov, statement(book, nov))).toBeNull()
  })

  it('excludes internal transfers from movement even when multiple cash accounts contribute', () => {
    const book = demoBook('en-US')
    const p = book.periods[1]
    p.vouchers.push({
      ...p.vouchers[0],
      id: 'transfer',
      entries: [
        { code: '1001', debit: 12345, credit: 0, flow: 'transfer' },
        { code: '1002', debit: 0, credit: 12345, flow: 'transfer' }
      ]
    })
    const row = reportRows.cash.find((x) => x.id === 'cashChange')!
    const cash = trace(book, p, 'cash', row, false)
    expect(cash.flatMap((x) => x.entries).some((x) => x.entry.flow === 'transfer')).toBe(false)
    expect(cash.reduce((n, x) => n + x.contribution, 0)).toBe(890000)
  })

  it('exports cents as numeric yuan and protects text fields', () => {
    const data = csv([
      ['项目', '金额'],
      ['=1+1', -12345],
      [' +1', 10],
      ['a,"b"', 0]
    ])
    expect(data).toBe('\uFEFF"项目","金额"\r\n"\'=1+1",-123.45\r\n"\' +1",0.10\r\n"a,""b""",0.00')
  })
})

it('uses posted replacement receipts for both cash statement columns while preserving the full bank ledger', () => {
  let book = demoBook('zh-CN')
  const apply = (command: Command) => {
    const result = execute(book, '2026-11', command)
    if (!result.ok) throw new Error(result.message)
    book = result.book
  }
  const before = book.periods[1].vouchers.find((v) => v.source === 'R03-P')!
  apply({ type: 'correct', id: before.id, reason: '实际收款 3,000 元' })
  const [mirror, replacement] = book.periods[1].vouchers.slice(-2)
  const ids = [mirror.id, replacement.id]
  apply({
    type: 'save',
    id: replacement.id,
    revision: replacement.revision,
    draft: {
      ...replacement,
      entries: replacement.entries.map((e) => ({ ...e, debit: e.debit && 300000, credit: e.credit && 300000 }))
    }
  })
  apply({ type: 'submit', ids })
  apply({ type: 'approve', ids })
  apply({ type: 'post', ids })
  book = finish(book)
  const nov = book.periods[1]
  expect(statement(book, nov)).toMatchObject({ cashIn: 1500000, cashOut: 660000, cashChange: 840000 })
  expect(compareStatement(book, nov, 'cash')).toMatchObject({ cashIn: 1500000, cashOut: 960000, cashChange: 540000 })
  for (const comparison of [false, true]) {
    const sales = reportRows.cash.find((r) => r.id === 'sales')!
    const rows = trace(book, nov, 'cash', sales, comparison)
    const vouchers = rows.flatMap((r) => r.entries.map((e) => e.voucher.id))
    expect(vouchers).toContain(replacement.id)
    expect(vouchers).not.toContain(before.id)
    expect(vouchers).not.toContain(mirror.id)
    expect(rows.reduce((n, r) => n + r.contribution, 0)).toBe(1500000)
    for (const row of reportRows.cash) {
      const expected = comparison ? compareStatement(book, nov, 'cash') : statement(book, nov)
      const lines = trace(book, nov, 'cash', row, comparison)
      expect(lines.reduce((n, r) => n + r.contribution, 0)).toBe(amount(expected, row.id))
    }
  }
  const all = detailLedger(book, nov, '1002').lines.map((r) => r.voucher.id)
  expect(all).toEqual(expect.arrayContaining([before.id, mirror.id, replacement.id]))
})
