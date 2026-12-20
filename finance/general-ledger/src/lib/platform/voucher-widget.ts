import { BadRequestException, ConflictException } from '@nestjs/common'
import { z } from 'zod'
import { flowNames, money, parseAmount, validate } from '../../domain/ledger.js'
import type { Book, Draft, Entry } from '../../domain/types.js'
import { allowed } from './voucher-books.js'
import { bookLabel } from '../ledger-tools.js'
import { PLUGIN } from '../workbench.js'
import { formWidget } from './form-widget.js'

export const voucherProvider = PLUGIN + ':voucher-preview'
export const voucherActions = [
  'edit',
  'apply',
  'back',
  'confirm',
  'cancel',
  'changeBook',
  'useBook',
  'nextBooks',
  'prevBooks'
] as const
export type VoucherAction = (typeof voucherActions)[number]
const line = z
  .object({
    code: z.string().trim().max(8).describe('本账科目编码，例如 1002 银行存款、1122 应收账款、5001 主营业务收入'),
    side: z.enum(['借', '贷']),
    amount: z.string().trim().max(24).describe('正数，人民币元，最多两位小数'),
    aux: z.string().trim().max(240).optional().describe('科目要求的客户、供应商或部门名称'),
    flow: z.string().trim().max(30).optional().describe('仅资金科目填写，如销售收款、采购付款、职工薪酬、其他经营流出')
  })
  .strict()
export const proposal = z
  .object({
    book: z.string().trim().max(200).optional().describe('企业 · 账簿、简称或候选返回的 ref。已明确引用可省略'),
    candidatePage: z.number().int().positive().optional().describe('有下一页且还未找到合适账簿时填写'),
    revision: z.number().int().nonnegative().optional(),
    date: z.string().regex(/^\d{4}-\d\d-\d\d$/),
    summary: z.string().trim().min(1).max(240),
    evidence: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .describe('仅限用户提供的单据或业务说明。未见原件须说明待核，不编造单号'),
    entries: z.array(line).min(2).max(6)
  })
  .strict()
export type Proposal = z.infer<typeof proposal>
type Form = Omit<Proposal, 'book' | 'revision' | 'candidatePage'>
export type Preview = {
  toolCallId: string
  origin?: { conversation: string; project: string; message: string }
  bookId: string
  entityId: string
  period: string
  revision: number
  form: Form
  changes?: Record<string, string>
  error?: string
  source?: 'bound' | 'suggested' | 'chosen'
  bookPage?: number
  status: 'choosing' | 'preview' | 'editing' | 'cancelled' | 'confirmed' | 'saving' | 'saved' | 'failed'
  savedRevision?: number
}

function alternatives(v: Preview, books: Book[]) {
  const items = books.filter((b) => b.id !== v.bookId && !allowed(b, v.period))
  const start = (v.bookPage ?? 0) * 4
  return { items: items.slice(start, start + 4), hasPrevious: start > 0, hasNext: items.length > start + 4 }
}

function signature(rows: Entry[]) {
  return JSON.stringify(rows.map((e) => JSON.stringify([e.code, e.debit, e.credit, e.aux?.trim() || ''])).sort())
}
export function prepareDraft(book: Book, period: string, form: Form): { draft: Draft } | { error: string } {
  const p = book.periods.find((p) => p.id === period)
  const denied = allowed(book, period)
  if (!p || denied) return { error: denied }
  const entries: Entry[] = []
  for (const [i, e] of form.entries.entries()) {
    const amount = parseAmount(e.amount)
    const account = book.accounts.find((a) => a.code === e.code)
    const flow = Object.keys(flowNames).find(
      (key): key is keyof typeof flowNames =>
        Object.hasOwn(flowNames, key) &&
        (key === e.flow || Object.entries(flowNames).some(([k, v]) => k === key && e.flow === v[0]))
    )
    const err = (message: string) => ({ error: '第 ' + (i + 1) + ' 行 · ' + message })
    if (!amount) return err('请输入大于零的金额，精确到分。')
    if (!account) return err('科目不存在。')
    if (e.flow && (!flow || !account.cash)) return err('请核对现金流项目，仅资金科目填写。')
    if (!account.aux && e.aux) return err('该科目未启用辅助核算。')
    entries.push({
      code: e.code,
      debit: e.side === '借' ? amount : 0,
      credit: e.side === '贷' ? amount : 0,
      ...(flow && { flow }),
      ...(e.aux && { aux: e.aux })
    })
  }
  const draft = {
    date: form.date,
    summary: form.summary,
    evidence: form.evidence,
    entries,
    note: '林溪 · 对话拟稿，经本人确认保存'
  }
  const error = validate(book, p, draft, 'zh-CN')
  if (error) return { error }
  if (p.vouchers.some((v) => v.date === draft.date && signature(v.entries) === signature(entries)))
    return { error: '当日已有相同分录，请到凭证录入核对，避免重复制证。' }
  return { draft }
}

