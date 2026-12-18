import { describe, expect, it } from 'vitest'
import { demoBook, execute, people } from '../simulation/actions.js'
import { createBook, months, openingExample } from '../simulation/fixtures.js'
import {
  balances,
  cashFlowLines,
  checkPeriod,
  closingEntries,
  decimal,
  money,
  parseAmount,
  posted,
  profitAccount,
  matchesReversal,
  side,
  statement,
  sum,
  validEntries,
  validate
} from './ledger'
import type { Book, Command, Draft, Entry, Locale, Period } from './types'

const [oct, nov] = months
const period = (book: Book, id = oct) => book.periods.find((p) => p.id === id)!
const fresh = (sample = false) => createBook('trial', '宁松设计有限公司', '企业主账', sample)
const row = (code: string, amount: number, aux?: string): Entry => ({ code, ...side(amount), aux })
const accrual = (amount = 12345): Draft => ({
  date: '2026-10-09',
  summary: '计提管理人员薪酬',
  evidence: '薪酬计提表 10-01',
  entries: [row('5602', amount, '管理部'), row('2211', -amount)]
})

function commit(book: Book, month: string, ...commands: Command[]) {
  for (const command of commands) {
    const result = execute(book, month, command)
    if (!result.ok) throw new Error(month + ' / ' + command.type + ' / ' + result.message)
    book = result.book
  }
  return book
}

function blocked(book: Book, month: string, ...commands: Command[]) {
  const before = structuredClone(book)
  for (const command of commands) {
    const result = execute(book, month, command)
    expect(result.ok, JSON.stringify(command)).toBe(false)
    expect(result.message).toBeTruthy()
    expect(book).toEqual(before)
  }
}

function activate(sample = false) {
  return opened(fresh(sample), sample ? openingExample() : [])
}

function opened(book: Book, entries: Entry[]) {
  return commit(book, oct, { type: 'opening', activate: false, entries }, { type: 'opening', activate: true, entries })
}

function recordSources(book: Book, month: string) {
  const sources = period(book, month).sources.map((source) => source.id)
  const drafts = commit(book, month, { type: 'generate', sources })
  const ids = period(drafts, month).vouchers.map((v) => v.id)
  return commit(drafts, month, { type: 'submit', ids }, { type: 'approve', ids }, { type: 'post', ids })
}

function finish(book: Book, month: string) {
  const ready = commit(book, month, { type: 'closing' })
  const ids = [period(ready, month).vouchers.find((v) => v.kind === 'closing')!.id]
  return commit(ready, month, { type: 'approve', ids }, { type: 'post', ids }, { type: 'close' }, { type: 'publish' })
}

// Figures in design/03-case.md use yuan. The ledger stores integer fen.
const baseline = [
  {
    month: oct,
    count: 5,
    turnover: 22000,
    withClose: 41000,
    figures: {
      bankOpening: 50000,
      revenue: 12000,
      cost: 3000,
      admin: 4000,
      profit: 5000,
      cashIn: 0,
      cashOut: 3000,
      cashChange: -3000,
      bank: 47000,
      ar: 12000,
      assets: 59000,
      ap: 2000,
      payroll: 4000,
      capital: 48000,
      result: 5000,
      liabilities: 6000,
      equity: 53000
    }
  },
  {
    month: nov,
    count: 10,
    turnover: 40700,
    withClose: 55700,
    figures: {
      bankOpening: 47000,
      revenue: 9000,
      cost: 1800,
      admin: 4200,
      profit: 3000,
      cashIn: 15500,
      cashOut: 6600,
      cashChange: 8900,
      bank: 55900,
      ar: 5500,
      assets: 61400,
      ap: 1200,
      payroll: 4200,
      capital: 48000,
      result: 8000,
      liabilities: 5400,
      equity: 56000
    }
  }
]

function trial(book: Book, p: Period, expected: number) {
  const rows = balances(book, p)
  expect(rows.reduce((total, line) => total + line.debit, 0)).toBe(expected * 100)
  expect(rows.reduce((total, line) => total + line.credit, 0)).toBe(expected * 100)
  for (const key of ['opening', 'closing'] as const) {
    expect(rows.reduce((total, line) => total + line[key], 0)).toBe(0)
  }
  for (const line of rows) expect(line.closing).toBe(line.opening + line.debit - line.credit)
}

