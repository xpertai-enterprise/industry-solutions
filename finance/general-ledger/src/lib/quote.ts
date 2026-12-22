import { z } from 'zod'
import type { AssistantComposerReference } from '@xpert-ai/contracts'
import type { Book } from '../domain/types.js'
import { ForbiddenException } from '@nestjs/common'
import { quoteKinds, type QuoteRequest } from '../domain/reference.js'
import { periodsTo, statementRows } from '../domain/report-run.js'
import { posted } from '../domain/ledger.js'
import { bookLabel, brief, party } from './ledger-tools.js'

const key = z.string().min(1).max(256)
const schema: z.ZodType<QuoteRequest> = z
  .object({
    requestId: key.optional(),
    bookId: key,
    entityId: key,
    periodId: z.string().regex(/^\d{4}-\d{2}$/),
    expectedRevision: z.number().int().nonnegative().safe(),
    locale: z.enum(['zh-CN', 'en-US']),
    selection: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('overview') }).strict(),
      z.object({ kind: z.literal('review') }).strict(),
      z.object({ kind: z.literal('cashbook'), account: z.string().regex(/^\d{4,8}$/) }).strict(),
      z.object({ kind: z.literal('account'), account: z.string().regex(/^\d{4,8}$/) }).strict(),
      z.object({ kind: z.literal('voucher'), id: key }).strict(),
      z.object({ kind: z.literal('receivables'), customer: key }).strict(),
      z
        .object({ kind: z.literal('report'), metric: z.string().regex(/^[A-Za-z]{1,32}$/), comparison: z.boolean() })
        .strict()
    ])
  })
  .strict()

export type QuoteResult = { reference: AssistantComposerReference | null }

/** Resolve only against freshly authorized books, never the iframe's snapshot or its claimed actor. */
export async function resolvePageQuote(
  role: string,
  page: string,
  input: unknown,
  read: () => Promise<Book[]>
): Promise<QuoteResult> {
  const parsed = schema.safeParse(input)
  if (!parsed.success || !quoteKinds(page, role).includes(parsed.data.selection.kind))
    throw new ForbiddenException('FINANCE_ACTION_DENIED')
  const q = parsed.data
  const book = (await read()).find((b) => b.id === q.bookId && b.entityId === q.entityId)
  if (!book || book.team?.as === 'viewer') throw new ForbiddenException('FINANCE_ACTION_DENIED')
  return { reference: resolveSelection(book, q) }
}

/** Resolve on a fresh, already authorized list. Never include private labels, notes, amounts or raw storage keys. */
export function ledgerQuote(books: Book[], input: unknown): AssistantComposerReference | null {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return null
  const q = parsed.data
  const book = books.find((b) => b.id === q.bookId && b.entityId === q.entityId)
  return book ? resolveSelection(book, q) : null
}

function resolveSelection(book: Book, q: QuoteRequest): AssistantComposerReference | null {
  const period = book.periods.find((p) => p.id === q.periodId)
  if (!book.active || book.revision !== q.expectedRevision || !period || period.status === 'future') return null
  const s = q.selection
  const zh = q.locale === 'zh-CN'
  let subject: string,
    fields = ''
  switch (s.kind) {
    case 'overview':
      subject = zh ? '总账概览' : 'General ledger'
      break
    case 'review':
      subject = zh ? '复核与结账检查' : 'Review and close checks'
      break
    case 'cashbook':
      if (!book.accounts.some((a) => a.code === s.account && a.cash)) return null
      subject = (zh ? '日记账 ' : 'Cashbook ') + s.account
      fields = ' account=' + s.account
      break
    case 'account':
      if (!book.accounts.some((a) => a.code === s.account)) return null
      subject = (zh ? '科目 ' : 'Account ') + s.account
      fields = ' account=' + s.account
      break
    case 'voucher': {
      const v = period.vouchers.find((v) => v.id === s.id)
      if (!v) return null
      const item = brief(book, v)
      subject = (zh ? '凭证 ' : 'Voucher ') + (item.number ?? item.source ?? item.ref)
      fields = ' voucher=' + item.ref
      break
    }
    case 'receivables': {
      const entries = [...book.opening, ...periodsTo(book, period).flatMap((p) => posted(p).flatMap((v) => v.entries))]
      if (!entries.some((e) => e.code === '1122' && e.aux?.trim() === s.customer)) return null
      subject = zh ? '客户应收明细' : 'Customer receivables'
      fields = ' customer=' + party(book, s.customer).ref
      break
    }
    case 'report': {
      const reports = ['assets', 'income', 'cash'] as const
      if (!reports.some((r) => statementRows(book, period, r).some((row) => row.id === s.metric))) return null
      subject = (zh ? '报表项目 ' : 'Statement line ') + s.metric
      fields = ' metric=' + s.metric + ' comparison=' + s.comparison
      break
    }
  }
  const revision = (zh ? '账簿修订号 v' : 'Ledger revision v') + book.revision
  const signed =
    period.published && period.reportRun
      ? (zh ? ' · 已签发三表 V' : ' · Signed statements V') + period.reportRun.version
      : ''
  const label = 'Finance · ' + period.id + ' · ' + subject + ' · ' + revision + signed
  const selector =
    'book=' + bookLabel(book).ref + ' period=' + period.id + ' revision=' + book.revision + ' op=' + s.kind + fields
  return { type: 'quote', label, source: 'Xpert Finance', text: label + '\n' + selector }
}
