import { describe, expect, it } from 'vitest'
import { auditLabel } from './audit.js'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook } from '../simulation/fixtures.js'

describe('Audit facts', () => {
  it('keeps operator identity and source evidence independent from the language of the viewer', () => {
    const original = createBook('sample', 'Company', 'Name', true)
    expect(auditLabel(original.logs[0], 'en-US')).toBe('Book created')
    expect(auditLabel(original.logs[0], 'zh-CN')).toBe('建立账簿')
    let book = original
    for (const activate of [false, true]) {
      const result = execute(book, '2026-10', { type: 'opening', activate, entries: [] }, 'zh-CN')
      if (!result.ok) throw Error(result.message)
      book = result.book
    }
    const generated = execute(book, '2026-10', { type: 'generate', sources: ['R01'] }, 'en-US', 'actual-operator')
    if (!generated.ok) throw Error(generated.message)
    const record = generated.book.logs[0]
    expect(record).toMatchObject({ action: 'generate', actor: 'actual-operator', detail: 'R01', count: 1 })
    expect(record).not.toHaveProperty('role')
    expect(generated.message).toBe('Voucher drafts generated · 1 voucher')
    expect(auditLabel(record, 'zh-CN')).toBe('已生成凭证草稿 · 1 张')
    expect(generated.book.periods[0].vouchers[0].author).toBe('actual-operator')
  })
  it('renders both languages for a complete practice ledger without assigning fictitious assistant activity', () => {
    for (const entry of demoBook('zh-CN').logs) {
      expect(auditLabel(entry, 'en-US')).toMatch(/^[A-Za-z]/)
      expect(auditLabel(entry, 'zh-CN')).toMatch(/[\u4e00-\u9fff]/)
      expect(auditLabel(entry, 'zh-CN')).not.toMatch(/林溪|顾言|程澄|沈知衡/)
    }
  })
})
