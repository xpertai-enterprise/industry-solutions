import type { Account, Book, Period } from './types.js'

export type AccountingEntity = Readonly<{ id: string; name: string }>
export type BookDefinition = Readonly<{
  entity: AccountingEntity
  id: string
  name: string
  periods: readonly string[]
  chart: readonly Account[]
}>

/** Dates are calendar dates, independent of the browser or server time zone. */
export function monthEnd(period: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period)) throw new RangeError('Invalid accounting period')
  const [year, month] = period.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

export function accountingMonths(start: string, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 120) throw new RangeError('Choose one to 120 periods')
  monthEnd(start)
  const [year, month] = start.split('-').map(Number)
  if (year * 12 + month + count - 1 > 120000) throw new RangeError('Calendar outside supported years')
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0, 7))
}
export function establish(def: BookDefinition, supervisor: string): Book {
  if (![def.id, def.name, def.entity.name, def.entity.id, supervisor].every((s) => s.trim() && s === s.trim()))
    throw new RangeError('Invalid book or entity')
  if (!def.periods.length) throw new RangeError('An accounting calendar is required')
  const periods = def.periods.map((id, i): Period => {
    monthEnd(id)
    if (i > 0) {
      const prior = monthEnd(def.periods[i - 1])
      if (Date.parse(id + '-01') - Date.parse(prior) !== 86400000) throw new RangeError('Periods must be contiguous')
    }
    return { id, status: i === 0 ? 'open' : 'future', published: false, sources: [], vouchers: [] }
  })
  const codes = new Set<string>()
  for (const a of def.chart) {
    if (codes.has(a.code) || !/^\d{4,8}$/.test(a.code) || !a.name.trim() || (a.cash && a.category !== 'asset'))
      throw new RangeError('Invalid or duplicate account')
    codes.add(a.code)
  }
  if (!def.chart.some((a) => a.code === '3103' && a.category === 'equity' && !a.aux))
    throw new RangeError('Profit closing account 3103 is required')
  const period = periods[0].id
  return {
    entityId: def.entity.id,
    id: def.id,
    company: def.entity.name,
    name: def.name,
    revision: 0,
    currency: 'CNY',
    sample: false,
    active: false,
    opening: [],
    accounts: def.chart.map((a) => ({ ...a })),
    periods,
    logs: [
      {
        period,
        date: period + '-01',
        actor: supervisor,
        action: 'establish',
        detail: def.entity.name + ' · ' + def.name
      }
    ]
  }
}