describe('宁松设计 · 连续两期可复算基准', () => {
  it('从空白实例装入期初，逐月制证、独立审核、记账、结转、封账和签发三表', () => {
    const initial = fresh(true)
    expect(initial.active).toBe(false)
    expect(initial.periods.map((p) => p.status)).toEqual(['open', 'future'])
    blocked(initial, oct, { type: 'generate', sources: ['R01'] }, { type: 'close' })
    const saved = commit(initial, oct, { type: 'opening', entries: openingExample(), activate: false })
    expect(saved.active).toBe(false)
    expect(saved.opening).toEqual(openingExample())
    let book = commit(saved, oct, { type: 'opening', entries: saved.opening, activate: true })
    expect(book.logs[0].actor).toBe(people.review)
    blocked(book, oct, { type: 'opening', entries: [], activate: true }, { type: 'close' })
    blocked(book, nov, { type: 'generate', sources: ['B01'] }, { type: 'publish' })
    for (const { month, count, turnover, withClose, figures } of baseline) {
      const sources = period(book, month).sources.map((s) => s.id)
      expect(sources).toHaveLength(count)
      const opening = statement(book, period(book, month))
      book = commit(book, month, { type: 'generate', sources })
      const ids = period(book, month).vouchers.map((v) => v.id)
      blocked(book, month, { type: 'generate', sources }, { type: 'close' }, { type: 'post', ids })
      book = commit(book, month, { type: 'submit', ids }, { type: 'approve', ids })
      expect(statement(book, period(book, month))).toEqual(opening)
      book = commit(book, month, { type: 'post', ids })
      blocked(book, month, { type: 'post', ids }, { type: 'close' }, { type: 'publish' })
      const p = period(book, month)
      const before = statement(book, p)
      expect(before).toMatchObject(Object.fromEntries(Object.entries(figures).map(([k, v]) => [k, v * 100])))
      expect(before.assets).toBe(before.liabilities + before.equity)
      expect(before.cashChange).toBe(before.bank - before.bankOpening)
      expect(before.profit).toBe(before.revenue - before.cost - before.admin)
      trial(book, p, turnover)
      const preview = closingEntries(book, p)
      expect(sum(preview)).toBe(0)
      expect(closingEntries(book, p)).toEqual(preview)
      expect(checkPeriod(book, p)).toMatchObject({ ready: true, locked: false, canClose: false })
      const frozen = commit(book, month, { type: 'closing' })
      const batch = period(frozen, month).vouchers.at(-1)!
      expect(batch).toMatchObject({ kind: 'closing', status: 'pending', entries: preview })
      blocked(
        frozen,
        month,
        { type: 'closing' },
        { type: 'close' },
        { type: 'save', draft: accrual() },
        { type: 'correct', id: ids[0], reason: '检查锁期' }
      )
      const closing = [batch.id]
      book = commit(frozen, month, { type: 'approve', ids: closing }, { type: 'post', ids: closing })
      const closed = period(book, month)
      expect(checkPeriod(book, closed)).toMatchObject({ remaining: [], canClose: true })
      expect(statement(book, closed)).toEqual(before)
      expect(
        balances(book, closed)
          .filter((r) => profitAccount(r.account))
          .every((r) => r.closing === 0)
      ).toBe(true)
      trial(book, closed, withClose)
      const vouchers = posted(closed)
      expect(vouchers).toHaveLength(count + 1)
      expect(vouchers.map((v) => v.number)).toEqual(vouchers.map((_, i) => '记-' + String(i + 1).padStart(3, '0')))
      for (const v of vouchers)
        expect(v).toMatchObject({ author: people.prepare, reviewer: people.review, postedBy: people.post })
      book = commit(book, month, { type: 'close' }, { type: 'publish' })
      expect(period(book, month)).toMatchObject({ status: 'closed', published: true })
      expect(statement(book, period(book, month))).toEqual(before)
      blocked(
        book,
        month,
        { type: 'closing' },
        { type: 'close' },
        { type: 'publish' },
        { type: 'save', draft: accrual() },
        { type: 'post', ids }
      )
    }
    const prior = balances(book, period(book, oct))
    expect(balances(book, period(book, nov)).map((r) => r.opening)).toEqual(prior.map((r) => r.closing))
    const s0 = statement(book, period(book, oct)),
      s1 = statement(book, period(book, nov))
    expect(s1.cashChange - s1.profit).toBe(590000)
    expect(s1.cashChange).toBe(s1.profit + (s0.ar - s1.ar) + (s1.ap - s0.ap) + (s1.payroll - s0.payroll))
    expect(s1.flows).toMatchObject({ sales: 1550000, vendor: -260000, staff: -400000 })
    expect(initial).toEqual(fresh(true))
  })

  it.each([
    [0, 52400, 9000, 5400],
    [1000, 53400, 8000, 6400],
    [3500, 55900, 5500, 8900],
    [9000, 61400, 0, 14400]
  ])('只改变领航回款为 %i 元，银行、应收与现金流联动，历史和利润不变', (payment, bank, ar, change) => {
    const previous = finish(recordSources(activate(true), oct), oct)
    const history = statement(previous, period(previous, oct))
    const p = period(previous, nov)
    if (!payment) p.sources = p.sources.filter((src) => src.id !== 'R03-P')
    else
      p.sources.find((src) => src.id === 'R03-P')!.entries = [
        { ...row('1002', payment * 100), flow: 'sales' },
        row('1122', -payment * 100, '领航信息')
      ]
    const result = finish(recordSources(previous, nov), nov)
    expect(statement(result, period(result, nov))).toMatchObject({
      bank: bank * 100,
      ar: ar * 100,
      cashChange: change * 100,
      profit: 300000,
      assets: 6140000
    })
    expect(statement(result, period(result, oct))).toEqual(history)
  })

  it.each<Locale>(['zh-CN', 'en-US'])('默认账簿走同一组命令并可继续结转，语言为 %s', (locale) => {
    const book = demoBook(locale)
    expect(period(book, oct)).toMatchObject({ status: 'closed', published: true })
    const p = period(book, nov)
    expect(p).toMatchObject({ status: 'open', published: false })
    expect(posted(p)).toHaveLength(10)
    expect(checkPeriod(book, p).ready).toBe(true)
    const original = p.vouchers.find((v) => v.source === 'P11')!
    const pair = p.vouchers.filter((v) => v.corrects === original.id)
    expect(pair.map((v) => v.kind)).toEqual(['reversal', 'replacement'])
    expect(pair.map((v) => v.source)).toEqual(['C01-A', 'C01-B'])
    const done = finish(book, nov)
    expect(statement(done, period(done, nov))).toMatchObject({ profit: 300000, bank: 5590000, result: 800000 })
  })
})

