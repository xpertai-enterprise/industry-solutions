import { describe, expect, it } from 'vitest'
import { createBook, months, openingExample } from '../simulation/fixtures.js'
import { demoBook, execute } from '../simulation/actions.js'
import {
  cashbook,
  canUnlink,
  duplicateCashDocument,
  matchingVouchers,
  validateCashInput,
  willDiscardOnUnlink
} from './cashbook.js'
import { checkPeriod, statement, cashFlowLines, side } from './ledger.js'
import { hasValidApproval } from './journal.js'
import { MAX_LINE_FEN } from './amount.js'
import type { Book, CashInput, Command, Draft } from './types.js'

const [oct, nov] = months
const bank = '1002'
const cash = '1001'
const receipt: CashInput = {
  account: bank,
  date: oct + '-09',
  summary: '模拟回款',
  category: '收款',
  party: '甲公司',
  counter: '1122',
  aux: '甲公司',
  income: 12345,
  expense: 0,
  flow: 'sales',
  document: 'B-1'
}
const withdrawal: CashInput = {
  account: bank,
  date: oct + '-05',
  summary: '备用金',
  category: '取现',
  counter: cash,
  income: 0,
  expense: 3400,
  flow: 'transfer',
  document: 'T-1'
}
const ordinary = (amount = receipt.income): Draft => ({
  date: receipt.date,
  summary: receipt.summary,
  evidence: receipt.document!,
  entries: [
    { code: '1122', aux: receipt.aux, ...side(-amount) },
    { code: bank, flow: 'sales', ...side(amount) }
  ]
})
const blank = () => createBook('practice', '演练单位', '主账', false)
const view = (book: Book, code = bank, index = 0) => cashbook(book, book.periods[index], code)
const first = (b: Book) => b.periods[0].cashRecords![0]
function apply(book: Book, ...commands: Command[]) {
  for (const command of commands) {
    const result = execute(book, oct, command)
    if (!result.ok) throw Error(command.type + ' ' + result.message)
    book = result.book
  }
  return book
}
function fail(book: Book, ...commands: Command[]) {
  const before = structuredClone(book)
  for (const cmd of commands) {
    expect(execute(book, oct, cmd).ok, cmd.type).toBe(false)
    expect(book).toEqual(before)
  }
}
function active() {
  return apply(
    blank(),
    { type: 'opening', entries: openingExample(), activate: false },
    { type: 'opening', entries: openingExample(), activate: true }
  )
}
const add = (...records: CashInput[]): Command => ({ type: 'cashAdd', records })
const generate = (b: Book): Command => ({ type: 'cashGenerate', recordIds: b.periods[0].cashRecords!.map((r) => r.id) })
function post(b: Book) {
  const ids = b.periods[0].vouchers.filter((v) => v.status === 'draft').map((v) => v.id)
  return apply(b, { type: 'submit', ids }, { type: 'approve', ids }, { type: 'post', ids })
}

