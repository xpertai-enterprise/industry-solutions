import { describe, expect, it } from 'vitest'
import { MAX_LINE_FEN } from '../domain/amount.js'
import { side } from '../domain/ledger.js'
import type { Book, Command, Entry } from '../domain/types.js'
import { yearEndSummary } from '../domain/year-end-summary.js'
import { execute } from '../simulation/actions.js'
import { accountingMonths, establish } from '../domain/book.js'
import { chart } from '../simulation/fixtures.js'
import { ledgerQuote } from './quote.js'
import { activationBasis } from './management-overview.js'
import { ledgerDisplay, ledgerTool } from './ledger-tools.js'

function signed(scenario: Entry[][][], retained = true) {
  const start = '2026-' + (13 - scenario.length)
  let book = establish(
    {
      id: 'aggregate-fixture',
      entity: { id: 'entity', name: '跨期分析' },
      name: '主账',
      periods: accountingMonths(start, scenario.length),
      chart: retained ? chart : chart.filter((a) => a.code !== '3104')
    },
    'supervisor'
  )
  for (const [index, journals] of scenario.entries()) {
    const period = () => book.periods[index]
    const apply = (command: Command) => {
      const update = execute(book, period().id, command)
      if (!update.ok) throw Error(command.type + ' ' + update.message)
      book = update.book
    }
    const post = () => {
      const ids = [period().vouchers.at(-1)!.id]
      apply({ type: 'approve', ids })
      apply({ type: 'post', ids })
    }
    if (!book.active) {
      const entries =
        scenario.length === 1
          ? []
          : [
              { code: '1002', ...side(1000000) },
              { code: '3001', ...side(-1000000) }
            ]
      for (const activate of [false, true]) apply({ type: 'opening', activate, entries })
    }
    for (const entries of journals) {
      apply({
        type: 'save',
        submit: true,
        draft: { date: period().id + '-10', summary: '保密摘要', evidence: '保密依据', entries }
      })
      post()
    }
    if (journals.length) {
      apply({ type: 'closing' })
      post()
    }
    apply({ type: 'close' })
    apply({ type: 'publish' })
  }
  return book
}

const sale = (cash: number, receivable: number): Entry[] => [
  { code: '1002', flow: 'sales', ...side(cash) },
  { code: '1122', aux: '甲客户', ...side(receivable) },
  { code: '5001', ...side(-cash - receivable) }
]
const cost = (amount: number): Entry[] => [
  { code: '5401', ...side(amount) },
  { code: '2202', aux: '乙供应商', ...side(-amount) }
]
const regular = () => signed([[sale(100000, 500000), cost(200000)], [sale(300000, 200000)], [sale(300000, 200000)]])
const read = (book: Book) => ledgerTool('analyst', async () => [book])

