import { balances, decimal, statement } from '../domain/ledger.js'
import { amount, compareStatement, periodsTo, type Selection } from '../domain/report-run.js'
import { yearEndSummary } from '../domain/year-end-summary.js'
import type { Book, Period } from '../domain/types.js'

export function overviewHint(analyst: boolean) {
  const limits = analyst
    ? '经营分析可直接查 overview，内含上期对比、分月成本、累计和年末核算依据。已选月份的上月数据看 previous，无需切换月份。区分应收余额与月增额，不能推断收款归属。按 versionBasis 区分报表签发版与账簿修订号。比较资金时同时报告余额和占比变化。年末凭证按 reconciliation 说明两组金额及每边合计，不猜测其他构成。引用来源只列 citeAs 和 versionBasis，禁止输出 book.ref、查询参数或字段名。建议与正式安排分开，未核实正式期限时请说明。'
    : ''
  return (
    limits +
    'posted 表示已记账凭证张数。overview 的 current/previous 分别列本期和上期主营成本 coreCost、销售收款 salesReceipts、经营现金净额 operatingCashFlow 和货币资金占资产百分比 cashShareOfAssetsPercent。' +
    'comparison.cashChange 是现金余额变动额，cashShareChangePoints 是占比变动百分点。sinceActivation 含启用累计与分月成本和利润。yearEnd 仅 verified 时可依据实际年结汇总核对转入利润分配净额和借贷合计。'
  )
}

// Round only at display time. A difference of already rounded percentages loses a basis point.
function percentage(cash: number, assets: number, oldCash = 0, oldAssets = 1) {
  if (!assets || !oldAssets) return null
  const numerator = (BigInt(cash) * BigInt(oldAssets) - BigInt(oldCash) * BigInt(assets)) * 10000n
  const divisor = BigInt(assets) * BigInt(oldAssets)
  const abs = (n: bigint) => (n < 0n ? -n : n)
  const points = (abs(numerator) + abs(divisor) / 2n) / abs(divisor)
  const sign = points !== 0n && numerator * divisor < 0n ? '-' : ''
  return sign + (points / 100n).toString() + '.' + (points % 100n).toString().padStart(2, '0')
}

// Signed aggregates carry no allocation, cash restriction or payment schedule evidence.
// An unrelated due date (for example a follow-up deadline) cannot qualify these balances.
const settlementLimit = '未核对逐笔核销，无法区分收款对应前期还是当期。'
const cashLimit = '可用金额及偿付能力未知。'
const maturityLimit = '到期日、逾期情况未知。'
export const receivablesScope = '全账客户应收净额，账龄及逾期未知。'

export function movementLimit(account: string) {
  return account === '1122' ? '净变动不能证明当期未收额或收款归属。' : '余额无从确认实际付款。' + maturityLimit
}

export function metricScope(read: {
  metric: string
  basis: Selection['basis']
  column: 'current' | 'opening' | 'closing' | 'since_activation'
  period: string
  from?: string
}) {
  const { period, metric, basis, column, from } = read
  // A row defines the calculation, but the selected column determines which date to report.
  let scope: string
  if (column === 'since_activation' && basis === 'opening') scope = `累计区间起点余额，取启用月 ${from} 期初数。`
  else if (column === 'since_activation' && basis === 'closing') scope = `累计区间终点余额，取 ${period} 期末数。`
  else if (column === 'opening') scope = `${period} 本期期初余额。basis 是报表行定义，所选列为期初。`
  else if (basis === 'opening') scope = `${period} 本期期初余额。`
  else if (column === 'closing') scope = `${period} 本期末余额。`
  else if (column === 'since_activation') scope = `启用月 ${from} 至 ${period} 累计发生额。`
  else scope = `${period} 本期发生额。`

  if (metric === 'bank' || metric === 'bankOpening') return scope + cashLimit
  if (metric === 'ap' || metric === 'payroll') return scope + maturityLimit
  if (metric === 'ar') return scope + settlementLimit + maturityLimit
  if (metric === 'sales' || metric === 'operating') return scope + settlementLimit
  if (metric === 'cost' && column === 'current')
    return `本期发生额仅为 ${period} 的主营成本，其他月成本以概览分月数据为准。`
  return scope
}

type WindowMonth = { period: string; coreCost: string | null }
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5))

