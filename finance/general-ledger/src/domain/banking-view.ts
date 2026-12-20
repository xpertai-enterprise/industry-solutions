import { monthEnd } from './book.js'
import { toBase, converted, nativePart } from './banking-fx.js'
import type { BankRate } from './banking-model.js'
import { balances, cashVouchers, value } from './ledger.js'
import { emptyBanking, type BankAccount, type BankRow, type BankStatement, type BankNote } from './banking-model.js'
import type { Book, Period } from './types.js'

export type LedgerLeg = {
  base: number
  fx?: BankRate
  id: string
  date: string
  code: string
  amount: number
  summary: string
  voucherId: string
  number: string
  accountId?: string
  originId?: string
}
export type ExternalLeg = BankRow & { accountId: string; batchId: string; base: number }
const sum = (rows: { amount: number }[]) => rows.reduce((a, b) => a + b.amount, 0)
export function enabledOn(account: BankAccount, date: string) {
  return date >= account.start && (!account.end || date <= account.end)
}

/** No inferred owner for a legacy voucher. Each ledger row retains its immutable voucher and line index. */
export function bankingContext(book: Book, period: Period) {
  const state = book.banking ?? emptyBanking()
  const accounts = state.accounts.filter((a) => a.start.slice(0, 7) <= period.id)
  const active = accounts.filter((a) => !a.end || a.end.slice(0, 7) >= period.id)
  const codes = [...new Set(accounts.map((a) => a.code))]
  const batches = state.batches.filter((b) => b.period <= period.id)
  const rows = batches.flatMap((b) => b.rows.map((r) => ({ ...r, accountId: b.accountId, batchId: b.id })))
  const currencies = new Map(accounts.map((a) => [a.id, a.currency]))
  const categories = new Map(state.categories?.map((c) => [c.bankId, c.category]))
  const valid = rows.flatMap((r) => {
    const base = converted(r, currencies.get(r.accountId))
    return base === null ? [] : [{ ...r, base, category: categories.get(r.id) ?? r.category }]
  })
  const byBank = new Map(valid.map((r) => [r.id, r]))
  const assigned = new Map(state.assignments.map((x) => [x.ledgerId, x]))
  const cashCodes = new Set(book.accounts.filter((a) => a.cash).map((a) => a.code))
  const owned = new Set<string>()
  const starts = new Map(
    codes.map((code) => [
      code,
      accounts
        .filter((a) => a.code === code)
        .map((a) => a.start.slice(0, 7))
        .sort()[0]
    ])
  )
  const ledger: LedgerLeg[] = []
  const periods = book.periods.filter((p) => p.id <= period.id)
  for (const p of periods) {
    const effective = cashVouchers(p)
    const live = [...effective, ...p.vouchers.filter((v) => v.status !== 'posted' && v.kind !== 'reversal')]
    for (const v of live) for (const origin of v.bankOrigins ?? []) owned.add(origin.id)
    for (const v of effective) {
      let cashIndex = 0
      v.entries.forEach((entry, index) => {
        if (!cashCodes.has(entry.code)) return
        const origin = v.bankOrigins?.[cashIndex++]
        const first = starts.get(entry.code)
        if (!first || p.id < first) return
        const id = 'J' + v.id + '.' + (index + 1)
        const source = origin && byBank.get(origin.id)
        const owner = origin
          ? source && origin.amount === value(entry)
            ? source.accountId
            : undefined
          : assigned.get(id)?.accountId
        const account = accounts.find((a) => a.id === owner && a.code === entry.code && enabledOn(a, v.date))
        const fx = source?.fx ?? assigned.get(id)?.fx
        const base = value(entry)
        const amount = source ? nativePart(base, source.base, source.amount) : (assigned.get(id)?.fx?.units ?? base)
        ledger.push({
          id,
          code: entry.code,
          base,
          amount,
          fx,
          date: v.date,
          summary: entry.memo || v.summary,
          voucherId: v.id,
          number: v.number ?? v.id,
          accountId: account?.id,
          originId: origin?.id
        })
      })
    }
  }
  const matches = state.matches.filter((m) => m.period <= period.id && !m.undone)
  const byLedger = new Map(ledger.map((l) => [l.id, l]))
  const stale = matches.filter(
    (m) => byLedger.get(m.ledgerId)?.accountId !== m.accountId || byBank.get(m.bankId)?.accountId !== m.accountId
  )
  const pending = rows.filter((r) => !r.duplicateOf && !r.excluded && !byBank.has(r.id))
  const totals = balances(book, period)
  const mapped = codes.map((code) => {
    const first = starts.get(code)!
    const gl = totals.find((r) => r.account.code === code)!
    const source = periods.find((p) => p.id === first)!
    const initial = (first === period.id ? totals : balances(book, source)).find(
      (r) => r.account.code === code
    )!.opening
    const difference =
      initial -
      accounts.filter((a) => a.code === code).reduce((s, a) => s + (toBase(a.opening, a.currency, a.fx) ?? NaN), 0)
    const legs = ledger.filter((l) => l.code === code)
    const unassigned = legs.filter((l) => !l.accountId)
    const allocated = initial - difference + legs.reduce((n, l) => n + (l.accountId ? l.base : 0), 0)
    return {
      code,
      first,
      initial,
      difference,
      unassigned,
      allocated,
      closing: gl.closing,
      balanced: !unassigned.length && !difference && allocated === gl.closing
    }
  })
  return {
    state,
    accounts,
    active,
    batches,
    rows,
    valid,
    byBank,
    ledger,
    byLedger,
    owned,
    matches,
    stale,
    pending,
    mapped
  }
}
export type BankContext = ReturnType<typeof bankingContext>