describe('审签、幂等与关闭边界', () => {
  it('零期初的空账能顺序结账，无需凑凭证或重复结转', () => {
    const b = activate()
    expect(checkPeriod(b, period(b))).toMatchObject({ ready: true, canClose: true, remaining: [] })
    expect(statement(b, period(b))).toMatchObject({ assets: 0, bank: 0, profit: 0, cashChange: 0 })
    blocked(b, oct, { type: 'closing' }, { type: 'publish' })
    const done = commit(b, oct, { type: 'close' }, { type: 'publish' })
    expect(period(done, nov).status).toBe('open')
    expect(period(done, oct).vouchers).toEqual([])
    blocked(done, oct, { type: 'close' }, { type: 'opening', entries: [], activate: true })
    blocked(done, '2026-12', { type: 'close' })
  })

  it('期初拒绝差额、重复辅助对象、直接带入损益及未设科目', () => {
    for (const entries of [
      [row('1002', 100), row('3001', -99)],
      [row('1122', 100, '甲'), row('1122', 200, ' 甲 '), row('3001', -300)],
      [row('1002', 100), row('5001', -100)],
      [row('9999', 100), row('3001', -100)]
    ]) {
      const initial = fresh()
      const saved = execute(initial, oct, { type: 'opening', entries, activate: false })
      if (!saved.ok) {
        expect(entries[0].code).toBe('9999')
        continue
      }
      blocked(saved.book, oct, { type: 'opening', entries, activate: true })
    }
    const entries = [row('1122', 100, '甲'), row('1122', 200, '乙'), row('3001', -300)]
    const b = opened(fresh(), entries)
    expect(statement(b, period(b)).ar).toBe(300)
  })

  it('暂存期初拒绝未知科目，待审核余额不进入凭证账和正式报表', () => {
    const empty = fresh()
    blocked(empty, oct, { type: 'opening', entries: [row('', 100), row('3001', -100)], activate: false })
    const parked = commit(empty, oct, { type: 'opening', entries: openingExample(), activate: false })
    expect(parked.opening).toEqual(openingExample())
    expect(statement(parked, period(parked))).toEqual(statement(empty, period(empty)))
    expect(balances(parked, period(parked)).every((r) => r.opening === 0)).toBe(true)
    const live = commit(parked, oct, { type: 'opening', entries: parked.opening, activate: true })
    expect(statement(live, period(live))).toMatchObject({ bankOpening: 5000000, ap: 200000 })
  })

  it('暂存不平凭证不会影响报表，取消后不复用草稿标识', () => {
    const incomplete = accrual()
    incomplete.entries[0].debit++
    const b = commit(activate(), oct, { type: 'save', draft: incomplete })
    const id = period(b).vouchers[0].id
    expect(statement(b, period(b)).profit).toBe(0)
    blocked(b, oct, { type: 'submit', ids: [id] }, { type: 'save', draft: incomplete, submit: true }, { type: 'close' })
    const next = commit(b, oct, { type: 'discard', id }, { type: 'save', draft: accrual() })
    expect(period(next).vouchers[0].id).not.toBe(id)
    blocked(next, oct, { type: 'discard', id })
  })

  it('退回保留原因，旧修订、同人复核和缺失签署均不得记账', () => {
    const b = commit(activate(), oct, { type: 'save', draft: accrual(), submit: true })
    const { id, revision } = period(b).vouchers[0]
    const ids = [id]
    blocked(b, oct, { type: 'reject', ids, reason: ' ' }, { type: 'post', ids }, { type: 'discard', id })
    const self = structuredClone(b)
    period(self).vouchers[0].author = people.review
    blocked(self, oct, { type: 'approve', ids }, { type: 'reject', ids, reason: '资料不足' })
    const returned = commit(b, oct, { type: 'reject', ids, reason: '补计提依据' })
    const v = period(returned).vouchers[0]
    expect(v).toMatchObject({ status: 'returned', reason: '补计提依据' })
    blocked(returned, oct, { type: 'save', id, revision, draft: accrual() }, { type: 'approve', ids })
    const approved = commit(
      returned,
      oct,
      { type: 'save', id, revision: v.revision, draft: accrual(2100), submit: true },
      { type: 'approve', ids }
    )
    expect(period(approved).vouchers[0].reason).toBeUndefined()
    for (const reviewer of [people.prepare, undefined]) {
      const unsigned = structuredClone(approved)
      period(unsigned).vouchers[0].reviewer = reviewer
      blocked(unsigned, oct, { type: 'post', ids })
    }
    const result = commit(approved, oct, { type: 'post', ids })
    expect(statement(result, period(result)).profit).toBe(-2100)
    blocked(
      result,
      oct,
      { type: 'post', ids },
      { type: 'reject', ids, reason: '重开' },
      { type: 'save', id, revision: period(result).vouchers[0].revision, draft: accrual() }
    )
  })

  it('批次混入错误或重复记录时不留半批，业务来源不可重复生成', () => {
    const base = activate(true)
    blocked(base, oct, { type: 'generate', sources: ['R01', 'R01'] }, { type: 'generate', sources: ['R01', 'missing'] })
    const b = commit(base, oct, { type: 'generate', sources: ['R01', 'R02'] })
    const [id, next] = period(b).vouchers.map((v) => v.id)
    blocked(
      b,
      oct,
      { type: 'generate', sources: ['P10', 'R02'] },
      { type: 'discard', id },
      { type: 'submit', ids: [id, id] }
    )
    const partial = commit(b, oct, { type: 'submit', ids: [id] }, { type: 'approve', ids: [id] })
    blocked(partial, oct, { type: 'post', ids: [id, next] }, { type: 'post', ids: [id, 'missing'] })
    expect(posted(period(partial))).toEqual([])
  })

  it('P11 更正须保留两张关联凭证和对应原件，分录平衡也不能替代来源校验', () => {
    const b = finish(recordSources(activate(true), oct), oct)
    blocked(b, nov, { type: 'generate', sources: ['P11', 'C01-B'] }, { type: 'generate', sources: ['C01-A', 'C01-B'] })
    const draft = commit(b, nov, { type: 'generate', sources: ['P11', 'C01-A', 'C01-B'] })
    const ids = period(draft, nov).vouchers.map((v) => v.id)
    const approved = commit(draft, nov, { type: 'submit', ids }, { type: 'approve', ids })
    blocked(approved, nov, { type: 'post', ids: ids.slice(1) }, { type: 'post', ids: ids.slice(0, 2) })
    const broken = demoBook('zh-CN')
    const p = period(broken, nov)
    p.vouchers = p.vouchers.filter((v) => v.source !== 'C01-A')
    expect(statement(broken, p)).toMatchObject({ ap: 300000, profit: 120000 })
    expect(checkPeriod(broken, p)).toMatchObject({
      checks: { balance: true, sources: false, corrections: false },
      ready: false
    })
    blocked(broken, nov, { type: 'closing' }, { type: 'close' })
  })

  it('更正的冲回分录按科目、辅助项、金额和出现次数核对，不依赖借贷行顺序', () => {
    const b = demoBook('zh-CN')
    const p = period(b, nov)
    const original = p.vouchers.find((v) => v.source === 'P11')!
    const mirror = p.vouchers.find((v) => v.source === 'C01-A')!
    expect(matchesReversal(original, mirror)).toBe(true)
    expect(matchesReversal(original, { ...mirror, entries: [...mirror.entries].reverse() })).toBe(true)
    const lines = [row('5602', 300, '甲'), row('5602', 300, '甲'), row('5602', 300, '乙'), row('2202', -900, '丙')]
    const reversed = [row('2202', 900, '丙'), row('5602', -300, '乙'), row('5602', -300, '甲'), row('5602', -300, '甲')]
    expect(matchesReversal({ ...original, entries: lines }, { ...mirror, entries: reversed })).toBe(true)
    reversed[2].aux = '乙'
    expect(matchesReversal({ ...original, entries: lines }, { ...mirror, entries: reversed })).toBe(false)
    p.vouchers = p.vouchers.filter((v) => v.source !== 'C01-B')
    expect(checkPeriod(b, p).checks.corrections).toBe(false)
  })

  it('原件改动后仍能试算平衡，但旧冲回记录不得过账', () => {
    const b = finish(recordSources(activate(true), oct), oct)
    const draft = commit(b, nov, { type: 'generate', sources: ['P11', 'C01-A', 'C01-B'] })
    const ids = period(draft, nov).vouchers.map((v) => v.id)
    const approved = commit(draft, nov, { type: 'submit', ids }, { type: 'approve', ids })
    const original = period(approved, nov).vouchers.find((v) => v.source === 'P11')!
    original.entries[0].debit += 100
    original.entries[1].credit += 100
    expect(sum(original.entries)).toBe(0)
    blocked(approved, nov, { type: 'post', ids })
  })

  it('自制更正仅能成组记账，冲回不可篡改，重制后保留原号与原始证据', () => {
    const b = commit(activate(), oct, { type: 'save', draft: accrual(12345), submit: true })
    const originalId = period(b).vouchers[0].id
    const ids = [originalId]
    const initial = commit(b, oct, { type: 'approve', ids }, { type: 'post', ids })
    const original = period(initial).vouchers[0]
    const amend: Command = { type: 'correct', id: originalId, reason: '原计提金额多计 23.45 元' }
    blocked(initial, oct, { ...amend, reason: '  ' })
    const corrected = commit(initial, oct, amend)
    const [, reverse, replace] = period(corrected).vouchers
    expect(reverse).toMatchObject({ kind: 'reversal', corrects: originalId })
    expect(replace).toMatchObject({ kind: 'replacement', corrects: originalId })
    expect(reverse.evidence).toContain(amend.reason)
    blocked(corrected, oct, amend, { type: 'save', id: reverse.id, revision: reverse.revision, draft: accrual(10000) })
    const pair = [reverse.id, replace.id]
    const reviewed = commit(
      corrected,
      oct,
      {
        type: 'save',
        id: replace.id,
        revision: replace.revision,
        draft: { ...accrual(10000), evidence: replace.evidence }
      },
      { type: 'submit', ids: pair },
      { type: 'approve', ids: pair }
    )
    blocked(reviewed, oct, { type: 'post', ids: [reverse.id] }, { type: 'post', ids: [replace.id] })
    const done = commit(reviewed, oct, { type: 'post', ids: pair })
    expect(period(done).vouchers[0]).toEqual(original)
    expect(statement(done, period(done))).toMatchObject({ admin: 10000, profit: -10000, payroll: 10000 })
    expect(statement(initial, period(initial)).admin).toBe(12345)
    const result = finish(done, oct)
    expect(statement(result, period(result))).toMatchObject({ result: -10000 })
  })
})