/** Only count consecutive, known zeroes back from the selected month, never across a gap. */
function zeroCostWindow(from: string, to: string, months: WindowMonth[]) {
  let count = 0
  let incomplete = false
  for (let i = months.length - 1; i >= 0; i--) {
    const { period, coreCost } = months[i]
    if (monthIndex(period) !== monthIndex(to) - count || coreCost == null) {
      incomplete = true
      break
    }
    if (coreCost !== '0.00') break
    count++
  }
  if (!count) return incomplete ? '所选月成本缺失，连续期数待核。' : '所选月主营成本非零。'
  const first = months[months.length - count].period
  const bounded = incomplete || (count === months.length && first !== from)
  return `${first} 至 ${to} 主营成本${bounded ? '至少' : ''}连续 ${count} 个月为零。`
}

export function activationBasis(range: { from: string; to: string; months: WindowMonth[] }) {
  const { from, to, months } = range
  const cumulative = `启用累计区间为 ${from} 至 ${to}。`
  if (!months.length) return cumulative + '无可核实的分月数据。'
  const costs = months.map((m) => m.period + ' ' + (m.coreCost ?? '未知')).join('、')
  return (
    cumulative +
    `分月窗口为 ${months[0].period} 至 ${months[months.length - 1].period}，主营成本（元）为 ${costs}。` +
    zeroCostWindow(from, to, months) +
    '账面为零不能证明无业务或漏记。'
  )
}

type MonthFigures = ReturnType<typeof overview>
export function comparisonBasis(input: {
  current: MonthFigures
  previous: MonthFigures
  comparison: { cashShareChangePoints: string | null; receivablesChange: string }
}) {
  const {
    current,
    previous,
    comparison: { cashShareChangePoints: delta, receivablesChange }
  } = input
  const cash = `${previous.period} 至 ${current.period} 期末货币资金从 ${previous.closingCash} 元到 ${current.closingCash} 元，`
  const ratio =
    delta == null
      ? '资产为零，货币资金占比不可比。'
      : `占总资产比例从 ${previous.cashShareOfAssetsPercent}% 到 ${current.cashShareOfAssetsPercent}%，按原数计算变动 ${delta} 个百分点。`
  return cash + ratio + `两期末应收余额净变动 ${receivablesChange} 元，收款归属与当期未收额未知。`
}

export function overviewBasis(current: MonthFigures) {
  const residual =
    current.cashBridgeResidual === '0.00'
      ? '上述余额调整可解释本期差额。'
      : `余额调整后尚有 ${current.cashBridgeResidual} 元未解释，原因待核。`
  const change = current.workingCapitalAdjustments.find((r) => r.account === '1122')?.change
  const receivables = change == null ? '应收变动待核。' : `应收净变动 ${change} 元，不能据此确定当期未收额。`
  return (
    `${current.period} 经营现金净额减利润为 ${current.operatingLessProfit} 元，营运资金调整为 ${current.workingCapitalNetAdjustment} 元。` +
    residual +
    receivables +
    settlementLimit +
    '明细借正贷负，负债报表按贷方为正。已记账，利润剔除结转，现金流剔除内部划转和已更正的原始及冲回分录。' +
    '货币资金为账面余额。' +
    cashLimit +
    '下期正式安排及期限未核实。'
  )
}

