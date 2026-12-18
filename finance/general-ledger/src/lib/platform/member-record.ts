import type { Book } from '../../domain/types.js'
import { cashbook } from '../../domain/cashbook.js'
import { money, statement } from '../../domain/ledger.js'
import { statementRows } from '../../domain/report-run.js'
import { exposures } from '../../domain/receivables.js'
import type { Selection } from '../session.js'

type Label = [zh: string, en: string]
export type MemberRecord = {
  company: string
  book: string
  period: string
  version: number
  queried: number
  title: Label
  columns: Label[]
  rows: string[][]
}

// Members can inspect one current record from a verified reference, never the mutable book or its command history.
export function memberRecord(books: Book[], ref?: Selection | null): MemberRecord | null {
  const b = books.find((x) => x.id === ref?.bookId)
  const p = b?.periods.find((x) => x.id === ref?.period)
  if (!ref || !b || !p || b.revision < ref.revision) return null
  const base = { company: b.company, book: b.name, period: p.id, version: b.revision, queried: ref.revision }
  if (ref.kind === 'cashbook') {
    const account = b.accounts.find((a) => a.cash && a.code === ref.focus)
    if (!account || !b.active || p.status === 'future') return null
    const c = cashbook(b, p, account.code)
    return {
      ...base,
      title: ['资金日记账 · ' + account.code, 'Cashbook · ' + account.code],
      columns: [
        ['期初', 'Opening'],
        ['收入', 'In'],
        ['支出', 'Out'],
        ['登记余额', 'Register'],
        ['已记账余额', 'Ledger'],
        ['差额', 'Difference']
      ],
      rows: [[c.opening, c.income, c.expense, c.closing, c.postedClosing, c.difference].map((n) => money(n))]
    }
  }
  if (ref.kind === 'voucher') {
    const v = p.vouchers.find((x) => x.id === ref.focus && x.status === 'posted')
    if (!v) return null
    const id = [v.number, v.source, v.date].filter(Boolean).join(' · ')
    return {
      ...base,
      title: [id, id],
      columns: [
        ['科目', 'Account'],
        ['辅助核算', 'Dimension'],
        ['借方', 'Debit'],
        ['贷方', 'Credit']
      ],
      rows: v.entries.map((line) => [
        line.code + ' ' + (b.accounts.find((a) => a.code === line.code)?.name ?? ''),
        line.aux ?? '—',
        money(line.debit),
        money(line.credit)
      ])
    }
  }
  if (ref.kind === 'receivables')
    return {
      ...base,
      title: ['未清应收', 'Open receivables'],
      columns: [
        ['客户', 'Customer'],
        ['期初', 'Opening'],
        ['借方', 'Debit'],
        ['贷方', 'Credit'],
        ['期末', 'Closing']
      ],
      rows: exposures(b, p).map((x) => [
        x.customer,
        money(x.opening),
        money(x.debit),
        money(x.credit),
        money(x.balance)
      ])
    }
  const s = statement(b, p)
  const op = statementRows(b, p, 'cash').find((r) => r.id === 'operating')!.current
  const measures: [string, string, number][] =
    ref.kind === 'cash'
      ? [
          ['期初资金', 'Opening funds', s.bankOpening],
          ['经营现金净额', 'Net operating cash', op],
          ['资金净变动', 'Change in funds', s.cashChange],
          ['期末资金', 'Closing funds', s.bank]
        ]
      : ref.kind === 'profit'
        ? [
            ['主营收入', 'Revenue', s.revenue],
            ['主营成本', 'Cost', s.cost],
            ['管理费用', 'Administration', s.admin],
            ['其他净收益', 'Other net income', s.otherIncome - s.otherExpenses],
            ['净利润', 'Net profit', s.profit]
          ]
        : [
            ['资产', 'Assets', s.assets],
            ['负债', 'Liabilities', s.liabilities],
            ['所有者权益', 'Equity', s.equity],
            ['净利润', 'Profit', s.profit],
            ['经营现金净额', 'Net operating cash', op]
          ]
  return {
    ...base,
    title:
      ref.kind === 'cash'
        ? ['现金流量表', 'Cash flows']
        : ref.kind === 'profit'
          ? ['利润表', 'Income statement']
          : ['报表摘要', 'Statements'],
    columns: [
      ['项目', 'Metric'],
      ['本期', 'Current period']
    ],
    rows: measures.map(([zh, en, n]) => [zh + ' · ' + en, money(n)])
  }
}
