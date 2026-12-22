import { totalsFit } from './amount.js'
import { hasValidApproval } from './journal.js'
import { balances, closingEntries, decimal, manualAccount, posted, statement, sum, validateClosing } from './ledger.js'
import { compareStatement, historicalView, periodsTo } from './report-run.js'
import type { Book, Entry, Period } from './types.js'

const review = {
  status: 'unverified',
  basis: '年末结转证据不足或不一致，请林溪核对原凭证和已签发报表，暂不判断金额或是否重复。'
} as const

// Compare both sides and each capped line. Netting opposite transfers would hide duplicates.
function entriesKey(rows: Entry[]) {
  return JSON.stringify(rows.map((r) => JSON.stringify([r.code, r.aux?.trim() ?? '', r.debit, r.credit])).sort())
}

/** Only return aggregate evidence for the selected December. Never expose the posting or approval objects. */
export function yearEndSummary(book: Book, period: Period) {
  if (!period.id.endsWith('-12')) return { status: 'not_applicable', basis: '所选期间不是十二月。' }
  const close = period.closeRun
  const report = period.reportRun
  if (
    !close ||
    !report ||
    period.status !== 'closed' ||
    !period.published ||
    !Number.isSafeInteger(report.version) ||
    report.version < 1 ||
    [close, report].some(
      (run) => run.periodId !== period.id || run.bookId !== book.id || run.entityId !== book.entityId
    ) ||
    report.closeRunId !== close.id ||
    report.chartId !== close.chartId ||
    report.cutoffSeq !== close.cutoffSeq ||
    !close.checks.profit ||
    !close.checks.posted ||
    !close.checks.balance
  )
    return review
  const history = close.history
  const months = periodsTo(book, period)
  if (!history?.length || history.length !== months.length || !Array.isArray(close.closingVoucherIds)) return review
  const issued = new Set<number>()
  let cutoff = 0
  for (const [index, current] of months.entries()) {
    const saved = history[index]
    const records = posted(current)
    if (current.id !== saved.id || records.length !== saved.vouchers.length) return review
    const actual = new Map(records.map((v) => [v.id, v]))
    for (const v of saved.vouchers) {
      const live = actual.get(v.id)
      const sequence = v.postingSeq
      if (
        !live ||
        v.status !== 'posted' ||
        !sequence ||
        !Number.isSafeInteger(sequence) ||
        sequence < 1 ||
        issued.has(sequence) ||
        sequence !== live.postingSeq ||
        v.number !== live.number ||
        v.revision !== live.revision ||
        v.kind !== live.kind ||
        entriesKey(v.entries) !== entriesKey(live.entries)
      )
        return review
      issued.add(sequence)
      cutoff = Math.max(cutoff, sequence)
      actual.delete(v.id)
    }
    if (actual.size) return review
  }
  if (
    cutoff !== close.cutoffSeq ||
    !totalsFit([close.opening, ...history.flatMap((m) => m.vouchers.map((v) => v.entries))])
  )
    return review
  const snapshot = historicalView(book, period)
  const original = posted(period).filter((v) => v.kind === 'closing')
  const transfers = snapshot.period.vouchers.filter((v) => v.kind === 'closing')
  // Finance permits one closing voucher per month. Larger transfers are split into capped lines.
  if (
    transfers.length > 1 ||
    transfers.length !== close.closingVoucherIds.length ||
    transfers.some(
      (v, i) =>
        v.id !== close.closingVoucherIds[i] ||
        !hasValidApproval(snapshot.book, snapshot.period, v) ||
        !!validateClosing(snapshot.book, v.entries, 'zh-CN')
    ) ||
    original.some((v) => !hasValidApproval(book, period, v))
  )
    return review

  // Drop both cached results before recomputing. balances() reads the period from book.periods.
  const month = { ...snapshot.period, reportRun: undefined, closeRun: undefined }
  const without = { ...month, vouchers: month.vouchers.filter((v) => v.kind !== 'closing') }
  if (without.vouchers.some((v) => !v.entries.every(manualAccount))) return review
  const replace = (p: Period) => ({
    ...snapshot.book,
    periods: snapshot.book.periods.map((m) => (m.id === p.id ? p : m))
  })
  const accounting = replace(month)
  const lines = transfers.flatMap((v) => v.entries)
  if (!totalsFit([lines]) || entriesKey(closingEntries(replace(without), without)) !== entriesKey(lines)) return review
  const actual = statement(accounting, month)
  const cumulative = compareStatement(accounting, month, 'income')
  const balancesNow = balances(accounting, month)
  const profit = balancesNow.find((r) => r.account.code === '3103')
  const frozen = close.balances.find((r) => r.account.code === '3103')
  const earnings = balancesNow.find(
    (r) => r.account.code === '3104' && r.account.category === 'equity' && !r.account.aux
  )
  const moved = -sum(lines.filter((r) => r.code === '3104'))
  const debit = lines.reduce((n, r) => n + r.debit, 0)
  const credit = lines.reduce((n, r) => n + r.credit, 0)
  // Each verified pair contributes once per side. Gross monthly turnover can differ from net profit.
  const gross = (annual: boolean) =>
    lines.reduce((n, r) => (r.code !== '3103' && (r.code === '3104') === annual ? n + r.debit + r.credit : n), 0)
  const monthlySide = gross(false)
  const annualSide = gross(true)
  if (
    !profit ||
    !frozen ||
    profit.opening !== frozen.opening ||
    profit.closing !== frozen.closing ||
    profit.debit !== frozen.debit ||
    profit.credit !== frozen.credit ||
    debit !== credit ||
    monthlySide + annualSide !== debit ||
    annualSide !== Math.abs(moved) ||
    (earnings && profit.closing !== 0) ||
    -profit.opening + actual.profit - moved !== -profit.closing ||
    closingEntries(accounting, month).length ||
    report.rows.find((r) => r.id === 'profit')?.comparison !== cumulative.profit ||
    close.comparisons.income.profit !== cumulative.profit ||
    report.comparisons.income.profit !== cumulative.profit ||
    (['profit', 'result', 'equity'] as const).some(
      (id) =>
        close.statement[id] !== actual[id] ||
        report.statement[id] !== actual[id] ||
        report.rows.find((r) => r.id === id)?.current !== actual[id]
    )
  )
    return review
  const totals = {
    period: month.id,
    reportVersion: report.version,
    voucherCount: transfers.length,
    openingProfit: decimal(-profit.opening),
    periodProfit: decimal(actual.profit),
    transferredToRetainedEarnings: decimal(moved),
    closingProfit: decimal(-profit.closing),
    debit: decimal(debit),
    credit: decimal(credit),
    monthlyClosingPerSide: decimal(monthlySide),
    annualTransferPerSide: decimal(annualSide)
  }
  return {
    status: 'verified',
    ...totals,
    reconciliation: yearEndReconciliation(totals),
    basis:
      `${month.id} 月初本年利润余额 ${decimal(-profit.opening)} 元，月末 ${decimal(-profit.closing)} 元。月初余额的科目是本年利润，不能当成年初数或利润分配余额。` +
      (earnings ? '已核对年末转入利润分配的净额，负数为转入亏损。' : '本账无适用利润分配科目，仅核对本月损益结转。') +
      '已签发快照与当期有效结转相符，借贷合计按实际凭证汇总，不代表新增利润。仅限本账期汇总。'
  }
}

/** Describe the verified net changes separately from the actual gross amount on each side. */
export function yearEndReconciliation(totals: {
  period: string
  voucherCount: number
  openingProfit: string
  periodProfit: string
  transferredToRetainedEarnings: string
  closingProfit: string
  debit: string
  credit: string
  monthlyClosingPerSide: string
  annualTransferPerSide: string
}) {
  const t = totals
  const net =
    `${t.period} 月初“本年利润”余额 ${t.openingProfit} 元，加当月利润净额 ${t.periodProfit} 元，` +
    `减年末转入利润分配的净额 ${t.transferredToRetainedEarnings} 元，月末“本年利润”余额 ${t.closingProfit} 元。`
  if (!t.voucherCount) return net + '本期未生成结转凭证，复算无需结转。'
  const gross =
    `同一张结转凭证，逐组核对未发现重复。借方合计 ${t.debit} 元，贷方合计 ${t.credit} 元。` +
    `其中月度损益结转单边发生额 ${t.monthlyClosingPerSide} 元，年末结转单边发生额 ${t.annualTransferPerSide} 元。`
  return net + gross
}
