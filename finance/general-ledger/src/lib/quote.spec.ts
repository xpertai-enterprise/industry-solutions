import { describe, expect, it } from 'vitest'
import { demoBook } from '../simulation/actions.js'
import { draftCaption } from '../domain/reference.js'
import { ledgerQuote } from './quote.js'
import { brief, bookLabel, party } from './ledger-tools.js'

describe('Ledger references to native chat', () => {
  const book = demoBook('zh-CN')
  const period = book.periods[1]
  const base = {
    bookId: book.id,
    entityId: book.entityId,
    periodId: period.id,
    expectedRevision: book.revision,
    locale: 'zh-CN'
  }
  const voucher = period.vouchers.find((v) => v.source === 'R03')!
  const selection = { kind: 'voucher', id: voucher.id }
  it('uses exact tool selectors and keeps financial data out of the reference', () => {
    const q = ledgerQuote([book], { ...base, selection })
    expect(q?.text).toContain('book=' + bookLabel(book).ref)
    expect(q?.text).toContain('period=' + period.id + ' revision=' + book.revision)
    expect(q?.text).toContain('voucher=' + brief(book, voucher).ref)
    expect(q?.text).not.toContain(voucher.summary)
    expect(q?.text).not.toContain('领航')
    expect(q?.text).not.toContain(book.company)
  })
  it('labels the removable draft with the selected company, ledger and month without changing the locator', () => {
    const selected = { ...book, company: '东辰咨询', name: '两人主账' }
    const q = ledgerQuote([selected], { ...base, selection: { kind: 'overview' } })
    expect(draftCaption(selected, q?.label ?? '')).toContain('东辰咨询 · 两人主账 · ' + period.id)
    expect(q?.text).not.toMatch(/东辰咨询|两人主账/)
    expect(q?.text).toContain('book=' + bookLabel(book).ref + ' period=' + period.id)
    const unsafe = draftCaption({ ...selected, company: 'https://example.invalid' }, q?.label ?? '')
    expect(unsafe).not.toMatch(/https|[a-f0-9]{16}/)
  })
  it('does not resolve a stale draft or a selector from another scope', () => {
    expect(ledgerQuote([], { ...base, selection })).toBeNull()
    for (const change of [
      { expectedRevision: book.revision + 1 },
      { bookId: 'other' },
      { periodId: '1900-01' },
      { entityId: 'other' },
      { role: 'director' },
      { selection: { kind: 'voucher', id: 'unknown' } },
      { selection: { kind: 'account', account: '@other' } },
      { selection: { kind: 'report', metric: 'bogus', comparison: true } },
      { selection: { kind: 'receivables', customer: 'unknown' } }
    ]) {
      expect(ledgerQuote([book], { ...base, selection, ...change })).toBeNull()
    }
  })
  it('keeps a customer locator distinct from an account or a comparison column', () => {
    const customer = voucher.entries.find((e) => e.code === '1122')!.aux!
    const quote = (selection: object) => ledgerQuote([book], { ...base, selection })?.text
    expect(quote({ kind: 'receivables', customer })).toContain('customer=' + party(book, customer).ref)
    expect(quote({ kind: 'account', account: '1122' })).toContain('account=1122')
    expect(quote({ kind: 'report', metric: 'profit', comparison: true })).toContain('metric=profit comparison=true')
    expect(quote({ kind: 'overview' })).toContain('op=overview')
    expect(quote({ kind: 'review' })).toContain('op=review')
  })
})
