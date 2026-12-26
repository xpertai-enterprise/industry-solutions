import { authorizedBook } from './authorized-book.js'
import { observation as resource, observationActions } from './observation-actions.js'
import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Like, type Repository } from 'typeorm'
import { memberCode, roleIn } from './collaboration.js'
import { z } from 'zod'
import {
  agentEventDigest,
  emitResourceCard,
  parseResourceCard,
  ResourceCardProvider,
  type IResourceCardProvider,
  type ResourceCardContext,
  type ResourceCardReadRequest,
  type ResourceCardResolution,
  type IAgentMiddlewareContext,
  type ConversationResourceCard
} from '@xpert-ai/plugin-sdk'
import type { TMessageContentWidget } from '@xpert-ai/contracts'
import { Evidence, JournalFact, Subscription, type Summary } from './activity.entity.js'
import { FinanceLedgerEntity } from './finance-ledger.entity.js'
import { scopeSchema, type FinanceScope } from './schemas.js'
import type { Selection } from '../session.js'
import type { Book } from '../../domain/types.js'
import { PROVIDER, VIEW } from '../workbench.js'
import { draftObservation, ledgerReference } from '../ledger-tools.js'
const targetView = PROVIDER + '__' + VIEW
import { roles, type FinanceRole } from '../roles.js'

type WidgetSurface = TMessageContentWidget['data']['widgets'][number]
type WidgetMessage = NonNullable<WidgetSurface['messages']>[number]
type A2UIComponent = NonNullable<WidgetMessage['surfaceUpdate']>['components'][number]

export type ReadingContext = Pick<
  IAgentMiddlewareContext,
  | 'tenantId'
  | 'organizationId'
  | 'userId'
  | 'executionId'
  | 'inputMessageId'
  | 'conversationId'
  | 'eventReceiptId'
  | 'xpertId'
  | 'projectId'
>
const fields = z.object({
  book: z.object({ ref: z.string(), company: z.string() }),
  period: z.string(),
  revision: z.number(),
  reportVersion: z.number().optional(),
  cutoffSeq: z.number()
})
const amount = z.string().regex(/^-?\d+\.\d{2}$/)
const invoice = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d\d-\d\d$/)
    .optional(),
  number: z.string().optional(),
  sourceNumber: z.string().optional(),
  ref: z.string(),
  voucherStatus: z.string(),
  voucherRevision: z.number(),
  approvalMatchesContent: z.boolean(),
  debit: amount,
  credit: amount,
  items: z.array(z.object({ account: z.string(), name: z.string(), debit: amount, credit: amount }))
})
const customer = z.object({
  items: z.array(
    z.object({
      customer: z.object({ name: z.string() }),
      opening: amount,
      debit: amount,
      credit: amount,
      closing: amount,
      sources: z.array(z.object({ number: z.string().optional() }))
    })
  ),
  total: z.number(),
  page: z.number()
})
const reports = z.object({
  current: z.object({
    coreRevenue: amount,
    coreCost: amount,
    admin: amount,
    profit: amount,
    operatingCashFlow: amount,
    openingCash: amount,
    closingCash: amount,
    netCashChange: amount
  })
})
const cashObservation = z.object({
  account: z.string().regex(/^\d{4,8}$/),
  opening: amount,
  income: amount,
  expense: amount,
  closing: amount,
  postedClosing: amount,
  difference: amount,
  unlinked: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative()
})
const metric = z.object({ metric: z.string(), amount, column: z.string() })