export function bankReport(ctx: BankContext, account: BankAccount, date: string) {
  const month = date.slice(0, 7)
  const scope = ctx.mapped.find((m) => m.code === account.code)!
  const allBank = ctx.valid.filter((r) => r.accountId === account.id && r.date <= date)
  const allLedger = ctx.ledger.filter((l) => l.accountId === account.id && l.date <= date)
  // Both legs must exist on the statement date. A later receipt never clears yesterday's signed item.
  const links = ctx.matches.filter(
    (m) =>
      m.accountId === account.id &&
      m.period <= month &&
      (ctx.byLedger.get(m.ledgerId)?.date ?? '~') <= date &&
      (ctx.byBank.get(m.bankId)?.date ?? '~') <= date
  )
  const usage = new Map<string, number>()
  for (const link of links)
    for (const key of [link.bankId, link.ledgerId]) usage.set(key, (usage.get(key) ?? 0) + link.amount)
  const notes = new Map<string, BankNote>()
  for (const n of ctx.state.notes) if (n.accountId === account.id && n.period <= month) notes.set(n.lineId, n)
  function line<T extends LedgerLeg | ExternalLeg>(row: T) {
    const remaining = row.amount - Math.sign(row.amount) * (usage.get(row.id) ?? 0)
    const n = notes.get(row.id)
    return { ...row, remaining, explanation: remaining !== 0 && n?.remaining === remaining ? n : undefined }
  }
  const bank = allBank.map(line)
  const ledger = allLedger.map(line)
  const bankOpen = bank.filter((l) => l.remaining !== 0)
  const ledgerOpen = ledger.filter((l) => l.remaining !== 0)
  const pending = ctx.pending.filter((r) => r.accountId === account.id && r.date <= date)
  const stale = ctx.stale.filter((m) => m.accountId === account.id)
  const missing = scope.unassigned.filter((l) => l.date <= date)
  const unexplained = [...bankOpen, ...ledgerOpen].filter((l) => !l.explanation)
  const opening = account.opening + sum(allLedger.filter((l) => l.date.slice(0, 7) < month))
  const bankOpening = account.opening + sum(allBank.filter((l) => l.date.slice(0, 7) < month))
  const bookNet = account.opening + sum(allLedger)
  const bankNet = account.opening + sum(allBank)
  const bankAdjusted = bankNet + ledgerOpen.reduce((n, l) => n + l.remaining, 0)
  const ledgerAdjusted = bookNet + bankOpen.reduce((n, l) => n + l.remaining, 0)
  const entries = (lines: typeof bank | typeof ledger, side: 'bank' | 'ledger') =>
    lines.map((l) => ({
      id: l.id,
      date: l.date,
      side,
      amount: l.amount,
      ...(account.currency === 'CNY' ? {} : { fx: l.fx, base: l.base }),
      remaining: l.remaining,
      owner: l.explanation?.owner,
      reason: l.explanation?.reason
    }))
  const snapshot: BankStatement = {
    ...(account.currency === 'CNY'
      ? {}
      : {
          currency: account.currency,
          openingRate: account.fx,
          baseLedger: allLedger.reduce(
            (n, l) => n + l.base,
            toBase(account.opening, account.currency, account.fx) ?? NaN
          ),
          baseStatement: allBank.reduce(
            (n, l) => n + l.base,
            toBase(account.opening, account.currency, account.fx) ?? NaN
          )
        }),
    accountId: account.id,
    date,
    opening,
    balance: bankNet,
    ledger: bookNet,
    bankAdjusted,
    ledgerAdjusted,
    entries: [...entries(bank, 'bank'), ...entries(ledger, 'ledger')],
    matches: links.map((m) => m.id)
  }
  const exact = [opening, bankNet, bookNet, bankAdjusted, ledgerAdjusted].every(Number.isSafeInteger)
  // Reconcile both units independently. Opposite rounding differences must not disappear into a signature.
  const baseGap =
    account.currency === 'CNY'
      ? 0
      : (snapshot.baseStatement ?? NaN) -
        (snapshot.baseLedger ?? NaN) +
        ledgerOpen.reduce((n, l) => n + (toBase(l.remaining, account.currency, l.fx) ?? NaN), 0) -
        bankOpen.reduce((n, l) => n + (toBase(l.remaining, account.currency, l.fx) ?? NaN), 0)
  const clear =
    baseGap === 0 &&
    exact &&
    (account.currency === 'CNY' ||
      (Number.isSafeInteger(snapshot.baseLedger) && Number.isSafeInteger(snapshot.baseStatement))) &&
    !missing.length &&
    !scope.difference &&
    !pending.length &&
    !stale.length &&
    !unexplained.length &&
    bankAdjusted === ledgerAdjusted
  const signatures = ctx.state.signs.filter((s) => s.accountId === account.id && s.date === date)
  const latest = signatures.at(-1)
  let signed = false
  if (clear && latest) {
    const { actor: _, note: __, revision: ___, ...stored } = latest
    signed = JSON.stringify(stored) === JSON.stringify(snapshot)
  }
  return {
    scope,
    bank,
    ledger,
    bankOpen,
    ledgerOpen,
    links,
    stale,
    pending,
    missing,
    unexplained,
    bankOpening,
    snapshot,
    baseGap,
    clear,
    signed,
    signatures
  }
}
export function accountEnd(account: BankAccount, period: Period) {
  return account.end && account.end.slice(0, 7) === period.id ? account.end : monthEnd(period.id)
}
export function bankingSummary(book: Book, period: Period) {
  const ctx = bankingContext(book, period)
  const reports = ctx.active.map((a) => bankReport(ctx, a, accountEnd(a, period)))
  const unassigned = ctx.mapped.reduce((n, m) => n + m.unassigned.length + Number(!!m.difference), 0)
  const unsigned = reports.filter((r) => !r.signed).length
  const batches = ctx.batches.filter((b) => b.period === period.id)
  const rows = batches.flatMap((b) => b.rows)
  return {
    accounts: ctx.active.length,
    unassigned,
    imported: rows.filter((r) => !r.duplicateOf).length,
    duplicates: rows.filter((r) => r.duplicateOf).length,
    unsupported: ctx.pending.length,
    unmatchedBank: reports.reduce((n, r) => n + r.bankOpen.length, 0),
    unmatchedLedger: reports.reduce((n, r) => n + r.ledgerOpen.length, 0),
    staleMatches: ctx.stale.length,
    unsigned,
    ready: !unsigned && !unassigned && !ctx.stale.length && !ctx.pending.length && ctx.mapped.every((m) => m.balanced)
  }
}

