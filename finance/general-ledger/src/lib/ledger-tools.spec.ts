import { describe, expect, it, vi } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import type { Command } from '../domain/types.js'
import { createBook } from '../simulation/fixtures.js'
import { bindings, roleKeys } from './capabilities.js'
import { calculators } from './calculators.js'
import { ledgerDisplay, ledgerReference, ledgerTool, ledgerToolName } from './ledger-tools.js'
import { selectLedgerTool } from './select-ledger-tool.js'
import { financeTemplates } from './template.js'

const example = (company = '宁松设计有限公司') =>
  demoBook('zh-CN', {
    id: 'private-book-' + company,
    entityId: 'internal-entity-' + company,
    company,
    name: '企业主账'
  })

describe('Inline scope and ledger action presentation', () => {
  const books = [example(), example('云杉设计')]
  const options = () => ({
    selection: vi.fn(async () => undefined),
    issue: vi.fn(async () => ({ ok: true, widgetId: 'issued', next: 'wait' }))
  })

  it('returns a widget from the initial business query with no extra list request', async () => {
    const picker = options()
    const list = vi.fn(async () => books)
    const verify = vi.fn(async () => true)
    const query = ledgerTool('director', list, undefined, verify, picker)
    const out = JSON.parse(await query.invoke({ op: 'overview', period: '2026-11' }))
    expect(out).toMatchObject({ ok: true, executed: false, status: 'awaiting_selection', widgetId: 'issued' })
    expect(out).not.toHaveProperty('error')
    expect(out).not.toHaveProperty('items')
    expect(JSON.stringify(out)).not.toContain(books[0].company)
    expect(picker.issue).toHaveBeenCalledWith('2026-11', undefined)
    expect(list).toHaveBeenCalledTimes(1)
    expect(verify).toHaveBeenCalledTimes(1)
  })

  it('does not issue a selection card when book enumeration is no longer available', async () => {
    const picker = options()
    const query = ledgerTool(
      'director',
      async () => books,
      undefined,
      async () => false,
      picker
    )
    const result = JSON.parse(await query.invoke({ op: 'overview', period: '2026-11' }))
    expect(result).toMatchObject({ ok: false, executed: false, error: 'FINANCE_OPERATION_DENIED' })
    expect(picker.issue).not.toHaveBeenCalled()
  })

  it.each(roleKeys)('returns reusable scope for %s and accepts it on a separate authorized call', async (role) => {
    const [chosen] = books
    const book = ledgerReference(chosen.entityId, chosen.id)
    const args =
      role === 'director' || role === 'analyst'
        ? { op: 'overview' as const }
        : { op: 'account' as const, account: '1002' }
    const verify = vi.fn(async () => true)
    const choice = { book, period: '2026-11', revision: chosen.revision }
    const picker = options()
    const first = ledgerTool(role, async () => books, undefined, verify, {
      ...picker,
      selection: async () => ({ status: 'submitted' as const, widgetId: 'selected', search: '', page: 1, choice })
    })
    const confirmed = JSON.parse(await first.invoke(args))
    expect(confirmed).toMatchObject({
      ok: true,
      followUp: choice,
      userSelection: choice,
      book: { ref: book },
      period: choice.period
    })
    const next = ledgerTool(role, async () => books, undefined, verify, picker)
    const october = JSON.parse(
      await next.invoke({
        ...args,
        book: confirmed.followUp.book,
        revision: confirmed.followUp.revision,
        period: '2026-10'
      })
    )
    expect(october).toMatchObject({ ok: true, book: { ref: book }, period: '2026-10' })
    expect(october).not.toHaveProperty('userSelection')
    expect(october.followUp).toEqual({ ...choice, period: '2026-10' })
    const samePeriod = JSON.parse(
      await next.invoke({
        ...args,
        book: october.followUp.book,
        period: october.followUp.period,
        revision: october.followUp.revision
      })
    )
    expect(samePeriod).toMatchObject({ ok: true, book: { ref: book }, period: '2026-10' })
    expect(verify).not.toHaveBeenCalled()
    expect(picker.issue).not.toHaveBeenCalled()
    // The model supplies the reference. No per-user default leaks into another request.
    expect(JSON.parse(await next.invoke(args))).toMatchObject({ status: 'awaiting_selection', executed: false })
  })

  it('never broadens a historical reference after revocation or a version change', async () => {
    const [previous, other] = books
    const book = ledgerReference(previous.entityId, previous.id)
    const args = { op: 'overview' as const, book, period: '2026-10', revision: previous.revision }
    const picker = options()
    const revoked = ledgerTool('director', async () => [other], undefined, undefined, picker)
    const changed = ledgerTool(
      'director',
      async () => [{ ...previous, revision: previous.revision + 1 }],
      undefined,
      undefined,
      picker
    )
    const denied = JSON.parse(await revoked.invoke(args))
    const stale = JSON.parse(await changed.invoke(args))
    expect(denied).not.toHaveProperty('followUp')
    expect(stale).not.toHaveProperty('followUp')
    expect(denied).toMatchObject({ ok: false, error: { code: 'BOOK_UNAVAILABLE' } })
    expect(stale).toMatchObject({ ok: false, error: { code: 'REVISION_CHANGED' } })
    expect(picker.issue).not.toHaveBeenCalled()
  })

  it('uses the same pending receipt without rereading the ledgers or publishing again', async () => {
    const list = vi.fn(async () => books)
    const picker = {
      ...options(),
      selection: async () => ({ status: 'pending' as const, widgetId: 'pending-card', search: '', page: 1 })
    }
    const query = ledgerTool('analyst', list, undefined, undefined, picker)
    for (const input of [{ op: 'overview' as const }, { op: 'receivables' as const }]) {
      expect(JSON.parse(await query.invoke(input))).toMatchObject({
        status: 'awaiting_selection',
        widgetId: 'pending-card',
        executed: false
      })
    }
    expect(picker.issue).not.toHaveBeenCalled()
    expect(list).not.toHaveBeenCalled()
  })

  it('keeps explicit choices and failures scoped, and lists ledgers only on request', async () => {
    const picker = options()
    const query = ledgerTool('director', async () => books, undefined, undefined, picker)
    expect(JSON.parse(await query.invoke({ op: 'books' })).items).toHaveLength(2)
    expect(JSON.parse(await query.invoke({ op: 'overview', book: books[0].company, period: '2026-11' })).ok).toBe(true)
    expect(JSON.parse(await query.invoke({ op: 'overview', book: '不存在的公司' })).error.code).toBe('BOOK_UNAVAILABLE')
    expect(JSON.parse(await query.invoke({ op: 'overview', revision: 1 })).error.code).toBe('BOOK_AMBIGUOUS')
    expect(JSON.parse(await query.invoke({ op: 'overview', account: '1002' })).error.code).toBe('INVALID_FILTER')
    const unique = ledgerTool('director', async () => books.slice(0, 1), undefined, undefined, picker)
    expect(JSON.parse(await unique.invoke({ op: 'overview' })).ok).toBe(true)
    const empty = ledgerTool('director', async () => [], undefined, undefined, picker)
    expect(JSON.parse(await empty.invoke({ op: 'overview' })).error.code).toBe('NO_PRACTICE_BOOK')
    expect(picker.issue).not.toHaveBeenCalled()
    expect(query.schema.safeParse({ op: 'books', choose: true }).success).toBe(false)
  })

  it('withholds the card when live access cannot be verified', async () => {
    const picker = options()
    const query = ledgerTool(
      'director',
      async () => books,
      undefined,
      async () => {
        throw new Error('revoked')
      },
      picker
    )
    const result = JSON.parse(await query.invoke({ op: 'overview' }))
    expect(result).toMatchObject({ ok: false, executed: false, error: 'FINANCE_APPOINTMENT_INVALID' })
    expect(picker.issue).not.toHaveBeenCalled()
  })

  it('labels operations for all four roles using only a recognized public operation', () => {
    for (const role of roleKeys) {
      const display = ledgerDisplay(role)
      const query = ledgerTool(role, async () => books)
      expect(query.metadata?.toolDisplay).toMatchObject({ tool: query.name, title: expect.any(Function) })
      expect(display.tool).toBe(query.name)
      expect(display.title?.({ op: 'overview', book: 'sensitive' })).toEqual({
        zh_Hans: '查询经营概览',
        en_US: 'Review operating results'
      })
      expect(query.schema.safeParse({ op: 'overview', period: '2026-11' }).success).toBe(true)
      expect(display.title?.({ op: 'books' })).toMatchObject({ zh_Hans: '查询可用账簿' })
      expect(display.title?.({ op: 'receivables' })).toMatchObject({ zh_Hans: '查询客户欠款' })
      expect(display.title?.({ op: '__proto__' })).toBeUndefined()
      expect(display.title?.(null)).toBeUndefined()
    }
  })
})

