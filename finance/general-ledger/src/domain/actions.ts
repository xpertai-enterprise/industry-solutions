import { grantAccess } from './access.js'
import { applyBanking } from './banking.js'
import { applyDocuments, documentsGuard } from './documents.js'
import { applySubledger, preservesSubledgerLink } from './subledger.js'
import {
  applyOperations,
  operationsGuard,
  extendCalendar,
  backfillDemoPeriod,
  enableDemoBackfill
} from './operations.js'
import { auditLabel, type AuditAction, type Log } from './audit.js'
import { isSoloBook, type Book, type Command, type Draft, type Entry, type Locale, type Period, type Voucher } from './types.js'
import {
  checkPeriod,
  closingOnlyMessage,
  manualAccount,
  posted,
  validate,
  validateClosing,
  validateDraftExtras,
  money
} from './ledger.js'
import { exposures, canRecordDecision } from './receivables.js'
import { journalBatch, hasValidApproval } from './journal.js'
import { createCloseRun, createReportRun, refreshSubsequentReportRuns } from './report-run.js'
import { monthEnd } from './book.js'
import { applyOpening, sameOpening } from './opening.js'
import { applyPayroll } from './payroll.js'
import { applyControl, preservesAdjustment } from './controls.js'
import { applyMigration, missingOriginals, migrationDiff, migrationMatches } from './migration.js'
import { replayLinks } from './migration-links.js'
import { requiresDecision, withdrawReturned } from './month-close.js'
import { totalsFit } from './amount.js'
import { completePairs, canStartCorrection, refreshCorrections, reverse } from './corrections.js'
import { applyCashCommand, cashTotalsFit } from './cash-actions.js'
import { preservesCashLink } from './cash-links.js'
export type Result = { ok: true; book: Book; message: string } | { ok: false; message: string }
export function execute(
  original: Book,
  periodId: string,
  command: Command,
  locale: Locale,
  actor: string,
  source?: { requestId: string; decision?: string }
): Result {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const fail = (message: string): Result => ({ ok: false, message })
  const principal = actor.trim()
  if (principal === '') return fail(t('缺少经办人身份', 'Missing operator identity'))
  // Mutate an isolated copy. A rejected command never leaks a partial transition.
  const book = structuredClone(original)
  book.revision = original.revision + 1
  const period = book.periods.find((p) => p.id === periodId)
  if (!period) return fail(t('期间不存在', 'Period not found'))
  const p: Period = period
  if (requiresDecision(p, command) && !source?.decision)
    return fail(t('请在月结项目的真人待办中办理该操作', 'This action requires a decision in the month-close project.'))
  const event = (action: AuditAction, detail: string, count?: number): Result => {
    if (
      book.migration &&
      command.type !== 'access' &&
      !(command.type === 'documents' && command.op.type === 'download') &&
      !migrationMatches(book, p)
    )
      return fail(
        t(
          '迁移月份只允许与清单一致的业务凭证。请核对来源、日期、科目、辅助、金额和现金流。',
          'Imported months require the original mapped journals. Check dates, sources, accounts, dimensions, amounts and cash flows.'
        )
      )
    const log: Log = { actor: principal, period: p.id, action, date: monthEnd(p.id), detail, count }
    book.logs.unshift(log)
    return { ok: true, book, message: auditLabel(log, locale) }
  }
  if (command.type === 'migration' || command.type === 'controls') {
    const effect =
      command.type === 'migration'
        ? applyMigration(book, p, command, locale, principal)
        : applyControl(book, p, command, locale, principal)
    if (!effect.ok) return effect
    return event(command.type, effect.detail)
  }
  if (command.type === 'access') {
    const error = grantAccess(book, command, locale)
    return error ? fail(error) : event('access', [command.code.slice(-6), command.role, command.expires].join(' · '))
  }
  if (command.type === 'operations' && command.op.kind === 'extend') {
    const extended = extendCalendar(book, p, command.op.months, locale)
    return extended.ok ? event('operations', extended.detail) : extended
  }
  if (command.type === 'operations' && command.op.kind === 'backfillDemo') {
    const backfilled = backfillDemoPeriod(book, p, command.op.month, locale)
    return backfilled.ok ? event('operations', backfilled.detail) : backfilled
  }
  if (command.type === 'operations' && command.op.kind === 'enableDemoBackfill') {
    const enabled = enableDemoBackfill(book, p, locale)
    return enabled.ok ? event('operations', enabled.detail) : enabled
  }
  if (command.type === 'operations' && command.op.kind === 'refreshReports') {
    const refresh = command.op
    const from = book.periods.find((candidate) => candidate.id === refresh.from)
    if (!book.sample || !from || from.status !== 'closed' || !from.published)
      return fail(
        t('只能刷新已签发模拟期间之后的冻结报表。', 'Only signed sample periods can refresh later frozen reports.')
      )
    const refreshed = refreshSubsequentReportRuns(book, from, principal)
    if (!refreshed.length) return fail(t('没有需要刷新的后续冻结报表。', 'No later frozen reports need refreshing.'))
    return event(
      'operations',
      t('已刷新后续冻结报表 ' + refreshed.join('、'), 'Refreshed later frozen reports ' + refreshed.join(', '))
    )
  }
  if (command.type === 'documents' && command.op.type === 'download' && book.active && p.status !== 'future') {
    const change = applyDocuments(book, p, command, locale, principal, () => {
      throw new Error('Read-only operation')
    })
    return change.ok ? event('documents', change.detail) : change
  }
  if (command.type === 'decision') {
    const item = exposures(book, p).find((r) => r.customer === command.customer)
    if (
      !item ||
      p.status === 'future' ||
      item.basis !== command.basis ||
      !canRecordDecision(item.current, command.step)
    )
      return fail(t('协作进度或账面依据已更新，请重新核对', 'Review the updated ledger or handoff'))
    const { step, basis, customer } = command
    const note = command.note.trim()
    if ((step === 'adopt' || step === 'defer') && !note) return fail(t('请写明决策依据', 'Enter your rationale'))
    p.decisions = [{ customer, step, basis, note }, ...(p.decisions ?? [])]
    return event(step, [customer, money(item.balance), note].filter(Boolean).join(' · '))
  }
  if (['closing', 'close'].includes(command.type) && book.migration?.data.checks.some((m) => m.month === p.id)) {
    const batch = book.migration.batches.find((m) => m.month === p.id)
    if (!batch || missingOriginals(book, p).length || migrationDiff(book, p).some((x) => x.delta))
      return fail(
        t(
          '旧账未完整迁入。请核对迁移差额与原件。',
          'Resolve migration differences and verify attachments before closing.'
        )
      )
  }
  if (['closing', 'close', 'publish'].includes(command.type) && posted(p).some((v) => !hasValidApproval(book, p, v)))
    return fail(t('历史分录与复核依据不一致，请核对审签记录', 'Posted contents differ from the approved version'))
  if (command.type === 'publish') {
    if (p.status !== 'closed' || p.published)
      return fail(t('只能签发已结账且未发布的报表', 'Close the period before publishing once'))
    const check = checkPeriod(book, p)
    if (!check.ready || check.remaining.length)
      return fail(t('请先核对结账检查和损益结转', 'Review the closing checks before publication'))
    p.closeRun ??= createCloseRun(book, p, principal)
    p.reportRun = createReportRun(book, p, principal)
    p.published = true
    return event('publish', p.id + ' · V1')
  }
  if (p.status !== 'open') return fail(t('该期未开放，账簿仅供查询', 'This period is read-only'))
  if (command.type === 'account') {
    const a = command.account
    if (
      !/^\d{4,8}$/.test(a.code) ||
      !a.name.trim() ||
      book.accounts.some((r) => r.code === a.code || r.name === a.name.trim())
    )
      return fail(t('科目编码需为 4–8 位数字，编码和名称不可重复', 'Use 4–8 digits and a unique name and code'))
    if (a.cash && a.category !== 'asset') return fail(t('资金科目须属于资产', 'Cash must be an asset'))
    book.accounts.push({ ...a, name: a.name.trim() })
    book.accounts.sort((a, b) => a.code.localeCompare(b.code))
    return event('account', a.code + ' · ' + a.name)
  }
  if (command.type === 'opening') {
    if (book.active || periodId !== book.periods[0]?.id) return fail(t('期初已冻结', 'Opening balances are locked'))
    if (book.migration && !sameOpening(book.migration.data.opening, command.entries))
      return fail(t('迁移期初必须与已核对文件一致', 'Opening must match the checked import.'))
    const error = applyOpening(book, command, principal, locale)
    if (error) return fail(error)
    return event(
      command.activate ? 'openingActivated' : 'openingSaved',
      (command.activate && isSoloBook(book) ? t('单人自查确认 · ', 'Solo self-check confirmed · ') : '') +
        money(book.opening.reduce((n, e) => n + e.debit, 0))
    )
  }
  if (!book.active) return fail(t('请先审核启用期初', 'Approve opening balances first'))
  if (command.type === 'withdrawReturnedClosing') {
    if (!book.monthCloseProjectId || !source?.requestId || !withdrawReturned(p, command, principal, source.requestId))
      return fail(
        t('只能由原制单人撤回当前版本的已退回结转单', 'Only the maker can withdraw this exact returned transfer.')
      )
    return event(command.type, command.id)
  }
  const state = checkPeriod(book, p)
  const unavailable = t('记录已变化，请重新核对', 'Record changed. Review the current version.')
  const attach = (d: Draft, kind: Voucher['kind'] = 'regular', source?: string, corrects?: string) => {
    p.sequence = (p.sequence ?? p.vouchers.length) + 1
    const key = p.id + '-' + p.sequence
    const v: Voucher = {
      date: d.date,
      entries: structuredClone(d.entries),
      summary: d.summary,
      evidence: d.evidence,
      ...(d.attachmentCount !== undefined ? { attachmentCount: d.attachmentCount } : {}),
      ...(d.note !== undefined ? { note: d.note } : {}),
      source,
      kind,
      corrects,
      id: key,
      status: 'draft',
      revision: 1,
      author: principal
    }
    p.vouchers.push(v)
    return v
  }
  const frozen = t('已生成结转凭证，请完成期末处理', 'Closing voucher created. Complete closing first.')
  const linkedError = documentsGuard(book, p, command, locale) || operationsGuard(book, p, command, locale)
  if (linkedError) return fail(linkedError)
  if (
    command.type === 'operations' &&
    book.migration?.data.links?.length &&
    book.migration.data.checks.some((row) => row.month === p.id) &&
    !['partner', 'terms', 'resolve'].includes(command.op.kind)
  )
    return fail(
      t('迁移月往来与汇兑按来源重建，请在后续月份办理变更。', 'Adjust imported settlements in a later period.')
    )
  if (!preservesAdjustment(book, p, command))
    return fail(
      t(
        '跨期调整分录必须逐行冲抵原凭证，请核对科目、辅助项和金额。',
        'Prior adjustments must offset each original line, including its account, auxiliary and amount.'
      )
    )
  if (
    (command.type === 'discard' || command.type === 'correct' || command.type === 'save') &&
    command.id &&
    !preservesSubledgerLink(book, command.id, command.type === 'save' ? command.draft : undefined)
  )
    return fail(t('该凭证已关联业务子账，请从子账核对登记', 'Review this linked voucher in Subledgers.'))
  if (
    command.type === 'payroll' ||
    command.type === 'banking' ||
    command.type === 'documents' ||
    command.type === 'subledger' ||
    command.type === 'operations'
  ) {
    if (state.locked) return fail(frozen)
    const size = p.vouchers.length
    if (
      command.type === 'subledger' &&
      command.op.kind === 'record' &&
      command.op.event.kind === 'payroll' &&
      book.payroll?.lines.some((l) => l.month === p.id)
    )
      return fail(t('已有人员明细，请从工资条生成汇总', 'Use the payslips to generate the summary.'))
    const changed =
      command.type === 'payroll'
        ? applyPayroll(book, p, command, locale, principal, (d) => attach(d))
        : command.type === 'banking'
          ? applyBanking(book, p, command, locale, principal)
          : command.type === 'documents'
            ? applyDocuments(book, p, command, locale, principal, (d) => attach(d))
            : command.type === 'subledger'
              ? applySubledger(book, p, command, locale, principal, (d) => attach(d))
              : applyOperations(book, p, command, locale, principal, (d) => attach(d))
    if (!changed.ok) return changed
    if (command.type === 'subledger' && command.op.kind === 'void' && book.payroll) {
      const id = command.op.id
      book.payroll.runs = book.payroll.runs.filter((r) => r.ref !== id)
    }
    for (const draft of p.vouchers.slice(size)) {
      const invalid = validate(book, p, draft, locale)
      if (invalid) return fail(invalid)
    }
    return event(command.type, changed.detail)
  }
  const cashOverflow = t('日记账累计发生额超过精确金额范围', 'Cashbook totals exceed exact integer precision')
  if (
    command.type === 'cashAdd' ||
    command.type === 'cashBatch' ||
    command.type === 'cashEdit' ||
    command.type === 'cashDelete' ||
    command.type === 'cashGenerate' ||
    command.type === 'cashLink' ||
    command.type === 'cashUnlink'
  ) {
    if (state.locked) return fail(frozen)
    const changed = applyCashCommand(book, p, command, locale, attach)
    if (!changed.ok) return changed
    if (!cashTotalsFit(book, p)) return fail(cashOverflow)
    return event(changed.discardedDraft ? 'cashUnlinkDiscard' : command.type, changed.detail, changed.count)
  }
  if ((command.type === 'close' || command.type === 'closing') && !state.checks.cashbook)
    return fail(
      t('日记账仍有未制证、未记账或不匹配的收支，请先核对', 'Reconcile cashbook entries with posted vouchers first')
    )
  if (command.type === 'discard') {
    if (book.migration?.batches.some((m) => m.pairs.some((x) => x.voucher === command.id)))
      return fail(t('迁移凭证须保留原始来源关联。', 'Keep imported vouchers linked to their source.'))
    const v = p.vouchers.find((v) => v.id === command.id)
    if (!v || v.kind !== 'regular' || v.source || !['draft', 'returned'].includes(v.status)) return fail(unavailable)
    if (p.cashRecords?.some((r) => r.voucherId === v.id))
      return fail(t('请先在日记账解除凭证关联', 'Unlink this voucher in the cashbook first'))
    p.vouchers = p.vouchers.filter((r) => r.id !== v.id)
    return event('discard', v.id + ' · ' + v.summary)
  }
  if (command.type === 'generate') {
    if (state.locked) return fail(frozen)
    const ids = new Set(command.sources)
    const candidates = state.missing.filter((v) => ids.has(v.id))
    if (!ids.size || ids.size !== candidates.length || ids.size !== command.sources.length) return fail(unavailable)
    if (candidates.some((src) => src.kind === 'closing' || !src.entries.every(manualAccount)))
      return fail(closingOnlyMessage(locale))
    if (!completePairs(candidates, p))
      return fail(
        t(
          '请核对原凭证，同时选择唯一的冲回和重制凭证',
          'Select the original and one complete reversal and replacement pair'
        )
      )
    for (const src of candidates) {
      if (!src.corrects) {
        attach(src, src.kind, src.id)
        continue
      }
      const original = p.vouchers.find((v) => v.source === src.corrects)
      if (!original) return fail(unavailable)
      // The source document stays unchanged. The reversal offsets the actual journal entry.
      const draft = src.kind === 'reversal' ? { ...src, entries: reverse(original.entries) } : src
      attach(draft, src.kind, src.id, original.id)
    }
    return event('generate', candidates.map((s) => s.id).join(' / '), ids.size)
  }
  if (command.type === 'save') {
    if (state.locked) return fail(frozen)
    const d = command.draft
    const extrasError = validateDraftExtras(d, locale)
    if (extrasError) return fail(extrasError)
    if (!d.entries.every(manualAccount)) return fail(closingOnlyMessage(locale))
    const prev = p.vouchers.find((v) => v.id === command.id)
    if (command.id && (!prev || prev.revision !== command.revision || !['draft', 'returned'].includes(prev.status)))
      return fail(unavailable)
    const invalid = validate(book, p, d, locale)
    if (command.submit && invalid) return fail(invalid)
    const v = prev ?? attach(d)
    if (prev) {
      if (!preservesCashLink(book, p, v, d))
        return fail(
          t('凭证与日记账收支不符，请先核对日记账关联', 'The voucher no longer matches the linked cash movement')
        )
      if (
        v.kind === 'reversal' &&
        JSON.stringify(d.entries.map((r) => [r.code, r.aux, r.debit, r.credit])) !==
          JSON.stringify(v.entries.map((r) => [r.code, r.aux, r.debit, r.credit]))
      )
        return fail(t('冲回分录需与原凭证完全相反', 'Reversal must offset the original entries'))
      v.date = d.date
      v.entries = structuredClone(d.entries)
      v.summary = d.summary
      v.evidence = d.evidence
      v.attachmentCount = d.attachmentCount
      v.note = d.note
      v.revision++
      if (!refreshCorrections(p, v, principal)) return fail(unavailable)
    }
    v.status = command.submit ? 'pending' : 'draft'
    v.author = principal
    v.reviewer = undefined
    v.approval = undefined
    if (command.submit) v.reason = undefined
    return event(command.submit ? 'submit' : 'save', v.id + ' · ' + v.summary)
  }
  if (command.type === 'correct') {
    if (state.locked) return fail(frozen)
    const orig = p.vouchers.find((v) => v.id === command.id)
    if (!orig || !canStartCorrection(p, orig) || !command.reason.trim())
      return fail(t('需要已记账且未更正的原凭证与更正原因', 'Select an uncorrected posted voucher and supply a reason'))
    const evidence = orig.number + ' · ' + command.reason.trim() + ' / ' + orig.evidence
    attach(
      { ...orig, evidence, entries: reverse(orig.entries), summary: t('冲回 ', 'Reverse ') + orig.summary },
      'reversal',
      undefined,
      orig.id
    )
    const replacement = attach(
      { ...orig, evidence, summary: t('重制 ', 'Replace ') + orig.summary },
      'replacement',
      undefined,
      orig.id
    )
    if (orig.bankOrigins) replacement.bankOrigins = structuredClone(orig.bankOrigins)
    return event('correct', evidence)
  }
  if (command.type === 'closing') {
    if (!state.ready || state.locked || !state.remaining.length)
      return fail(t('尚未满足损益结转条件', 'Closing entries are not available'))
    const entries = state.remaining
    const error = validateClosing(book, entries, locale)
    if (error) return fail(error)
    if (!totalsFit([book.opening, ...book.periods.flatMap((period) => posted(period).map((v) => v.entries)), entries]))
      return fail(t('结转后账簿累计发生额超过精确范围', 'Closing would exceed exact integer precision'))
    const v = attach(
      {
        date: monthEnd(p.id),
        entries,
        summary: p.id.endsWith('-12')
          ? t('期末损益与年度利润结转', 'Year-end profit transfer')
          : t('期末损益结转', 'Close income and expenses'),
        evidence: p.id + t(' · 已记账损益科目余额表', ' · P&L balance by account')
      },
      'closing'
    )
    v.status = 'pending'
    return event('closing', v.id)
  }
  if (command.type === 'close') {
    if (!state.canClose) return fail(t('月结检查未完成', 'Close checks incomplete'))
    p.closeRun = createCloseRun(book, p, principal)
    p.status = 'closed'
    const refreshed = refreshSubsequentReportRuns(book, p, principal)
    const next = book.periods[book.periods.indexOf(p) + 1]
    // A historical backfill may be closed before an already closed published
    // period. Never reopen that signed period. Normal future periods still
    // become available for the next month-close cycle.
    if (next && next.status === 'future') next.status = 'open'
    return event(
      'close',
      p.id +
        (refreshed.length
          ? t(' · 已刷新后续冻结报表 ' + refreshed.join('、'), ' · refreshed frozen reports ' + refreshed.join(', '))
          : ''),
      posted(p).length
    )
  }
  if (!('ids' in command)) return fail(unavailable)
  const { type } = command
  const signer = principal
  const result = journalBatch(book, periodId, command, signer, locale)
  if (!result.ok) return result
  const { rows } = result
  const changed = new Map(rows.map((v) => [v.id, v]))
  p.vouchers = p.vouchers.map((v) => changed.get(v.id) ?? v)
  if (type === 'post' && book.migration) {
    const error = replayLinks(book, p, locale, principal)
    if (error) return fail(error)
  }
  if (type === 'post' && !cashTotalsFit(book, p)) return fail(cashOverflow)
  return event(
    type,
    (isSoloBook(book) && (type === 'approve' || type === 'reject') ? t('单人自查确认 · ', 'Solo self-check · ') : '') +
      rows.map((v) => (v.number ?? v.id) + ' ' + v.summary).join(' / ') +
      (type === 'reject' ? ' · ' + command.reason : ''),
    rows.length
  )
}
