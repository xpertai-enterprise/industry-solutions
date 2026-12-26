import 'reflect-metadata'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataSource } from 'typeorm'
import { FinanceLedgerEntity, FinanceStore } from './index.js'
import { VoucherPreview, VoucherPreviews, previewOrigin, draftTurn } from './voucher-preview.js'
import {
  prepareDraft,
  proposal,
  renderVoucher,
  changePreview,
  voucherProvider,
  type Preview
} from './voucher-widget.js'
import { voucherBook } from './voucher-books.js'
import { bookLabel } from '../ledger-tools.js'
import { Evidence } from './activity.entity.js'
import { FinanceEvidence, liveCard } from './evidence.js'
import { jobRoles } from '../job-roles.js'
import type { Book } from '../../domain/types.js'

const scope = { tenantId: 't', organizationId: 'org', userId: 'person' }
const form = proposal.parse({
  date: '2026-11-10',
  summary: '设计服务',
  evidence: '模拟验收单及回单',
  entries: [
    { code: '1002', side: '借', amount: '3000', flow: '销售收款' },
    { code: '1122', side: '借', amount: '2000', aux: '星河商贸（虚构）' },
    { code: '5001', side: '贷', amount: '5000' }
  ]
})
let db: DataSource
let store: FinanceStore
let cards: VoucherPreviews
let book: Book
let value: Preview
const grant = async () => true
function row(v: Preview) {
  return Object.assign(new VoucherPreview(), {
    ...scope,
    id: 'card',
    executionId: 'run',
    threadId: 'chat',
    appointmentId: 'term',
    version: 1,
    value: v
  })
}
const before = () => store.list(scope).then((b) => b[0])
beforeEach(async () => {
  db = await new DataSource({
    type: 'sqljs',
    entities: [FinanceLedgerEntity, VoucherPreview, Evidence],
    synchronize: true
  }).initialize()
  store = new FinanceStore(db.getRepository(FinanceLedgerEntity))
  cards = new VoucherPreviews(db.getRepository(VoucherPreview), store)
  const created = await store.act(scope, 'createBook', {
    requestId: 'new',
    name: '主账',
    company: '验收（虚构）',
    sample: true,
    preset: true
  })
  if (!created.ok) throw Error(created.code)
  book = created.book
  value = {
    form,
    bookId: book.id,
    entityId: book.entityId,
    revision: book.revision,
    period: '2026-11',
    status: 'preview',
    toolCallId: 'first'
  }
})
afterEach(async () => {
  await db.destroy()
})
describe('林溪 · 人工确认制证', () => {
  it('restricts the proposal schema and tool grants to an accountant proposal', () => {
    expect(
      jobRoles.filter((r) => r.access.tools.some((t) => t.toolName === 'finance_prepare_voucher')).map((r) => r.key)
    ).toEqual(['accountant', 'solo'])
    for (const k of ['confirmed', 'status', 'submit', 'author', 'userId', 'id'])
      expect(proposal.safeParse({ ...form, [k]: true }).success).toBe(false)
    expect(prepareDraft({ ...book, team: { members: [], as: 'review' } }, value.period, form)).toHaveProperty('error')
    expect(prepareDraft(book, '2026-10', form)).toHaveProperty('error')
    expect(
      prepareDraft(book, value.period, { ...form, entries: form.entries.map((e) => ({ ...e, flow: undefined })) })
    ).toHaveProperty('error')
    expect(
      prepareDraft(book, value.period, { ...form, entries: form.entries.map((e) => ({ ...e, aux: undefined })) })
    ).toHaveProperty('error')
  })
  it('requires a fresh re-preview after an edit and saves only the signed-off version as a draft', async () => {
    const v = changePreview(value, 1, 'edit', { version: '1' }, book)
    const surface = renderVoucher('card', 2, v, book).data.widgets[0]
    expect(surface.serverActions).toContain(voucherProvider + '.cancel')
    expect(surface.serverActions).not.toContain(voucherProvider + '.confirm')
    const data = Object.fromEntries(
      (surface.messages?.[1].dataModelUpdate?.contents ?? []).map((f) => [f.key, f.valueString])
    )
    const invalid = changePreview(v, 2, 'apply', { ...data, version: '2', amount0: '3200.00' }, book)
    expect(invalid.error).toContain('借贷相差')
    expect(() => changePreview(invalid, 3, 'confirm', { version: '3' }, book)).toThrow()
    const edited = changePreview(
      invalid,
      3,
      'apply',
      { ...invalid.changes, amount1: '1800', summary: '设计服务 · 改', version: '3' },
      book
    )
    expect(edited.status).toBe('preview')
    expect(() => changePreview(edited, 4, 'confirm', { version: '3' }, book)).toThrow()
    expect(() => changePreview(edited, 4, 'confirm', { version: '4', amount0: '800' }, book)).toThrow()
    const confirmed = changePreview(edited, 4, 'confirm', { version: '4' }, book)
    expect((await before()).revision).toBe(book.revision)
    expect(renderVoucher('card', 5, confirmed, book).data.widgets[0]).toMatchObject({
      name: 'submitted',
      serverActions: []
    })
    const record = row(confirmed)
    const repo = db.getRepository(VoucherPreview)
    await repo.insert(record)
    await Promise.allSettled([cards.resume(scope, record, grant), cards.resume(scope, record, grant)])
    const saved = await repo.findOneByOrFail({ id: 'card' })
    expect(saved.value.status).toBe('saved')
    expect(await cards.resume(scope, saved, grant)).toMatchObject({ executed: true, status: 'saved' })
    const result = await before()
    expect(result.revision).toBe(book.revision + 1)
    const voucher = result.periods[1].vouchers.find((v) => v.summary === '设计服务 · 改')!
    expect(voucher).toMatchObject({ status: 'draft', author: expect.any(String) })
    expect(voucher.number).toBeUndefined()
    expect(voucher.entries.map((e) => [e.debit, e.credit])).toEqual([
      [320000, 0],
      [180000, 0],
      [0, 500000]
    ])
    expect(prepareDraft(result, value.period, edited.form)).toMatchObject({ error: expect.stringContaining('重复') })
  })
  it('refuses cancellation, stale preview, revoked delegation and a different user', async () => {
    const write = vi.spyOn(store, 'act')
    expect(() =>
      changePreview(value, 1, 'confirm', { version: '1' }, { ...book, revision: book.revision + 1 })
    ).toThrow()
    const cancelled = changePreview(value, 1, 'cancel', { version: '1' })
    expect(await cards.resume(scope, row(cancelled), grant)).toMatchObject({ executed: false, error: 'CANCELLED' })
    expect(await cards.resume(scope, row(value), grant)).toMatchObject({
      executed: false,
      status: 'awaiting_selection'
    })
    const confirmed = row({ ...value, status: 'confirmed' })
    for (const result of [
      await cards.resume(scope, confirmed, async () => false),
      await cards.resume({ ...scope, userId: 'other' }, confirmed, grant),
      await cards.resume(scope, row({ ...value, status: 'confirmed', revision: 0 }), grant)
    ]) {
      expect(result).toMatchObject({ executed: false })
    }
    expect(await cards.resume(scope, row({ ...value, status: 'saving' }), grant)).toMatchObject({ status: 'unknown' })
    expect(write).not.toHaveBeenCalled()
  })
})

