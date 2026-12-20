import type { Book, Command } from '../domain/types.js'

/** Bound to one trusted platform scope by its adapter. Never supplied by an Assistant. */
export type LedgerKey = Readonly<{ entityId: string; bookId: string }>
export const keyOf = (book: Book): LedgerKey => ({ entityId: book.entityId, bookId: book.id })

export type Receipt = {
  requestId: string
  fingerprint: string
  revision: number
  message: string
  periodId: string
  actorId: string
  command: Command['type']
  voucherNumbers: string[]
  /** Internal identity of a newly created, unnumbered draft. */
  createdDraftId?: string
}

/** Each successful write saves a new book version and its receipt together. Reads return detached values. */
export interface LedgerRepository {
  create(book: Book): boolean
  load(key: LedgerKey): Book | undefined
  receipt(key: LedgerKey, requestId: string): Receipt | undefined
  commit(key: LedgerKey, expectedRevision: number, book: Book, receipt: Receipt): boolean
}
