import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { groupMovements, management, rangeStart } from './management.js'

describe('Management report evidence', () => {
  it('bounds calendar quarters and years, keeps actual month coverage and carries no prior-year flows', () => {
    expect(rangeStart('2026-11', 'quarter')).toBe('2026-10')
    expect(rangeStart('2027-02', 'quarter')).toBe('2027-01')
    expect(rangeStart('2027-06', 'quarter')).toBe('2027-04')
    expect(rangeStart('2027-09', 'year')).toBe('2027-01')
    const b = demoBook('zh-CN')
    expect(management(b, b.periods[1], 'year')).toMatchObject({ start: '2026-10', end: '2026-11', partial: true })
    expect(management(b, b.periods[1], 'month')).toMatchObject({
      start: '2026-11',
      profit: 300000,
      openingEquity: 5300000,
      equity: 5600000
    })
  })
  it('excludes closing entries only from profit, handles corrections and ties quarter totals to monthly results', () => {
    const book = demoBook('zh-CN')
    const r = management(book, book.periods[1], 'quarter')
    expect(r).toMatchObject({
      partial: false,
      income: 2100000,
      expense: 1300000,
      profit: 800000,
      cash: 590000,
      openingEquity: 4800000,
      equity: 5600000
    })
    expect(r.debit).toBe(r.credit)
    expect(r.months.map((m) => m.profit)).toEqual([500000, 300000])
    expect(r.months.map((m) => m.equityChange)).toEqual([500000, 300000])
    expect(r.lines.some((l) => l.voucher.kind === 'closing' && l.profit === 0)).toBe(true)
    expect(groupMovements(r.lines, 'voucher')).toHaveLength(16)
    const [assigned, unassigned] = [...groupMovements(r.lines, 'department')].sort(
      (a, b) => a.totals.profit - b.totals.profit
    )
    expect(assigned.totals.profit).toBe(-820000)
    expect(assigned.totals.profit + unassigned.totals.profit).toBe(r.profit)
    expect(assigned.monthly.get('2026-11')?.profit).toBe(-420000)
  })
  it('uses closed evidence and ignores later edits, future dates and unposted drafts', () => {
    const b = demoBook('zh-CN')
    const before = management(b, b.periods[0], 'month')
    b.periods[0].vouchers[0].entries[0].debit = 900
    b.accounts.find((a) => a.code === '5001')!.name = 'Renamed'
    expect(management(b, b.periods[0], 'month')).toEqual(before)
    const original = demoBook('zh-CN')
    const result = execute(original, '2026-11', {
      type: 'save',
      draft: {
        date: '2026-11-30',
        summary: 'draft',
        evidence: 'test',
        entries: [
          { code: '1221', debit: 100, credit: 0 },
          { code: '5001', debit: 0, credit: 100 }
        ]
      }
    })
    if (!result.ok) throw Error(result.message)
    expect(management(result.book, result.book.periods[1], 'year').income).toBe(2100000)
    const next = { ...original.periods[1], status: 'future' as const }
    expect(management(original, next, 'quarter').lines).toHaveLength(0)
  })
  it('keeps identical auxiliary names separate by type and account and always reconciles row sums', () => {
    const b = demoBook('zh-CN')
    const r = management(b, b.periods[1], 'quarter')
    const rows = r.lines.filter((l) => l.account.aux).map((l) => ({ ...l, entry: { ...l.entry, aux: 'Same' } }))
    expect(groupMovements(rows, 'auxiliary')).toHaveLength(3)
    for (const axis of ['account', 'accountAux', 'auxiliary', 'voucher', 'department'] as const) {
      const groups = groupMovements(r.lines, axis)
      expect(groups.reduce((s, g) => s + g.totals.profit, 0)).toBe(r.profit)
      expect(groups.reduce((s, g) => s + g.lines.length, 0)).toBe(r.lines.length)
    }
  })
})