describe('拟稿时的账簿建议', () => {
  const period = '2026-11'
  const other = () => ({ ...book, company: '另一家演练企业', entityId: 'other-company', id: 'other' })
  it('resolves display labels even when the title occurs twice and preserves fixed scopes', () => {
    for (const q of ['验收（虚构）· 主账', '「验收(虚构) · 主账」', '验收（虚构） | 主账']) {
      expect(voucherBook([other(), book], period, { book: q })).toMatchObject({ target: { id: book.id } })
    }
    const sel = { book: bookLabel(book).ref, period, revision: book.revision }
    expect(voucherBook([book, other()], period, { book: '主账' })).toMatchObject({
      status: 'candidates',
      executed: false
    })
    expect(voucherBook([book, other()], period, { book: bookLabel(other()).ref }, sel)).toMatchObject({
      error: 'SELECTION_CONFLICT'
    })
    expect(voucherBook([book, other()], period, {}, { ...sel, revision: 1 })).toMatchObject({ error: 'STALE_LEDGER' })
    expect(voucherBook([other()], period, {}, sel)).toMatchObject({ error: 'LEDGER_UNAVAILABLE' })
  })
  it('returns only authorized writable candidates to the model, without exposing accounting data or issuing a widget', () => {
    const hidden = { ...other(), id: 'no', name: '仅复核', team: { as: 'review' as const, members: [] } }
    const locked = { ...other(), id: 'lock', name: '已签发', periods: [] }
    const all = [hidden, locked, other(), book]
    const result = voucherBook(all, period, { book: '验收 · 主' })
    expect(result).toMatchObject({
      executed: false,
      status: 'candidates',
      candidates: [
        { ...bookLabel(book), revision: book.revision },
        { ...bookLabel(other()), revision: book.revision }
      ]
    })
    expect(JSON.stringify(result)).not.toMatch(/仅复核|已签发|widgetId|entityId|accounts|vouchers/)
    expect(voucherBook(all, period, { book: '已签发' })).toHaveProperty('error')
    expect(voucherBook(all, period, { book: '仅复核' })).toHaveProperty('error')
    expect(voucherBook(all, period, { book: bookLabel(book).ref, revision: book.revision })).toMatchObject({
      target: { id: book.id }
    })
    expect(voucherBook(all, period, { book: bookLabel(book).ref, revision: 0 })).toHaveProperty('error')
  })
  it('only changes target on an explicit action and requires a fresh preview before confirmation', () => {
    const next = other()
    const books = [book, next]
    const initial = { ...value, source: 'suggested' as const }
    const preview = renderVoucher('card', 1, initial, book, books).data.widgets[0]
    expect(JSON.stringify(preview)).toContain('林溪建议的入账账簿')
    expect(JSON.stringify(preview)).toContain('确认账簿并保存草稿')
    expect(JSON.stringify(preview)).not.toContain(next.company)
    const choosing = changePreview(initial, 1, 'changeBook', { version: '1' }, book, books)
    expect(() => changePreview(choosing, 2, 'confirm', { version: '2' }, book, books)).toThrow()
    const pick = { version: '2', ref: bookLabel(next).ref, revision: String(next.revision) }
    expect(() => changePreview(choosing, 2, 'useBook', pick, book, [book])).toThrow()
    const changed = changePreview(choosing, 2, 'useBook', pick, book, books)
    expect(changed).toMatchObject({
      bookId: next.id,
      entityId: next.entityId,
      status: 'preview',
      source: 'chosen',
      form
    })
    expect(() => changePreview(changed, 3, 'confirm', { version: '1' }, next, books)).toThrow()
    expect(changePreview(changed, 3, 'confirm', { version: '3' }, next, books)).toMatchObject({
      status: 'confirmed',
      bookId: next.id
    })
    expect(() =>
      changePreview({ ...initial, source: 'bound' }, 1, 'changeBook', { version: '1' }, book, books)
    ).toThrow()
  })
})

