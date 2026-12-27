import {
  assertErpRevision,
  assertErpScopeWithin,
  createErpEntityRef,
  erpDocumentRefSchema,
  erpPostingPreviewSchema,
  type ErpAdapterReadResult,
  type ErpDocumentRef,
  type ErpEntityRef,
  type ErpEvidenceRef,
  type ErpPostingPreview,
  type ErpScope
} from '@xpert-ai/erp-core'
import { ErpCoreError } from '@xpert-ai/erp-core'
import type { Book, Period, Voucher } from '../domain/types.js'

const FINANCE_PLUGIN = 'finance' as const
const LEDGER_KIND = 'ledger' as const
const PERIOD_KIND = 'accounting-period' as const
const VOUCHER_KIND = 'voucher' as const

export type FinanceLedgerReadValue =
  | {
      kind: 'ledger'
      name: string
      company: string
      currency: Book['currency']
      revision: number
      active: boolean
      workflowMode: Book['workflowMode']
      periodCount: number
    }
  | {
      kind: 'accounting-period'
      periodId: string
      status: Period['status']
      published: boolean
      voucherCount: number
      postedVoucherCount: number
    }
  | {
      kind: 'voucher'
      document: ErpDocumentRef
      date: string
      summary: string
      status: Voucher['status']
      voucherKind: Voucher['kind']
      number?: string
      source?: string
      entries: ReadonlyArray<{
        code: string
        debit: number
        credit: number
        aux?: string
        memo?: string
      }>
    }

export type FinancePostingLineInput = {
  lineId: string
  accountCode: string
  direction: 'debit' | 'credit'
  amountFen: number
  description: string
  evidence?: readonly ErpEvidenceRef[]
}

export type FinancePostingPreviewInput = {
  book: Book
  scope: ErpScope
  periodId: string
  source: ErpEntityRef
  lines: readonly FinancePostingLineInput[]
  evidence?: readonly ErpEvidenceRef[]
  previewId?: string
  createdAt?: string
  authorize?: () => boolean
}

export type FinanceReadOptions = {
  authorize?: () => boolean
}

function entityRef(kind: string, id: string, scope: ErpScope, revision: number, displayNumber?: string) {
  return createErpEntityRef({
    plugin: FINANCE_PLUGIN,
    kind,
    id,
    revision,
    displayNumber,
    scope
  })
}

export function toErpLedgerRef(book: Book, scope: ErpScope): ErpEntityRef {
  return entityRef(LEDGER_KIND, book.id, scope, book.revision, book.name)
}

export function toErpAccountingPeriodRef(book: Book, period: Period, scope: ErpScope): ErpEntityRef {
  return entityRef(PERIOD_KIND, `${book.id}:${period.id}`, scope, book.revision, period.id)
}

export function toErpVoucherRef(book: Book, period: Period, voucher: Voucher, scope: ErpScope): ErpDocumentRef {
  return erpDocumentRefSchema.parse({
    ...entityRef(VOUCHER_KIND, `${book.id}:${period.id}:${voucher.id}`, scope, voucher.revision, voucher.number ?? voucher.source),
    documentType: 'journal-voucher',
    lifecycleStatus: voucherLifecycle(voucher.status),
    domainStatus: voucher.status,
    expectedRevision: voucher.revision,
    schemaVersion: 'erp.document.v1'
  })
}

function voucherLifecycle(status: Voucher['status']): ErpDocumentRef['lifecycleStatus'] {
  switch (status) {
    case 'draft':
      return 'draft'
    case 'pending':
      return 'submitted'
    case 'returned':
      return 'rejected'
    case 'approved':
      return 'approved'
    case 'posted':
      return 'posted'
  }
}

function voucherLocation(
  reference: ErpEntityRef,
  book: Book
): { periodId: string; voucherId: string } | undefined {
  const prefix = `${book.id}:`
  if (!reference.id.startsWith(prefix)) return
  const parts = reference.id.slice(prefix.length).split(':')
  return parts.length === 2 && parts[0] && parts[1]
    ? { periodId: parts[0], voucherId: parts[1] }
    : undefined
}

function periodId(reference: ErpEntityRef, book: Book): string | undefined {
  const prefix = `${book.id}:`
  if (!reference.id.startsWith(prefix)) return
  const value = reference.id.slice(prefix.length)
  return value && !value.includes(':') ? value : undefined
}

function assertReferenceRevision(reference: ErpEntityRef, currentRevision: number) {
  if (reference.revision !== undefined) assertErpRevision(reference.revision, currentRevision)
}

/**
 * Read a finance-owned reference through a detached Book snapshot. External
 * plugins only receive this projection and never access the ledger aggregate.
 */