export function bankingEvidence(book: Book, period: Period) {
  const ctx = bankingContext(book, period)
  return ctx.active
    .flatMap((a) => {
      const report = bankReport(ctx, a, accountEnd(a, period))
      return report.snapshot.entries
        .filter((e) => e.remaining)
        .map((e) => ({
          account: a.id,
          currency: a.currency,
          code: a.code,
          side: e.side,
          id: e.id,
          date: e.date,
          amount: e.amount,
          remaining: e.remaining,
          explained: !!e.reason
        }))
    })
    .slice(0, 50)
}
export function bankingDraftSources(book: Book, period: Period) {
  if (!book.active || period.status !== 'open' || period.vouchers.some((v) => v.kind === 'closing')) return []
  const ctx = bankingContext(book, period)
  const used = new Set(ctx.matches.map((m) => m.bankId))
  return ctx.valid.flatMap((l) => {
    const a = ctx.active.find((a) => a.id === l.accountId)
    if (!a || a.end || !l.date.startsWith(period.id + '-') || used.has(l.id) || ctx.owned.has(l.id)) return []
    return [
      {
        id: l.id,
        accountId: a.id,
        code: a.code,
        date: l.date,
        transaction: l.transaction,
        summary: l.summary,
        amount: l.base,
        original: l.amount,
        currency: l.currency,
        fx: l.fx,
        kind: l.kind
      }
    ]
  })
}