describe('金额和分录取数', () => {
  it('金额精确到分，空值按空行处理，禁止隐式舍入和非法分隔符', () => {
    expect(parseAmount(' １２，３４５．６７ ')).toBe(1234567)
    expect(parseAmount('0.1')! + parseAmount('0.2')!).toBe(30)
    expect(parseAmount('0.01')).toBe(1)
    expect(parseAmount('')).toBe(0)
    expect(decimal(-101)).toBe('-1.01')
    expect(money(123456)).toBe('¥1,234.56')
    expect(parseAmount('99,999,999,999.99')).toBe(9999999999999)
    for (const value of ['1.005', '1,00', '-0.01', '+1', '1e3', 'NaN', '100000000000', '￥20'])
      expect(parseAmount(value)).toBeNull()
  })

  it('摘要、依据、过账日、非负整数分、单边金额、辅助项及现金流方向受校验', () => {
    const b = activate()
    for (const fields of [{ summary: ' ' }, { evidence: '' }, { date: '2026-10-32' }, { date: '2026-11-01' }]) {
      expect(validate(b, period(b), { ...accrual(), ...fields }, 'zh-CN')).toBeTruthy()
    }
    expect(validate(b, period(b), accrual(), 'en-US')).toBe('')
    const invalid: Entry[][] = [
      [row('1221', 0), row('2211', 0)],
      [row('1221', 1.5), row('2211', -1.5)],
      [{ code: '1221', debit: 2, credit: 1 }, row('2211', -1)],
      [{ code: '1221', debit: -1, credit: 0 }, row('2211', 1)],
      [row('1122', 1), row('5001', -1)],
      [row('1002', 1), row('3001', -1)],
      [{ ...row('1002', 1), flow: 'vendor' }, row('3001', -1)],
      [{ ...row('1002', 1), flow: 'transfer' }, row('3001', -1)]
    ]
    for (const entries of invalid) expect(validEntries(b, entries, 'en-US')).toBeTruthy()
  })

  it('内部划转在资金科目间移动，不虚增现金流入流出', () => {
    const opening = opened(fresh(), openingExample())
    const draft: Draft = {
      ...accrual(),
      summary: '银行取现',
      evidence: '取款回单',
      entries: [
        { ...row('1001', 60000), flow: 'transfer' },
        { ...row('1002', -60000), flow: 'transfer' }
      ]
    }
    const prepared = commit(opening, oct, { type: 'save', draft, submit: true })
    const ids = [period(prepared).vouchers[0].id]
    const done = commit(prepared, oct, { type: 'approve', ids }, { type: 'post', ids }, { type: 'close' })
    expect(statement(done, period(done))).toMatchObject({ cashIn: 0, cashOut: 0, cashChange: 0, bank: 5000000 })
    expect(balances(done, period(done)).find((r) => r.account.code === '1001')?.closing).toBe(60000)
  })
})

