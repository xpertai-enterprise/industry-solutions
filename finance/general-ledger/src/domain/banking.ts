import {
  bankingSchema,
  emptyBanking,
  type BankingCommand,
  type BankBatch,
  type BankRow,
  type ImportRow
} from './banking-model.js'
import { bankingContext, bankReport, enabledOn, type BankContext } from './banking-view.js'
import type { Book, Period, Locale } from './types.js'
import { toBase } from './banking-fx.js'
export * from './banking-model.js'
export * from './banking-view.js'

type Outcome = { ok: true; detail: string } | { ok: false; message: string }
const norm = (s: string) => s.normalize('NFKC').trim().toUpperCase()
// A mapping change to a fee, refund or reversal must not mint a new transaction.
const txKey = (r: ImportRow) => norm(r.transaction)
const facts = (r: ImportRow) => JSON.stringify([r.date, r.amount, r.currency, r.kind, r.fx ? Number(r.fx.rate) : null])
const finiteRange = (rows: number[]) =>
  rows.reduce((sum, amount) => sum + Math.abs(amount), 0) <= Math.floor(Number.MAX_SAFE_INTEGER / 4)
type Import = Extract<BankingCommand['op'], { kind: 'import' }>

/** Deduplicate by account and transaction, never by amount or free text. Preserve duplicates as references in a mixed batch. */
export function importPreview(
  ctx: BankContext,
  period: Period,
  op: Import,
  locale: Locale
): { error: string; rows: BankRow[] } {
  const fail = (zh: string, en: string) => ({ error: locale === 'zh-CN' ? zh : en, rows: [] })
  const account = ctx.active.find((a) => a.id === op.accountId)
  if (!account || account.end) return fail('资金账户不可用', 'This account is inactive')
  const existing = ctx.rows.filter((r) => r.accountId === op.accountId && !r.duplicateOf)
  const transactions = new Map<string, BankRow>(existing.filter((r) => !r.excluded).map((r) => [txKey(r), r]))
  const rows: BankRow[] = []
  const seen = new Set<number>()
  for (const r of op.rows) {
    if (
      (r.fx && r.currency === 'CNY') ||
      (account.currency === r.currency && toBase(r.amount, r.currency, r.fx) === null)
    )
      return fail(
        '第 ' + r.row + ' 行请核对汇率、来源和折算金额',
        'Check rate, evidence and conversion at row ' + r.row
      )
    if (seen.has(r.row) || !r.date.startsWith(period.id + '-') || !enabledOn(account, r.date))
      return fail('请核对源行号、所属期间和账户启用日', 'Check source rows, the period and account start date')
    seen.add(r.row)
    const id = 'F' + (ctx.state.batches.length + 1) + '.' + r.row
    const prior = transactions.get(txKey(r))
    if (prior && facts(prior) !== facts(r))
      return fail(
        '第 ' + r.row + ' 行交易号与已有流水金额、日期、币种、汇率或类型冲突，请核实独立交易号。',
        'Conflicting date, amount, currency, rate or type at row ' + r.row + '. Verify the transaction reference.'
      )
    const next = { ...r, id, ...(prior ? { duplicateOf: prior.id } : {}) }
    rows.push(next)
    if (!prior) transactions.set(txKey(r), next)
  }
  if (!rows.some((r) => !r.duplicateOf))
    return fail('全部交易号已导入，无需重复导入', 'All transactions were already imported')
  if (
    !finiteRange(
      [...existing, ...rows]
        .filter((r) => r.currency === account.currency && !r.duplicateOf && !r.excluded)
        .map((r) => r.amount)
    ) ||
    !finiteRange(
      [...existing, ...rows]
        .filter((r) => r.currency === account.currency && !r.duplicateOf && !r.excluded)
        .map((r) => toBase(r.amount, r.currency, r.fx) ?? NaN)
    )
  )
    return fail('累计流水超过精确金额范围', 'Statement exceeds exact amount limits')
  return { error: '', rows }
}

