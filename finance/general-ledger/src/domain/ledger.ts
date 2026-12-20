import { Cny, isOneSided, totalsFit, MAX_LINE_FEN } from './amount.js'
import { cashLinksReady } from './cash-links.js'
import type { Account, Balance, Book, Draft, Entry, Flow, Locale, Period, Statement, Voucher } from './types.js'

export const flowNames: Record<Flow, [string, string]> = {
  sales: ['销售收款', 'Customer receipts'],
  vendor: ['采购付款', 'Supplier payments'],
  staff: ['职工薪酬', 'Staff costs'],
  otherIn: ['其他经营流入', 'Other operating inflows'],
  otherOut: ['其他经营流出', 'Other operating outflows'],
  investIn: ['投资流入', 'Investing inflows'],
  investOut: ['投资流出', 'Investing outflows'],
  financeIn: ['筹资流入', 'Financing inflows'],
  financeOut: ['筹资流出', 'Financing outflows'],
  transfer: ['内部划转', 'Transfers']
}
export const value = (entry: Entry) => entry.debit - entry.credit
export const sum = (rows: Entry[]) => rows.reduce((t, r) => t + value(r), 0)
export const decimal = (fen: number) => Cny.of(fen).decimal()
export const money = (fen: number) =>
  Number.isSafeInteger(fen) ? (fen < 0 ? '−' : '') + '¥' + Cny.of(Math.abs(fen)).decimal(true) : '—'
export const parseAmount = (text: string) => Cny.parseEntry(text)?.fen ?? null
export const posted = (p: Period) => p.vouchers.filter((v) => v.status === 'posted')
export const profitAccount = (a: Account) => a.category === 'expense' || a.category === 'income'
export const side = (amount: number) => ({ debit: Math.max(0, amount), credit: Math.max(0, -amount) })
export const manualAccount = (account: Pick<Account, 'code'>) => account.code !== '3103'
export const closingOnlyMessage = (locale: Locale) =>
  locale === 'en-US'
    ? 'Account 3103 is reserved for opening balances and system closing entries.'
    : '3103 本年利润仅用于启用期初和系统损益结转。'
