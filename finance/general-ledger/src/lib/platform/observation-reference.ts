import { agentEventDigest } from '@xpert-ai/plugin-sdk'
import { hasValidApproval } from '../../domain/journal.js'
import type { Book } from '../../domain/types.js'
import { ledgerReference } from '../ledger-tools.js'
import type { Evidence } from './activity.entity.js'

const names = {
  en: {
    book: 'Ledger',
    voucher: 'Voucher',
    receivables: 'Receivables',
    profit: 'Income statement',
    cash: 'Cash flow statement',
    cashbook: 'Cashbook',
    report: 'Financial report',
    snapshot: 'Observation',
    current: 'Current ledger'
  },
  zh: {
    book: '账簿',
    voucher: '凭证',
    receivables: '客户应收',
    profit: '利润表',
    cash: '现金流量表',
    cashbook: '资金日记账',
    report: '财务报表',
    snapshot: '查询版本',
    current: '当前账簿'
  },
  hant: {
    book: '帳簿',
    voucher: '憑證',
    receivables: '客戶應收',
    profit: '利潤表',
    cash: '現金流量表',
    cashbook: '資金日記帳',
    report: '財務報表',
    snapshot: '查詢版本',
    current: '目前帳簿'
  }
}

function labels(locale = 'en') {
  if (/^zh[-_](tw|hk|hant)/i.test(locale)) return names.hant
  return /^zh/i.test(locale) ? names.zh : names.en
}

/** Share selectors only. Never copy a user-controlled title, customer, entry or amount into a group request. */
export function observationReference(e: Evidence, book: Book, locale?: string) {
  if (book.id !== e.bookId || book.revision < e.revision || !/^\d{4}-(0[1-9]|1[0-2])$/.test(e.period)) return null
  const period = book.periods.find((p) => p.id === e.period)
  const { kind } = e.summary
  if (!period || period.status === 'future' || kind === 'other') return null
  const t = labels(locale)
  const description = [t.book + ' ' + ledgerReference(book.entityId, book.id), period.id, t[kind]]
  if (kind === 'cashbook') {
    const account = book.accounts.find((a) => a.cash && a.code === e.summary.account)
    if (!account) return null
    description.push('op=cashbook account=' + account.code)
  }
  if (kind === 'voucher') {
    const v = period.vouchers.find(
      (item) => agentEventDigest(['voucher', book.entityId, book.id, item.id]).slice(0, 16) === e.summary.voucher
    )
    if (!v || v.status !== 'posted' || !v.number || !hasValidApproval(book, period, v)) return null
    description.push(v.number)
  }
  description.push(t.snapshot + ' v' + e.revision)
  if (e.revision !== book.revision) description.push(t.current + ' v' + book.revision)
  return (
    description.join(' · ') +
    '\nfinance book=' +
    ledgerReference(book.entityId, book.id) +
    ' period=' +
    period.id +
    ' revision=' +
    e.revision
  )
}