export function summarise(result: object, op: string): Summary[] {
  if (op === 'cashbook') {
    const c = cashObservation.parse(result)
    return [
      {
        title: '资金日记账 · ' + c.account,
        headline: '差额 ¥' + c.difference + ' · 待办 ' + (c.unlinked + c.pending),
        kind: 'cashbook',
        account: c.account,
        rows: [
          ['期初', c.opening],
          ['收入 / 支出', c.income + ' / ' + c.expense],
          ['登记余额', c.closing],
          ['已记账余额', c.postedClosing],
          ['差额', c.difference],
          ['待关联 / 待记账', c.unlinked + ' / ' + c.pending],
          ['银行实收', '需另核回单']
        ]
      }
    ]
  }
  if (op === 'review') {
    const r = z
      .object({
        unposted: z.number(),
        missingSources: z.number(),
        unlinkedCashRecords: z.number(),
        correctionGroups: z.number()
      })
      .safeParse(result)
    if (r.success)
      return [
        {
          title: '复核检查',
          kind: 'other',
          rows: [
            ['未记账', String(r.data.unposted)],
            ['待制证', String(r.data.missingSources)],
            ['未关联流水', String(r.data.unlinkedCashRecords)],
            ['冲回组数', String(r.data.correctionGroups)]
          ]
        }
      ]
  }
  if (op === 'projects') {
    const r = z.object({ profit: amount, total: z.number() }).safeParse(result)
    if (r.success)
      return [
        {
          title: '项目经营',
          kind: 'other',
          rows: [
            ['利润', r.data.profit],
            ['分组数', String(r.data.total)]
          ]
        }
      ]
  }
  const entry = invoice.safeParse(result)
  if (op === 'voucher' && entry.success) {
    const v = entry.data
    const draft = v.voucherStatus === 'draft'
    const rows: [string, string][] = [
      ['状态', (draft ? '草稿 · 未送审' : v.voucherStatus) + ' · v' + v.voucherRevision],
      ['来源', v.sourceNumber ?? '未关联']
    ]
    for (const i of v.items) {
      if (i.debit !== '0.00') rows.push(['借 · ' + i.name, i.debit])
      if (i.credit !== '0.00') rows.push(['贷 · ' + i.name, i.credit])
    }
    rows.push(
      ['借 / 贷合计', v.debit + ' / ' + v.credit],
      ['审签', draft ? '未送审 · 未记账' : v.approvalMatchesContent ? '与凭证内容一致' : '需核实'],
      ['银行实收', '需另核回单']
    )
    return [
      {
        title: draft ? '凭证草稿 · ' + (v.date ?? '未编号') : '凭证 · ' + (v.number ?? '未编号'),
        kind: 'voucher',
        headline: '借 ¥' + v.debit + ' · 贷 ¥' + v.credit,
        voucher: v.ref,
        rows
      }
    ]
  }
  const ar = customer.safeParse(result)
  if (op === 'receivables' && ar.success) {
    const rows: [string, string][] = []
    for (const line of ar.data.items.slice(0, 4)) {
      rows.push(
        [line.customer.name, line.closing],
        ['期初 + 新增 − 收回', line.opening + ' + ' + line.debit + ' − ' + line.credit]
      )
      const links = line.sources.map((s) => s.number).filter(Boolean)
      if (links.length) rows.push(['关联凭证', links.join(' · ')])
    }
    rows.push(
      ['本页展示', Math.min(4, ar.data.items.length) + ' / ' + ar.data.total + ' 户 · 第 ' + ar.data.page + ' 页'],
      ['账期', '缺少合同到期日，无法判断逾期']
    )
    return [{ title: '客户应收', kind: 'receivables', rows }]
  }
  const r = reports.safeParse(result)
  if (op === 'overview' && r.success) {
    const p = r.data.current
    return [
      {
        title: '利润表',
        headline: '本期利润 ¥' + p.profit,
        kind: 'profit',
        rows: [
          ['主营收入', p.coreRevenue],
          ['主营成本', p.coreCost],
          ['管理费用', p.admin],
          ['本期利润', p.profit]
        ]
      },
      {
        title: '现金流量表',
        headline: '期末资金 ¥' + p.closingCash,
        kind: 'cash',
        rows: [
          ['期初资金', p.openingCash],
          ['经营现金净额', p.operatingCashFlow],
          ['资金净变动', p.netCashChange],
          ['期末资金', p.closingCash]
        ]
      }
    ]
  }
  const m = metric.safeParse(result)
  if (op === 'report' && m.success) {
    const kind = m.data.metric === 'profit' ? 'profit' : m.data.metric === 'operating' ? 'cash' : 'report'
    const title = kind === 'profit' ? '利润表' : kind === 'cash' ? '现金流量表' : '报表项目'
    const label = kind === 'profit' ? '净利润' : kind === 'cash' ? '经营现金净额' : m.data.metric
    return [{ title, kind, rows: [[label + ' · ' + m.data.column, m.data.amount]] }]
  }
  return [{ title: op === 'scenario' ? '情景测算' : '账簿查询', kind: 'other', rows: [] }]
}