export function validEntries(book: Book, entries: Entry[], locale: Locale, opening = false) {
  return checkEntries(book, entries, locale, opening ? 'opening' : 'manual')
}
export function validateClosing(book: Book, entries: Entry[], locale: Locale) {
  return checkEntries(book, entries, locale, 'closing')
}
function checkEntries(book: Book, entries: Entry[], locale: Locale, mode: 'opening' | 'manual' | 'closing') {
  const opening = mode === 'opening'
  const t = (zh: string, en: string) => (locale === 'en-US' ? en : zh)
  if (!opening && entries.length < 2) return t('至少需要两行分录', 'Enter at least two lines')
  for (const [idx, line] of entries.entries()) {
    const err = (zh: string, en: string) => t('第 ' + (idx + 1) + ' 行 · ' + zh, 'Row ' + (idx + 1) + ' · ' + en)
    const a = book.accounts.find((a) => a.code === line.code)
    if (!a) return err('请选择有效科目', 'Choose an account')
    if (mode === 'manual' && !manualAccount(a)) return closingOnlyMessage(locale)
    if (!isOneSided(line)) return err('借贷只能有一方为正数', 'Enter a positive debit or credit')
    if (a.aux && !line.aux?.trim()) return err('请填写辅助核算对象', 'Enter an auxiliary dimension')
    if (opening && profitAccount(a)) return err('损益科目不能直接带入本月期初', 'P&L accounts must open at zero')
    if (!opening && a.cash) {
      if (!line.flow || !Object.hasOwn(flowNames, line.flow)) return err('请指定现金流项目', 'Choose a cash flow item')
      if (
        line.flow !== 'transfer' &&
        ['sales', 'otherIn', 'investIn', 'financeIn'].includes(line.flow) !== line.debit > 0
      )
        return err('请核对现金流项目方向', 'Cash flow direction mismatch')
    }
  }
  if (!totalsFit([entries])) return t('借贷合计超过精确金额范围', 'Totals exceed the exact amount range')
  if (
    !opening &&
    sum(entries.filter((r) => r.flow === 'transfer' && book.accounts.some((a) => a.code === r.code && a.cash))) !== 0
  )
    return t('内部划转的资金借贷必须相等', 'Transfers must balance')
  if (sum(entries) !== 0) return t('借贷相差 ', 'Difference ') + money(Math.abs(sum(entries)))
  return ''
}
export function validateDraftExtras(draft: Draft, locale: Locale): string {
  const { attachmentCount, note } = draft
  if (
    attachmentCount !== undefined &&
    (!Number.isInteger(attachmentCount) || attachmentCount < 0 || attachmentCount > 9999)
  )
    return locale === 'en-US' ? 'Enter a whole attachment count from 0 to 9999' : '附件张数须为 0–9999 的整数'
  if (note !== undefined && (typeof note !== 'string' || note.length > 2000 || note.includes('\0')))
    return locale === 'en-US' ? 'Enter a valid note of at most 2000 characters' : '备注内容无效或超过 2000 字'
  return ''
}
export function validate(book: Book, period: Period, draft: Draft, locale: Locale): string {
  const extrasError = validateDraftExtras(draft, locale)
  if (extrasError) return extrasError
  const en = locale === 'en-US'
  if (!draft.summary.trim()) return en ? 'Enter a summary' : '请填写凭证摘要'
  if (!draft.evidence.trim()) return en ? 'Provide evidence or a business explanation' : '请登记原件或业务依据'
  if (
    !draft.date.startsWith(period.id + '-') ||
    !/^\d{4}-\d\d-\d\d$/.test(draft.date) ||
    !Number.isFinite(Date.parse(draft.date)) ||
    new Date(draft.date).toISOString().slice(0, 10) !== draft.date
  )
    return en ? 'Check posting date and period' : '记账日期不在当前会计期间'
  // Only an existing closing voucher issued by the period-end command may use the reserved account.
  const closing = period.vouchers.some((v) => v === draft && v.kind === 'closing')
  return checkEntries(book, draft.entries, locale, closing ? 'closing' : 'manual')
}
export function balances(book: Book, period: Period): Balance[] {
  if (period.closeRun) {
    return period.closeRun.balances.map(({ account, opening, debit, credit, closing }) => ({
      account: { ...account },
      opening,
      debit,
      credit,
      closing
    }))
  }
  const rows = book.accounts.map((account) => ({ account, opening: 0, debit: 0, credit: 0, closing: 0 }))
  const map = new Map(rows.map((x) => [x.account.code, x]))
  function add(entries: Entry[], prior: boolean) {
    for (const r of entries) {
      const dest = map.get(r.code)
      if (!dest) throw Error('Unknown account ' + r.code)
      if (prior) dest.opening += value(r)
      else {
        dest.debit += r.debit
        dest.credit += r.credit
      }
      dest.closing += value(r)
    }
  }
  if (book.active) add(book.opening, true)
  for (const p of book.periods)
    if (p.id <= period.id) for (const voucher of posted(p)) add(voucher.entries, p.id < period.id)
  return rows
}
// An accounting correction reverses the record, not the underlying payment. Only retire
// the original and the reversal together once a complete, matching pair has posted.
export function cashVouchers(period: Period) {
  const vouchers = posted(period)
  const byId = new Map(vouchers.map((v) => [v.id, v]))
  const groups = new Map<string, Voucher[]>()
  for (const v of vouchers) {
    if (!v.corrects) continue
    const group = groups.get(v.corrects) ?? []
    group.push(v)
    groups.set(v.corrects, group)
  }
  const retired = new Set<string>()
  for (const [id, group] of groups) {
    const original = byId.get(id)
    const reversal = group.find((v) => v.kind === 'reversal')
    if (
      original &&
      reversal &&
      group.length === 2 &&
      group.some((v) => v.kind === 'replacement') &&
      matchesReversal(original, reversal)
    ) {
      retired.add(id)
      retired.add(reversal.id)
    }
  }
  return vouchers
    .filter((v) => v.kind !== 'closing' && !retired.has(v.id))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || (a.number ?? a.id).localeCompare(b.number ?? b.id, 'en', { numeric: true })
    )
}
export function cashFlowLines(book: Book, period: Period) {
  const cash = new Set(cashAccounts(book))
  return cashVouchers(period).flatMap((voucher) =>
    voucher.entries.flatMap((entry, index) =>
      cash.has(entry.code) && entry.flow && entry.flow !== 'transfer'
        ? [{ voucher, entry, index, flow: entry.flow }]
        : []
    )
  )
}

