import { createHash } from 'node:crypto'
import { ConflictException } from '@nestjs/common'
import { z } from 'zod/v3'
import type { ProjectPipelineEvidenceRef } from '@xpert-ai/contracts'
import type { Book, Period, Statement } from '../../domain/types.js'
import { closeResult, type CloseOutput, type CloseWork } from '../../domain/month-close.js'
import { hasValidApproval } from '../../domain/journal.js'
import { checkPeriod, posted, statement, decimal } from '../../domain/ledger.js'
import { numberRule } from '../../domain/documents-number.js'
import { migrationDiff, missingOriginals } from '../../domain/migration.js'
import { bankingSummary } from '../../domain/banking-view.js'
import { evidenceRef, resultRef, subjectRef } from './configuration.js'

/** Canonical JSON is also used by the host to verify evidence at every handoff. */
export function digest(input: unknown) {
  return createHash('sha256')
    .update(
      JSON.stringify(input, (_, value) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((k) => [k, value[k]])
            )
          : value
      )
    )
    .digest('hex')
}

export const keySchema = z.object({ entityId: z.string().uuid(), bookId: z.string().uuid() }).strict()
export const targetSchema = keySchema.extend({ periodId: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/) })
export type Target = z.infer<typeof targetSchema>
export const objectKey = (target: Target) => [target.entityId, target.bookId, target.periodId].join('/')
export function parseKey(key: string) {
  const [entityId, bookId, periodId, ...extra] = key.split('/')
  if (extra.length) throw new ConflictException('INVALID_FINANCE_SUBJECT')
  return targetSchema.parse({ entityId, bookId, periodId })
}
export function period(book: Book, id: string) {
  const p = book.periods.find((p) => p.id === id)
  if (!book.active || !p || p.status === 'future' || book.periods.some((m) => m.id < id && m.status !== 'closed'))
    throw new ConflictException('MONTH_NOT_READY')
  return p
}
/** Omit commands performed by this run. Include only this period and data it carries in. */
export function subject(book: Book, p: Period) {
  const id = p.id
  const bank = book.banking
  const docs = book.documents
  const ops = book.operations
  const entries = p.vouchers.filter((v) => v.kind !== 'closing')
  const prior = book.periods.filter((m) => m.id < id)
  const through = (row: { period: string }) => row.period <= id
  const ids = new Set(entries.map((v) => v.id))
  const batches = bank?.batches.filter(through)
  const bankIds = new Set(batches?.flatMap((b) => b.rows.map((r) => r.id)))
  const snapshot = {
    period: id,
    opening: book.opening,
    accounts: p.closeRun?.accounts ?? book.accounts,
    prior: prior.map((m) => [m.id, posted(m)]),
    sources: p.sources,
    entries,
    cash: p.cashRecords,
    corrections: p.monthClose?.corrections ?? [],
    documents: docs && {
      files: docs.files.filter((f) => f.period === id).map(({ data: _, downloads: _log, ...f }) => f),
      allocations: docs.allocations.filter((a) => ids.has(a.voucher))
    },
    numbering: numberRule(book, p),
    controls: book.controls && {
      formulas: book.controls.formulas.filter((f) => f.start <= id),
      projects: book.controls.projects.filter((r) => ids.has(r.voucher)),
      adjustments: book.controls.adjustments.filter((r) => ids.has(r.draft)),
      prior: book.controls.prior
    },
    banking: bank && {
      accounts: bank.accounts.filter((a) => a.start.slice(0, 7) <= id),
      batches,
      matches: bank.matches.filter(through),
      notes: bank.notes.filter(through),
      signs: bank.signs.filter((s) => s.date.slice(0, 7) <= id),
      categories: bank.categories?.filter((c) => bankIds.has(c.bankId)),
      assignments: bank.assignments.filter((a) => a.ledgerId.includes(id))
    },
    operations: ops && {
      terms: ops.terms.filter(through),
      fx: ops.fx.filter(through),
      allocations: ops.allocations
        .filter(through)
        .map((a) => ({ ...a, reversal: a.reversal && through(a.reversal) ? a.reversal : undefined })),
      openings: ops.openings?.filter(through),
      withdrawals: ops.withdrawals?.filter(through)
    },
    subledger: book.subledger?.rows.filter(through),
    payroll: book.payroll && [
      book.payroll.lines.filter((l) => l.month === id),
      book.payroll.runs.filter((r) => r.month === id)
    ],
    migration: book.migration && [
      book.migration.digest,
      book.migration.batches.filter((m) => m.month === id),
      book.migration.reviews.filter((m) => m.month === id)
    ]
  }
  const version = digest(snapshot)
  return {
    resolverRef: subjectRef,
    objectKey: objectKey({ entityId: book.entityId, bookId: book.id, periodId: id }),
    version,
    digest: version
  }
}
export const targetDigest = (p: Period) =>
  digest([p.id, p.status, p.vouchers.filter((v) => v.kind === 'closing'), p.closeRun, p.reportRun, p.published])
