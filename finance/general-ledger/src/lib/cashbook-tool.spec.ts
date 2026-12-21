import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import type { Book, Command } from '../domain/types.js'
import { ledgerTool } from './ledger-tools.js'
import { ledgerQuote } from './quote.js'
import { roleKeys } from './capabilities.js'
import { summarise } from './platform/evidence.js'
import { memberRecord } from './platform/member-record.js'

const month = '2026-11'
const example = () =>
  demoBook('zh-CN', { entityId: 'private-unit', id: 'private-book', company: '测试演练', name: '主账' })
function apply(b: Book, c: Command) {
  const next = execute(b, month, c)
  if (!next.ok) throw new Error(next.message)
  return next.book
}
const query = { op: 'cashbook' as const, account: '1002', period: month }

describe('Cashbook read tools and group evidence', () => {
  it('traces registration, draft, approval and posting while keeping private notes out of observations', async () => {
    let b = apply(example(), {
      type: 'cashAdd',
      records: [
        {
          account: '1002',
          date: month + '-28',
          category: '收款',
          summary: '非公开说明',
          party: '示例店',
          counter: '1122',
          aux: '示例店',
          income: 12345,
          expense: 0,
          flow: 'sales',
          document: 'SECRET-CB-27'
        }
      ]
    })
    const id = b.periods[1].cashRecords![0].id
    const before = structuredClone(b)
    for (const role of roleKeys) {
      const t = ledgerTool(role, async () => [b])
      if (role !== 'accountant') {
        expect(t.schema.safeParse(query).success).toBe(false)
        continue
      }
      const raw = await t.invoke(query)
      expect(raw).not.toMatch(/SECRET-CB|非公开说明|private-unit|private-book/)
      const data = JSON.parse(raw)
      expect(data).toMatchObject({
        ok: true,
        writes: false,
        account: '1002',
        closing: '56023.45',
        postedClosing: '55900.00',
        unlinked: 1,
        pending: 0,
        difference: '123.45',
        reconciled: false
      })
      expect(summarise(data, 'cashbook')[0]).toMatchObject({ kind: 'cashbook', account: '1002' })
    }
    expect(b).toEqual(before)
    const t = ledgerTool('accountant', async () => [b])
    b = apply(b, { type: 'cashGenerate', recordIds: [id] })
    expect(JSON.parse(await t.invoke({ ...query, revision: before.revision }))).toMatchObject({
      ok: false,
      error: { code: 'REVISION_CHANGED' }
    })
    const ids = [b.periods[1].cashRecords![0].voucherId!]
    expect(JSON.parse(await t.invoke(query))).toMatchObject({ pending: 1, unlinked: 0, difference: '123.45' })
    for (const type of ['submit', 'approve', 'post'] as const) b = apply(b, { type, ids })
    const after = JSON.parse(await t.invoke(query))
    expect(after).toMatchObject({
      pending: 0,
      unlinked: 0,
      closing: '56023.45',
      postedClosing: '56023.45',
      difference: '0.00',
      reconciled: true
    })
    const rows = after.nextPage
      ? [...after.items, ...JSON.parse(await t.invoke({ ...query, page: after.nextPage })).items]
      : after.items
    expect(rows.filter((r: { origin: string }) => r.origin === 'registered')).toMatchObject([
      { income: '123.45', voucher: { status: 'posted' } }
    ])
    expect(
      memberRecord([b], {
        bookId: b.id,
        period: month,
        revision: b.revision,
        kind: 'cashbook',
        focus: '1002'
      })?.rows[0].at(-1)
    ).toContain('0.00')
  })
  it('rejects invalid scopes, periods and accounts and quotes only the selector on a fresh book', async () => {
    const b = example()
    const base = { bookId: b.id, entityId: b.entityId, periodId: month, locale: 'zh-CN', expectedRevision: b.revision }
    const selection = { kind: 'cashbook', account: '1002' }
    const quote = ledgerQuote([b], { ...base, selection })
    expect(quote?.text).toContain('op=cashbook account=1002')
    expect(quote?.text).not.toMatch(/private-|测试演练|55900/)
    expect(ledgerQuote([b], { ...base, selection: { ...selection, account: '1122' } })).toBeNull()
    expect(ledgerQuote([b], { ...base, selection, expectedRevision: b.revision + 1 })).toBeNull()
    const t = ledgerTool('accountant', async () => [b])
    for (const patch of [{ period: '2027-01' }, { account: '1122' }, { account: undefined }, { book: 'unknown' }]) {
      expect(JSON.parse(await t.invoke({ ...query, ...patch })).ok).toBe(false)
    }
  })
})
