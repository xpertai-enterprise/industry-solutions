import type { EntityManager } from 'typeorm'
import { Like } from 'typeorm'
import { roleIn, memberCode } from './collaboration.js'
import { FinanceLedgerEntity } from './finance-ledger.entity.js'
import type { FinanceScope } from './schemas.js'

// Neither an event subscription nor an old evidence reference authorizes a read.
export async function authorizedBook(db: EntityManager, actor: FinanceScope, bookId: string) {
  const { tenantId, organizationId, userId } = actor
  const key = { tenantId, organizationId, bookId }
  const rows = await db.findBy(FinanceLedgerEntity, [
    { ...key, userId },
    { ...key, memberIndex: Like('%|' + memberCode(actor) + '|%') }
  ])
  if (rows.length !== 1) return
  const row = rows[0],
    duty = roleIn(row, actor)
  if (duty && duty !== 'viewer' && row.book.id === bookId && row.book.revision === row.revision) return row
  return undefined
}