export function closeState(b: Book, p: Period) {
  const transfers = p.vouchers.filter((v) => v.kind === 'closing')
  const transfer = transfers.at(0)
  const closed = p.status === 'closed'
  if (
    transfers.length > 1 ||
    closed !== !!p.closeRun ||
    p.published !== !!p.reportRun ||
    [p.closeRun, p.reportRun].some(
      (run) => run && (run.periodId !== p.id || run.bookId !== b.id || run.entityId !== b.entityId)
    ) ||
    (p.closeRun && digest(p.closeRun.closingVoucherIds) !== digest(transfers.map((v) => v.id))) ||
    (p.reportRun &&
      (!closed ||
        p.reportRun.closeRunId !== p.closeRun?.id ||
        p.reportRun.version < 1 ||
        digest(p.reportRun.statement) !== digest(p.closeRun?.statement))) ||
    (closed && transfer && transfer.status !== 'posted') ||
    (transfer && ['draft', 'returned'].includes(transfer.status)) ||
    (transfer && ['approved', 'posted'].includes(transfer.status) && !hasValidApproval(b, p, transfer))
  )
    throw new ConflictException('MONTH_CLOSE_EVIDENCE_CONFLICT')
  return p.published ? 'published' : closed ? 'closed' : (transfer?.status ?? 'open')
}
export function check(b: Book, p: Period) {
  const state = checkPeriod(b, p)
  const transfer = p.vouchers.find((v) => v.kind === 'closing')
  const errors = Object.entries(state.checks)
    .filter(([, ok]) => !ok)
    .map(([k]) => k)
  if (posted(p).some((v) => !hasValidApproval(b, p, v))) errors.push('signature')
  if (
    b.migration?.data.checks.some((m) => m.month === p.id) &&
    (!b.migration.batches.some((m) => m.month === p.id) ||
      missingOriginals(b, p).length ||
      migrationDiff(b, p).some((x) => x.delta))
  )
    errors.push('migration')
  if (transfer && transfer.status !== 'posted' && digest(transfer.entries) !== digest(state.remaining))
    errors.push('transfer')
  return { state, errors, transfer }
}

function metrics(s: Statement) {
  return {
    revenue: s.revenue,
    profit: s.profit,
    bank: s.bank,
    cashChange: s.cashChange,
    cashProfitGap: s.cashChange - s.profit,
    receivables: s.ar,
    payables: s.ap,
    staffObligation: s.payroll,
    assets: s.assets,
    liabilities: s.liabilities,
    equity: s.equity
  }
}
export function amounts(b: Book, p: Period) {
  return metrics(p.reportRun?.statement ?? p.closeRun?.statement ?? statement(b, p))
}
export function actuals(b: Book, p: Period, node: string) {
  const signed = node === 'analyze' || node === 'brief'
  const values = amounts(b, p)
  if (signed) {
    if (closeState(b, p) !== 'published') throw new ConflictException('SIGNED_REPORT_REQUIRED')
    const prior = b.periods[b.periods.indexOf(p) - 1]
    return {
      unit: 'CNY_fen',
      period: p.id,
      reportVersion: p.reportRun!.version,
      amounts: values,
      previous: prior?.published && prior.reportRun ? metrics(prior.reportRun.statement) : null,
      sources: [
        'signed_report',
        ...(prior?.published && prior.reportRun ? ['previous_report'] : []),
        ...(node === 'brief' ? ['analysis'] : [])
      ]
    }
  }
  const { state, errors, transfer } = check(b, p)
  const bank = b.banking && bankingSummary(b, p)
  const transferWork = ['propose_transfer', 'check_transfer'].includes(node)
  const expectedPending = node === 'check_transfer' && state.open.length === 1 && state.open[0] === transfer
  const blocking = errors.filter((k) => k !== 'posted' || !expectedPending)
  return {
    unit: 'CNY_fen',
    period: p.id,
    amounts: values,
    checks: state.checks,
    blocking,
    expectedPending,
    unposted: state.open.length,
    missingSourceCount: state.missing.length,
    bank: bank
      ? { imported: bank.imported, unsigned: bank.unsigned, checked: !!bank.imported && bank.ready }
      : 'not_enabled',
    subledger: b.subledger ? 'enabled' : 'not_enabled',
    payroll: b.payroll ? 'enabled' : 'not_enabled',
    operations: b.operations ? 'enabled' : 'not_enabled',
    ...(transferWork
      ? {
          proposed: state.remaining.map(({ code, debit, credit }) => ({ code, debit, credit })),
          actual: transfer?.entries.map(({ code, debit, credit }) => ({ code, debit, credit }))
        }
      : {}),
    sources: [
      'period_checks',
      'ledger_totals',
      ...blocking,
      ...(transferWork ? ['transfer_entries'] : []),
      ...(node === 'check_journals' ? ['preparation'] : [])
    ]
  }
}
export function reference(key: string, w: CloseWork): ProjectPipelineEvidenceRef {
  const output = closeResult(w)
  if (!output) throw new ConflictException('MISSING_ACCEPTED_RESULT')
  return {
    objectKey: key,
    version: w.operationId,
    schemaRef: resultRef(w.node),
    resolverRef: evidenceRef,
    digest: digest(output),
    producerOperationId: w.operationId
  }
}
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const source = z.string().min(1).max(80)
export const outputSchema = (node: string) =>
  z
    .object({
      node: z.literal(node),
      period: targetSchema.shape.periodId,
      roundId: z.string().uuid(),
      generation: z.number().int().positive(),
      inputDigest: hash,
      target: hash,
      revision: z.number().int().nonnegative(),
      summary: z.string().min(1).max(1800),
      sources: z.array(source).max(32),
      blockers: z.array(source).max(32),
      amounts: z.record(z.number().int().safe()),
      reportVersion: z.number().int().positive().optional()
    })
    .strict()
