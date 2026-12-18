import 'reflect-metadata'
import { expect, it, describe, vi } from 'vitest'
import { agentEventDigest, type ResourceCardActionContext } from '@xpert-ai/plugin-sdk'
import { demoBook } from '../../simulation/actions.js'
import { FinanceCardActions } from './card-handler.js'
import { Evidence } from './activity.entity.js'
import { FinanceLedgerEntity } from './finance-ledger.entity.js'
import { placeholder } from './evidence.js'
import { offer, type Operation } from './observation-actions.js'

function fixture() {
  const book = demoBook('zh-CN')
  const period = book.periods.find((p) => p.id === '2026-11')!
  const voucher = period.vouchers.find((v) => v.source === 'R03-P')!
  const actor = { tenantId: 'tenant', organizationId: 'office', userId: 'owner' }
  const row = Object.assign(new Evidence(), actor, {
    id: 'observation',
    conversation: 'thread',
    execution: 'run',
    bookId: book.id,
    revision: book.revision,
    period: period.id,
    summary: {
      kind: 'voucher',
      voucher: agentEventDigest(['voucher', book.entityId, book.id, voucher.id]).slice(0, 16)
    }
  })
  const ledger = Object.assign(new FinanceLedgerEntity(), actor, { book, bookId: book.id, revision: book.revision })
  const evidence = vi.fn(async () => row)
  const ledgers = vi.fn(async () => ledger)
  const handler = new FinanceCardActions({ findOneBy: evidence }, { findOneBy: ledgers })
  const card = placeholder(row.id, row.revision)
  const context = (op: Operation, locale = 'en-US'): ResourceCardActionContext => ({
    card,
    principal: actor,
    signal: new AbortController().signal,
    request: {
      protocolVersion: 1,
      actionId: offer(op).id,
      messageId: 'message',
      cardId: 'card',
      locale,
      requestId: 'trace',
      idempotencyKey: 'dedupe',
      expectedRevision: book.revision,
      input: {}
    }
  })
  return { ledger, actor, row, handler, context, evidence, ledgers, voucher }
}

describe('Ledger observation actions', () => {
  it('scopes both reads, shares only a verifiable reference and never signs or posts on confirmation', async () => {
    const { ledger, actor, handler, context, evidence, ledgers, voucher } = fixture()
    const before = structuredClone(ledger.book)
    for (const op of ['refresh', 'quote', 'review', 'confirm'] as const) {
      const response = await handler.actions[op].execute(context(op))
      expect(response).toMatchObject({ outcome: 'success', revision: ledger.revision, actionId: offer(op).id })
      expect(evidence).toHaveBeenLastCalledWith({ ...actor, id: 'observation' })
      expect(ledgers).toHaveBeenLastCalledWith({ ...actor, bookId: ledger.bookId })
      if (op === 'refresh') expect(response.data).toEqual({})
      else {
        expect(response.data?.text).toContain(voucher.number)
        expect(response.data?.text).toContain('Voucher')
        expect(response.data?.text).not.toContain(ledger.book.company)
        expect(response.data?.text).not.toMatch(/3500|3,500|领航|R03-P/)
      }
    }
    expect(ledger.book).toEqual(before)
  })
  it('localizes the reference and distinguishes observation and live versions', async () => {
    const { handler, context, row } = fixture()
    row.revision--
    for (const [locale, label] of [
      ['zh-CN', '当前账簿'],
      ['zh-Hant', '目前帳簿'],
      ['en-US', 'Current ledger']
    ]) {
      const out = await handler.actions.quote.execute(context('quote', locale))
      expect(out.data?.text).toContain(label)
    }
  })
  it('rejects mismatched actions, foreign selections and missing evidence before ledger access', async () => {
    const { handler, context, ledgers, row } = fixture()
    const ctx = context('review')
    await expect(handler.actions.confirm.execute(ctx)).resolves.toMatchObject({ outcome: 'forbidden' })
    ctx.card.open.selectionId = 'unrelated'
    await expect(handler.actions.review.execute(ctx)).resolves.toMatchObject({ outcome: 'forbidden' })
    row.execution = ''
    await expect(handler.actions.quote.execute(context('quote'))).resolves.toMatchObject({ outcome: 'forbidden' })
    expect(ledgers).not.toHaveBeenCalled()
  })
  it('fails closed on revision conflicts, incorrect book, changed entries and cancelled work', async () => {
    const { handler, context, row, voucher } = fixture()
    const ctx = context('confirm')
    ctx.request.expectedRevision = 0
    await expect(handler.actions.confirm.execute(ctx)).resolves.toMatchObject({ outcome: 'stale' })
    const original = row.bookId
    row.bookId = 'different'
    await expect(handler.actions.quote.execute(context('quote'))).resolves.toMatchObject({ outcome: 'stale' })
    row.bookId = original
    voucher.status = 'draft'
    await expect(handler.actions.quote.execute(context('quote'))).resolves.toMatchObject({ outcome: 'stale' })
    await expect(
      handler.actions.refresh.execute({ ...context('refresh'), signal: AbortSignal.abort() })
    ).rejects.toThrow()
  })
})
