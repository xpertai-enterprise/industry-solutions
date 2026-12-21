import type { FinanceRole } from '../lib/roles.js'
import type { Page } from './view-types.js'
import { jobRoles } from '../lib/job-roles.js'

export function roleHome(role: FinanceRole, landing?: string): Page {
  const grant = jobRoles.find((r) => r.key === role)?.access
  const home = landing ?? grant?.landing?.pageKey
  if (home === 'overview' || home === 'analysis' || home === 'journal' || home === 'review') return home
  throw new Error('Invalid finance landing page')
}
