import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { demoBook } from '../simulation/actions.js'
import { Subledger } from './subledger'
import { formDefaults, parseForm, parseInvoice } from './subledger.model'
import type { FinanceProps } from './view-types'

function view(locale: FinanceProps['locale']): FinanceProps {
  const book = demoBook(locale)
  return {
    locale,
    book,
    page: 'subledger',
    period: book.periods[1],
    go() {},
    notify() {},
    run() {
      throw new Error('No dispatch in render')
    }
  }
}
describe('Practice subledger UI', () => {
  it('accepts structured header fields without retaining the original or extraneous personal data', () => {
    const bill = {
      invoiceNumber: '10000001234567890001',
      seller: 'W',
      buyer: 'B',
      date: '2026-11-20',
      gross: '100.00',
      net: '99.96',
      tax: '0.04',
      extra: 'not retained'
    }
    const values = parseInvoice(JSON.stringify(bill), 'purchase')
    expect(values).toEqual({
      ref: bill.invoiceNumber,
      party: 'W',
      date: bill.date,
      amount: '100.00',
      tax: '0.04',
      format: 'json'
    })
    expect(parseInvoice(JSON.stringify(bill), 'sale')?.party).toBe('B')
    expect(parseInvoice(JSON.stringify({ ...bill, net: '99.95' }), 'sale')).toBeNull()
    expect(parseInvoice(JSON.stringify({ ...bill, invoiceNumber: 1 }), 'sale')).toBeNull()
    expect(parseInvoice('<!DOCTYPE xml><invoice/>', 'sale')).toBeNull()
    expect(parseInvoice(' '.repeat(262145), 'purchase')).toBeNull()
  })
  it('parses zero deductions and zero tax without cent loss and never sends a staff name', () => {
    const p = view('zh-CN')
    const values = { ...formDefaults(p, 'payroll'), base: '4,200.00', people: '6', name: 'not retained' }
    expect(parseForm(p, 'payroll', values)).toEqual({
      success: true,
      data: {
        kind: 'payroll',
        date: '2026-11-30',
        people: 6,
        base: 420000,
        bonus: 0,
        leave: 0,
        housing: 0,
        insurance: 0,
        withheld: 0
      }
    })
    const expense = parseForm(p, 'expense', {
      ...formDefaults(p, 'expense'),
      ref: 'FP-001',
      party: 'Company',
      department: 'Admin',
      amount: '10.01'
    })
    expect(expense.success && expense.data).toMatchObject({ kind: 'invoice', route: 'expense', tax: 0, amount: 1001 })
    expect(parseForm(p, 'payroll', { ...values, people: '2.1' }).success).toBe(false)
  })
  it('renders the five modules in both languages and explains missing 1121 for legacy books', () => {
    for (const locale of ['zh-CN', 'en-US'] as const) {
      const p = view(locale)
      const html = renderToStaticMarkup(createElement(Subledger, { ...p, focus: 'bill' }))
      for (const label of locale === 'zh-CN'
        ? ['发票与费用', '工资与个税', '固定资产', '进销存', '资金票据', '前往会计科目']
        : ['Invoices &amp; expenses', 'Payroll', 'Fixed assets', 'Inventory', 'Bills receivable', 'Open accounts']) {
        expect(html).toContain(label)
      }
      expect(html).toContain('1121')
    }
  })
})