const keys = ['code', 'side', 'amount', 'aux', 'flow'] as const
function fields(form: Form) {
  const values: Record<string, string> = { date: form.date, summary: form.summary, evidence: form.evidence }
  form.entries.forEach((e, i) => {
    for (const k of keys) values[k + i] = e[k] ?? ''
  })
  return values
}
export function changePreview(
  v: Preview,
  version: number,
  op: VoucherAction,
  input: Record<string, unknown>,
  book?: Book,
  books: Book[] = []
): Preview {
  const { version: received, ...data } = input
  if (String(version) !== received || !['preview', 'editing', 'choosing'].includes(v.status))
    throw new ConflictException('卡片已更新或已结束。')
  if (op !== 'apply' && op !== 'useBook' && Object.keys(data).length)
    throw new BadRequestException('该操作不接受额外字段。')
  if (op === 'cancel') return { ...v, status: 'cancelled', changes: undefined, error: undefined }
  if (!book || book.revision !== v.revision || allowed(book, v.period))
    throw new ConflictException('账簿或权限已变化，请取消并重新核实。')
  if (v.source && v.source !== 'bound') {
    if (op === 'changeBook' && v.status === 'preview') return { ...v, bookPage: 0, status: 'choosing' }
    if (v.status === 'choosing') {
      const { items, hasNext, hasPrevious } = alternatives(v, books)
      if (op === 'back') return { ...v, status: 'preview', bookPage: undefined, error: undefined }
      if ((op === 'nextBooks' && hasNext) || (op === 'prevBooks' && hasPrevious))
        return { ...v, bookPage: (v.bookPage ?? 0) + (op === 'nextBooks' ? 1 : -1), error: undefined }
      if (op === 'useBook') {
        const pick = z
          .object({ ref: z.string().regex(/^[a-f0-9]{16}$/), revision: z.string().regex(/^\d+$/) })
          .strict()
          .safeParse(data)
        const target =
          pick.success &&
          items.find((b) => bookLabel(b).ref === pick.data.ref && String(b.revision) === pick.data.revision)
        if (!target) throw new ConflictException('备选账簿已变化，请重新核对。')
        const check = prepareDraft(target, v.period, v.form)
        if ('error' in check) return { ...v, error: check.error }
        return {
          ...v,
          source: 'chosen',
          status: 'preview',
          bookId: target.id,
          entityId: target.entityId,
          revision: target.revision,
          bookPage: undefined,
          error: undefined
        }
      }
    }
  }
  if (op === 'edit' && v.status === 'preview') return { ...v, status: 'editing' }
  if (op === 'back' && v.status === 'editing') return { ...v, status: 'preview', changes: undefined, error: undefined }
  if (op === 'apply' && v.status === 'editing') {
    const expected = fields(v.form)
    const changes = z.record(z.string().trim().max(500)).safeParse(data)
    if (
      !changes.success ||
      Object.keys(data).length !== Object.keys(expected).length ||
      Object.keys(expected).some((k) => !Object.hasOwn(data, k))
    )
      throw new BadRequestException('请检查表单字段与长度。')
    const c = changes.data
    const check = proposal.safeParse({
      date: c.date,
      summary: c.summary,
      evidence: c.evidence,
      entries: v.form.entries.map((_, i) => Object.fromEntries(keys.map((k) => [k, c[k + i]])))
    })
    const invalid = (error: string) => ({ ...v, changes: c, error })
    if (!check.success) return invalid('请核对日期、摘要、依据及分录字段，方向填借或贷。')
    const result = prepareDraft(book, v.period, check.data)
    if ('error' in result) return invalid(result.error)
    return { ...v, form: check.data, status: 'preview', changes: undefined, error: undefined }
  }
  if (op === 'confirm' && v.status === 'preview' && 'draft' in prepareDraft(book, v.period, v.form))
    return { ...v, status: 'confirmed' }
  throw new BadRequestException('请先检查最新预览。')
}

