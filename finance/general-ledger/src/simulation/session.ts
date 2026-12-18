import type { Book, Command, Locale } from '../domain/types.js'
import { demoBook, people } from './actions.js'
import { chart, sources, months } from './fixtures.js'
import { LedgerService, requiredDuty } from '../application/ledger-service.js'
import { keyOf } from '../application/repository.js'
import { MemoryLedgerRepository } from '../infrastructure/memory-ledger.js'

/** The simulator alone may impersonate different signatories. It never receives real credentials. */
export class PracticeSession {
  private repository = new MemoryLedgerRepository()
  private service = new LedgerService(this.repository)
  private sequence = 0
  private bookCount = 0
  readonly initial: Book
  constructor(locale: Locale) {
    this.initial = demoBook(locale)
    this.repository.create(this.initial)
  }
  add(company: string, name: string, sample: boolean, entityId?: string) {
    const id = 'b' + ++this.bookCount
    const entity = { id: entityId ?? 'entity-' + id, name: company }
    return this.service.open(
      { kind: 'human', actorId: people.close, duties: ['close'], key: { entityId: entity.id, bookId: id } },
      { entity, id, name, periods: months, chart },
      sample ? new Map(months.map((m) => [m, sources(m)])) : undefined
    )
  }
  run(book: Book, periodId: string, command: Command, locale: Locale) {
    const key = keyOf(book)
    const duty = requiredDuty(command)
    return this.service.dispatch(
      { key, actorId: people[duty], kind: 'human', duties: [duty] },
      { key, command, periodId, expectedRevision: book.revision, requestId: 'practice-' + ++this.sequence },
      locale
    )
  }
}
