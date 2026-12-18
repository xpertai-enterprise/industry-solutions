import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook, openingExample } from '../simulation/fixtures.js'
import type { FinanceProps } from './view-types'
import type { Book, Command, Locale } from '../domain/types'
import { editRow, parseRow } from './vouchers.entries'
import { Vouchers } from './vouchers'

function apply(book: Book, command: Command) {
  const result = execute(book, book.periods[0].id, command)
  if (!result.ok) throw Error(result.message)
  return result.book
}

function render(book: Book, page: 'journal' | 'review', focus?: string, locale: Locale = 'zh-CN', index = 0) {
  const props: FinanceProps = {
    book,
    period: book.periods[index],
    locale,
    page,
    focus,
    notify() {},
    go() {},
    run() {
      throw Error('Rendering cannot sign a voucher')
    }
  }
  return renderToStaticMarkup(createElement(Vouchers, props))
}

describe('Voucher preparation and sign-off', () => {
  it('keeps cents, dimensions and cash flow items and rejects malformed amounts', () => {
    const row = editRow({ code: '1002', debit: 40001, credit: 0, flow: 'sales', memo: 'Receipt' }, 0)
    expect(parseRow(row)).toMatchObject({ debit: 40001, credit: 0, flow: 'sales', memo: 'Receipt' })
    expect(parseRow({ ...row, debit: '9,000.01' }).debit).toBe(900001)
    expect(parseRow({ ...row, debit: '9,00' }).debit).toBeNaN()
    expect(parseRow({ ...row, debit: '0.003' }).debit).toBeNaN()
    expect(parseRow({ ...row, aux: '  Customer  ' }).aux).toBe('Customer')
  })

  it('keeps editable, submitted, returned and approved versions in the right queues', () => {
    let book = createBook('unit', 'Demo', 'CNY', true)
    expect(render(book, 'journal')).not.toContain('手工制证')
    book = apply(book, { type: 'opening', entries: openingExample(), activate: false })
    book = apply(book, { type: 'opening', entries: openingExample(), activate: true })
    expect(render(book, 'journal')).toContain('批量拟稿 (5)')
    book = apply(book, { type: 'generate', sources: ['R01', 'R02'] })
    const ids = book.periods[0].vouchers.map((v) => v.id)
    expect(render(book, 'journal', ids[0])).toContain('保存草稿')
    expect(render(book, 'journal')).toContain('批量送审 (2)')
    book = apply(book, { type: 'submit', ids })
    expect(render(book, 'review')).toContain('批量复核 (2)')
    expect(render(book, 'review', ids[0])).not.toContain('保存草稿')
    book = apply(book, { type: 'reject', ids: [ids[0]], reason: '补充验收说明' })
    book = apply(book, { type: 'approve', ids: [ids[1]] })
    expect(render(book, 'journal', ids[0])).toContain('补充验收说明')
    expect(render(book, 'review')).toContain('批量记账 (1)')
  })

  it('retains source references and read-only posting signatures across periods', () => {
    const book = demoBook('zh-CN')
    const [oct, nov] = book.periods
    const locked = render(book, 'journal', oct.vouchers[0].id)
    expect(locked).toContain('期间只读')
    expect(locked).not.toContain('发起更正')
    const replacement = nov.vouchers.find((v) => v.kind === 'replacement')!
    const detail = render(book, 'review', replacement.id, 'en-US', 1)
    expect(detail).toContain('Correction trail')
    expect(detail).toContain('C01-B')
    expect(detail).toContain(replacement.reviewer)
    expect(detail).toContain(replacement.postedBy)
    expect(detail).not.toContain('Save draft')
  })
})

it('reviews the system-generated closing voucher without treating it as a manual 3103 entry', () => {
  let book = demoBook('zh-CN')
  const result = execute(book, '2026-11', { type: 'closing' })
  if (!result.ok) throw new Error(result.message)
  book = result.book
  const voucher = book.periods[1].vouchers.at(-1)!
  expect(voucher.kind).toBe('closing')
  const html = render(book, 'review', voucher.id, 'en-US', 1)
  expect(html).toContain('3103')
  expect(html).not.toContain('reserved for opening balances')
  expect(html).toContain('Approve')
})