export function statement(book: Book, period: Period): Statement {
  const frozen = period.reportRun?.statement ?? period.closeRun?.statement
  if (frozen) return structuredClone(frozen)
  const rows = balances(book, period)
  const end = (code: string) => rows.find((r) => r.account.code === code)?.closing ?? 0
  const group = (category: Account['category']) =>
    rows.filter((r) => r.account.category === category).reduce((a, b) => a + b.closing, 0)
  const bankRows = rows.filter((x) => x.account.cash)
  const bank = bankRows.reduce((n, r) => n + r.closing, 0),
    bankOpening = bankRows.reduce((n, r) => n + r.opening, 0)
  const ar = end('1122'),
    ap = -end('2202'),
    payroll = -end('2211'),
    capital = -end('3001')
  const assets = group('asset'),
    liabilities = -group('liability')
  const income = new Map<string, number>()
  const flows: Record<Flow, number> = {
    sales: 0,
    vendor: 0,
    staff: 0,
    otherIn: 0,
    otherOut: 0,
    investIn: 0,
    investOut: 0,
    financeIn: 0,
    financeOut: 0,
    transfer: 0
  }
  let cashIn = 0,
    cashOut = 0
  for (const { entry, flow } of cashFlowLines(book, period)) {
    flows[flow] += value(entry)
    cashIn += entry.debit
    cashOut += entry.credit
  }
  for (const v of posted(period)) {
    if (v.kind === 'closing') continue
    for (const line of v.entries) {
      const a = book.accounts.find((a) => a.code === line.code)!
      if (profitAccount(a)) income.set(line.code, (income.get(line.code) ?? 0) + value(line))
    }
  }
  const profitGroup = (category: Account['category']) =>
    book.accounts.filter((a) => a.category === category).reduce((n, a) => n + (income.get(a.code) ?? 0), 0)
  const revenue = -(income.get('5001') ?? 0),
    cost = income.get('5401') ?? 0,
    admin = income.get('5602') ?? 0
  const otherIncome = -profitGroup('income') - revenue,
    otherExpenses = profitGroup('expense') - cost - admin
  const profit = revenue + otherIncome - cost - admin - otherExpenses
  const yetToClose = -group('income') - group('expense')
  const result = -end('3103') + yetToClose
  const equity = -group('equity') + yetToClose
  return {
    bank,
    ar,
    ap,
    payroll,
    capital,
    result,
    revenue,
    cost,
    admin,
    profit,
    assets,
    liabilities,
    equity,
    cashIn,
    cashOut,
    cashChange: cashIn - cashOut,
    bankOpening,
    flows,
    otherAssets: assets - bank - ar,
    otherLiabilities: liabilities - ap - payroll,
    otherEquity: equity - capital - result,
    otherIncome,
    otherExpenses
  }
}

