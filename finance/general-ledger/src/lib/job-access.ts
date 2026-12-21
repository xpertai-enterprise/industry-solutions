import { ForbiddenException } from '@nestjs/common'
import type { XpertResolvedViewHostContext, XpertAppPageGrant, XpertViewActionRequest } from '@xpert-ai/contracts'
import { bindings, roleKeys } from './capabilities.js'
import { FEATURE } from './workbench.js'
import type { Book, Command } from '../domain/types.js'
import type { FinanceRole } from './roles.js'
import { runSchema } from './platform/schemas.js'
import { pageData } from '../domain/page-data.js'
import { jobRoles } from './job-roles.js'
import type { FinanceProjection } from './session.js'

export function viewAccess(context: XpertResolvedViewHostContext) {
  const access = context.appAccess
  if (context.hostType !== 'agent' || access?.appName !== 'finance') return
  const role = roleKeys.find((k) => k === access.roleKey)
  const features = context.capabilities?.features ?? []
  const home = access.landingPage
  if (
    !role ||
    !features.includes(FEATURE) ||
    !features.includes(bindings[role].feature) ||
    !home ||
    !access.pages.some((p) => p.pageKey === home)
  )
    return
  return { role, pages: access.pages, home }
}
export function commandOperations(c: Command): string[] {
  switch (c.type) {
    case 'save':
      return c.submit ? ['save', 'submit'] : ['save']
    case 'opening':
      return [c.activate ? 'opening.activate' : 'opening.prepare']
    case 'access':
      return ['access.change']
    case 'controls':
    case 'operations':
    case 'banking':
      return [c.type + '.' + c.op.kind]
    default:
      return [c.type]
  }
}
export function enforceAction(pages: readonly XpertAppPageGrant[], action: string, request: XpertViewActionRequest) {
  const page = pages.find((p) => p.pageKey === request.parameters?.pageKey)
  const grant = page?.actions.find((a) => a.actionKey === action)
  if (!page || !grant) throw new ForbiddenException('FINANCE_ACTION_DENIED')
  const ops =
    action === 'runCommand'
      ? commandOperations(runSchema.parse(request.input).command)
      : [
          action === 'inspectBook'
            ? request.input?.lookup
              ? 'receipt'
              : 'version'
            : action === 'bindCloseProject'
              ? 'bind'
              : action === 'startMonthClose'
                ? 'start'
                : 'call'
        ]
  if (!ops.every((op) => grant.operations.includes(op))) throw new ForbiddenException('FINANCE_OPERATION_DENIED')
  return page.pageKey
}

/** A page receives only its own accounting material. Source blobs and pipeline work never leave the server. */
export function projectBook(book: Book, role: FinanceRole, page: string, grant?: XpertAppPageGrant): FinanceProjection {
  const definition = jobRoles.find((d) => d.key === role)?.access.views[0].pages.find((p) => p.pageKey === page)
  if (!definition || (grant && (grant.pageKey !== page || grant.projection !== definition.projection)))
    throw new ForbiddenException('FINANCE_PROJECTION_DENIED')
  const duties = book.team?.as
  const operationsAllowed = (grant ?? definition).actions
    .flatMap((a) => (a.actionKey === 'runCommand' ? a.operations : [a.actionKey]))
    .filter((op) => {
      if (op === 'briefRecovery' || op === 'supplementBrief')
        return role === 'director' && page === 'close' && !!book.monthCloseProjectId && (!duties || duties === 'sign')
      if (!duties) return true
      if (duties === 'viewer') return false
      if (['inspectBook', 'prepareSubscription', 'listSubscriptions', 'insightDecision', 'quote'].includes(op))
        return true
      if (['startMonthClose', 'reconcileFollowUps', 'close', 'publish'].includes(op)) return duties === 'sign'
      if (['bindCloseProject', 'createBook', 'access.change', 'controls.formula'].includes(op) || page === 'setup')
        return false
      if (op === 'claimFollowUp') return duties === 'review' || duties === 'post'
      if (['approve', 'reject', 'opening.activate'].includes(op)) return duties === 'review'
      if (op === 'post') return duties === 'post'
      if (op.startsWith('banking.') || ['cashAdd', 'cashEdit', 'cashDelete', 'cashBatch'].includes(op))
        return duties === 'cashier'
      return duties === 'prepare'
    })

  const { id, entityId, revision, name, company, currency, sample, active } = book
  const viewer = book.team?.as === 'viewer'
  const detail = !viewer && (role === 'accountant' || role === 'reviewer')
  const summary = !viewer && ['overview', 'analysis', 'reports', 'close'].includes(page)
  const entries = detail && !summary && !['documents', 'payroll', 'accounts', 'opening', 'audit'].includes(page)
  const index = detail && ['documents', 'journal', 'review'].includes(page)
  const periods = book.periods.map((p) => {
    return {
      id: p.id,
      status: p.status,
      published: p.published,
      sequence: p.sequence,
      vouchers: entries ? p.vouchers : [],
      sources: entries && ['journal', 'review', 'cashbook'].includes(page) ? p.sources : [],
      cashRecords: entries && ['cashbook', 'banking', 'journal'].includes(page) ? p.cashRecords : undefined,
      monthCloseStatus:
        role === 'director'
          ? p.monthCloseStatus
          : p.monthCloseStatus
            ? { delivered: p.monthCloseStatus.delivered, completed: p.monthCloseStatus.completed }
            : undefined
    }
  })
  return {
    id,
    entityId,
    revision,
    name,
    company,
    currency,
    sample,
    active,
    periods,
    operationsAllowed,
    dashboard: summary
      ? Object.fromEntries(
          book.periods.filter((p) => p.status !== 'future' && active).map((p) => [p.id, pageData(book, p, page)])
        )
      : undefined,
    accounts: detail && !summary ? book.accounts : [],
    opening: detail && !summary ? book.opening : [],
    logs: detail && page === 'audit' ? book.logs : [],
    team: !book.team
      ? undefined
      : viewer || page === 'team'
        ? book.team
        : { members: [], as: book.team.as, rights: book.team.rights },
    monthCloseProjectId: role === 'director' ? book.monthCloseProjectId : undefined,
    controls: page === 'controls' ? book.controls : undefined,
    banking: entries && ['banking', 'cashbook'].includes(page) ? book.banking : undefined,
    documents:
      index && book.documents
        ? { ...book.documents, files: book.documents.files.map((f) => ({ ...f, data: '', downloads: [] })) }
        : undefined,
    operations: entries && ['settlement', 'fx'].includes(page) ? book.operations : undefined,
    subledger: entries && page === 'subledger' ? book.subledger : undefined,
    payroll: detail && page === 'payroll' ? book.payroll : undefined
  }
}