const sale = (n: number): Draft => ({
  date: oct + '-08',
  summary: '销售收款',
  evidence: '银行回单',
  entries: [{ ...row('1002', n), flow: 'sales' }, row('5001', -n)]
})
function postDraft(book: Book, draft: Draft) {
  const pending = commit(book, oct, { type: 'save', draft, submit: true })
  const ids = [period(pending).vouchers.at(-1)!.id]
  return commit(pending, oct, { type: 'approve', ids }, { type: 'post', ids })
}
describe('损益结转权限与现金流更正口径', () => {
  function replaceReceipt(book: Book, n: number) {
    const original = period(book).vouchers.at(-1)!
    const proposed = commit(book, oct, { type: 'correct', id: original.id, reason: '按更正回单核对销售金额' })
    const [reversal, replacement] = period(proposed).vouchers.slice(-2)
    const ids = [reversal.id, replacement.id]
    const reviewed = commit(
      proposed,
      oct,
      {
        type: 'save',
        id: replacement.id,
        revision: replacement.revision,
        draft: { ...sale(n), evidence: replacement.evidence }
      },
      { type: 'submit', ids },
      { type: 'approve', ids }
    )
    expect(statement(reviewed, period(reviewed)).flows).toEqual(statement(book, period(book)).flows)
    return commit(reviewed, oct, { type: 'post', ids })
  }

  it('禁止手工、来源及重制凭证记入 3103，提交、复核和记账也独立校验', () => {
    const book = postDraft(activate(), sale(10000))
    const fake = { ...sale(10000), entries: [row('5001', 10000), row('3103', -10000)] }
    expect(validEntries(book, fake.entries, 'en-US')).toContain('3103')
    expect(validate(book, period(book), fake, 'zh-CN')).toContain('3103')
    blocked(book, oct, { type: 'save', draft: fake }, { type: 'save', draft: fake, submit: true })
    const withSource = structuredClone(book)
    period(withSource).sources.push({ ...fake, kind: 'regular', id: 'unsafe' })
    blocked(withSource, oct, { type: 'generate', sources: ['unsafe'] })
    const correction = commit(book, oct, { type: 'correct', id: period(book).vouchers[0].id, reason: '核对' })
    const replacement = period(correction).vouchers.at(-1)!
    blocked(correction, oct, { type: 'save', id: replacement.id, revision: replacement.revision, draft: fake })
    for (const [status, type] of [
      ['draft', 'submit'],
      ['pending', 'approve'],
      ['approved', 'post']
    ] as const) {
      const old = structuredClone(book)
      const voucher = period(old).vouchers[0]
      voucher.status = status
      voucher.entries = fake.entries
      blocked(old, oct, { type, ids: [voucher.id] })
    }
  })

  it('允许启用期初与系统结转，跨期按本年利润变动额核对本期损益', () => {
    const activated = opened(fresh(), [row('1002', 65000), row('3103', -65000)])
    const book = postDraft(activated, sale(10000))
    expect(checkPeriod(book, period(book))).toMatchObject({ profitGap: 0, checks: { profit: true } })
    const closed = finish(book, oct)
    expect(statement(closed, period(closed))).toMatchObject({ result: 75000, profit: 10000 })
    expect(checkPeriod(closed, period(closed, nov))).toMatchObject({
      profitGap: 0,
      checks: { profit: true },
      canClose: true
    })
    const published = commit(closed, nov, { type: 'close' }, { type: 'publish' })
    expect(statement(published, period(published, nov))).toMatchObject({ result: 75000, profit: 0 })
  })

  it('旧账仅试算平衡仍不允许结账或签发，手工伪结转会造成跨表差额', () => {
    const b = postDraft(activate(), sale(10000))
    const p = period(b)
    p.vouchers.push({ ...p.vouchers[0], id: 'legacy', entries: [row('5001', 10000), row('3103', -10000)] })
    expect(statement(b, p)).toMatchObject({ profit: 0, result: 10000 })
    expect(checkPeriod(b, p)).toMatchObject({
      checks: { balance: true, cash: true, profit: false },
      profitGap: 10000,
      canClose: false
    })
    blocked(b, oct, { type: 'close' })
    p.status = 'closed'
    blocked(b, oct, { type: 'publish' })
  })

  it('更正 100 元收款为 80 元只计 80 元，连续更正不重复累计，真实退款继续计入流出', () => {
    const initial = postDraft(activate(), sale(10000))
    const corrected = replaceReceipt(initial, 8000)
    expect(statement(corrected, period(corrected))).toMatchObject({
      cashIn: 8000,
      cashOut: 0,
      cashChange: 8000,
      profit: 8000,
      flows: { sales: 8000, otherOut: 0 }
    })
    expect(cashFlowLines(corrected, period(corrected)).map((r) => r.voucher.kind)).toEqual(['replacement'])
    const final = replaceReceipt(corrected, 7000)
    expect(statement(final, period(final))).toMatchObject({ cashIn: 7000, cashOut: 0, cashChange: 7000 })
    const refund = postDraft(final, {
      date: oct + '-11',
      summary: '实际退款',
      evidence: '退款回单',
      entries: [{ ...row('1002', -1200), flow: 'otherOut' }, row('5001', 1200)]
    })
    const closed = finish(refund, oct)
    expect(statement(closed, period(closed))).toMatchObject({
      cashIn: 7000,
      cashOut: 1200,
      cashChange: 5800,
      profit: 5800,
      flows: { sales: 7000, otherOut: -1200 }
    })
    expect(statement(closed, period(closed, nov))).toMatchObject({ bankOpening: 5800, cashIn: 0, cashOut: 0 })
    expect(period(closed).vouchers.map((v) => v.kind)).toEqual([
      'regular',
      'reversal',
      'replacement',
      'reversal',
      'replacement',
      'regular',
      'closing'
    ])
  })
})

