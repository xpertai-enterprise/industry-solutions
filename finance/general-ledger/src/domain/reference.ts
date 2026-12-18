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