export function readExternalDocument(
  book: Book,
  reference: ErpEntityRef,
  callerScope: ErpScope,
  options: FinanceReadOptions = {}
): ErpAdapterReadResult<FinanceLedgerReadValue> | undefined {
  if (options.authorize && !options.authorize()) {
    throw new ErpCoreError('not_authorized', 'Finance reference access was denied')
  }
  assertErpScopeWithin(callerScope, reference.scope)
  if (reference.plugin !== FINANCE_PLUGIN) return

  if (reference.kind === LEDGER_KIND && reference.id === book.id) {
    assertReferenceRevision(reference, book.revision)
    return {
      source: reference,
      scope: reference.scope,
      value: {
        kind: 'ledger',
        name: book.name,
        company: book.company,
        currency: book.currency,
        revision: book.revision,
        active: book.active,
        workflowMode: book.workflowMode,
        periodCount: book.periods.length
      }
    }
  }

  if (reference.kind === PERIOD_KIND) {
    const id = periodId(reference, book)
    const period = id ? book.periods.find((candidate) => candidate.id === id) : undefined
    if (!period) return
    assertReferenceRevision(reference, book.revision)
    return {
      source: reference,
      scope: reference.scope,
      value: {
        kind: 'accounting-period',
        periodId: period.id,
        status: period.status,
        published: period.published,
        voucherCount: period.vouchers.length,
        postedVoucherCount: period.vouchers.filter((voucher) => voucher.status === 'posted').length
      }
    }
  }

  if (reference.kind === VOUCHER_KIND) {
    const location = voucherLocation(reference, book)
    const period = location ? book.periods.find((candidate) => candidate.id === location.periodId) : undefined
    const voucher = period?.vouchers.find((candidate) => candidate.id === location?.voucherId)
    const found = period && voucher
      ? { period, voucher }
      : undefined
    if (!found) return
    assertReferenceRevision(reference, found.voucher.revision)
    return {
      source: reference,
      scope: reference.scope,
      value: {
        kind: 'voucher',
        document: toErpVoucherRef(book, found.period, found.voucher, reference.scope),
        date: found.voucher.date,
        summary: found.voucher.summary,
        status: found.voucher.status,
        voucherKind: found.voucher.kind,
        number: found.voucher.number,
        source: found.voucher.source,
        entries: found.voucher.entries.map((entry) => ({ ...entry }))
      }
    }
  }

  return undefined
}

function moneyFromFen(amountFen: number) {
  const units = Math.floor(amountFen / 100)
  const cents = String(amountFen % 100).padStart(2, '0')
  return { amount: `${units}.${cents}`, currency: 'CNY' as const }
}

/**
 * Creates a review-only posting preview. No Book mutation or LedgerService
 * command is performed here.
 */
export function buildPostingPreview(input: FinancePostingPreviewInput): ErpPostingPreview {
  const { book, scope, periodId, source } = input
  if (input.authorize && !input.authorize()) {
    throw new ErpCoreError('not_authorized', 'Finance posting preview access was denied')
  }
  assertErpScopeWithin(scope, source.scope)
  const period = book.periods.find((candidate) => candidate.id === periodId)
  const issues: string[] = []

  if (!book.active) issues.push('Ledger is not active')
  if (!period) issues.push(`Accounting period ${periodId} was not found`)
  else if (period.status !== 'open') issues.push(`Accounting period ${periodId} is not open`)
  if (!input.lines.length) issues.push('At least one posting line is required')

  let debitFen = 0
  let creditFen = 0
  const lines = input.lines.flatMap((line) => {
    const account = book.accounts.find((candidate) => candidate.code === line.accountCode)
    if (!account) {
      issues.push(`Account ${line.accountCode} was not found`)
      return []
    }
    if (!Number.isSafeInteger(line.amountFen) || line.amountFen <= 0) {
      issues.push(`Posting line ${line.lineId} must have a positive amount in fen`)
      return []
    }
    if (line.direction === 'debit') debitFen += line.amountFen
    else creditFen += line.amountFen
    return [
      {
        lineId: line.lineId,
        account: entityRef('account', `${book.id}:${account.code}`, scope, book.revision, account.code),
        direction: line.direction,
        amount: moneyFromFen(line.amountFen),
        description: line.description,
        evidence: [...(line.evidence ?? [])]
      }
    ]
  })

  if (debitFen !== creditFen) issues.push('Debit and credit totals do not balance')

  return erpPostingPreviewSchema.parse({
    previewId: input.previewId ?? `posting-preview:${book.id}:${periodId}:${source.id}:v${book.revision}`,
    source,
    ledger: toErpLedgerRef(book, scope),
    status: issues.length === 0 ? 'ready' : 'blocked',
    lines,
    debitTotal: moneyFromFen(debitFen),
    creditTotal: moneyFromFen(creditFen),
    issues,
    evidence: [...(input.evidence ?? [])],
    createdAt: input.createdAt ?? new Date().toISOString()
  })
}