function overview(book: Book, period: Period) {
  const p = statement(book, period)
  const operating = amount(p, 'operating')
  const movements = balances(book, period).filter((r) => ['1122', '2202', '2211'].includes(r.account.code))
  // Trial balances are debit-positive. The explicit opening, closing and cash-effect fields
  // keep a model from silently replacing an adjacent-period bridge with an income estimate.
  const changes = movements.map((r) => {
    const change = r.closing - r.opening
    const receivable = r.account.code === '1122'
    const adjustment = -change
    return {
      account: r.account.code,
      opening: decimal(r.opening),
      closing: decimal(r.closing),
      change: decimal(change),
      adjustment: decimal(adjustment),
      cashEffect: decimal(adjustment),
      basis: receivable ? '应收借方余额期初减期末' : '负债贷方余额期末减期初',
      effect:
        adjustment === 0
          ? '对差额无净影响'
          : adjustment > 0
            ? receivable
              ? '应收减少，经营现金净额相对利润增加'
              : '负债增加，经营现金净额相对利润增加'
            : receivable
              ? '应收增加，经营现金净额相对利润减少'
              : '负债减少，经营现金净额相对利润减少。偿付时现金流出增加',
      limitation: movementLimit(r.account.code)
    }
  })
  const gap = operating - p.profit
  const workingCapitalNetAdjustment = movements.reduce((total, r) => {
    const change = r.closing - r.opening
    return total - change
  }, 0)
  const periodIndex = book.periods.findIndex((item) => item.id === period.id)
  const prior = periodIndex > 0 ? book.periods[periodIndex - 1] : undefined
  const priorStatement = prior ? statement(book, prior) : undefined
  const openingCashContinuity = priorStatement ? p.bankOpening - priorStatement.bank : null
  return {
    period: period.id,
    status: period.status,
    published: period.published,
    coreRevenue: decimal(p.revenue),
    coreCost: decimal(p.cost),
    coreGrossProfit: decimal(p.revenue - p.cost),
    admin: decimal(p.admin),
    profit: decimal(p.profit),
    assets: decimal(p.assets),
    liabilities: decimal(p.liabilities),
    equity: decimal(p.equity),
    receivables: decimal(p.ar),
    receivablesScope,
    payables: decimal(p.ap),
    payroll: decimal(p.payroll),
    salesReceipts: decimal(amount(p, 'sales')),
    cashShareOfAssetsPercent: percentage(p.bank, p.assets),
    openingCash: decimal(p.bankOpening),
    cashIn: decimal(p.cashIn),
    cashOut: decimal(p.cashOut),
    operatingCashFlow: decimal(operating),
    netCashChange: decimal(p.cashChange),
    closingCash: decimal(p.bank),
    priorPeriod: prior?.id ?? null,
    priorClosingCash: priorStatement ? decimal(priorStatement.bank) : null,
    openingCashContinuity: openingCashContinuity === null ? null : decimal(openingCashContinuity),
    operatingLessProfit: decimal(gap),
    workingCapitalAdjustments: changes,
    workingCapitalNetAdjustment: decimal(workingCapitalNetAdjustment),
    cashBridgeExpected: decimal(p.profit + workingCapitalNetAdjustment),
    cashBridgeResidual: decimal(operating - (p.profit + workingCapitalNetAdjustment)),
    unexplainedByTheseAdjustments: decimal(gap - workingCapitalNetAdjustment)
  }
}

export function managementOverview(book: Book, period: Period, original: Book) {
  const months = periodsTo(book, period)
  const current = statement(book, period)
  const source = original.periods.find((p) => p.id === period.id)!
  // The previous month owns its own signed version, not this month's publication status.
  const prior = periodsTo(original, source).at(-2)
  const previous = prior && statement(original, prior)
  const cumulative = compareStatement(book, period, 'income')
  const here = overview(book, period)
  const last = prior ? overview(original, prior) : null
  const comparison =
    previous && prior
      ? {
          from: prior.id,
          to: period.id,
          cashChange: decimal(current.bank - previous.bank),
          receivablesChange: decimal(current.ar - previous.ar),
          cashShareChangePoints: percentage(current.bank, current.assets, previous.bank, previous.assets)
        }
      : null
  const monthly = months.slice(-12).map((m) => {
    const figures = statement(book, m)
    return {
      period: m.id,
      coreRevenue: decimal(figures.revenue),
      coreCost: decimal(figures.cost),
      profit: decimal(figures.profit),
      receivables: decimal(figures.ar)
    }
  })
  const sinceActivation = {
    from: months[0].id,
    to: period.id,
    coreRevenue: decimal(cumulative.revenue),
    coreCost: decimal(cumulative.cost),
    profit: decimal(cumulative.profit),
    months: monthly
  }
  return {
    current: { ...here, reportVersion: source.reportRun?.version },
    previous: last && prior ? { ...last, reportVersion: prior.reportRun?.version } : null,
    comparison:
      comparison && last
        ? { ...comparison, basis: comparisonBasis({ current: here, previous: last, comparison }) }
        : null,
    sinceActivation: { ...sinceActivation, basis: activationBasis(sinceActivation) },
    yearEnd: yearEndSummary(original, source),
    basis: overviewBasis(here)
  }
}
