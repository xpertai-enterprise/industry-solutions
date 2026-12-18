/**
 * A design fixture for two accounting periods. All inputs are synthetic whole yuan.
 * No database, Xpert dependency, tax logic or production posting engine.
 */
import assert from 'node:assert/strict'

const opening = { bank: 50000, ar: 0, ap: -2000, payroll: 0, capital: -48000, result: 0, revenue: 0, cost: 0, admin: 0 }
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const total = (record) => sum(Object.values(record))

function calculate({
  collection = 3500,
  doubleReceipt = false,
  skipReverse = false,
  reclose = false,
  paid = 600
} = {}) {
  const balance = { ...opening }
  const items = { P09: 2000 }
  const journal = []
  const seen = new Set()
  const audit = []
  const closed = new Set()
  let month = 10
  const commit = (key, dr, cr, amount, details = {}, closing = false) => {
    assert(!closed.has(month), 'period closed')
    assert(!seen.has(key), 'event already posted')
    assert(Object.hasOwn(balance, dr) && Object.hasOwn(balance, cr) && dr !== cr)
    assert(Number.isSafeInteger(amount) && amount > 0)
    const next = { ...items }
    const ar = (dr === 'ar' ? 1 : 0) - (cr === 'ar' ? 1 : 0)
    const ap = (cr === 'ap' ? 1 : 0) - (dr === 'ap' ? 1 : 0)
    for (const [id, delta] of Object.entries(details)) {
      assert.equal(id[0], ar ? 'R' : 'P')
      assert(Number.isSafeInteger(delta))
      next[id] = (next[id] ?? 0) + delta
      assert(next[id] >= 0, 'allocation exceeds open amount')
    }
    assert.equal(total(details), (ar + ap) * amount)
    seen.add(key)
    journal.push({ month, key, dr, cr, amount, closing })
    balance[dr] += amount
    balance[cr] -= amount
    Object.assign(items, next)
    assert.equal(total(balance), 0)
    const subledger = (prefix) =>
      sum(
        Object.entries(items)
          .filter(([id]) => id.startsWith(prefix))
          .map(([, n]) => n)
      )
    assert(balance.ar === subledger('R') && -balance.ap === subledger('P'))
  }
  const close = () => {
    assert(!closed.has(month), 'duplicate close')
    const start = audit.at(-1)?.balance ?? opening
    const operating = journal.filter((v) => v.month === month && !v.closing)
    const cashIn = sum(operating.filter((v) => v.dr === 'bank').map((v) => v.amount))
    const cashOut = sum(operating.filter((v) => v.cr === 'bank').map((v) => v.amount))
    const movement = cashIn - cashOut
    const revenue = -balance.revenue,
      cost = balance.cost,
      admin = balance.admin
    const profit = revenue - cost - admin
    const bridge = profit + (start.ar - balance.ar) + (start.ap - balance.ap) + (start.payroll - balance.payroll)
    assert.equal(movement, bridge)
    assert.equal(movement, balance.bank - start.bank)
    if (revenue) commit(month + '-sales', 'revenue', 'result', revenue, {}, true)
    if (cost) commit(month + '-cost', 'result', 'cost', cost, {}, true)
    if (admin) commit(month + '-expense', 'result', 'admin', admin, {}, true)
    assert.equal(balance.revenue, 0)
    assert.equal(balance.cost, 0)
    assert.equal(balance.admin, 0)
    assert.equal(start.result - balance.result, profit)
    const assets = balance.bank + balance.ar
    assert.equal(assets, -balance.ap - balance.payroll - balance.capital - balance.result)
    const turnover = sum(operating.map((v) => v.amount))
    const withClose = sum(journal.filter((v) => v.month === month).map((v) => v.amount))
    audit.push({
      month,
      revenue,
      cost,
      admin,
      profit,
      cashIn,
      cashOut,
      movement,
      turnover,
      withClose,
      assets,
      bank: balance.bank,
      ar: balance.ar,
      ap: Math.abs(balance.ap),
      payroll: Math.abs(balance.payroll),
      balance: { ...balance },
      items: { ...items }
    })
    closed.add(month)
  }
  assert.equal(total(opening), 0)
  commit('R01', 'ar', 'revenue', 7000, { R01: 7000 })
  commit('R02', 'ar', 'revenue', 5000, { R02: 5000 })
  commit('P10', 'cost', 'ap', 3000, { P10: 3000 })
  commit('OCT-PAY', 'ap', 'bank', 3000, { P09: -2000, P10: -1000 })
  commit('OCT-WAGE', 'admin', 'payroll', 4000)
  close()
  if (reclose) close()
  month = 11
  // The two additional documents refer to R01 and R02. They are not new journal events.
  for (const id of ['R01', 'R02']) assert(seen.has(id))
  commit('NOV-WAGE-PAY', 'payroll', 'bank', 4000)
  commit('P10-PAY', 'ap', 'bank', 2000, { P10: -2000 })
  const receipt = () => commit('B01', 'bank', 'ar', 12000, { R01: -7000, R02: -5000 })
  receipt()
  if (doubleReceipt) receipt()
  commit('R03', 'ar', 'revenue', 9000, { R03: 9000 })
  if (collection) commit('R03-PAID', 'bank', 'ar', collection, { R03: -collection })
  commit('P11-WRONG', 'admin', 'ap', 1800, { P11: 1800 })
  if (!skipReverse) commit('P11-REVERSE', 'ap', 'admin', 1800, { P11: -1800 })
  commit('P11-CORRECT', 'cost', 'ap', 1800, { P11: 1800 })
  commit('P11-PAY', 'ap', 'bank', paid, { P11: -paid })
  commit('NOV-WAGE', 'admin', 'payroll', 4200)
  close()
  return audit
}

