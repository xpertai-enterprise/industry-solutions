import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook, openingExample } from '../simulation/fixtures.js'
import type { FinanceProps } from './view-types'
import type { Book, Command, Locale } from '../domain/types'
import { editRow, parseRow } from './vouchers.entries'
import { Vouchers } from './vouchers'
import { voucherText } from './vouchers.locale'
import {
  applyTemplate,
  balancingAmounts,
  documentCount,
  uppercaseCny,
  voucherLabel,
  voucherTemplates
} from './vouchers.model'
import { VoucherPaper } from './vouchers.print'

function apply(book: Book, command: Command) {
  const result = execute(book, book.periods[0].id, command)
  if (!result.ok) throw Error(result.message)
  return result.book
}

function view(
  book: Book,
  page: 'journal' | 'review',
  focus?: string,
  locale: Locale = 'zh-CN',
  index = 0
): FinanceProps {
  return {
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
}

function render(...args: Parameters<typeof view>) {
  return renderToStaticMarkup(createElement(Vouchers, view(...args)))
}

describe('Voucher preparation and sign-off', () => {
  it('distinguishes a draft sequence from the date, then shows the official number only after posting', () => {
    let book = demoBook('zh-CN')
    const send = (command: Command) => {
      const result = execute(book, '2026-11', command)
      if (!result.ok) throw Error(result.message)
      book = result.book
    }
    const draft = {
      date: '2026-11-14',
      summary: '按月计提费用',
      evidence: '计提依据',
      entries: [
        { code: '5603', debit: 8800, credit: 0 },
        { code: '2241', debit: 0, credit: 8800 }
      ]
    }
    send({ type: 'save', draft })
    const voucher = book.periods[1].vouchers.at(-1)!
    const ids = [voucher.id]
    expect(voucher.id).toBe('2026-11-11')
    const detail = render(book, 'journal', voucher.id, 'zh-CN', 1)
    const list = render(book, 'journal', undefined, 'zh-CN', 1)
    const paper = renderToStaticMarkup(
      createElement(VoucherPaper, {
        context: view(book, 'journal', voucher.id, 'zh-CN', 1),
        draft,
        voucher,
        unsaved: false
      })
    )
    for (const html of [detail, list, paper]) {
      expect(html).toContain('草稿 011')
      expect(html).toContain('2026-11-14')
      expect(html).not.toContain(voucher.id)
      expect(html).not.toContain('记-011')
    }
    expect(render(book, 'journal', voucher.id, 'en-US', 1)).toContain('Draft 011')
    expect(voucherLabel({ ...voucher, id: 'legacy-key' }, '2026-11', voucherText['zh-CN'])).toBe('未编号')
    send({ type: 'submit', ids })
    expect(render(book, 'review', voucher.id, 'zh-CN', 1)).toContain('暂编 011')
    send({ type: 'approve', ids })
    expect(render(book, 'review', voucher.id, 'en-US', 1)).toContain('Provisional 011')
    send({ type: 'post', ids })
    const posted = render(book, 'journal', voucher.id, 'zh-CN', 1)
    expect(posted).toContain('记-011')
    expect(posted).not.toContain('暂编 011')
    expect(posted).not.toContain(voucher.id)
  })

  it('opens a new voucher only for an active, open journal and does not preassign a posting number', () => {
    const book = demoBook('zh-CN')
    const form = render(book, 'journal', 'new', 'zh-CN', 1)
    for (const caption of [
      '过账时编号',
      '凭证字',
      '附单据数',
      '附件索引',
      '备注',
      '人民币大写',
      '保存并新增',
      '打印凭证',
      '快捷键',
      '凭证模板'
    ]) {
      expect(form).toContain(caption)
    }
    expect(form).not.toContain('记-001')
    expect(render(book, 'journal', 'new')).not.toContain('保存并新增')
    expect(render(book, 'review', 'new', 'en-US', 1)).not.toContain('Save and new')
    expect(render(book, 'journal', 'new', 'en-US', 1)).toContain('Assigned on posting')
  })

  it('balances only the target line, respects fen precision, and declines unsafe differences', () => {
    const dr = { code: '5602', debit: 10001, credit: 0 }
    const cr = { code: '2211', debit: 0, credit: 4000 }
    expect(balancingAmounts([dr, cr, dr])[2]).toEqual({ debit: '', credit: '60.01' })
    expect(balancingAmounts([dr, cr, dr])[0]).toEqual({ debit: '', credit: '60.01' })
    expect(balancingAmounts([dr, cr, cr])[0]).toEqual({ debit: '80.00', credit: '' })
    expect(balancingAmounts([dr, { ...dr, debit: NaN }])[0]).toBeNull()
    expect(balancingAmounts([dr, { ...dr, credit: 100 }])[0]).toBeNull()
    expect(balancingAmounts([dr, { ...dr, debit: 9_999_999_999_999 }, dr])[2]).toBeNull()
  })

  it.each([
    [0, '零元整'],
    [1, '零元壹分'],
    [101, '壹元零壹分'],
    [1000, '壹拾元整'],
    [107020, '壹仟零柒拾元贰角'],
    [1000100, '壹万零壹元整'],
    [10000000102, '壹亿零壹元零贰分'],
    [100001000001000, '壹万亿零壹仟万零壹拾元整']
  ])('converts %i fen into financial uppercase', (fen, written) => {
    expect(uppercaseCny(fen)).toBe(written)
  })

  it('keeps an optional document count distinct from zero and rejects invalid input', () => {
    expect(documentCount('')).toBeUndefined()
    expect(documentCount('０')).toBe(0)
    expect(documentCount('9999')).toBe(9999)
    for (const raw of ['10000', '0.4', '-1', '1e3', 'a']) expect(documentCount(raw)).toBeNull()
  })

  it('reuses posted lines without copying supporting records, reversal chains or posting identity', () => {
    const book = demoBook('zh-CN')
    const rows = voucherTemplates(book, voucherText['zh-CN'])
    const source = book.periods[1].vouchers.find((v) => v.source === 'R03')!
    const tpl = rows.find((item) => item.summary === source.summary)!
    const copy = applyTemplate(tpl, false)
    expect(Object.keys(copy).sort()).toEqual(['entries', 'summary'])
    expect(copy.entries[0]).toMatchObject({ aux: '领航信息', debit: 900000 })
    expect(copy.entries[0]).not.toBe(source.entries[0])
    expect(applyTemplate(tpl, true).entries[0]).toEqual({ code: '1122', debit: 0, credit: 0 })
    expect(rows.flatMap((r) => r.entries).some((e) => e.code === '3103')).toBe(false)
    const corrected = book.periods[1].vouchers.find((v) => v.source === 'P11')!
    expect(rows.some((r) => r.summary === corrected.summary)).toBe(false)
  })

  it('keeps cashbook-linked draft fields read-only while allowing notes and entry memos', () => {
    let book = createBook('unit', 'Demo', 'CNY', false)
    book = apply(book, { type: 'opening', entries: openingExample(), activate: false })
    book = apply(book, { type: 'opening', entries: openingExample(), activate: true })
    book = apply(book, {
      type: 'cashAdd',
      records: [
        {
          date: '2026-10-02',
          summary: '客户收款',
          category: '销售收款',
          account: '1002',
          counter: '1122',
          aux: '客户甲',
          income: 70001,
          expense: 0,
          flow: 'sales',
          document: 'X001'
        }
      ]
    })
    book = apply(book, { type: 'cashGenerate', recordIds: [book.periods[0].cashRecords![0].id] })
    const v = book.periods[0].vouchers[0]
    const html = render(book, 'journal', v.id)
    expect(html).toContain('日记账解除关联')
    expect(html).toContain('一并撤销这张自动生成的草稿')
    expect(html).toContain('分录 1 · 分录摘要')
    expect(html).toContain('附单据数')
    for (const name of ['撤销草稿</button>', '粘贴分录', '分录 1 · 借方', '凭证模板']) expect(html).not.toContain(name)
  })

  it('prints escaped text, exact totals and draft status without posting or fabricating a number', () => {
    const book = demoBook('zh-CN')
    const context = view(book, 'journal', 'new', 'zh-CN', 1)
    const draft = {
      date: '2026-11-11',
      summary: '费用分摊',
      evidence: '附件 A',
      attachmentCount: 2,
      note: '<script>test</script>',
      entries: [
        { code: '5603', debit: 5001, credit: 0 },
        { code: '2241', debit: 0, credit: 5001 }
      ]
    }
    const paper = renderToStaticMarkup(createElement(VoucherPaper, { context, draft, unsaved: true }))
    for (const value of ['未保存的草稿', '过账时编号', '伍拾元零壹分', '&lt;script&gt;', '附件 A'])
      expect(paper).toContain(value)
    expect(paper).not.toContain('<script>')
    expect(paper).not.toContain('记-001')
  })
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