export function placeholder(id: string, revision: number): ConversationResourceCard {
  return {
    resource: { ...resource, id },
    revision,
    actions: observationActions(),
    title: 'Xpert Finance',
    description: '仅限有权查看的账簿使用者',
    open: { target: 'workbench.view', viewKey: targetView, selectionId: id }
  }
}

// Static plugin presentation only. Neither ledger contents nor model text become CSS.
const draftCss = `
 .card {
   border: 1px solid transparent;
   background: linear-gradient(119deg, color-mix(in srgb, var(--card) 88%, #2dd4bf), var(--card) 58%, color-mix(in srgb, var(--card) 90%, #7597ff)) padding-box,
     linear-gradient(121deg,#19c6b2,#6c9ae8 60%,#9c96ec) border-box;
   transition: transform 180ms ease, box-shadow 180ms ease;
 }
 .card:hover {
   transform: translateY(-2px);
   box-shadow: 0 8px 24px color-mix(in srgb, var(--foreground) 16%, transparent);
 }
`
const draftIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
 <rect x="1" y="1" width="30" height="30" rx="9" fill="#0d434c"/>
 <path d="M9 8h14v16l-3-2-4 2-4-2-3 2Z" stroke="#78ecd3" fill="none" stroke-linejoin="round" stroke-width="1.7"/>
 <path d="M13 12h6m-6 4h3" stroke="#fff" stroke-linecap="round" stroke-width="1.7"/>