describe('closing and correction boundaries', () => {
  it('splits both sides of an oversized income or expense transfer without losing a fen', () => {
    const max = 9_999_999_999_999
    for (const make of [sale, accrual]) {
      for (const amounts of [[max], [max, 1], [max, max], [6_000_000_000_000, 6_000_000_000_000]]) {
        let b = activate()
        for (const amount of amounts) b = postDraft(b, make(amount))
        const before = statement(b, period(b))
        const lines = closingEntries(b, period(b))
        expect(lines.every((e) => Math.max(e.debit, e.credit) <= max)).toBe(true)
        expect(lines.reduce((sum, e) => sum + e.debit, 0)).toBe(amounts.reduce((sum, n) => sum + n, 0))
        const closed = finish(b, oct)
        expect(period(closed).reportRun?.statement).toEqual(before)
        expect(closingEntries(closed, period(closed))).toEqual([])
      }
    }
  })
  it('rejects a transfer beyond the cumulative precision budget before locking the period', () => {
    const n = 9_999_999_999_999
    const entries = Array.from({ length: 451 }, () => accrual(n).entries).flat()
    const book = postDraft(activate(), { ...accrual(), entries })
    const p = period(book)
    expect(checkPeriod(book, p).ready).toBe(true)
    const close = execute(book, oct, { type: 'closing' }, 'en-US')
    expect(close).toMatchObject({ ok: false, message: 'Closing would exceed exact integer precision' })
    expect(checkPeriod(book, p).locked).toBe(false)
    expect(p.vouchers).toHaveLength(1)
  })

  it('uses the actual posted source for reversal and will not create a competing manual correction', () => {
    let b = finish(recordSources(activate(true), oct), oct)
    b = commit(b, nov, { type: 'generate', sources: ['P11'] })
    const original = period(b, nov).vouchers[0]
    const draft = { ...original, entries: [row('5602', 190000, '管理部'), row('2202', -190000, '苏盛外包')] }
    b = commit(
      b,
      nov,
      { type: 'save', id: original.id, revision: original.revision, draft, submit: true },
      { type: 'approve', ids: [original.id] },
      { type: 'post', ids: [original.id] }
    )
    const postedOriginal = structuredClone(period(b, nov).vouchers[0])
    blocked(b, nov, { type: 'correct', id: original.id, reason: 'duplicate' })
    const sources = period(b, nov)
      .sources.filter((s) => s.id !== 'P11')
      .map((s) => s.id)
    b = commit(b, nov, { type: 'generate', sources })
    const vouchers = period(b, nov).vouchers
    expect(matchesReversal(postedOriginal, vouchers.find((v) => v.kind === 'reversal')!)).toBe(true)
    expect(period(b, nov).sources.find((s) => s.id === 'C01-A')!.entries[0].debit).toBe(180000)
    const ids = vouchers.slice(1).map((v) => v.id)
    b = commit(b, nov, { type: 'submit', ids }, { type: 'approve', ids }, { type: 'post', ids })
    expect(period(b, nov).vouchers[0]).toEqual(postedOriginal)
    expect(period(finish(b, nov), nov).reportRun?.statement.profit).toBe(300000)
  })
  it('requires fresh approval of both unposted corrections after their source changes', () => {
    let b = finish(recordSources(activate(true), oct), oct)
    b = commit(b, nov, { type: 'generate', sources: ['P11', 'C01-A', 'C01-B'] })
    const [original, ...pair] = period(b, nov).vouchers
    const ids = pair.map((v) => v.id)
    b = commit(b, nov, { type: 'submit', ids }, { type: 'approve', ids })
    const old = period(b, nov).vouchers.slice(1)
    const draft = { ...original, entries: [row('5602', 190000, '管理部'), row('2202', -190000, '苏盛外包')] }
    b = commit(b, nov, { type: 'save', id: original.id, revision: original.revision, draft })
    const [updated, ...fresh] = period(b, nov).vouchers
    expect(matchesReversal(updated, fresh[0])).toBe(true)
    expect(fresh[1].entries).toEqual(old[1].entries)
    fresh.forEach((v, i) => {
      expect(v.status).toBe('draft')
      expect(v.revision).toBeGreaterThan(old[i].revision)
      expect(v.approval).toBeUndefined()
      expect(v.reviewer).toBeUndefined()
    })
    blocked(b, nov, { type: 'post', ids })
    const all = [original.id, ...ids]
    expect(
      posted(
        period(
          commit(b, nov, { type: 'submit', ids: all }, { type: 'approve', ids: all }, { type: 'post', ids: all }),
          nov
        )
      )
    ).toHaveLength(3)
  })
})
