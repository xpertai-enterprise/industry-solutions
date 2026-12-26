import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { demoBook } from '../../simulation/actions.js'
import { postingEvents, postingBalance } from '../../domain/events.js'
import { liveCard, observationGroup, placeholder, summarise } from './evidence.js'
import { Evidence, type Policy } from './activity.entity.js'
import { schedule, subscriptionSchema } from './events.js'
import { memberRecord } from './member-record.js'
import { ledgerTool } from '../ledger-tools.js'

describe('Private financial observations', () => {
  it('groups only designated authorized categories and keeps placeholders neutral', () => {
    expect(observationGroup('cashbook')).toEqual({ key: 'cashbook', title: '资金日记账' })
    expect(observationGroup('voucher')).toEqual({ key: 'voucher', title: '会计凭证' })
    for (const kind of ['profit', 'cash', 'report'] as const) {
      expect(observationGroup(kind)).toEqual({ key: 'report', title: '财务报表' })
    }
    expect(observationGroup('receivables')).toBeUndefined()
    expect(observationGroup('other')).toBeUndefined()
    expect(placeholder('entry', 1)).not.toHaveProperty('group')
  })

  it('records only the newly posted movement, including the customer delta in cents', () => {
    const after = demoBook('zh-CN')
    const before = structuredClone(after)
    before.revision--
    const v = before.periods[1].vouchers.find((v) => v.source === 'R03-P')!
    v.status = 'approved'
    expect(postingEvents(before, after)).toMatchObject([
      { type: 'finance.voucher.posted', voucher: v.id },
      { type: 'finance.receivable.changed', change: { customer: '领航信息', cents: -350000 } }
    ])
    expect(postingEvents(after, { ...after, revision: after.revision + 1 })).toEqual([])
  })
  it('describes the customer at the posting cutoff without leaking a later receipt', () => {
    const b = demoBook('zh-CN')
    const month = b.periods[1]
    const at = (id: string) => postingBalance(b, month.id, month.vouchers.find((v) => v.source === id)!)
    expect(at('R03')).toEqual({ before: 0, delta: 900000, after: 900000 })
    expect(at('R03-P')).toEqual({ before: 900000, delta: -350000, after: 550000 })
    expect(at('B01')).toEqual({ before: 1200000, delta: -1200000, after: 0 })
    expect(at('W11')).toBeUndefined()
  })
  it('projects only the referenced voucher, balances or statement for member views', () => {
    const b = demoBook('zh-CN')
    const p = b.periods[1]
    const focus = p.vouchers.find((v) => v.source === 'R03-P')!.id
    const ref = { bookId: b.id, period: p.id, revision: b.revision, kind: 'voucher' as const, focus }
    const v = memberRecord([b], ref)
    expect(v?.title[0]).toContain('R03-P')
    expect(v?.rows).toHaveLength(2)
    expect(JSON.stringify(v)).toContain('3,500.00')
    expect(v).not.toHaveProperty('books')
    expect(memberRecord([b], { ...ref, focus: 'unknown' })).toBeNull()
    expect(memberRecord([b], { ...ref, revision: b.revision + 1 })).toBeNull()
    expect(memberRecord([b], { ...ref, bookId: 'unrelated' })).toBeNull()
    for (const [kind, amount] of [
      ['profit', '3,000.00'],
      ['cash', '8,900.00'],
      ['receivables', '5,500.00']
    ] as const) {
      expect(JSON.stringify(memberRecord([b], { ...ref, kind }))).toContain(amount)
    }
  })
  it('never infers a historical result or marks a version-only call as an independent read', async () => {
    const q = ledgerTool('accountant', async () => [demoBook('zh-CN')])
    const old = JSON.parse(await q.invoke({ op: 'receivables', period: '2026-11', revision: 1 }))
    expect(old.error).toMatchObject({ code: 'REVISION_CHANGED', executed: false })
    expect(old.evidence).toBeUndefined()
    expect(JSON.parse(await q.invoke({ op: 'version' }))).toMatchObject({ ok: false })
  })
  it('keeps sensitive values out of the persisted shell, builds distinct statements and a read-only balanced voucher', async () => {
    const book = demoBook('zh-CN')
    const q = ledgerTool('reviewer', async () => [book])
    const analysis = ledgerTool('analyst', async () => [book])
    const report = JSON.parse(await analysis.invoke({ op: 'overview', period: '2026-11' }))
    expect(summarise(report, 'overview').map((x) => x.kind)).toEqual(['profit', 'cash'])
    const result = JSON.parse(await q.invoke({ op: 'voucher', period: '2026-11', voucher: 'R03-P' }))
    const [summary] = summarise(result, 'voucher')
    const e = Object.assign(new Evidence(), {
      id: 'e',
      summary: { ...summary, title: '凭证草稿 · ' + summary.title },
      role: 'reviewer',
      period: result.period,
      revision: result.revision,
      observed: '2026-12-17T00:00:00.000Z'
    })
    expect(JSON.stringify(placeholder(e.id, e.revision))).not.toMatch(/3500|应收|顾言/)
    const card = liveCard(e, book.revision + 1)
    expect(card.open.viewKey).toBe('finance__finance-workbench')
    expect(card.resource).toEqual(placeholder(e.id, e.revision).resource)
    expect(JSON.stringify(card.content)).toContain('影响待核')
    expect(JSON.stringify(card.content)).toContain('3500.00')
    expect(JSON.stringify(card.content)).toContain('需另核回单')
    expect(card.css).toContain('.card:hover')
    expect(card.css).toContain('transform: translateY(-2px)')
    expect(JSON.stringify(card)).not.toContain('Button')
  })
  it('rejects arbitrary routing inputs and defaults to inbox-only delivery', () => {
    const data = { bookId: randomUUID(), types: ['finance.receivable.changed'] }
    expect(subscriptionSchema.parse(data).mode).toBe('inbox')
    for (const value of [
      { userId: 'other' },
      { conversationId: 'foreign' },
      { prompt: 'send it' },
      { dailyLimit: 250 },
      { types: ['unknown'] }
    ]) {
      expect(subscriptionSchema.safeParse({ ...data, ...value }).success).toBe(false)
    }
  })
  it('respects quiet hours in China across midnight and defers the digest from its first item', () => {
    const p: Policy = {
      types: ['finance.receivable.changed'],
      mode: 'digest',
      windowMinutes: 15,
      quietStart: 22,
      quietEnd: 8,
      dailyLimit: 2
    }
    const t = Date.parse('2026-12-17T13:50:00Z')
    expect(schedule(t, p)).toEqual(Date.parse('2026-12-18T00:00:00Z'))
    expect(schedule(t, { ...p, mode: 'inbox' })).toBe(t)
    expect(schedule(t, { ...p, quietEnd: 22 })).toBe(t + 900000)
  })
})