</svg>`
const cashbookCss = `
  .card {
    border: 2px solid transparent;
    background:
      linear-gradient(127deg,
        color-mix(in srgb, var(--card) 80%, #00bba1) 0%,
        color-mix(in srgb, var(--card) 94%, #008abf) 32%,
        var(--card) 54%,
        color-mix(in srgb, var(--card) 82%, #8b5cf6) 100%) padding-box,
      linear-gradient(118deg,
        #45f8c7 0%, #08bcca 18%, #2674cf 36%, #8587ff 56%,
        #d993ff 74%, #f4bef9 82%, #9959fa 100%) border-box;
    transition: transform 180ms ease, box-shadow 180ms ease;
  }
  .card:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 24px color-mix(in srgb, var(--foreground) 16%, transparent);
  }
  .title { font-weight: 600; }
  .description { color: color-mix(in srgb, var(--card-foreground) 78%, var(--card)); font-size: 0.8125rem; }
  .body { row-gap: 0.125rem; }
  .row { padding-block: 0.125rem; }
  .label { font-size: 0.8125rem; color: color-mix(in srgb, var(--card-foreground) 72%, var(--card)); }
  .value { font-weight: 500; font-variant-numeric: tabular-nums; text-align: end; }
`

const cashbookIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
  <rect x="1" y="1" width="30" height="30" rx="9" fill="#0d9488"/>
  <path d="M21 1h1a9 9 0 0 1 9 9v12a9 9 0 0 1-9 9H10a9 9 0 0 1-7-3.3Z" fill="#0f766e"/>
  <path d="m10 10 6 6 6-6M16 16v8m-5-8h10m-10 4h10" stroke="#fff" stroke-width="2.1"
    stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

type StyledResourceCard = ConversationResourceCard & { css?: string }

/**
 * Keep the static CSS field when an older plugin-sdk parser validates the
 * resource-card envelope but does not yet copy the optional field. The CSS
 * values here are plugin-owned constants and are still validated by the host
 * contracts before rendering.
 */
function parseStyledResourceCard(value: StyledResourceCard): StyledResourceCard | null {
  const parsed = parseResourceCard(value)
  if (!parsed) return null
  return value.css ? { ...parsed, css: value.css } : parsed
}

// Only the authorized view has a business category. Keep the stored placeholder neutral.
export function observationGroup(kind: Summary['kind']) {
  switch (kind) {
    case 'cashbook':
      return { key: 'cashbook', title: '资金日记账' }
    case 'voucher':
      return { key: 'voucher', title: '会计凭证' }
    case 'profit':
    case 'cash':
    case 'report':
      return { key: 'report', title: '财务报表' }
    default:
      return undefined
  }
}

export function liveCard(e: Evidence, current: number, bookRef?: string): ConversationResourceCard {
  const rows: [string, string][] = [
    ...e.summary.rows,
    ...(bookRef ? [['账簿引用', bookRef] satisfies [string, string]] : []),
    ['查证人', roles[e.role].name],
    ['查询时间', e.observed.replace('T', ' ').slice(0, 19) + ' UTC'],
    ['账簿版本', e.revision === current ? 'v' + current : 'v' + e.revision + ' → v' + current + ' · 影响待核']
  ]
  const root = 'sheet'
  const surfaceId = 'finance'
  const ids = rows.map((_, i) => 'r' + i)
  const components: A2UIComponent[] = [{ id: root, component: { Column: { children: { explicitList: ids } } } }]
  rows.forEach(([label, value], i) => {
    const a = 'a' + i,
      b = 'b' + i
    components.push(
      { id: ids[i], component: { Row: { children: { explicitList: [a, b] } } } },
      { id: a, component: { Text: { text: { literalString: label }, usageHint: 'caption' } } },
      { id: b, component: { Text: { text: { literalString: value } } } }
    )
  })
  const card = parseStyledResourceCard({
    ...placeholder(e.id, current),
    group: observationGroup(e.summary.kind),
    ...(e.summary.kind === 'voucher' && e.summary.title.startsWith('凭证草稿')
      ? { css: draftCss, icon: { type: 'svg', value: draftIcon } }
      : {}),
    ...(e.summary.kind === 'cashbook' ? { css: cashbookCss, icon: { type: 'svg', value: cashbookIcon } } : {}),
    title: e.summary.title,
    description: [e.revision !== current ? '旧版 · 待核' : null, e.summary.headline, e.period, e.summary.company]
      .filter(Boolean)
      .join(' · '),
    content: [{ kind: 'fields', fields: rows.map(([label, value]) => ({ label, value })) }],
    presentation: {
      kind: 'a2ui',
      version: '0.8',
      messages: [{ surfaceUpdate: { surfaceId, components } }, { beginRendering: { surfaceId, root } }]
    }
  })
  if (!card) throw new Error('invalid_observation')
  return card
}

@Injectable()
@ResourceCardProvider(resource)
export class FinanceEvidence implements IResourceCardProvider {
  constructor(@InjectRepository(Evidence) private readonly evidence: Repository<Evidence>) {}
  async locate(
    scope: FinanceScope,
    project: string,
    id: string,
    books: Book[],
    role?: FinanceRole
  ): Promise<Selection | null> {
    if (!/^[0-9a-f-]{32,64}$/.test(id)) return null
    const e = await this.evidence.findOneBy({ ...scopeSchema.parse(scope), id, project })
    const book = books.find((b) => b.id === e?.bookId)
    const period = book?.periods.find((p) => p.id === e?.period)
    if (
      !e ||
      !period ||
      !book ||
      (role && role !== e.role) ||
      book.team?.as === 'viewer' ||
      e.revision > book.revision ||
      e.summary.kind === 'other'
    )
      return null
    const kind = e.summary.kind
    if (kind === 'cashbook') {
      const account = book.accounts.find((a) => a.cash && a.code === e.summary.account)
      if (!account) return null
      return { bookId: book.id, period: e.period, revision: e.revision, kind, focus: account.code }
    }
    const focus =
      kind === 'voucher'
        ? period.vouchers.find(
            (v) => agentEventDigest(['voucher', book.entityId, book.id, v.id]).slice(0, 16) === e.summary.voucher
          )?.id
        : kind === 'profit'
          ? 'income'
          : kind === 'cash'
            ? 'cash'
            : kind === 'receivables'
              ? '1122'
              : undefined
    if (kind === 'voucher' && !focus) return null
    return { bookId: book.id, period: e.period, revision: e.revision, kind, focus }
  }
  async versions(scope: FinanceScope, bookIds?: string[]) {
    const principal = scopeSchema.parse(scope)
    const restriction = bookIds ? { bookId: In(bookIds) } : {}
    const own = await this.evidence.manager.find(FinanceLedgerEntity, {
      where: { ...principal, ...restriction },
      select: ['bookId', 'entityId', 'revision'],
      order: { bookId: 'ASC' }
    })
    // Only shared candidates need a membership check. A stale card may never grant access.
    const shared = await this.evidence.manager.find(FinanceLedgerEntity, {
      where: {
        tenantId: principal.tenantId,
        organizationId: principal.organizationId,
        memberIndex: Like('%|' + memberCode(principal) + '|%'),
        ...restriction
      },
      select: ['bookId', 'entityId', 'revision', 'userId', 'tenantId', 'organizationId', 'book']
    })
    return [
      ...own,
      ...shared.filter((row) => {
        const role = roleIn(row, principal)
        return (
          role &&
          role !== 'owner' &&
          role !== 'viewer' &&
          row.book.id === row.bookId &&
          row.book.entityId === row.entityId &&
          row.book.revision === row.revision
        )
      })
    ].map(({ bookId, entityId, revision }) => ({ bookId, entityId, revision }))
  }
  async trigger(scope: FinanceScope, c: ReadingContext, role?: FinanceRole) {
    if (!c.eventReceiptId || !c.xpertId) return
    const db = this.evidence.manager
    const fact = await db.findOneBy(JournalFact, { receipt: c.eventReceiptId })
    if (!fact) return
    const sub = await db.findOneBy(Subscription, {
      ...scopeSchema.parse(scope),
      binding: fact.binding,
      assistant: c.xpertId,
      project: c.projectId ?? '',
      generation: fact.event.bindingRevision,
      enabled: true
    })
    if (!sub || (sub.policy.role && sub.policy.role !== role)) return
    const ledger = await authorizedBook(db, scope, sub.bookId)
    const v = ledger?.book.periods
      .find((p) => p.id === fact.snapshot.period)
      ?.vouchers.find((v) => v.id === fact.snapshot.voucher)
    if (!ledger || (fact.snapshot.voucher && !v)) return
    if (fact.event.type === 'finance.voucher.submitted' && v?.status !== 'pending') return
    if (fact.event.type === 'finance.voucher.rejected' && v?.status !== 'returned') return
    return {
      bookId: sub.bookId,
      period: fact.snapshot.period,
      revision: fact.snapshot.revision,
      type: fact.event.type,
      voucher: v?.number,
      postingSeq: v?.postingSeq
    }
  }
  async emitDraft(
    scope: FinanceScope,
    ctx: ReadingContext,
    book: Book,
    month: string,
    id: string,
    config: Parameters<typeof emitResourceCard>[1]
  ) {
    const observation = draftObservation(book, month, id)
    if (!observation || !ctx.executionId || !ctx.conversationId || !ctx.inputMessageId) return false
    const recorded = await this.record(scope, ctx, 'accountant', book.id, observation.query, observation.result)
    const card = recorded.available[0]?.card
    if (!card) return false
    const result = await this.show(scope, ctx, 'accountant', card, undefined, config)
    return result.ok
  }
  async record(
    scope: FinanceScope,
    c: ReadingContext,
    role: FinanceRole,
    bookId: string,
    query: { op: string },
    result: object
  ) {
    const source = fields.parse(result)
    const observed = new Date().toISOString()
    const invoices = summarise(result, query.op)
    const entries = invoices.map((summary) => {
      const execution = c.executionId ?? '',
        inputAnchor = c.inputMessageId ?? '',
        conversation = c.conversationId ?? ''
      const fingerprint = agentEventDigest({ query, source, summary })
      const id =
        execution && (inputAnchor || c.eventReceiptId)
          ? agentEventDigest([
              scope,
              role,
              execution,
              inputAnchor || ['event', c.eventReceiptId],
              conversation,
              fingerprint
            ])
          : randomUUID()
      const rows: [string, string][] = [
        ['企业', source.book.company],
        ...summary.rows,
        ['过账截止', String(source.cutoffSeq)]
      ]
      if (source.reportVersion !== undefined) rows.push(['报表版本', String(source.reportVersion)])
      return {
        ...scopeSchema.parse(scope),
        id,
        role,
        bookId,
        revision: source.revision,
        period: source.period,
        operation: query.op,
        execution,
        inputAnchor,
        conversation,
        project: c.projectId ?? '',
        receipt: c.eventReceiptId ?? '',
        observed,
        fingerprint,
        summary: { ...summary, company: source.book.company, rows }
      }
    })
    await this.evidence.createQueryBuilder().insert().into(Evidence).values(entries).orIgnore().execute()
    // Persist every observation, but presentation is a separate, explicit tool decision.
    const available = entries
      .filter((e) => e.conversation && e.execution && e.inputAnchor && e.summary.kind !== 'other')
      .map((e) => ({ card: e.id, title: e.summary.title }))
    return {
      observed,
      role,
      kind: query.op === 'scenario' ? 'scenario' : 'ledger_read',
      turnBound: !!(c.inputMessageId && c.executionId),
      cards: 0,
      observationRefs: entries.map((e) => e.id).slice(0, 8),
      available
    }
  }
  // Retain only delivery receipts for this invocation, never query data or grants.
  private readonly delivery = new WeakMap<ReadingContext, Map<string, 'pending' | 'emitted' | 'unknown'>>()

  async show(
    scope: FinanceScope,
    c: ReadingContext,
    role: FinanceRole,
    id: string,
    selected: import('../turn-selection.js').LedgerSelection | undefined,
    config: Parameters<typeof emitResourceCard>[1]
  ) {
    const unavailable = {
      ok: false,
      error: { code: 'CARD_UNAVAILABLE', executed: false, reason: '请选择本次查账结果提供的可展示卡片。' }
    }
    if (!c.executionId || !c.inputMessageId || !c.conversationId || !/^[a-f0-9]{64}$/.test(id)) return unavailable
    const entry = await this.evidence.findOneBy({
      ...scopeSchema.parse(scope),
      id,
      role,
      project: c.projectId ?? '',
      conversation: c.conversationId,
      execution: c.executionId,
      inputAnchor: c.inputMessageId
    })
    if (!entry || entry.summary.kind === 'other') return unavailable
    const [current] = await this.versions(scope, [entry.bookId])
    if (
      !current ||
      (selected &&
        (selected.book !== ledgerReference(current.entityId, current.bookId) ||
          selected.period !== entry.period ||
          selected.revision !== entry.revision))
    )
      return unavailable
    if (entry.revision !== current.revision)
      return {
        ok: false,
        error: { code: 'REVISION_CHANGED', executed: false, reason: '账簿已变更，请按最新版本重新核实。' }
      }
    const delivery = this.delivery.get(c) ?? new Map<string, 'pending' | 'emitted' | 'unknown'>()
    this.delivery.set(c, delivery)
    const key = agentEventDigest([
      entry.execution,
      entry.inputAnchor,
      entry.role,
      entry.bookId,
      entry.revision,
      entry.period,
      entry.summary
    ])
    const previous = delivery.get(key)
    if (previous === 'emitted') return { ok: true, status: 'already_emitted', cards: 0 }
    const uncertain = {
      ok: false,
      error: {
        code: 'DISPLAY_UNKNOWN',
        executed: 'unknown',
        reason: '卡片送达情况未确认，请勿重复展示。查账结果仍然有效。'
      }
    }
    if (previous) return uncertain
    delivery.set(key, 'pending')
    try {
      await emitResourceCard(placeholder(entry.id, entry.revision), config)
      delivery.set(key, 'emitted')
      return { ok: true, status: 'emitted', cards: 1 }
    } catch {
      delivery.set(key, 'unknown')
      return uncertain
    }
  }
  async resolveMany(
    context: ResourceCardContext,
    requests: readonly ResourceCardReadRequest[]
  ): Promise<ResourceCardResolution[]> {
    const { tenantId, organizationId, userId, conversationId, signal } = context
    const denied = (key: string): ResourceCardResolution => ({ key, status: 'unavailable', reason: 'forbidden' })
    if (!organizationId || !conversationId || !userId || !tenantId || signal.aborted || !requests.length)
      return requests.map((r) => denied(r.key))
    const owner = { tenantId, organizationId, userId }
    const rows = await this.evidence.findBy({
      ...owner,
      project: context.projectId ?? '',
      conversation: conversationId,
      id: In(requests.map((r) => r.card.resource.id))
    })
    signal.throwIfAborted()
    const versions = new Map(
      (
        await this.versions(
          owner,
          rows.map((r) => r.bookId)
        )
      ).map((r) => [r.bookId, r])
    )
    signal.throwIfAborted()
    return requests.map(({ key, card, executionId, messageId }) => {
      const row = rows.find((r) => r.id === card.resource.id)
      const current = row && versions.get(row.bookId)
      if (
        !row ||
        current === undefined ||
        current.revision < row.revision ||
        !messageId ||
        !executionId ||
        executionId !== row.execution ||
        card.resource.namespace !== resource.namespace ||
        card.resource.type !== resource.type ||
        card.open.selectionId !== row.id ||
        ![targetView, VIEW].includes(card.open.viewKey)
      )
        return denied(key)
      return {
        key,
        status: 'resolved',
        card: liveCard(row, current.revision, ledgerReference(current.entityId, current.bookId))
      }
    })
  }
}
