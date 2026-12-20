import { monthCloseStatus, projectMonthClose } from '../../domain/month-close.js'
import { createHash } from 'node:crypto'
import { subledgerSummary } from '../../domain/subledger-model.js'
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
  const rights = row.book.team?.members.find((g) => g.code === memberCode(scope))?.rights
  if (c.type === 'documents') return !!rights?.originals && rights.export && c.op.type === 'download'
  if (c.type === 'payroll') return rights?.payroll === 'all' && role === 'prepare'
  if (c.type === 'migration') return false
  if (c.type === 'controls') return role === 'prepare' && c.op.kind === 'project'
  if (role === 'sign') return c.type === 'close' || c.type === 'publish'
  if (c.type === 'subledger') {
    const op = c.op
    if (
      op.kind === 'record'
        ? ['payroll', 'pay'].includes(op.event.kind)
        : row.book.subledger?.rows.some((r) => r.id === op.id && r.group === 'payroll')
    )
      return role === 'prepare' && rights?.payroll === 'all'
  }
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
export function presentBook(b: Book, role: ReturnType<typeof roleIn>, code?: string, view = true) {
  if (!role) throw new Error('Book access expired')
  if (role === 'owner' && view && !b.monthCloseProjectId && !b.periods.some((p) => p.monthClose)) return b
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
      periods: b.periods.map((p) => ({
        id: p.id,
        status: p.status,
        published: p.published,
        sources: [],
        vouchers: [],
        ...(p.monthClose && p.published ? { monthCloseStatus: monthCloseStatus(p) } : {})
      }))
    } satisfies Book
  }
  const copy = structuredClone(b)
  copy.periods.forEach(projectMonthClose)
  if (!view || (role !== 'owner' && role !== 'sign')) delete copy.monthCloseProjectId
  if (role === 'owner' && view) return copy
  const rights = b.team?.members.find((m) => m.code === code)?.rights
  if (role !== 'owner') {
    copy.team = { members: [], as: role, ...(rights ? { rights } : {}) }
    if (!view || !rights?.originals) {
      delete copy.documents
      copy.logs = copy.logs.map((l) => (l.action === 'documents' ? { ...l, detail: '—' } : l))
    }
    if (view && rights?.payroll !== 'all' && copy.subledger) {
      if (copy.subledger.rows.some((r) => r.group === 'payroll'))
        copy.pendingPayroll = b.periods.filter((p) => !subledgerSummary(b, p).ready).map((p) => p.id)
      copy.subledger.rows = copy.subledger.rows.filter((r) => r.group !== 'payroll')
    }
  }
  if (role !== 'owner' || !view) delete copy.migration
  if (copy.payroll && (!view || rights?.payroll !== 'all')) {
    const who = view && rights?.payroll === 'employee' ? rights.employee : undefined
    const pending = copy.payroll.lines.some((l) => !copy.payroll!.runs.some((r) => r.month === l.month))
    if (pending)
      copy.pendingPayroll = Array.from(
        new Set([
          ...(copy.pendingPayroll ?? []),
          ...copy.payroll.lines.filter((l) => !copy.payroll!.runs.some((r) => r.month === l.month)).map((l) => l.month)
        ])
      )
    if (!who) delete copy.payroll
    else
      copy.payroll = {
        employees: copy.payroll.employees.filter((e) => e.code === who),
        lines: copy.payroll.lines.filter((l) => l.employee.code === who),
        runs: copy.payroll.runs.map((r) => ({ ...r, basis: '' }))
      }
  }
  return copy
}