export function applyBanking(book: Book, period: Period, cmd: BankingCommand, locale: Locale, actor: string): Outcome {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const fail = (zh: string, en: string): Outcome => ({ ok: false, message: t(zh, en) })
  const stale = () => fail('账户或记录已变化，请重新核对', 'Account or item changed. Review again.')
  const parsed = bankingSchema.safeParse(cmd)
  if (!parsed.success) return fail('账户或流水参数有误', 'Invalid account or transaction')
  if (!actor.trim() || !book.active || period.status !== 'open' || period.vouchers.some((v) => v.kind === 'closing'))
    return fail('请先核对经办人及账期状态', 'Check operator and accounting period')
  const { op } = parsed.data
  const ctx = bankingContext(book, period)
  const state = book.banking ?? emptyBanking()
  const success = (...details: (string | number)[]): Outcome => {
    book.banking = state
    return { ok: true, detail: details.join(' · ') }
  }
  const inPeriod = (date: string) => date.startsWith(period.id + '-')
  if (op.kind === 'open') {
    if (toBase(op.opening, op.currency, op.fx) === null)
      return fail('请核对原币期初、汇率和来源', 'Check original opening amount, rate and source')
    if (!book.accounts.some((a) => a.code === op.code && a.cash && a.category === 'asset') || !inPeriod(op.start))
      return fail('请核对资金科目和启用日', 'Check the cash code and start date')
    if (op.type === 'bank' ? !op.bank || !op.tail : !!(op.bank || op.tail))
      return fail('银行账户须填开户行和尾号，现金箱请留空', 'Enter bank and last four digits for bank accounts only')
    if (state.accounts.some((a) => norm(a.name) === norm(op.name)))
      return fail('账户名称已使用', 'Account name already in use')
    const mapped = ctx.mapped.find((m) => m.code === op.code)
    if (op.opening !== 0 && ((mapped && mapped.first !== period.id) || !op.start.endsWith('-01')))
      return fail(
        '只有首次分配该科目的月初可录入期初，后续用凭证记账',
        'Allocate opening balances only on the first day of the initial month for this GL code'
      )
    if (!finiteRange([...ctx.accounts.map((a) => a.opening), op.opening])) return stale()
    const { kind, ...fields } = op
    const id = 'B' + (state.accounts.length + 1)
    state.accounts.push({ ...fields, id })
    return success(t('启用账户', 'Open account'), id, op.code, op.start)
  }
  const account = ctx.active.find((a) => a.id === op.accountId)
  if (!account) return stale()
  const id = account.id
  const scope = ctx.mapped.find((m) => m.code === account.code)!
  if (op.kind === 'resume') {
    if (!account.end || !inPeriod(account.end)) return stale()
    const end = account.end
    delete account.end
    return success(t('撤销本期停用', 'Cancel retirement'), id, end)
  }
  if (account.end && op.kind !== 'sign')
    return fail('请先撤销本期停用', 'Cancel this period’s retirement before making changes')
  if (op.kind === 'opening') {
    if (toBase(op.opening, account.currency, op.fx) === null)
      return fail('请核对原币期初、汇率和来源', 'Check original opening amount, rate and source')
    if (
      scope.first !== period.id ||
      !account.start.endsWith('-01') ||
      account.end ||
      (account.opening === op.opening && account.fx?.rate === op.fx?.rate && account.fx?.source === op.fx?.source)
    )
      return stale()
    if (!finiteRange([...ctx.accounts.filter((a) => a.id !== id).map((a) => a.opening), op.opening])) return stale()
    const old = account.opening
    account.opening = op.opening
    account.fx = op.fx
    return success(
      t('期初分配（百分之一原币）', 'Opening allocation in minor units'),
      id,
      account.currency,
      old,
      '→',
      account.opening
    )
  }
  if (op.kind === 'retire') {
    if (!inPeriod(op.date) || !enabledOn(account, op.date) || account.end) return stale()
    const r = bankReport(ctx, account, op.date)
    const later = [...ctx.ledger, ...ctx.rows].some((l) => l.accountId === id && l.date > op.date)
    if (
      later ||
      r.ledgerOpen.length ||
      r.bankOpen.length ||
      r.pending.length ||
      r.stale.length ||
      r.snapshot.balance ||
      r.snapshot.ledger ||
      r.snapshot.baseStatement ||
      r.snapshot.baseLedger ||
      ctx.rows.some((l) => l.accountId === id && ctx.owned.has(l.id) && !ctx.matches.some((m) => m.bankId === l.id))
    )
      return fail(
        '停用前请清零余额、处理未达项并核查后续收支',
        'Clear balances and open items and check later movements first'
      )
    account.end = op.date
    return success(t('停用账户', 'Retire account'), id, op.date)
  }
  if (op.kind === 'assign') {
    if (account.currency === 'CNY' ? !!op.fx : !op.fx || op.ledgerIds.length !== 1)
      return fail('外币分录请逐笔输入原币金额及汇率', 'Enter original amount and rate for one foreign entry at a time')
    if (new Set(op.ledgerIds).size !== op.ledgerIds.length) return stale()
    for (const ledgerId of op.ledgerIds) {
      const leg = ctx.byLedger.get(ledgerId)
      if (
        !leg ||
        leg.code !== account.code ||
        leg.originId ||
        !inPeriod(leg.date) ||
        !enabledOn(account, leg.date) ||
        !!ctx.active.find((a) => a.id === leg.accountId)?.end ||
        (leg.accountId === id && (!op.fx || (leg.amount === op.fx.units && leg.fx?.rate === op.fx.rate))) ||
        ctx.matches.some((m) => m.ledgerId === ledgerId)
      )
        return fail(
          '仅可分配本期同一科目、未勾对的有效分录',
          'Select current unmatched posted entries for the same GL code'
        )
      if (op.fx && toBase(op.fx.units, account.currency, op.fx) !== leg.base)
        return fail('原币折算额与已记账人民币分录不符', 'Conversion must equal the posted CNY amount')
    }
    const ids = new Set(op.ledgerIds)
    state.assignments = state.assignments.filter((a) => !ids.has(a.ledgerId))
    state.assignments.push(...op.ledgerIds.map((ledgerId) => ({ ledgerId, accountId: id, fx: op.fx })))
    return success(t('分配已记账分录', 'Assign posted lines'), id, op.ledgerIds.join(', '))
  }
  if (op.kind === 'import') {
    const { error, rows } = importPreview(ctx, period, op, locale)
    if (error) return { ok: false, message: error }
    const { kind, ...source } = op
    const batch: BankBatch = { ...source, rows, id: 'F' + (state.batches.length + 1), period: period.id }
    state.batches.push(batch)
    return success(
      t('导入流水', 'Import transactions'),
      id,
      batch.id,
      rows.filter((r) => !r.duplicateOf).length,
      t('重复', 'Duplicates'),
      rows.filter((r) => r.duplicateOf).length
    )
  }
  if (op.kind === 'category') {
    const row = ctx.byBank.get(op.bankId)
    if (!row || row.accountId !== id || !inPeriod(row.date) || row.category === op.category) return stale()
    ;(state.categories ??= []).push({ bankId: row.id, category: op.category, revision: book.revision, actor })
    return success(t('收支类别', 'Category'), id, row.id, row.category ?? '—', '→', op.category)
  }
  if (op.kind === 'exclude') {
    const batch = state.batches.find(
      (b) => b.accountId === id && b.period === period.id && b.rows.some((r) => r.id === op.bankId)
    )
    const row = batch?.rows.find((r) => r.id === op.bankId)
    if (
      !row ||
      row.duplicateOf ||
      row.excluded ||
      ctx.owned.has(row.id) ||
      ctx.matches.some((m) => m.bankId === row.id)
    )
      return fail(
        '仅可排除本期未勾对、未制证的源行',
        'Only current unmatched and unclaimed source rows can be excluded'
      )
    row.excluded = op.reason
    return success(t('排除流水', 'Exclude source row'), id, row.id, op.reason)
  }
  if (op.kind === 'undo') {
    const match = state.matches.find(
      (m) => m.accountId === id && m.id === op.matchId && m.period === period.id && !m.undone
    )
    if (!match) return stale()
    match.undone = op.reason
    return success(t('撤销勾对', 'Undo match'), id, match.id, match.bankId, match.ledgerId, op.reason)
  }
  if (op.kind === 'match') {
    const used = new Map<string, number>()
    for (const line of ctx.matches)
      for (const key of [line.bankId, line.ledgerId]) used.set(key, (used.get(key) ?? 0) + line.amount)
    for (const allocation of op.rows) {
      const bank = ctx.byBank.get(allocation.bankId),
        ledger = ctx.byLedger.get(allocation.ledgerId)
      if (
        !bank ||
        !ledger ||
        bank.accountId !== id ||
        ledger.accountId !== id ||
        Math.sign(bank.amount) !== Math.sign(ledger.amount) ||
        (account.currency !== 'CNY' && Number(bank.fx?.rate) !== Number(ledger.fx?.rate)) ||
        (ledger.originId ? ledger.originId !== bank.id : ctx.owned.has(bank.id))
      )
        return fail('请核对账户、方向和制证来源', 'Check account, direction and voucher origin')
      for (const row of [bank, ledger]) {
        const next = (used.get(row.id) ?? 0) + allocation.amount
        if (next > Math.abs(row.amount))
          return fail('分配金额超出可勾对余额', 'Allocation exceeds the unmatched amount')
        used.set(row.id, next)
      }
    }
    const matches = op.rows.map((row, i) => ({
      ...row,
      id: 'M' + (state.matches.length + i + 1),
      period: period.id,
      accountId: id
    }))
    state.matches.push(...matches)
    return success(t('勾对', 'Match'), id, matches.map((m) => m.id + ' ' + m.bankId + ' ↔ ' + m.ledgerId).join(', '))
  }
  if (op.kind === 'explain') {
    const original = op.side === 'bank' ? ctx.byBank.get(op.lineId) : ctx.byLedger.get(op.lineId)
    if (!original || original.accountId !== id) return stale()
    const matched = ctx.matches
      .filter((m) => (op.side === 'bank' ? m.bankId : m.ledgerId) === original.id)
      .reduce((n, m) => n + m.amount, 0)
    const remaining = original.amount - Math.sign(original.amount) * matched
    if (!remaining) return stale()
    const { kind, ...note } = op
    state.notes.push({ ...note, remaining, period: period.id })
    return success(t('未达说明', 'Outstanding item'), id, op.lineId, op.owner, op.reason)
  }
  if (!inPeriod(op.date) || !enabledOn(account, op.date)) return stale()
  const report = bankReport(ctx, account, op.date)
  if (!report.clear || op.balance !== report.snapshot.balance)
    return fail(
      '请核对实际余额、分配、异常与未达说明',
      'Check actual balance, assignments, exceptions and outstanding items'
    )
  if (report.signed) return fail('该日当前版本已签字', 'Current version already signed')
  state.signs.push({ ...report.snapshot, actor, note: op.note, revision: book.revision })
  return success(t('日结签字', 'Daily sign-off'), id, op.date, 'v' + book.revision, op.note)
}
