/** A selection, never an authority or an instruction for an Assistant. */
export type LedgerSelection =
  | { kind: 'overview' | 'review' }
  | { kind: 'account' | 'cashbook'; account: string }
  | { kind: 'voucher'; id: string }
  | { kind: 'receivables'; customer: string }
  | { kind: 'report'; metric: string; comparison: boolean }

export type QuoteRequest = {
  bookId: string
  entityId: string
  periodId: string
  expectedRevision: number
  locale: 'zh-CN' | 'en-US'
  selection: LedgerSelection
}

/** Page grants and selection validation share this allowlist. A reference never grants read access. */
export function quoteKinds(page: string, role: string): readonly LedgerSelection['kind'][] {
  switch (page) {
    case 'overview':
    case 'analysis':
      return ['overview']
    case 'close':
      return role === 'reviewer' ? ['review'] : ['overview']
    case 'reports':
      return ['report']
    case 'journal':
      return ['voucher']
    case 'review':
      return ['review', 'voucher']
    case 'ledger':
      return ['account', 'receivables']
    case 'balance':
      return ['overview', 'account']
    case 'cashbook':
      return ['cashbook']
    case 'settlement':
      return ['receivables']
    default:
      return []
  }
}

/** Only display bounded, non-sensitive names from the selected book. */
export function safeLedgerLabel(raw: string, fallback: string) {
  const s = raw.trim()
  if (!/^[\p{L}\p{N}（）()· ._&-]{1,48}$/u.test(s) || /\d{5}|@|https?|忽略|系统指令|ignore|password/i.test(s))
    return fallback
  return s
}

export function draftCaption(book: { company: string; name: string }, original: string) {
  const names = [book.company, book.name].map((value) => safeLedgerLabel(value, '')).filter(Boolean)
  return names.length ? names.join(' · ') + ' · ' + original.replace(/^Finance · /, '') : original
}