export const submission = z
  .object({
    summary: z.string().trim().min(4).max(500),
    // A model may omit the list after reading the task. The service fills it from the signed facts.
    sources: z.array(source).max(20),
    blockers: z.array(source).max(16).optional(),
    amounts: z.record(z.number().int().safe()).optional(),
    risk: z.string().trim().min(2).max(200).optional(),
    followUp: z.string().trim().min(2).max(200).optional(),
    decision: z.string().trim().min(2).max(200).optional()
  })
  .strict()
export type Submission = z.infer<typeof submission>
export function acceptance(b: Book, p: Period, w: CloseWork, input: Submission): CloseOutput {
  const facts = actuals(b, p, w.node)
  const blockers = input.blockers ?? []
  const allowed = 'blocking' in facts ? facts.blocking : []
  if (
    input.sources.some((k) => !facts.sources.includes(k)) ||
    blockers.some((k) => !allowed?.includes(k) || !input.sources.includes(k)) ||
    w.target !== targetDigest(p)
  )
    throw new ConflictException('INVALID_OR_STALE_BASIS')
  const fields = new Map(Object.entries(facts.amounts))
  if (Object.entries(input.amounts ?? {}).some(([k, v]) => !fields.has(k) || fields.get(k) !== v))
    throw new ConflictException('AMOUNT_MISMATCH')
  const narrative = [input.summary, input.risk, input.followUp, input.decision].filter(Boolean).join(' ')
  // Never let free text replace the independently computed monetary fields.
  if (/[0-9０-９¥￥$€]|(?:万元|亿元|人民币)|(?:https?:\/\/|[<>])/i.test(narrative))
    throw new ConflictException('USE_STRUCTURED_AMOUNTS_ONLY')
  const signed = w.node === 'brief' || w.node === 'analyze'
  if (
    signed &&
    (!input.sources.includes('signed_report') ||
      !input.risk ||
      !input.followUp ||
      (w.node === 'brief' && (!input.decision || !input.sources.includes('analysis'))))
  )
    throw new ConflictException('SIGNED_REPORT_HANDOFF_INCOMPLETE')
  if (
    w.node === 'check_journals' &&
    (!input.sources.includes('preparation') ||
      !input.sources.some((k) => k === 'period_checks' || k === 'ledger_totals'))
  )
    throw new ConflictException('INDEPENDENT_REVIEW_REQUIRED')
  if (['propose_transfer', 'check_transfer'].includes(w.node) && !input.sources.includes('transfer_entries'))
    throw new ConflictException('TRANSFER_CHECK_REQUIRED')
  const { profit, cashChange, cashProfitGap } = facts.amounts
  const summary = [
    signed
      ? p.id +
        ' · V' +
        p.reportRun!.version +
        ' · 利润 ' +
        decimal(profit) +
        ' 元，现金净变动 ' +
        decimal(cashChange) +
        ' 元，差额 ' +
        decimal(cashProfitGap) +
        ' 元。'
      : '',
    input.summary,
    input.risk && '风险 · ' + input.risk,
    input.followUp && '跟进 · ' + input.followUp,
    input.decision && '待决策 · ' + input.decision
  ]
    .filter(Boolean)
    .join(' ')
  return {
    node: w.node,
    period: p.id,
    roundId: w.roundId,
    generation: w.generation,
    inputDigest: w.inputDigest,
    target: w.target,
    revision: b.revision,
    summary,
    sources: input.sources,
    blockers,
    amounts: facts.amounts,
    ...(signed ? { reportVersion: p.reportRun!.version } : {})
  }
}