describe('Read-only personal Finance tools', () => {
  it('gives every Agent an independent query tool, recomputes exact figures and never changes the supplied Book', async () => {
    const book = example()
    const before = structuredClone(book)
    const read = vi.fn(async () => [book])
    const names = new Set<string>()
    for (const role of roleKeys) {
      const t = ledgerTool(role, read)
      names.add(t.name)
      names.add(calculators[role]().name)
      expect(t.name).toBe(ledgerToolName(role))
      const result = JSON.parse(await t.invoke({ op: 'overview' }))
      expect(result).toMatchObject({
        ok: true,
        role,
        writes: false,
        unit: 'CNY',
        source: 'personal_practice_ledger',
        period: '2026-11',
        revision: book.revision,
        status: 'open',
        published: false,
        posted: 10,
        current: {
          coreRevenue: '9000.00',
          coreCost: '1800.00',
          profit: '3000.00',
          closingCash: '55900.00',
          operatingCashFlow: '8900.00',
          operatingLessProfit: '5900.00',
          priorPeriod: '2026-10',
          priorClosingCash: '47000.00',
          openingCashContinuity: '0.00',
          workingCapitalNetAdjustment: '5900.00',
          cashBridgeExpected: '8900.00',
          cashBridgeResidual: '0.00',
          unexplainedByTheseAdjustments: '0.00',
          workingCapitalAdjustments: [
            { account: '1122', opening: '12000.00', closing: '5500.00', change: '-6500.00', adjustment: '6500.00' },
            {
              account: '2202',
              opening: '-2000.00',
              closing: '-1200.00',
              change: '800.00',
              adjustment: '-800.00',
              effect: expect.stringContaining('现金流出增加')
            },
            { account: '2211', adjustment: '200.00' }
          ]
        },
        previous: { period: '2026-10', closingCash: '47000.00', profit: '5000.00', published: true }
      })
    }
    expect(read).toHaveBeenCalledTimes(4)
    expect(names.size).toBe(8)
    expect(book).toEqual(before)
  })

  it('exposes an exact adjacent-period cash and working-capital bridge', async () => {
    const book = example()
    const t = ledgerTool('analyst', async () => [book])
    const result = JSON.parse(await t.invoke({ op: 'overview', period: '2026-11' })).current
    expect(result).toMatchObject({
      priorPeriod: '2026-10',
      priorClosingCash: '47000.00',
      openingCashContinuity: '0.00',
      workingCapitalNetAdjustment: '5900.00',
      cashBridgeExpected: '8900.00',
      cashBridgeResidual: '0.00',
      unexplainedByTheseAdjustments: '0.00'
    })
    expect(result.workingCapitalAdjustments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ account: '1122', opening: '12000.00', closing: '5500.00', cashEffect: '6500.00' }),
        expect.objectContaining({ account: '2202', opening: '-2000.00', closing: '-1200.00', cashEffect: '-800.00' })
      ])
    )
  })

  it('compares distinct signed reports after the later month has closed', async () => {
    let book = example()
    const apply = (command: Command) => {
      const result = execute(book, '2026-11', command)
      if (!result.ok) throw Error(result.message)
      book = result.book
    }
    apply({ type: 'closing' })
    const ids = [book.periods[1].vouchers.at(-1)!.id]
    apply({ type: 'approve', ids })
    apply({ type: 'post', ids })
    apply({ type: 'close' })
    apply({ type: 'publish' })
    const t = ledgerTool('analyst', async () => [book])
    expect(JSON.parse(await t.invoke({ op: 'overview' }))).toMatchObject({
      current: { period: '2026-11', published: true, profit: '3000.00' },
      previous: { period: '2026-10', published: true, profit: '5000.00' }
    })
  })

  it('does not confuse multiple books, reuse a previous scope, disclose identifiers, or accept authority arguments', async () => {
    const first = example(),
      second = example('新设计有限公司')
    let scope = [first, second]
    const t = ledgerTool('director', async () => scope)
    const list = await t.invoke({ op: 'books' })
    expect(list).not.toContain(first.entityId)
    expect(list).not.toContain(first.id)
    const { items } = JSON.parse(list)
    const { ref } = items[0]
    expect(JSON.parse(await t.invoke({ op: 'overview' }))).toMatchObject({
      ok: false,
      error: { code: 'BOOK_AMBIGUOUS' }
    })
    expect(JSON.parse(await t.invoke({ op: 'overview', book: ref }))).toMatchObject({
      book: { company: first.company }
    })
    const a = { op: 'overview', userId: 'caller-choice', organizationId: 'other', write: true } as const
    await expect(t.invoke(a)).rejects.toThrow()
    scope = [second]
    const unavailable = await t.invoke({ op: 'overview', book: ref })
    expect(JSON.parse(unavailable)).toMatchObject({ ok: false, error: { code: 'BOOK_UNAVAILABLE' } })
    expect(unavailable).not.toContain(first.company)
    expect(JSON.parse(await t.invoke({ op: 'overview' })).book.company).toBe(second.company)
    scope = []
    expect(JSON.parse(await t.invoke({ op: 'overview' })).error.code).toBe('NO_PRACTICE_BOOK')
  })

  it('keeps simultaneous and later calls isolated when an earlier read is still pending', async () => {
    const first = example(),
      second = example('青色设计有限公司')
    let complete: (scope: (typeof first)[]) => void = () => {}
    const pending = new Promise<(typeof first)[]>((resolve) => {
      complete = resolve
    })
    let calls = 0
    const t = ledgerTool('reviewer', async () => (++calls === 1 ? pending : [second]))
    const a = t.invoke({ op: 'overview' })
    await vi.waitFor(() => expect(calls).toBe(1))
    const b = await t.invoke({ op: 'overview' })
    complete([first])
    expect(JSON.parse(b).book.company).toBe(second.company)
    expect(JSON.parse(await a).book.company).toBe(first.company)
  })

  it('distinguishes missing books, future periods, stale data, unsupported filters and scope failures without echoing errors', async () => {
    const inactive = createBook('x', 'Example', 'Book', false)
    const fresh = example()
    const q = ledgerTool('accountant', async () => [fresh])
    expect(JSON.parse(await q.invoke({ op: 'overview', revision: String(fresh.revision) }))).toMatchObject({
      ok: true,
      revision: fresh.revision
    })
    expect(JSON.parse(await q.invoke({ op: 'overview', revision: String(fresh.revision - 1) })).error.code).toBe(
      'REVISION_CHANGED'
    )
    await expect(q.invoke({ op: 'overview', revision: '01' })).rejects.toThrow()
    expect(JSON.parse(await q.invoke({ op: 'overview', revision: fresh.revision - 1 }))).toMatchObject({
      ok: false,
      writes: false,
      error: { code: 'REVISION_CHANGED', current: fresh.revision }
    })
    expect(JSON.parse(await q.invoke({ op: 'overview', period: '2027-01' })).error.code).toBe('PERIOD_UNAVAILABLE')
    expect(JSON.parse(await q.invoke({ op: 'report' })).error.code).toBe('METRIC_UNRESOLVED')
    expect(JSON.parse(await q.invoke({ op: 'review', customer: 'unknown' })).error.code).toBe('INVALID_FILTER')
    const setup = ledgerTool('director', async () => [inactive])
    expect(JSON.parse(await setup.invoke({ op: 'overview' })).error.code).toBe('BOOK_INACTIVE')
    const denied = ledgerTool('director', async () => {
      throw new Error('private database detail')
    })
    const result = await denied.invoke({ op: 'books' })
    expect(result).not.toContain('private database detail')
    expect(JSON.parse(result)).toMatchObject({ ok: false, writes: false, error: { code: 'SCOPE_UNAVAILABLE' } })
  })

  it('distinguishes the balance of a voucher customer from the whole account', async () => {
    const book = example()
    const month = book.periods.find((p) => p.id === '2026-11')!
    month.vouchers = month.vouchers.filter((v) => v.source !== 'B01')
    const t = ledgerTool('accountant', async () => [book])
    const receipt = JSON.parse(await t.invoke({ op: 'voucher', voucher: 'R03-P' }))
    expect(receipt.customerBalancesAtCutoff).toMatchObject([
      { customer: { name: '领航信息' }, opening: '0.00', debit: '9000.00', credit: '3500.00', closing: '5500.00' }
    ])
    const one = JSON.parse(await t.invoke({ op: 'receivables', customer: '领航信息' }))
    expect(one).toMatchObject({ netLedgerReceivables: '17500.00', items: [{ closing: '5500.00' }] })
    const all = JSON.parse(await t.invoke({ op: 'account', account: '1122' }))
    expect(all).toMatchObject({ closing: '17500.00', scope: expect.stringContaining('所有客户') })
  })

  it('reconstructs customer balances and supports both delayed and partial receipts without asserting settlement or new profit', async () => {
    const t = ledgerTool('analyst', async () => [example()])
    const old = JSON.parse(await t.invoke({ op: 'receivables', period: '2026-10', customer: '青禾文化' }))
    expect(old).toMatchObject({ reportVersion: 1, cutoffSeq: 6, items: [{ closing: '12000.00' }] })
    const current = JSON.parse(await t.invoke({ op: 'receivables', book: '宁松设计', customer: '领航信息' }))
    expect(current).toMatchObject({
      customerNet: '5500.00',
      items: [
        { debit: '9000.00', credit: '3500.00', closing: '5500.00', sources: [{ source: 'R03' }, { source: 'R03-P' }] }
      ]
    })
    const ref = current.items[0].customer.ref
    const partial = JSON.parse(await t.invoke({ op: 'scenario', customer: ref, collection: '2750.01' }))
    expect(partial).toMatchObject({
      cashAtCutoff: '55900.00',
      outstanding: '5500.00',
      delayed: { projectedCash: '55900.00' },
      fullCollection: { projectedCash: '61400.00', projectedNetReceivables: '0.00' },
      requested: { projectedCash: '58650.01', projectedNetReceivables: '2749.99', incrementalProfit: '0.00' }
    })
    const high = JSON.parse(await t.invoke({ op: 'scenario', customer: ref, collection: '5500.01' }))
    expect(high.error).toMatchObject({ code: 'COLLECTION_OUT_OF_RANGE', maximum: '5500.00' })
    await expect(t.invoke({ op: 'scenario', collection: '-1' })).rejects.toThrow()
  })

  it('traces a statement to the replacement and its correction pair without returning evidence text, actors or signatures', async () => {
    const book = example()
    const t = ledgerTool('reviewer', async () => [book])
    const trace = JSON.parse(await t.invoke({ op: 'report', metric: 'cost' }))
    expect(trace).toMatchObject({ amount: '1800.00', total: 1, items: [{ source: 'C01-B', contribution: '1800.00' }] })
    const result = await t.invoke({ op: 'voucher', voucher: trace.items[0].ref })
    const record = book.periods[1].vouchers.find((v) => v.source === 'C01-B')!
    for (const privateText of [
      record.author,
      record.evidence,
      record.summary,
      record.approval!.contentKey,
      book.entityId
    ]) {
      expect(result).not.toContain(privateText)
    }
    expect(JSON.parse(result)).toMatchObject({
      source: 'personal_practice_ledger',
      sourceNumber: 'C01-B',
      revision: book.revision,
      status: book.periods[1].status,
      voucherRevision: record.revision,
      voucherStatus: record.status,
      kind: 'replacement',
      approvalMatchesContent: true,
      related: [{ source: 'P11' }, { source: 'C01-A' }],
      items: [
        { account: '5401', debit: '1800.00' },
        { account: '2202', credit: '1800.00' }
      ]
    })
    expect(JSON.parse(await t.invoke({ op: 'review' }))).toMatchObject({
      correctionGroups: 1,
      unposted: 0,
      pendingClosingBalances: 3,
      checks: { profit: true, corrections: true }
    })
    const prior = JSON.parse(await t.invoke({ op: 'report', metric: 'ar', comparison: true }))
    expect(prior).toMatchObject({ amount: '12000.00', items: [{ source: 'R01' }, { source: 'R02' }] })
    const account = JSON.parse(await t.invoke({ op: 'account', account: '1122' }))
    expect(account).toMatchObject({ opening: '12000.00', debit: '9000.00', credit: '15500.00', closing: '5500.00' })
  })
})

