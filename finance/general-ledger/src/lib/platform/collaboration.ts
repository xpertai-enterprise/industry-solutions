import { createHash } from 'node:crypto'
import type { Book, Command } from '../../domain/types.js'

import type { FinanceScope } from './schemas.js'
import type { FinanceLedgerEntity } from './finance-ledger.entity.js'
import { requiredDuty } from '../../application/ledger-service.js'

/** Local organization-scoped pseudonym. Knowing a code never grants access. */
export function memberCode(scope: FinanceScope) {
  return createHash('sha256')
    .update(JSON.stringify(['finance-member-v1', scope.tenantId, scope.organizationId, scope.userId]))
    .digest('hex')
    .slice(0, 32)
}
export function memberIndex(book: Book) {
  return book.team ? '|' + book.team.members.map((g) => g.code).join('|') + '|' : null
}
export const businessToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)

export function roleIn(
  row: Pick<FinanceLedgerEntity, 'userId' | 'book' | 'organizationId' | 'tenantId'>,
  scope: FinanceScope
) {
  if (scope.tenantId !== row.tenantId || scope.organizationId !== row.organizationId) return
  if (row.userId === scope.userId) return 'owner'
  return row.book.team?.members.find((g) => g.code === memberCode(scope) && g.expires >= businessToday())?.role
}
export function canAct(scope: FinanceScope, row: FinanceLedgerEntity, c: Command) {
  const role = roleIn(row, scope)
  if (!role || role === 'viewer') return false
  if (c.type === 'access')
    return (
      !!row.book.team &&
      role === 'owner' &&
      c.code !== memberCode(scope) &&
      (c.role === 'revoke' || c.expires >= businessToday())
    )
  if (role === 'owner') return true
  if (c.type === 'documents') return false
  if (
    c.type === 'banking' ||
    c.type === 'cashAdd' ||
    c.type === 'cashEdit' ||
    c.type === 'cashDelete' ||
    c.type === 'cashBatch'
  )
    return role === 'cashier'
  return requiredDuty(c) === role
}
export function presentBook(b: Book, role: ReturnType<typeof roleIn>) {
  if (!role) throw new Error('Book access expired')
  if (role === 'owner') return b
  if (role === 'viewer') {
    const reports = b.periods
      .filter((p) => p.published && p.reportRun)
      .map((p) => ({ month: p.id, statement: p.reportRun!.statement }))
    return {
      company: b.company,
      name: b.name,
      id: b.id,
      entityId: b.entityId,
      revision: b.revision,
      currency: b.currency,
      team: { members: [], as: role, reports },
      active: true,
      accounts: [],
      logs: [],
      sample: false,
      opening: [],
      periods: b.periods.map((p) => ({ id: p.id, status: p.status, published: p.published, sources: [], vouchers: [] }))
    } satisfies Book
  }
  const copy = structuredClone(b)
  copy.team = { members: [], as: role }
  delete copy.documents
  return copy
}
