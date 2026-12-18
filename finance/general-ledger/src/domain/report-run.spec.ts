import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook } from '../simulation/fixtures.js'
import { balances, statement, value } from './ledger.js'
import { compareStatement, historicalView, reportRows, statementRows, trace, trialBalance } from './report-run.js'
import type { Book, Command } from './types.js'

function apply(book: Book, period: string, command: Command, actor?: string) {
  const result = execute(book, period, command, 'zh-CN', actor)
  if (!result.ok) throw new Error(result.message)
  return result.book
}

const oct = '2026-10'
const nov = '2026-11'
const newAccount: Command = { type: 'account', account: { code: '1901', name: '新增资产', category: 'asset' } }

describe('Close and publication snapshots', () => {
  it('pins signed balances, selected accounts and statement scope after adding an account in the following month', () => {
    const book = demoBook('zh-CN')
    const old = book.periods[0]
    const latest = apply(book, nov, newAccount)
    const [october, november] = latest.periods
    const close = october.closeRun!
    const report = october.reportRun!
    expect(close).toMatchObject({ bookId: book.id, entityId: book.entityId, periodId: oct, cutoffSeq: 6 })
    expect(report).toMatchObject({
      closeRunId: close.id,
      chartId: close.chartId,
      cutoffSeq: 6,
      version: 1,
      definitionVersion: 1
    })
    expect(report.bookRevision).toBeGreaterThan(close.bookRevision)
    expect(close.closingVoucherIds).toEqual([old.vouchers.at(-1)!.id])
    expect(close.history).toHaveLength(1)
    expect(close.history[0].vouchers.every((v) => v.postingSeq! <= close.cutoffSeq)).toBe(true)
    expect(Object.values(close.checks).every(Boolean)).toBe(true)
    expect(accountCodes(trialBalance(latest, november))).toContain('1901')
    expect(accountCodes(trialBalance(latest, october))).not.toContain('1901')
    expect(balances(latest, october)).toEqual(balances(book, old))
    expect(statement(latest, october)).toEqual(statement(book, old))
    const row = statementRows(latest, october, 'assets').find((r) => r.id === 'otherAssets')!
    expect(trace(latest, october, 'assets', row, false).map((r) => r.account.code)).not.toContain('1901')
    expect(trace(latest, november, 'assets', row, false).map((r) => r.account.code)).not.toContain('1901')
    const live = statementRows(latest, november, 'assets').find((r) => r.id === 'otherAssets')!
    expect(trace(latest, november, 'assets', live, false).map((r) => r.account.code)).toContain('1901')
    expect(october.reportRun).toEqual(old.reportRun)
  })

  it('uses the frozen chart when publication occurs after a subsequent account change', () => {
    const book = createBook('empty', 'Current Co', 'RMB', false)
    const saved = apply(book, oct, { type: 'opening', entries: [], activate: false })
    const active = apply(saved, oct, { type: 'opening', entries: [], activate: true })
    const closed = apply(active, oct, { type: 'close' }, 'Controller')
    expect(closed.periods[0].reportRun).toBeUndefined()
    expect(closed.periods[0].closeRun).toMatchObject({ closedBy: 'Controller', cutoffSeq: 0 })
    const changed = apply(closed, nov, newAccount)
    const released = apply(changed, oct, { type: 'publish' }, 'Director')
    const p = released.periods[0]
    expect(p.reportRun?.publishedBy).toBe('Director')
    expect(p.reportRun?.rows.some((r) => r.currentSources.some((g) => g.code === '1901'))).toBe(false)
    expect(execute(released, oct, { type: 'publish' }).ok).toBe(false)
    expect(execute(released, oct, { type: 'close' }).ok).toBe(false)
  })

  it('reads signed line values, sources and labels without using a revised catalog or formula', () => {
    const book = demoBook('zh-CN')
    const p = book.periods[0]
    const original = reportRows.assets
    const mutable = book.accounts.find((a) => a.code === '1122')!
    mutable.name = 'Changed after publication'
    mutable.category = 'income'
    book.opening[0].debit = 0
    p.vouchers[0].entries[0].debit = 1
    try {
      reportRows.assets = original
        .filter((r) => r.id !== 'ar')
        .map((r) => ({ ...r, factor: -1, accounts: () => false }))
      const rows = statementRows(book, p, 'assets')
      const row = rows.find((r) => r.id === 'ar')!
      expect(row).toMatchObject({ current: 1200000, comparison: 0, factor: 1 })
      const [ar] = trace(book, p, 'assets', row, false)
      expect(ar.account.name).toBe('应收账款')
      expect(ar.entries.map((r) => r.entry.debit)).toEqual([700000, 500000])
      expect(statement(book, p)).toMatchObject({ ar: 1200000, bank: 4700000 })
      expect(compareStatement(book, p, 'assets').bank).toBe(5000000)
      expect(historicalView(book, p).book.opening[0].debit).toBe(5000000)
    } finally {
      reportRows.assets = original
    }
  })

  it('reconciles both columns of every signed row with the indexed opening and voucher sources after serialization', () => {
    let book = apply(demoBook('zh-CN'), nov, { type: 'closing' })
    const ids = [book.periods[1].vouchers.at(-1)!.id]
    book = apply(book, nov, { type: 'approve', ids })
    book = apply(book, nov, { type: 'post', ids })
    book = apply(book, nov, { type: 'close' })
    book = apply(book, nov, { type: 'publish' })
    const restored: Book = JSON.parse(JSON.stringify(book))
    expect(restored.periods[1].closeRun?.cutoffSeq).toBe(17)
    for (const p of restored.periods) {
      const close = p.closeRun!
      const report = p.reportRun!
      expect(close.history.every((m) => !('closeRun' in m) && !('reportRun' in m))).toBe(true)
      expect(report.rows.length).toBeGreaterThan(30)
      const vouchers = new Map(close.history.flatMap((m) => m.vouchers.map((v) => [v.id, v] as const)))
      for (const row of report.rows) {
        for (const comparison of [false, true]) {
          const expected = comparison ? row.comparison : row.current
          const groups = comparison ? row.comparisonSources : row.currentSources
          const total = groups.reduce((sum, g) => {
            const contributions = g.sources.reduce((n, x) => {
              const source = x.kind === 'opening' ? close.opening[x.index] : vouchers.get(x.voucherId)!.entries[x.index]
              expect(source.code).toBe(g.code)
              expect(value(source) * row.factor).toBe(x.contribution)
              return n + x.contribution
            }, 0)
            expect(contributions - g.contribution).toBe(0)
            return sum + contributions
          }, 0)
          expect(total).toBe(expected)
        }
      }
    }
  })
})

function accountCodes(rows: { account: { code: string } }[]) {
  return rows.map((row) => row.account.code)
}