describe('cashbook movements and reconciliation', () => {
  it('updates only the targeted cashbook text across both transfer views and deletes atomically with an audit trail', () => {
    const start = apply(active(), add(receipt, withdrawal, { ...receipt, document: 'B-2' }))
    const select = (b: Book) => b.periods[0].cashRecords!.slice(0, 2).map(({ id, revision }) => ({ id, revision }))
    const original = start.periods[0].cashRecords!
    let b = start
    for (const change of [
      { type: 'party', value: '  新往来  ' },
      { type: 'party', value: '' },
      { type: 'summary', value: '  一组收支  ' },
      { type: 'category', value: '周转' }
    ] as const) {
      const previous = b
      b = apply(b, { type: 'cashBatch', rows: select(b), change })
      const after = b.periods[0].cashRecords!
      expect(b.revision).toBe(previous.revision + 1)
      expect(b.logs.slice(1)).toEqual(previous.logs)
      expect(b.logs[0]).toMatchObject({ action: 'cashBatch', count: 2 })
      for (const i of [0, 1]) {
        const old = previous.periods[0].cashRecords![i]
        expect(after[i]).toEqual({
          ...old,
          [change.type]: change.value.trim() || undefined,
          revision: old.revision + 1
        })
      }
      expect(after[2]).toEqual(original[2])
      expect(view(b).closing).toBe(view(start).closing)
      expect(b.accounts).toEqual(start.accounts)
      expect(b.periods[0].vouchers).toEqual(start.periods[0].vouchers)
    }
    expect(view(b, cash).rows[0]).toMatchObject({ summary: '一组收支', category: '周转' })
    const deleted = apply(b, { type: 'cashBatch', rows: select(b), change: { type: 'delete' } })
    expect(deleted.periods[0].cashRecords).toEqual([original[2]])
    expect(deleted.logs[0].detail).toContain(original[0].number)
    expect(deleted.logs[0].detail).toContain(original[1].number)
    expect(view(deleted, cash).rows).toHaveLength(0)
    expect(apply(deleted, add(receipt)).periods[0].cashRecords!.at(-1)?.number).toBe('日-0004')
  })

  it('rejects the entire selection for a stale, repeated, missing, linked, out-of-period or invalid batch entry', () => {
    const b = apply(active(), add(receipt, withdrawal))
    const [one, two] = b.periods[0].cashRecords!.map(({ id, revision }) => ({ id, revision }))
    const rows = [one, two]
    const remove: Command = { type: 'cashBatch', rows, change: { type: 'delete' } }
    fail(
      b,
      { ...remove, rows: [] },
      { ...remove, rows: [one, one] },
      { ...remove, rows: [one, { ...two, revision: 2 }] },
      { ...remove, rows: [one, { ...two, id: 'other' }] },
      { ...remove, change: { type: 'category', value: ' ' } },
      { ...remove, change: { type: 'summary', value: 'x'.repeat(1001) } },
      { ...remove, change: { type: 'party', value: 'x'.repeat(241) } }
    )
    const linked = apply(b, { type: 'cashGenerate', recordIds: [two.id] })
    const selected = [one, { ...two, revision: 2 }]
    fail(linked, { ...remove, rows: selected }, { ...remove, rows: selected, change: { type: 'party', value: '修改' } })
    const closed = apply(b, remove, { type: 'close' })
    fail(closed, remove)
    expect(execute(closed, nov, remove).ok).toBe(false)
    const bulk = apply(active(), add(...Array.from({ length: 500 }, () => ({ ...receipt, document: undefined }))))
    const full = bulk.periods[0].cashRecords!.map(({ id, revision }) => ({ id, revision }))
    fail(bulk, { ...remove, rows: [...full, { id: 'one beyond the limit', revision: 1 }] })
    expect(apply(bulk, { ...remove, rows: full }).periods[0].cashRecords).toEqual([])
  })
  it('projects pre-existing postings and carries forward only posted opening balances', () => {
    const book = demoBook('zh-CN')
    expect(book.periods.every((p) => p.cashRecords === undefined)).toBe(true)
    const previous = view(book)
    const current = view(book, bank, 1)
    expect(previous).toMatchObject({
      opening: 5000000,
      expense: 300000,
      closing: 4700000,
      difference: 0,
      reconciled: true
    })
    expect(current.opening).toBe(previous.closing)
    expect(current.closing).toBe(statement(book, book.periods[1]).bank)
    expect(current.rows.every((r) => !r.record && r.voucher?.status === 'posted')).toBe(true)
    expect(current.reconciled).toBe(true)
    expect(view(book, cash, 1)).toMatchObject({ rows: [], opening: 0, reconciled: true })
    fail(book, add(receipt))
  })
  it('validates the entire batch, internal transfer and nonempty document identity, including both accounts', () => {
    const b = active()
    fail(blank(), add(receipt))
    expect(execute(b, nov, add({ ...receipt, date: nov + '-01' })).ok).toBe(false)
    fail(b, add(), add(...Array.from({ length: 501 }, () => ({ ...receipt, document: undefined }))))
    for (const patch of [
      { account: '1122' },
      { account: '9999' },
      { counter: bank },
      { counter: '3103' },
      { counter: cash },
      { aux: '' },
      { category: ' ' },
      { summary: ' ' },
      { date: '2026-10-32' },
      { date: nov + '-01' },
      { income: 0 },
      { income: 0.5 },
      { income: MAX_LINE_FEN + 1 },
      { income: -1 },
      { expense: 1 },
      { flow: 'vendor' as const },
      { flow: 'transfer' as const }
    ]) {
      const bad = { ...receipt, ...patch }
      expect(validateCashInput(b, b.periods[0], bad, 'en-US')).toBeTruthy()
      fail(b, add(withdrawal, bad))
    }
    const sameDoc = { ...receipt, document: '  ｂ-1 ' }
    fail(b, add(receipt, sameDoc), add(withdrawal, { ...receipt, account: cash, document: ' t-1 ' }))
    const registered = apply(b, add(receipt, { ...receipt, account: cash }, withdrawal))
    expect(duplicateCashDocument(registered.periods[0], sameDoc)).toBe(true)
    expect(duplicateCashDocument(registered.periods[0], sameDoc, first(registered).id)).toBe(false)
    expect(registered.logs[0]).toMatchObject({ action: 'cashAdd', count: 3 })
  })
  it('keeps stable date order, optimistic edits, high water marks and exact gross totals', () => {
    const b = apply(active(), add(receipt, withdrawal, { ...receipt, document: 'B-2' }))
    expect(view(b).rows.map((r) => r.balance)).toEqual([4996600, 5008945, 5021290])
    expect(view(b).rows.map((r) => r.number)).toEqual(['日-0002', '日-0001', '日-0003'])
    const { id, revision } = first(b)
    const edited = apply(b, { type: 'cashEdit', id, revision, record: { ...receipt, income: 100, date: oct + '-02' } })
    expect(view(edited).rows[0]).toMatchObject({ id, revision: 2, balance: 5000100, number: '日-0001' })
    fail(edited, { type: 'cashDelete', id, revision }, { type: 'cashEdit', id, revision, record: receipt })
    const after = apply(edited, { type: 'cashDelete', id, revision: 2 }, add(receipt))
    expect(after.periods[0].cashRecords!.at(-1)?.number).toBe('日-0004')
    expect(after.logs.slice(0, 3).map((r) => r.action)).toEqual(['cashAdd', 'cashDelete', 'cashEdit'])
    const large = Array.from({ length: 500 }, () => ({ ...receipt, income: MAX_LINE_FEN, document: undefined }))
    fail(apply(active(), add(...large)), add(...large))
  })
  it('registers one transfer with two views, one voucher, no fictitious inflow and two locked balances', () => {
    const b = apply(active(), add(withdrawal))
    const id = first(b).id
    expect(view(b)).toMatchObject({ difference: -3400, unlinked: 1, pending: 0, reconciled: false })
    expect(view(b, cash).rows[0]).toMatchObject({ id, account: cash, counter: bank, income: 3400, expense: 0 })
    expect(statement(b, b.periods[0]).bank).toBe(5000000)
    fail(
      b,
      { type: 'close' },
      { type: 'cashGenerate', recordIds: [id, id] },
      { type: 'cashGenerate', recordIds: [id, 'stale'] }
    )
    const generated = apply(b, generate(b))
    expect(view(generated)).toMatchObject({ pending: 1, unlinked: 0, difference: -3400, reconciled: false })
    expect(generated.periods[0].vouchers).toHaveLength(1)
    fail(generated, generate(b), { type: 'close' })
    const posted = post(generated)
    expect(view(posted)).toMatchObject({
      closing: 4996600,
      expense: 3400,
      unlinked: 0,
      pending: 0,
      difference: 0,
      reconciled: true
    })
    expect(view(posted, cash)).toMatchObject({ income: 3400, closing: 3400, reconciled: true })
    expect(statement(posted, posted.periods[0])).toMatchObject({ cashIn: 0, cashOut: 0, bank: 5000000 })
    const closed = apply(posted, { type: 'close' }, { type: 'publish' })
    expect(view(closed, bank, 1).opening).toBe(4996600)
    expect(view(closed, cash, 1).opening).toBe(3400)
    fail(closed, { type: 'cashUnlink', id }, { type: 'cashDelete', id, revision: first(closed).revision }, add(receipt))
  })
  it('prevents a zero-net pair of pending manual records from silently passing close', () => {
    const b = apply(
      active(),
      add(receipt, { ...receipt, document: 'B-2', income: 0, expense: receipt.income, flow: 'otherOut' })
    )
    expect(view(b)).toMatchObject({ difference: 0, unlinked: 2, reconciled: false })
    expect(checkPeriod(b, b.periods[0]).checks.cashbook).toBe(false)
    fail(b, { type: 'close' }, { type: 'closing' })
  })
  it('links exact voucher movements only and blocks edit, discard and duplicate links until released', () => {
    const b = apply(active(), { type: 'save', draft: ordinary() }, add(receipt, { ...receipt, document: 'B-2' }))
    const record = first(b)
    const voucherId = b.periods[0].vouchers[0].id
    const link: Command = { type: 'cashLink', id: record.id, voucherId }
    const unlink: Command = { type: 'cashUnlink', id: record.id }
    const save = (draft: Draft): Command => ({ type: 'save', id: voucherId, revision: 1, draft })
    expect(matchingVouchers(b, b.periods[0], record)).toHaveLength(1)
    for (const draft of [
      ordinary(12346),
      { ...ordinary(), date: oct + '-08' },
      { ...ordinary(), entries: ordinary().entries.map((e) => (e.aux ? { ...e, aux: '乙公司' } : e)) },
      { ...ordinary(), entries: ordinary().entries.map((e) => (e.flow ? { ...e, flow: 'otherIn' as const } : e)) }
    ])
      fail(apply(b, save(draft)), link)
    fail(b, generate(b))
    const linked = apply(b, link)
    expect(canUnlink(linked.periods[0], first(linked))).toBe(true)
    fail(
      linked,
      link,
      { type: 'cashLink', id: b.periods[0].cashRecords![1].id, voucherId },
      { type: 'discard', id: voucherId },
      { type: 'cashEdit', id: record.id, revision: 2, record: receipt },
      { type: 'cashDelete', id: record.id, revision: 2 },
      save(ordinary(12346))
    )
    const pending = apply(linked, { type: 'submit', ids: [voucherId] })
    fail(pending, unlink)
    const returned = apply(pending, { type: 'reject', ids: [voucherId], reason: '核对回单' })
    expect(willDiscardOnUnlink(returned.periods[0], first(returned))).toBe(false)
    const detached = apply(returned, unlink, { type: 'discard', id: voucherId })
    expect(view(detached).unlinked).toBe(2)
  })
  it('reserves existing source numbers even if the user misclassifies the counter account', () => {
    let book = demoBook('zh-CN')
    function run(command: Command) {
      const result = execute(book, nov, command)
      if (!result.ok) throw Error(result.message)
      book = result.book
    }
    const original = book.periods[1].vouchers.find((v) => v.source === 'R03-P')!
    const before = view(book, bank, 1)
    const correct = { ...receipt, date: nov + '-20', income: 350000, aux: '领航信息', document: ' ｒ03-ｐ ' }
    const wrong = { ...correct, counter: '5001', aux: undefined }
    run(add(wrong))
    const record = book.periods[1].cashRecords![0]
    const make: Command = { type: 'cashGenerate', recordIds: [record.id] }
    expect(execute(book, nov, make)).toMatchObject({ ok: false, message: expect.stringContaining('单据号') })
    expect(execute(book, nov, make, 'en-US')).toMatchObject({
      ok: false,
      message: expect.stringContaining('existing document')
    })
    run({ type: 'save', draft: { ...ordinary(350000), date: correct.date, entries: original.entries } })
    const manual = book.periods[1].vouchers.at(-1)!
    run({ type: 'cashEdit', id: record.id, revision: record.revision, record: correct })
    expect(matchingVouchers(book, book.periods[1], book.periods[1].cashRecords![0])).toEqual([original])
    expect(execute(book, nov, { type: 'cashLink', id: record.id, voucherId: manual.id }).ok).toBe(false)
    run({ type: 'discard', id: manual.id })
    run({ type: 'cashLink', id: record.id, voucherId: original.id })
    const after = view(book, bank, 1)
    expect(after.rows).toHaveLength(before.rows.length)
    expect(after).toMatchObject({ income: before.income, closing: before.closing, reconciled: true })
  })
  it('reserves the source on both transfer legs and keeps the source voucher when unlinked', () => {
    const b = active()
    b.periods[0].sources.push({
      ...ordinary(),
      id: 'T-1',
      kind: 'regular',
      date: withdrawal.date,
      entries: [
        { code: cash, ...side(withdrawal.expense), flow: 'transfer' },
        { code: bank, ...side(-withdrawal.expense), flow: 'transfer' }
      ]
    })
    const mirror = { ...withdrawal, account: cash, counter: bank, income: withdrawal.expense, expense: 0 }
    const incoming = apply(b, add(mirror))
    fail(incoming, generate(incoming))
    const reverse = apply(b, add({ ...mirror, income: 0, expense: withdrawal.expense }))
    fail(reverse, generate(reverse))
    const made = apply(incoming, { type: 'generate', sources: ['T-1'] })
    const voucher = made.periods[0].vouchers[0]
    const id = first(made).id
    const linked = apply(made, { type: 'cashLink', id, voucherId: voucher.id })
    expect(willDiscardOnUnlink(linked.periods[0], first(linked))).toBe(false)
    const detached = apply(linked, { type: 'cashUnlink', id })
    expect(detached.periods[0].vouchers).toEqual([voucher])
    fail(detached, generate(detached))
  })
  it('links only the effective replacement after the original source has been corrected', () => {
    const b = active()
    b.periods[0].sources.push({ ...ordinary(), id: 'B-1', kind: 'regular' })
    const posted = post(apply(b, { type: 'generate', sources: ['B-1'] }))
    const original = posted.periods[0].vouchers[0]
    const correcting = apply(posted, { type: 'correct', id: original.id, reason: '补充依据' })
    const corrected = post(correcting)
    const replacement = corrected.periods[0].vouchers.at(-1)!
    expect(replacement).toMatchObject({ kind: 'replacement', corrects: original.id })
    const registered = apply(corrected, add(receipt))
    fail(registered, generate(registered))
    expect(matchingVouchers(registered, registered.periods[0], first(registered))).toEqual([replacement])
    const linked = apply(registered, { type: 'cashLink', id: first(registered).id, voucherId: replacement.id })
    expect(view(linked)).toMatchObject({ income: receipt.income, difference: 0, reconciled: true })
  })
  it('discards only its generated draft on unlink and never posts two versions of one receipt', () => {
    const b = apply(active(), add({ ...receipt, document: 'NEW-1', income: 350000 }))
    const made = apply(b, generate(b))
    const id = first(made).id
    const voucher = made.periods[0].vouchers[0]
    const unlink: Command = { type: 'cashUnlink', id }
    expect(voucher.cashOriginId).toBe(id)
    expect(willDiscardOnUnlink(made.periods[0], first(made))).toBe(true)
    const edited = apply(made, {
      type: 'save',
      id: voucher.id,
      revision: 1,
      draft: { ...ordinary(350000), summary: '经办修改', note: '已核对' }
    })
    const pending = apply(edited, { type: 'submit', ids: [voucher.id] })
    fail(pending, unlink)
    const returned = apply(pending, { type: 'reject', ids: [voucher.id], reason: '重核金额' })
    expect(willDiscardOnUnlink(returned.periods[0], first(returned))).toBe(true)
    for (const book of [made, returned]) {
      const removed = apply(book, unlink)
      expect(removed.periods[0].vouchers).toHaveLength(0)
      expect(removed.logs[0]).toMatchObject({
        action: 'cashUnlinkDiscard',
        detail: expect.stringContaining(voucher.id)
      })
      expect(removed.logs.slice(1)).toEqual(book.logs)
      expect(first(removed).voucherId).toBeUndefined()
      fail(removed, { type: 'submit', ids: [voucher.id] })
      const changed = apply(removed, {
        type: 'cashEdit',
        id,
        revision: first(removed).revision,
        record: { ...receipt, document: 'NEW-1', income: 360000 }
      })
      const posted = post(apply(changed, generate(changed)))
      expect(view(posted)).toMatchObject({ income: 360000, reconciled: true, difference: 0 })
      expect(posted.periods[0].vouchers).toHaveLength(1)
      const current = posted.periods[0].vouchers[0]
      expect(current.id).not.toBe(voucher.id)
      expect(hasValidApproval(posted, posted.periods[0], current)).toBe(true)
      expect(hasValidApproval(posted, posted.periods[0], { ...current, cashOriginId: undefined })).toBe(false)
      fail(posted, unlink)
    }
  })
  it('does not link a retiring posting while a replacement is in progress or duplicate its incoming movement', () => {
    const posted = post(apply(active(), { type: 'save', draft: ordinary() }))
    const v = posted.periods[0].vouchers[0]
    const correcting = apply(posted, { type: 'correct', id: v.id, reason: '重核金额' })
    const replacement = correcting.periods[0].vouchers.find((r) => r.kind === 'replacement')!
    const b = apply(
      correcting,
      { type: 'save', id: replacement.id, revision: replacement.revision, draft: ordinary(12346) },
      add(receipt, { ...receipt, income: 12346, document: 'B-2' })
    )
    const [old, next] = b.periods[0].cashRecords!
    fail(b, { type: 'cashLink', id: old.id, voucherId: v.id }, { type: 'cashGenerate', recordIds: [next.id] })
    const corrected = post(b)
    expect(matchingVouchers(corrected, corrected.periods[0], next).map((r) => r.id)).toEqual([replacement.id])
    expect(matchingVouchers(corrected, corrected.periods[0], old)).toHaveLength(0)
  })
  it('links a posted voucher once and preserves the movement when a correction changes classification', () => {
    const book = apply(post(apply(active(), { type: 'save', draft: ordinary() })), add(receipt))
    const original = book.periods[0].vouchers[0]
    const id = first(book).id
    const linked = apply(book, { type: 'cashLink', id, voucherId: original.id })
    expect(view(linked).rows).toHaveLength(1)
    expect(view(linked).reconciled).toBe(true)
    fail(linked, { type: 'cashUnlink', id }, { type: 'cashDelete', id, revision: 2 })
    const correction = apply(linked, { type: 'correct', id: original.id, reason: '重分类' })
    const replacement = correction.periods[0].vouchers.at(-1)!
    const edit = (draft: Draft): Command => ({
      type: 'save',
      id: replacement.id,
      revision: replacement.revision,
      draft
    })
    fail(correction, edit(ordinary(12400)))
    const adjusted = apply(
      correction,
      edit({ ...ordinary(), entries: [{ code: '1221', ...side(-12345) }, ordinary().entries[1]] })
    )
    const posted = post(adjusted)
    expect(first(posted).voucherId).toBe(original.id)
    expect(view(posted).rows).toHaveLength(1)
    expect(view(posted).rows[0]).toMatchObject({ id, counter: '1221', voucher: { id: replacement.id } })
    expect(view(posted)).toMatchObject({ income: 12345, expense: 0, closing: 5012345, reconciled: true })
    expect(cashFlowLines(posted, posted.periods[0])).toHaveLength(1)
    expect(checkPeriod(posted, posted.periods[0]).canClose).toBe(true)
  })
  it('protects new draft metadata with the approval key and refuses invalid values even for parked drafts', () => {
    const b = active()
    for (const patch of [
      { attachmentCount: -1 },
      { attachmentCount: 1.2 },
      { attachmentCount: 10000 },
      { note: 'x'.repeat(2001) },
      { note: 'a\0b' }
    ])
      fail(b, { type: 'save', draft: { ...ordinary(), ...patch } })
    const saved = apply(b, { type: 'save', draft: { ...ordinary(), attachmentCount: 0, note: '草稿' } })
    const id = saved.periods[0].vouchers[0].id
    const approved = apply(
      saved,
      { type: 'save', id, revision: 1, submit: true, draft: { ...ordinary(), attachmentCount: 3, note: '附件核对' } },
      { type: 'approve', ids: [id] }
    )
    const v = approved.periods[0].vouchers[0]
    expect(v).toMatchObject({ note: '附件核对', attachmentCount: 3 })
    expect(hasValidApproval(approved, approved.periods[0], v)).toBe(true)
    for (const patch of [{ attachmentCount: 0 }, { note: '改动' }]) {
      const tampered = structuredClone(approved)
      Object.assign(tampered.periods[0].vouchers[0], patch)
      fail(tampered, { type: 'post', ids: [id] })
    }
    const original = post(apply(active(), { type: 'save', draft: ordinary() }))
    const plain = original.periods[0].vouchers[0]
    expect(JSON.parse(plain.approval!.contentKey)).toHaveLength(17)
    expect(hasValidApproval(original, original.periods[0], plain)).toBe(true)
  })
})
