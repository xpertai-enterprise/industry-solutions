import type { Locale, Book, Period, Command } from '../domain/types'
import type { FinanceRole } from '../lib/roles'
export type Page =
  | 'payroll'
  | 'migration'
  | 'controls'
  | 'overview'
  | 'setup'
  | 'opening'
  | 'accounts'
  | 'banking'
  | 'documents'
  | 'subledger'
  | 'settlement'
  | 'analysis'
  | 'handover'
  | 'fx'
  | 'cashbook'
  | 'journal'
  | 'review'
  | 'ledger'
  | 'balance'
  | 'reports'
  | 'close'
  | 'team'
  | 'audit'
export type FinanceProps = {
  assistantRole?: FinanceRole
  locale: Locale
  book: Book
  followUps?: import('../domain/follow-up-view').FollowUpCard[]
  period: Period
  page: Page
  client?: import('./bridge').PlatformClient
  data?: import('../domain/page-data').PageData
  refresh?: (silent?: boolean) => Promise<void>
  allows?: (operation: string) => boolean
  canVisit?: (key: Page) => boolean
  collaborationCode?: string
  canExport?: boolean
  authorizeExport?: () => Promise<boolean>
  focus?: string
  go: (page: Page, focus?: string) => void
  run: (command: Command) => Promise<boolean>
  quote?: import('./bridge').PlatformClient['quote']
  notify: (message: string) => void
}
