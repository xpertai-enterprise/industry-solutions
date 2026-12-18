import type { Book, Command, Locale } from '../domain/types.js'
import { execute as transition } from '../domain/actions.js'
import { requiredDuty } from '../application/ledger-service.js'
import { createBook, months, openingExample } from './fixtures.js'
export const people = {
  prepare: '经办人 · 张禾',
  review: '复核人 · 王宁',
  post: '记账人 · 陆远',
  close: '财务主管 · 陈岚'
}

/** Explicitly isolated test harness. The domain itself never assigns an actor. */
export function execute(original: Book, periodId: string, command: Command, locale: Locale = 'zh-CN', actor?: string) {
  return transition(original, periodId, command, locale, actor ?? people[requiredDuty(command)])
}
// Generate the starting snapshot through the same commands used by the UI.
export function demoBook(locale: Locale, identity?: Pick<Book, 'id' | 'company' | 'name' | 'entityId'>): Book {
  // The book identity participates in approval keys. Supply it before posting the sample entries.
  let book = createBook(
    identity?.id ?? 'demo',
    identity?.company ?? '宁松设计有限公司',
    identity?.name ?? '企业主账',
    true,
    identity?.entityId
  )
  for (const month of months) {
    const apply = (c: Command) => {
      const result = execute(book, month, c, locale)
      if (!result.ok) throw Error(result.message)
      book = result.book
    }
    const current = () => book.periods.find((p) => p.id === month)!
    if (!book.active) {
      apply({ type: 'opening', entries: openingExample(), activate: false })
      apply({ type: 'opening', entries: book.opening, activate: true })
    }
    apply({ type: 'generate', sources: current().sources.map((s) => s.id) })
    const ids = current().vouchers.map((v) => v.id)
    apply({ type: 'submit', ids })
    apply({ type: 'approve', ids })
    apply({ type: 'post', ids })
    if (month === months[0]) {
      apply({ type: 'closing' })
      const closing = [current().vouchers.at(-1)!.id]
      apply({ type: 'approve', ids: closing })
      apply({ type: 'post', ids: closing })
      apply({ type: 'close' })
      apply({ type: 'publish' })
    }
  }
  return book
}