describe('Finance Assistant graph', () => {
  it('keeps operational guidance and read-only tools tied to each participant', () => {
    for (const [i, role] of roleKeys.entries()) {
      const template = financeTemplates[i]
      const body = template.dslContent!
      expect(body).toContain(bindings[role].provider)
      expect(body).toContain(ledgerToolName(role))
      expect(body).toContain('revision')
      for (const other of roleKeys.filter((key) => key !== role)) expect(body).not.toContain(ledgerToolName(other))
    }
  })
})

describe('Operational evidence for authorized Finance Assistants', () => {
  it('separates allocation, conflicting terms and authorized resources across all four tools', async () => {
    let book = example()
    const p = book.periods[1]
    function ref(source: string) {
      const voucher = p.vouchers.find((v) => v.source === source)!
      return voucher.id + '#' + voucher.entries.findIndex((e) => e.code === '1122')
    }
    const item = ref('R03')
    const commands: Command[] = [
      {
        type: 'operations',
        op: { kind: 'allocate', payment: ref('R03-P'), parts: [{ item, amount: 350000 }], basis: 'Receipt' }
      },
      { type: 'operations', op: { kind: 'terms', item, contract: 'A', due: '2026-11-25' } },
      { type: 'operations', op: { kind: 'terms', item, contract: 'B', due: '2026-12-01' } }
    ]
    for (const command of commands) {
      const r = execute(book, p.id, command)
      if (!r.ok) throw Error(r.message)
      book = r.book
    }
    const before = structuredClone(book)
    for (const role of roleKeys) {
      const t = ledgerTool(role, async () => [book])
      const result = JSON.parse(await t.invoke({ op: 'settlements', period: p.id }))
      expect(result).toMatchObject({ ok: true, writes: false, revision: book.revision, allocations: 1, valid: true })
      const line = result.items.find((row: { source: string }) => row.source === 'R03')
      expect(line).toMatchObject({ unallocated: '5500.00', conflictingTerms: true })
      expect(line).not.toHaveProperty('overdueDays')
      expect(JSON.parse(await t.invoke({ op: 'banking', period: p.id }))).toMatchObject({
        ok: true,
        checks: { accounts: 0, imported: 0 }
      })
      expect(JSON.parse(await t.invoke({ op: 'resources', period: p.id }))).toMatchObject({
        ok: true,
        originals: { files: 0 }
      })
      const staff = ledgerTool(role, async () => [{ ...book, team: { as: 'review', members: [] } }])
      expect(JSON.parse(await staff.invoke({ op: 'resources', period: p.id }))).not.toHaveProperty('originals')
    }
    expect(book).toEqual(before)
  })
})