describe('凭证草稿资源卡', () => {
  it('restores the user message on widget resume without accepting an anchor from another conversation or project', async () => {
    const initial = {
      ...scope,
      xpertId: 'accountant',
      inputMessageId: 'turn-one',
      conversationId: 'private',
      executionId: 'run'
    }
    const ctx = { ...initial, inputMessageId: undefined }
    const proposal = { ...value, origin: previewOrigin(initial) }
    const confirmed = row(changePreview(proposal, 1, 'confirm', { version: '1' }, book, [book]))
    const repo = db.getRepository(VoucherPreview)
    await repo.insert(confirmed)
    const stored = await repo.findOneByOrFail({ id: confirmed.id })
    const restored = draftTurn(ctx, stored.value)
    expect(restored).toEqual(initial)
    expect(draftTurn({ ...ctx, projectId: 'unrelated' }, stored.value)).toBeUndefined()
    expect(draftTurn({ ...ctx, conversationId: 'different' }, stored.value)).toBeUndefined()
    expect(draftTurn({ ...ctx, inputMessageId: 'turn-two' }, stored.value)).toBeUndefined()
    expect(draftTurn(ctx, value)).toBeUndefined()
    if (!restored) throw Error('missing restored turn')
    const evidence = new FinanceEvidence(db.getRepository(Evidence))
    const result = await cards.resume(scope, stored, grant, (b, period, id) =>
      evidence.emitDraft(scope, restored, b, period, id, undefined)
    )
    expect(result).toMatchObject({ status: 'saved', executed: true })
    expect(
      await db
        .getRepository(Evidence)
        .countBy({ inputAnchor: initial.inputMessageId, conversation: initial.conversationId })
    ).toBe(1)
  })

  it('links to the single committed draft under the same owner, project and Assistant role', async () => {
    const evidence = new FinanceEvidence(db.getRepository(Evidence))
    const show = vi.spyOn(evidence, 'show').mockResolvedValue({ ok: true, status: 'emitted', cards: 1 })
    const ctx = {
      ...scope,
      xpertId: 'accountant',
      inputMessageId: 'input',
      conversationId: 'private',
      executionId: 'run'
    }
    const deliver = vi.fn((b: Book, period: string, id: string) =>
      evidence.emitDraft(scope, ctx, b, period, id, undefined)
    )
    const confirmed = row({ ...value, status: 'confirmed' })
    const repo = db.getRepository(VoucherPreview)
    await repo.insert(confirmed)
    expect(await cards.resume(scope, confirmed, grant, deliver)).toMatchObject({
      status: 'saved',
      resourceCard: 'emitted'
    })
    const after = await before()
    const voucher = after.periods[1].vouchers.find((v) => v.summary === form.summary)!
    expect(voucher.status).toBe('draft')
    expect(show).toHaveBeenCalledOnce()
    const id = show.mock.calls[0][3]
    const saved = await db.getRepository(Evidence).findOneByOrFail({ id })
    const card = liveCard(saved, after.revision)
    expect(card.title).toContain('凭证草稿')
    expect(card.open).toMatchObject({ selectionId: id, viewKey: 'finance__finance-workbench' })
    expect(await evidence.locate(scope, '', id, [after], 'accountant')).toMatchObject({
      kind: 'voucher',
      bookId: book.id,
      focus: voucher.id,
      period: '2026-11'
    })
    expect(await evidence.locate(scope, '', id, [after], 'reviewer')).toBeNull()
    expect(await evidence.locate({ ...scope, userId: 'other' }, '', id, [after], 'accountant')).toBeNull()
    expect(await evidence.locate(scope, 'other', id, [after], 'accountant')).toBeNull()
    expect(await evidence.locate(scope, '', id, [book], 'accountant')).toBeNull()
    await cards.resume(scope, await repo.findOneByOrFail({ id: 'card' }), grant, deliver)
    expect(deliver).toHaveBeenCalledOnce()
  })
  it('does not retry or hide a committed draft if resource delivery fails', async () => {
    const confirmed = row({ ...value, status: 'confirmed' })
    const repo = db.getRepository(VoucherPreview)
    await repo.insert(confirmed)
    const emit = vi.fn(async () => {
      throw new Error('delivery interrupted')
    })
    expect(await cards.resume(scope, confirmed, grant, emit)).toMatchObject({
      status: 'saved',
      executed: true,
      resourceCard: 'unconfirmed'
    })
    await cards.resume(scope, await repo.findOneByOrFail({ id: 'card' }), grant, emit)
    expect(emit).toHaveBeenCalledOnce()
    expect((await before()).revision).toBe(book.revision + 1)
  })
})