export function closingEntries(book: Book, p: Period): Entry[] {
  const lines: Entry[] = []
  for (const r of balances(book, p)) {
    if (!profitAccount(r.account)) continue
    const totals = new Map<string, number>()
    for (const v of posted(p))
      for (const line of v.entries) {
        if (line.code !== r.account.code) continue
        const key = line.aux?.trim() ?? ''
        totals.set(key, (totals.get(key) ?? 0) + value(line))
      }
    for (const [aux, n] of totals) {
      for (let left = Math.abs(n); left > 0; ) {
        const chunk = Math.min(left, MAX_LINE_FEN)
        const amount = Math.sign(n) * chunk
        lines.push({ code: r.account.code, aux: aux || undefined, ...side(-amount) }, { code: '3103', ...side(amount) })
        left -= chunk
      }
    }
  }
  // Under the included December year-end policy, roll total profit into retained earnings.
  if (p.id.endsWith('-12') && book.accounts.some((a) => a.code === '3104' && a.category === 'equity' && !a.aux)) {
    const current = balances(book, p).find((r) => r.account.code === '3103')?.closing ?? 0
    const total = current + sum(lines.filter((e) => e.code === '3103'))
    for (let left = Math.abs(total); left > 0; ) {
      const chunk = Math.min(left, MAX_LINE_FEN)
      const signed = Math.sign(total) * chunk
      lines.push({ code: '3103', ...side(-signed) }, { code: '3104', ...side(signed) })
      left -= chunk
    }
  }
  return lines
}
export const cashAccounts = (b: Book) => b.accounts.filter((a) => a.cash).map((a) => a.code)
export function matchesReversal(origin: Voucher, mirror: Voucher) {
  const key = (r: Entry, invert: boolean) =>
    JSON.stringify([r.code, r.aux?.trim() ?? '', invert ? r.credit : r.debit, invert ? r.debit : r.credit])
  const reference = origin.entries.map((r) => key(r, true)).sort()
  const actual = mirror.entries.map((r) => key(r, false)).sort()
  return actual.length === reference.length && actual.every((row, i) => row === reference[i])
}
export function validCorrections(p: Period) {
  return p.vouchers
    .filter((v) => v.kind === 'reversal' || v.kind === 'replacement')
    .every((f) => {
      const original = p.vouchers.find((v) => v.id === f.corrects)
      const group = p.vouchers.filter((v) => v.corrects === f.corrects)
      const reversal = group.find((v) => v.kind === 'reversal')
      return (
        !!original &&
        !!reversal &&
        group.length === 2 &&
        group.some((v) => v.kind === 'replacement') &&
        matchesReversal(original, reversal)
      )
    })
}
import { bankingSummary } from './banking.js'
import { subledgerSummary } from './subledger.js'
import { payrollPending } from './payroll.js'
import { operationsReady } from './operations.js'
export function checkPeriod(book: Book, p: Period) {
  const s = statement(book, p)
  const open = p.vouchers.filter((v) => v.status !== 'posted')
  const missing = p.sources.filter((src) => !p.vouchers.some((v) => v.source === src.id))
  const remaining = closingEntries(book, p)
  const locked = p.vouchers.some((v) => v.kind === 'closing')
  // Opening is debit-positive. Include unclosed P&L in the current result until transfer.
  const broughtForward = balances(book, p).find((r) => r.account.code === '3103')?.opening ?? 0
  const annualTransfer = sum(
    posted(p)
      .filter((v) => v.kind === 'closing')
      .flatMap((v) => v.entries.filter((e) => e.code === '3104'))
  )
  const profitGap = s.result + broughtForward - s.profit - annualTransfer
  const reservedUsed = posted(p).some((v) => v.kind !== 'closing' && !v.entries.every(manualAccount))
  const checks = {
    active: book.active && p.status !== 'future',
    sources: missing.length === 0,
    posted: !open.length,
    balance: s.assets === s.liabilities + s.equity,
    cash: s.bank - s.bankOpening === s.cashChange,
    cashbook: cashLinksReady(book, p),
    banking: !book.banking || bankingSummary(book, p).ready,
    subledger:
      (!book.subledger || subledgerSummary(book, p).ready) &&
      !payrollPending(book, p) &&
      !book.pendingPayroll?.includes(p.id),
    operations: !book.operations || operationsReady(book, p),
    profit: profitGap === 0 && !reservedUsed,
    corrections: validCorrections(p)
  }
  const ready = Object.values(checks).every(Boolean)
  return {
    checks,
    missing,
    open,
    remaining,
    locked,
    ready,
    profitGap,
    reservedUsed,
    canClose: ready && remaining.length === 0 && p.status === 'open'
  }
}
export const waiting = (v: Voucher) => v.status === 'pending' || v.status === 'approved'