describe('Explicit ledger selection and directory isolation', () => {
  const books = Array.from({ length: 14 }, (_, index) => example('演练企业' + (index + 1)))
  const target = books[13]
  const choice = { book: ledgerReference(target.entityId, target.id), period: '2026-10', revision: target.revision }
  const issued = { widgetId: 'card', search: '', page: 4, toolCallId: 'pick-it' }
  const submitted = { ...issued, status: 'submitted' as const, choice }
  const issue = vi.fn(async () => ({ ok: true, widgetId: 'card' }))

  it.each(roleKeys)(
    'uses a dedicated server picker for %s without turning a partial directory into choices',
    async (role) => {
      const list = async () => books
      const directory = ledgerTool(role, list)
      const first = JSON.parse(await directory.invoke({ op: 'books' }))
      expect(first).toMatchObject({ purpose: 'directory_only', total: 14, nextPage: 2 })
      expect(first.items).toHaveLength(10)
      expect(first.items[0]).not.toHaveProperty('selectionLabel')
      const second = JSON.parse(await directory.invoke({ op: 'books', page: 2 }))
      expect(second.items[3].ref).toBe(choice.book)
      const select = selectLedgerTool(role, list, async () => true, { issue, selection: async () => undefined })
      expect(select.name).toBe('finance_select_ledger')
      expect(select.schema.safeParse({ options: first.items }).success).toBe(false)
      const start = JSON.parse(await select.invoke({ period: '2026-11' }))
      expect(start).toMatchObject({ ok: true, executed: false, status: 'awaiting_selection', widgetId: 'card' })
      expect(start).not.toHaveProperty('items')
      const resume = selectLedgerTool(role, list, async () => true, { issue, selection: async () => submitted })
      const selected = JSON.parse(await resume.invoke({ period: '2026-11' }))
      expect(selected).toMatchObject({
        ok: true,
        status: 'selected',
        selectionOnly: true,
        confirmation: `企业「${target.company}」 · 账簿「${target.name}」 · 会计期间 2026-10`,
        role,
        period: '2026-10',
        book: { ref: choice.book },
        followUp: choice
      })
      expect(selected).not.toHaveProperty('items')
      expect(selected).not.toHaveProperty('revenue')
    }
  )

  it('does not read or reissue during a pending or cancelled choice, or after role revocation', async () => {
    const list = vi.fn(async () => books)
    const publish = vi.fn(async () => ({ ok: true, widgetId: 'card' }))
    for (const status of ['pending', 'cancelled'] as const) {
      const tool = selectLedgerTool('analyst', list, async () => true, {
        issue: publish,
        selection: async () => ({ ...issued, status })
      })
      expect(JSON.parse(await tool.invoke({}))).toMatchObject({
        executed: false,
        status: status === 'pending' ? 'awaiting_selection' : 'cancelled'
      })
    }
    const revoked = selectLedgerTool('analyst', list, async () => false, {
      issue: publish,
      selection: async () => submitted
    })
    expect(JSON.parse(await revoked.invoke({}))).toMatchObject({ error: 'FINANCE_OPERATION_DENIED', executed: false })
    expect(publish).not.toHaveBeenCalled()
    expect(list).not.toHaveBeenCalled()
  })

  it('checks actual book access, revision and period again when the selection resumes', async () => {
    const cases: [typeof books, string][] = [
      [books.slice(0, 1), 'BOOK_UNAVAILABLE'],
      [[{ ...target, revision: target.revision + 1 }], 'REVISION_CHANGED'],
      [[{ ...target, periods: [] }], 'PERIOD_UNAVAILABLE']
    ]
    for (const [available, error] of cases) {
      const tool = selectLedgerTool(
        'director',
        async () => [...available],
        async () => true,
        { issue, selection: async () => submitted }
      )
      expect(JSON.parse(await tool.invoke({}))).toMatchObject({ ok: false, executed: false, error })
    }
  })
})