describe('Signed management aggregates', () => {
  it('distinguishes the signed version from the ledger revision without changing the selector', () => {
    const book = regular()
    const quote = (locale: string) =>
      ledgerQuote([book], {
        bookId: book.id,
        entityId: book.entityId,
        periodId: '2026-12',
        expectedRevision: book.revision,
        locale,
        selection: { kind: 'overview' }
      })
    expect(quote('zh-CN')?.label).toContain('账簿修订号 v' + book.revision + ' · 已签发三表 V1')
    expect(quote('en-US')?.label).toContain('Ledger revision v' + book.revision + ' · Signed statements V1')
    expect(quote('zh-CN')?.text).toContain('period=2026-12 revision=' + book.revision + ' op=overview')
  })

  it('keeps receipts separate from allocations, and individual months separate from the cumulative column', async () => {
    const t = read(regular())
    const result = JSON.parse(await t.invoke({ op: 'overview' }))
    expect(result.citeAs).toContain('主账 · 2026-12')
    expect(result.citeAs).not.toContain(result.book.ref)
    expect(result.basis).toContain('无法区分收款对应前期还是当期')
    expect(result.comparison.basis).toMatch(/66.67%.*65.38%.*-1.28/)
    expect(result.sinceActivation.basis).toContain('2026-10 2000.00、2026-11 0.00、2026-12 0.00')
    expect(result.yearEnd.basis).toMatch(/月初本年利润余额 9000.00.*月末 0.00/)
    const report = async (metric: string, comparison = false) =>
      JSON.parse(await t.invoke({ op: 'report', metric, comparison }))
    expect((await report('sales')).scopeNote).toContain('未核对逐笔核销')
    expect((await report('cost')).scopeNote).toContain('仅为 2026-12')
    expect((await report('cost', true)).scopeNote).toContain('启用月 2026-10 至 2026-12 累计发生额')
  })

  it('dates the amount by both row definition and comparison column while preserving machine-readable fields', async () => {
    const t = read(regular())
    const report = async (metric: string, comparison = false) =>
      JSON.parse(await t.invoke({ op: 'report', metric, comparison }))
    expect(await report('ar', true)).toMatchObject({
      amount: '7000.00',
      basis: 'closing',
      column: 'opening',
      scopeNote: expect.stringMatching(/2026-12 本期期初余额.*报表行定义.*未核对逐笔核销/)
    })
    expect(await report('bank')).toMatchObject({
      amount: '17000.00',
      basis: 'closing',
      column: 'closing',
      scopeNote: '2026-12 本期末余额。可用金额及偿付能力未知。'
    })
    expect(await report('bankOpening')).toMatchObject({
      amount: '14000.00',
      basis: 'opening',
      column: 'current',
      scopeNote: '2026-12 本期期初余额。可用金额及偿付能力未知。'
    })
    expect(await report('bankOpening', true)).toMatchObject({
      amount: '10000.00',
      basis: 'opening',
      column: 'since_activation',
      scopeNote: '累计区间起点余额，取启用月 2026-10 期初数。可用金额及偿付能力未知。'
    })
    expect(await report('operating', true)).toMatchObject({
      amount: '7000.00',
      basis: 'cash',
      column: 'since_activation',
      scopeNote: expect.stringMatching(/启用月 2026-10 至 2026-12 累计发生额.*未核对逐笔核销/)
    })
    expect(await report('profit')).toMatchObject({
      amount: '5000.00',
      basis: 'activity',
      column: 'current',
      scopeNote: '2026-12 本期发生额。'
    })
  })

  it('distinguishes the visible month window from the cumulative period and the trailing zero-cost run', () => {
    const months = accountingMonths('2038-11', 12).map((period) => ({ period, coreCost: '0.00' }))
    const range = { from: '2037-04', to: '2039-10', months }
    const window = activationBasis(range)
    expect(window).toMatch(/启用累计区间为 2037-04 至 2039-10.*分月窗口为 2038-11 至 2039-10.*至少连续 12 个月/)
    expect(activationBasis({ ...range, from: '2038-11' })).not.toContain('至少')
    const mixed = months.map((m, i) => (i === 1 || i === 9 ? { ...m, coreCost: '123.00' } : m))
    expect(activationBasis({ ...range, months: mixed })).toMatch(/2039-09 至 2039-10 主营成本连续 2 个月为零/)
    expect(activationBasis({ ...range, months: mixed.slice(0, 10), to: '2039-08' })).toContain('所选月主营成本非零')
    expect(activationBasis({ ...range, months: mixed.slice(0, 3), to: '2039-01' })).toMatch(/连续 1 个月为零/)
    expect(activationBasis({ ...range, months: months.slice(0, 4), to: '2039-02' })).toMatch(/至少连续 4 个月为零/)
  })

  it('never treats a missing month or an unknown cost as a zero', () => {
    const months = accountingMonths('2030-11', 4).map((period) => ({ period, coreCost: '0.00' }))
    const range = { from: '2030-11', to: '2031-02' }
    expect(activationBasis({ ...range, months: months.filter((_, i) => i !== 1) })).toContain('至少连续 2 个月')
    expect(
      activationBasis({ ...range, months: months.map((m, i) => (i === 2 ? { ...m, coreCost: null } : m)) })
    ).toMatch(/2031-01 未知.*至少连续 1 个月/)
    expect(activationBasis({ ...range, months: months.slice(0, -1) })).toContain('连续期数待核')
    expect(activationBasis({ ...range, months: [] })).toContain('无可核实的分月数据')
  })

  it('keeps the same aggregate when identical receipts settle different customers', async () => {
    const invoice = (cents: number, aux: string): Entry[] => [
      { code: '1122', aux, ...side(cents) },
      { code: '5001', ...side(-cents) }
    ]
    const payment = (aux: string): Entry[] => [
      { code: '1002', flow: 'sales', ...side(5000) },
      { code: '1122', aux, ...side(-5000) }
    ]
    const expense: Entry[] = [
      { code: '5401', ...side(2000) },
      { code: '1002', flow: 'vendor', ...side(-2000) }
    ]
    const example = (recipient: string) =>
      signed([[invoice(10000, '甲客户')], [invoice(8000, '乙客户'), payment(recipient), expense]])
    const overview = async (book: Book) => JSON.parse(await read(book).invoke({ op: 'overview' }))
    const outstanding = (book: Book) =>
      book.periods
        .flatMap((m) => m.vouchers)
        .flatMap((v) => v.entries)
        .filter((e) => e.code === '1122' && e.aux === '乙客户')
        .reduce((n, e) => n + e.debit - e.credit, 0)
    const a = example('甲客户')
    const b = example('乙客户')
    expect([outstanding(a), outstanding(b)]).toEqual([8000, 3000])
    const x = await overview(a)
    expect(x).toEqual(await overview(b))
    expect(JSON.stringify(x)).not.toMatch(/甲客户|乙客户/)
    expect(x.current).toMatchObject({
      profit: '60.00',
      salesReceipts: '50.00',
      operatingCashFlow: '30.00',
      receivables: '130.00'
    })
    expect(x.comparison.basis).toContain('应收余额净变动 30.00 元，收款归属与当期未收额未知')
    expect(x.basis).toMatch(/调整可解释本期差额.*应收净变动 30.00 元，不能据此确定当期未收额.*无法区分收款对应前期还是当期/)
    expect(x.yearEnd.reconciliation).toMatch(
      /月初“本年利润”余额 100.00.*利润净额 60.00.*净额 160.00.*月末“本年利润”余额 0.00.*借方合计 260.00.*贷方合计 260.00.*单边发生额 100.00.*单边发生额 160.00/
    )
  })

  it('does not assign receipts when receivables shrink, stay flat or have no prior month', async () => {
    const collect = (amount: number): Entry[] => [
      { code: '1002', flow: 'sales', ...side(amount) },
      { code: '1122', aux: '甲客户', ...side(-amount) }
    ]
    for (const [amount, change] of [[1500, '-5.00'], [1000, '0.00']] as const) {
      const book = signed([[sale(2000, 2500)], [sale(500, 1000), collect(amount)]])
      const t = read(book)
      const x = JSON.parse(await t.invoke({ op: 'overview' }))
      expect(x.current.workingCapitalAdjustments).toContainEqual(
        expect.objectContaining({ account: '1122', change, limitation: expect.stringContaining('收款归属') })
      )
      expect(x.basis).toContain('应收净变动 ' + change + ' 元，不能据此确定当期未收额')
      expect(x.comparison.basis).toContain('应收余额净变动 ' + change + ' 元，收款归属与当期未收额未知')
      const first = JSON.parse(await t.invoke({ op: 'overview', period: book.periods[0].id }))
      expect(first.comparison).toBeNull()
      expect(first.basis).toMatch(/应收净变动 25.00 元.*未核对逐笔核销/)
    }
  })

  it('never treats unrelated terms as maturity evidence or a large book balance as available cash', async () => {
    const b = signed([[sale(900000, 400), cost(200)]])
    const baseline = await read(b).invoke({ op: 'overview' })
    b.operations = {
      terms: [
        { kind: 'terms', id: 't', actor: 'x', period: '2026-12', item: 'other', contract: '保密合同', due: '2027-07-20' }
      ],
      allocations: [],
      fx: []
    }
    const t = read(b)
    const result = await t.invoke({ op: 'overview' })
    expect(result).toEqual(baseline)
    const x = JSON.parse(result)
    expect(x.current.receivablesScope).toContain('账龄及逾期未知')
    expect(x.current.workingCapitalAdjustments).toContainEqual(
      expect.objectContaining({ account: '2202', limitation: expect.stringContaining('到期日、逾期情况未知') })
    )
    expect(x.basis).toContain('可用金额及偿付能力未知。下期正式安排及期限未核实')
    for (const metric of ['ar', 'ap', 'payroll']) {
      const row = JSON.parse(await t.invoke({ op: 'report', metric }))
      expect(row.scopeNote).toContain('到期日、逾期情况未知')
    }
  })

  it('discloses unexplained operating movements and keeps undefined cash shares unavailable', async () => {
    const purchase: Entry[] = [
      { code: '1405', ...side(9000) },
      { code: '1002', flow: 'vendor', ...side(-9000) }
    ]
    const book = signed([[cost(12300)], [sale(8000, 2000), purchase]])
    const x = JSON.parse(await read(book).invoke({ op: 'overview' }))
    expect(x.current).toMatchObject({ profit: '100.00', operatingCashFlow: '-10.00', cashBridgeResidual: '-90.00' })
    expect(x.basis).toMatch(/减利润为 -110.00.*调整为 -20.00.*-90.00 元未解释.*负债报表按贷方为正/)
    expect(x.current.payables).toBe('123.00')
    expect(x.current.workingCapitalAdjustments.find((v: { account: string }) => v.account === '2202').closing).toBe(
      '-123.00'
    )
    const paid: Entry[] = [
      { code: '5401', ...side(1000000) },
      { code: '1002', flow: 'vendor', ...side(-1000000) }
    ]
    for (const scenario of [
      [[paid], [sale(7500, 2000)]],
      [[], [paid]]
    ]) {
      const limited = JSON.parse(await read(signed(scenario)).invoke({ op: 'overview' }))
      expect(limited.comparison.cashShareChangePoints).toBeNull()
      expect(limited.comparison.basis).toContain('占比不可比')
      expect(limited.comparison.basis).not.toMatch(/null|百分点|%/)
    }
  })

  it('uses the exact ratios, current/opening basis, monthly costs and the complete year-end posting', async () => {
    const book = regular()
    const before = structuredClone(book)
    const t = read(book)
    const text = await t.invoke({ op: 'overview', period: '2026-12' })
    expect(JSON.parse(text)).toMatchObject({
      versionBasis: '2026-12 已签发三表 V1，账簿修订号 v' + book.revision + '。',
      posted: 2,
      postedUnit: '已记账凭证张数（张）',
      current: {
        closingCash: '17000.00',
        operatingCashFlow: '3000.00',
        salesReceipts: '3000.00',
        cashShareOfAssetsPercent: '65.38',
        operatingLessProfit: '-2000.00',
        cashBridgeResidual: '0.00'
      },
      previous: { reportVersion: 1, closingCash: '14000.00', cashShareOfAssetsPercent: '66.67' },
      comparison: { cashChange: '3000.00', receivablesChange: '2000.00', cashShareChangePoints: '-1.28' },
      sinceActivation: {
        from: '2026-10',
        to: '2026-12',
        coreCost: '2000.00',
        profit: '14000.00',
        months: [
          { period: '2026-10', coreRevenue: '6000.00', coreCost: '2000.00', receivables: '5000.00' },
          { period: '2026-11', coreCost: '0.00' },
          { period: '2026-12', coreCost: '0.00' }
        ]
      },
      yearEnd: {
        status: 'verified',
        openingProfit: '9000.00',
        periodProfit: '5000.00',
        closingProfit: '0.00',
        transferredToRetainedEarnings: '14000.00',
        voucherCount: 1,
        monthlyClosingPerSide: '5000.00',
        annualTransferPerSide: '14000.00',
        reconciliation: expect.stringMatching(/同一张.*19000\.00.*5000\.00.*14000\.00/),
        debit: '19000.00',
        credit: '19000.00'
      }
    })
    expect(text).not.toMatch(
      /甲客户|乙供应商|保密|approval|reviewer|transferEntries|closingVoucherIds|contentKey|author/
    )
    expect(book).toEqual(before)
    expect(JSON.parse(await t.invoke({ op: 'report', metric: 'profit', comparison: true }))).toMatchObject({
      column: 'since_activation',
      from: '2026-10',
      to: '2026-12',
      amount: '14000.00'
    })
    expect(JSON.parse(await t.invoke({ op: 'report', metric: 'payables' }))).toMatchObject({
      metric: 'ap',
      amount: '2000.00'
    })
    expect(JSON.parse(await t.invoke({ op: 'report', metric: 'unknown' }))).toMatchObject({
      ok: false,
      error: { code: 'METRIC_UNRESOLVED', choices: expect.arrayContaining(['ap']) }
    })
    const title = ledgerDisplay('analyst').title?.({ op: 'report', metric: 'payables' })
    expect(title).toMatchObject({ zh_Hans: '核对应付账款 · 期末' })
    await expect(t.invoke({ op: 'voucher' })).rejects.toThrow()
    await expect(t.invoke({ op: 'close_status' })).rejects.toThrow()
  })

  it('handles zero assets, losses, no annual account, offsetting income and expenses, and line limits', async () => {
    const empty = JSON.parse(await read(signed([[]])).invoke({ op: 'overview' }))
    expect(empty.current.cashShareOfAssetsPercent).toBeNull()
    expect(empty.yearEnd).toMatchObject({
      status: 'verified',
      debit: '0.00',
      voucherCount: 0,
      reconciliation: expect.stringContaining('本期未生成结转凭证')
    })
    const result = (book: Book) => yearEndSummary(book, book.periods[0])
    expect(result(signed([[cost(120000)]]))).toMatchObject({
      status: 'verified',
      transferredToRetainedEarnings: '-1200.00',
      reconciliation: expect.stringMatching(
        /利润净额 -1200.00.*年末转入利润分配的净额 -1200.00.*月末“本年利润”余额 0.00.*年末结转单边发生额 1200.00/
      ),
      debit: '2400.00',
      credit: '2400.00'
    })
    expect(result(signed([[cost(120000)]], false))).toMatchObject({
      status: 'verified',
      transferredToRetainedEarnings: '0.00',
      closingProfit: '-1200.00',
      basis: expect.stringContaining('无适用利润分配科目'),
      reconciliation: expect.stringMatching(/年末转入利润分配的净额 0.00.*月末“本年利润”余额 -1200.00/),
      debit: '1200.00'
    })
    expect(result(signed([[cost(120000), sale(50000, 70000)]]))).toMatchObject({
      status: 'verified',
      transferredToRetainedEarnings: '0.00',
      debit: '2400.00'
    })
    expect(result(signed([[cost(MAX_LINE_FEN), cost(1)]]))).toMatchObject({
      status: 'verified',
      transferredToRetainedEarnings: '-100000000000.00',
      debit: '200000000000.00'
    })
  })

  it('distinguishes gross receipts from operating cash and never substitutes a different aggregate', async () => {
    const paid: Entry[] = [
      { code: '5401', ...side(5000) },
      { code: '1002', flow: 'vendor', ...side(-5000) }
    ]
    const t = read(signed([[sale(300000, 200000), paid]]))
    const out = JSON.parse(await t.invoke({ op: 'overview' }))
    expect(out.current).toMatchObject({ salesReceipts: '3000.00', operatingCashFlow: '2950.00', profit: '4950.00' })
    expect(out.yearEnd).toMatchObject({
      status: 'verified',
      monthlyClosingPerSide: '5050.00',
      annualTransferPerSide: '4950.00',
      debit: '10000.00',
      credit: '10000.00'
    })
    expect(JSON.parse(await t.invoke({ op: 'report', metric: 'cash' }))).toMatchObject({
      ok: false,
      error: { code: 'METRIC_UNRESOLVED' }
    })
  })

  it('withholds amounts when snapshots, cutoff, approval, coverage or posted amounts disagree', () => {
    const original = regular()
    const period = (b: Book) => b.periods[2]
    for (const mutate of [
      (b: Book) => {
        period(b).reportRun!.closeRunId += '-stale'
      },
      (b: Book) => {
        period(b).reportRun!.cutoffSeq++
      },
      (b: Book) => {
        period(b).reportRun!.comparisons.income.profit++
      },
      (b: Book) => {
        period(b).closeRun = undefined
      },
      (b: Book) => {
        period(b).closeRun!.balances.find((r) => r.account.code === '3103')!.closing++
      },
      (b: Book) => {
        period(b).closeRun!.history.pop()
      },
      (b: Book) => {
        period(b).closeRun!.closingVoucherIds = []
      },
      (b: Book) => {
        period(b).vouchers[1].entries[0].credit++
      },
      (b: Book) => {
        period(b).vouchers[1].approval = undefined
      },
      (b: Book) => {
        period(b).vouchers.push(structuredClone(period(b).vouchers[1]))
      }
    ]) {
      const book = structuredClone(original)
      mutate(book)
      expect(yearEndSummary(book, period(book))).toEqual({
        status: 'unverified',
        basis: expect.stringContaining('林溪')
      })
    }
  })
})
