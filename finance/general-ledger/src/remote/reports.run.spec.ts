import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import type { Book } from '../domain/types.js'
import type { FinanceProps } from './view-types.js'
import { reportRows } from '../domain/report-run.js'
import { Reports } from './reports.js'

function render(book: Book, page: 'balance' | 'reports' | 'ledger', focus?: string, index = 0) {
  const props: FinanceProps = {
    locale: 'zh-CN',
    book,
    period: book.periods[index],
    page,
    focus,
    go() {},
    notify() {},
    run() {
      throw Error('Rendering a signed report must not invoke a command')
    }
  }
  return renderToStaticMarkup(createElement(Reports, props))
}

describe('Historical report UI', () => {
  it('shows frozen amounts, scope and ledger after the next month changes its catalog and formulas', () => {
    const result = execute(demoBook('zh-CN'), '2026-11', {
      type: 'account',
      account: { code: '1901', name: '后续新增资产', category: 'asset' }
    })
    if (!result.ok) throw new Error(result.message)
    const book = result.book
    expect(render(book, 'balance', undefined, 1)).toContain('后续新增资产')
    expect(render(book, 'balance')).not.toContain('后续新增资产')
    const live = reportRows.assets
    const ar = book.accounts.find((a) => a.code === '1122')!
    ar.name = '次月重命名科目'
    try {
      reportRows.assets = live.filter((r) => r.id !== 'ar')
      const historical = render(book, 'reports', 'assets')
      expect(historical).toContain('应收账款 期末余额 12,000.00 取数明细')
      expect(historical).toContain('报表口径 v1')
      expect(historical).toContain('截至过账序号 6')
      expect(render(book, 'reports', 'assets', 1)).not.toContain('应收账款 期末余额')
      const ledger = render(book, 'ledger', '1122')
      expect(ledger).toContain('应收账款')
      expect(ledger).not.toContain('次月重命名科目')
      expect(ledger).toContain('12,000.00')
    } finally {
      reportRows.assets = live
    }
  })
})