export function renderVoucher(id: string, version: number, v: Preview, book?: Book, books: Book[] = []) {
  const { content, text, button, column, row, field, tile, render } = formWidget(voucherProvider, id, version)
  const pending = v.status === 'choosing' || v.status === 'editing' || v.status === 'preview'
  const restricted = !book || !!(book.team?.as && book.team.as !== 'prepare')
  const stale = restricted || book?.revision !== v.revision
  const labels = {
    choosing: '更换账簿',
    preview: '待确认',
    editing: '修改中',
    confirmed: '已确认 · 等待保存回执',
    saving: '已确认 · 请核对保存回执',
    saved: '已保存草稿 · v' + v.savedRevision,
    failed: '保存未完成',
    cancelled: '已取消'
  }
  const aqua = '#70f5d3'
  const muted = '#b9d7e1'
  const tag = {
    fontSize: '0.72rem',
    fontWeight: 600,
    borderRadius: '0.48rem',
    padding: '0.23rem 0.52rem',
    whiteSpace: 'nowrap'
  }
  const header = [
    row([
      row(
        [
          text('记', 'body', {
            ...tag,
            flex: 'none',
            minWidth: 0,
            backgroundColor: aqua,
            color: '#10343f',
            fontSize: '0.89rem'
          }),
          text('林溪 · 凭证草稿', 'h3', { color: '#ffffff', minWidth: 0, flex: 'none', fontSize: '0.98rem' })
        ],
        { flex: '0 1 auto', minWidth: 0, justifyContent: 'flex-start' }
      ),
      text(labels[v.status], 'caption', {
        ...tag,
        color: pending ? '#ffe1a7' : aqua,
        backgroundColor: pending ? '#ffce8422' : '#76f5d51c',
        border: '1px solid #ffffff26'
      })
    ])
  ]
  if (!restricted && book) {
    const switchable =
      v.status === 'preview' && !stale && v.source && v.source !== 'bound' && alternatives(v, books).items.length > 0
    const heading = pending ? (v.source === 'suggested' ? '林溪建议的入账账簿' : '已选入账账簿') : '入账账簿'
    header.push(
      row(
        [
          column(
            [
              text(heading, 'caption', { color: muted, fontSize: '0.73rem' }),
              text(book.company, 'h2', { fontSize: '1.14rem', fontWeight: 650, color: '#fff', lineHeight: 1.4 }),
              text(book.name + '  ·  ' + v.period + '  ·  v' + v.revision, 'body', {
                color: aqua,
                fontSize: '0.86rem',
                fontWeight: 500
              })
            ],
            { minWidth: 'min(100%, 12rem)', flex: '1 1 12rem', gap: '0.16rem' }
          ),
          ...(switchable
            ? [
                button('换账簿', 'changeBook', {}, false, [], {
                  backgroundColor: '#ffffff12',
                  border: '1px solid #ffffff4d',
                  color: '#effffb',
                  borderRadius: '0.65rem',
                  fontSize: '0.78rem'
                })
              ]
            : [])
        ],
        { borderTop: '1px solid #c9ffff26', paddingTop: '0.7rem' }
      )
    )
  }
  content.push(
    column(header, {
      backgroundColor: '#11283a',
      border: '1px solid #234557',
      borderRadius: '0.95rem',
      padding: '0.9rem 1.03rem',
      gap: '0.72rem',
      boxShadow: 'inset -4.5rem -2rem 6rem -2rem #00c6ab45, inset 2rem 2rem 5rem -3rem #5791ff40, 0 4px 12px #081d3214'
    })
  )
  if (pending && stale) content.push(text('账簿版本或授权已变化，请取消后重新查账。'))
  else if (!restricted && book && v.status !== 'cancelled') {
    const f = v.form
    if (v.status === 'choosing') {
      const { items, hasNext, hasPrevious } = alternatives(v, books)
      content.push(text('可制证的其他账簿 · ' + v.period, 'h3'))
      if (v.error) content.push(text(v.error))
      if (!items.length) content.push(text('暂无可选账簿。'))
      for (const target of items)
        content.push(
          row(
            [
              column([text(target.company), text(target.name, 'h3')]),
              button('使用此账簿', 'useBook', { ref: bookLabel(target).ref, revision: String(target.revision) })
            ],
            tile
          )
        )
      content.push(
        row([
          ...(hasPrevious ? [button('上一页', 'prevBooks')] : []),
          button('返回预览', 'back'),
          ...(hasNext ? [button('下一页', 'nextBooks')] : [])
        ])
      )
    } else if (v.status === 'editing') {
      const c = v.changes ?? fields(f)
      const input = (label: string, key: string) => field(label, key, c[key])
      if (v.error) content.push(text(v.error, 'body', { fontWeight: 600 }))
      content.push(input('记账日期', 'date'), input('凭证摘要', 'summary'), input('业务依据', 'evidence'))
      for (const [i, e] of f.entries.entries()) {
        const account = book.accounts.find((a) => a.code === c['code' + i])
        const cell = (label: string, key: string) =>
          column([input(label, key + i)], { flex: '1 1 6rem', minWidth: '0' })
        content.push(
          column(
            [
              text('分录 ' + (i + 1) + ' · ' + (account?.name ?? e.code), 'caption'),
              row([cell('科目编码', 'code'), cell('借 / 贷', 'side'), cell('金额（元）', 'amount')]),
              row([cell('辅助核算', 'aux'), cell('现金流项目', 'flow')])
            ],
            tile
          )
        )
      }
      content.push(
        text(
          '非资金科目请留空现金流项目。可填' +
            Object.values(flowNames)
              .map((v) => v[0])
              .join('、') +
            '。',
          'caption'
        )
      )
      content.push(row([button('返回预览', 'back'), button('更新预览', 'apply', {}, true, Object.keys(c))]))
    } else {
      content.push(
        column(
          [
            row([
              text(f.summary, 'h3', { flex: '1 1 11rem', minWidth: 0, fontWeight: 650, lineHeight: 1.45 }),
              text(f.date, 'caption', { ...tag, backgroundColor: 'var(--muted)' })
            ]),
            text('依据  ' + f.evidence, 'caption')
          ],
          { gap: '0.24rem', paddingInline: '0.3rem' }
        )
      )
      let amount = 0
      const lines: string[] = []
      for (const e of f.entries) {
        const account = book.accounts.find((a) => a.code === e.code)
        const fen = parseAmount(e.amount) ?? 0
        const debit = e.side === '借'
        if (debit) amount += fen
        const extra = e.aux || Object.entries(flowNames).find(([k]) => k === e.flow)?.[1][0] || e.flow
        const color = debit ? '#08796d' : '#5451bb'
        lines.push(
          row(
            [
              text(e.side, 'body', {
                ...tag,
                minWidth: 0,
                flex: 'none',
                color,
                backgroundColor: debit ? '#dcf8ef' : '#ecebff',
                fontSize: '0.85rem',
                borderRadius: '0.56rem'
              }),
              column(
                [
                  text(account?.name ?? e.code, 'body', { fontWeight: 600 }),
                  text(e.code + (extra ? '  ·  ' + extra : ''), 'caption')
                ],
                { flex: '1 1 6rem', minWidth: 0, gap: '0.1rem' }
              ),
              text(money(fen), 'h2', {
                flex: '0 0 auto',
                minWidth: 0,
                textAlign: 'right',
                fontSize: '0.97rem',
                fontWeight: 650
              })
            ],
            {
              gap: '0.65rem',
              padding: '0.72rem 0.85rem',
              ...(lines.length ? { borderTop: '1px solid var(--border)' } : {})
            }
          )
        )
      }
      lines.push(
        row(
          [
            text('✓  借贷平衡', 'body', {
              color: 'color-mix(in srgb, var(--foreground) 38%, #04a58e)',
              fontWeight: 650,
              minWidth: 0,
              flex: '0 0 auto'
            }),
            text('借、贷各  ' + money(amount), 'h2', {
              minWidth: 0,
              flex: '1 1 auto',
              textAlign: 'right',
              fontSize: '1.04rem',
              fontWeight: 680
            })
          ],
          {
            padding: '0.82rem',
            borderTop: '1px solid var(--border)',
            backgroundColor: 'color-mix(in srgb, var(--card) 91%, #15b99b)',
            borderRadius: '0 0 0.84rem 0.84rem'
          }
        )
      )
      content.push(
        column(lines, {
          border: '1px solid var(--border)',
          borderRadius: '0.85rem',
          gap: 0,
          backgroundColor: 'var(--card)'
        })
      )
      if (v.status === 'preview') {
        content.push(
          text('确认后仅保存草稿，不送审、不记账。', 'caption', { paddingInline: '0.3rem' }),
          row(
            [
              button('取消', 'cancel', {}, false, [], {
                backgroundColor: 'transparent',
                border: 'none',
                boxShadow: 'none',
                color: 'var(--muted-foreground)'
              }),
              button('修改分录', 'edit', {}, false, [], { borderRadius: '0.68rem' }),
              button('确认账簿并保存草稿', 'confirm', {}, true, [], {
                backgroundColor: '#087569',
                border: '1px solid #06665f',
                color: '#fff',
                fontWeight: 600,
                borderRadius: '0.68rem',
                boxShadow: '0 3px 9px #0a918d24',
                minHeight: '2.45rem'
              })
            ],
            { justifyContent: 'flex-end', gap: '0.55rem' }
          )
        )
      }
      if (v.status === 'failed' && v.error) content.push(text(v.error))
    }
  }
  if (pending && (v.status !== 'preview' || stale)) content.push(button('取消', 'cancel'))
  return render(pending ? 'pending' : v.status === 'cancelled' ? 'cancelled' : 'submitted', {
    maxWidth: '40rem',
    border: '1px solid var(--border)',
    borderRadius: '1.4rem',
    padding: '0.62rem',
    boxShadow: '0 9px 28px #0e284910,0 2px 6px #08364108'
  })
}