const months = calculate()
const summary = months.map(({ balance, items, ...row }) => row)
assert.deepEqual(summary, [
  {
    month: 10,
    revenue: 12000,
    cost: 3000,
    admin: 4000,
    profit: 5000,
    cashIn: 0,
    cashOut: 3000,
    movement: -3000,
    turnover: 22000,
    withClose: 41000,
    assets: 59000,
    bank: 47000,
    ar: 12000,
    ap: 2000,
    payroll: 4000
  },
  {
    month: 11,
    revenue: 9000,
    cost: 1800,
    admin: 4200,
    profit: 3000,
    cashIn: 15500,
    cashOut: 6600,
    movement: 8900,
    turnover: 40700,
    withClose: 55700,
    assets: 61400,
    bank: 55900,
    ar: 5500,
    ap: 1200,
    payroll: 4200
  }
])
assert.deepEqual(months[0].items, { P09: 0, R01: 7000, R02: 5000, P10: 2000 })
assert.deepEqual(months[1].items, { P09: 0, R01: 0, R02: 0, P10: 0, R03: 5500, P11: 1200 })
for (const collection of [0, 1000, 3500, 9000]) {
  const [oct, nov] = calculate({ collection })
  assert.deepEqual(oct, months[0])
  assert.equal(nov.profit, 3000)
  assert.equal(nov.assets, 61400)
  assert.equal(nov.ar, 9000 - collection)
  assert.equal(nov.bank, 52400 + collection)
  assert.equal(nov.movement, 5400 + collection)
}
assert.throws(() => calculate({ collection: 9001 }), /allocation exceeds/)
assert.throws(() => calculate({ paid: 1801 }), /allocation exceeds/)
assert.throws(() => calculate({ doubleReceipt: true }), /event already posted/)
assert.throws(() => calculate({ reclose: true }), /duplicate close/)
// A missing reversal still balances. The independent business expectation detects it.
const wrong = calculate({ skipReverse: true })[1]
assert.equal(wrong.profit, 1200)
assert.equal(wrong.ap, 3000)
assert.notEqual(wrong.profit, summary[1].profit)
console.table(summary)
console.log('Two periods, four collection scenarios, four guards and a missing reversal verified.')
