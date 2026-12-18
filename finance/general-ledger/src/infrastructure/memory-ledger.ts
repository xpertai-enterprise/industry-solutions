import type { LedgerKey, LedgerRepository, Receipt } from '../application/repository.js'
import { keyOf } from '../application/repository.js'
import type { Book } from '../domain/types.js'

const scoped = ({ entityId, bookId }: LedgerKey) => JSON.stringify([entityId, bookId])

/** Per-session adapter. One synchronous compare-and-swap keeps receipts and accounting facts together. */
export class MemoryLedgerRepository implements LedgerRepository {
  private readonly rows = new Map<string, { book: Book; receipts: Map<string, Receipt> }>()

  create(book: Book) {
    const key = scoped(keyOf(book))
    if (this.rows.has(key)) return false
    this.rows.set(key, { book: structuredClone(book), receipts: new Map() })
    return true
  }
  load(key: LedgerKey) {
    return structuredClone(this.rows.get(scoped(key))?.book)
  }
  receipt(key: LedgerKey, requestId: string) {
    return structuredClone(this.rows.get(scoped(key))?.receipts.get(requestId))
  }
  commit(key: LedgerKey, expectedRevision: number, book: Book, receipt: Receipt) {
    const row = this.rows.get(scoped(key))
    if (
      !row ||
      scoped(keyOf(book)) !== scoped(key) ||
      row.book.revision !== expectedRevision ||
      book.revision !== expectedRevision + 1 ||
      book.revision !== receipt.revision ||
      row.receipts.has(receipt.requestId)
    )
      return false
    const result = structuredClone({ book, receipt })
    row.book = result.book
    row.receipts.set(receipt.requestId, result.receipt)
    return true
  }
}
