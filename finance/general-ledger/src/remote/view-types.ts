import type { Locale, Book, Period, Command } from '../domain/types'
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
  locale: Locale
  book: Book
  period: Period
  page: Page
  collaborationCode?: string
  canExport?: boolean
  authorizeExport?: () => Promise<boolean>
  focus?: string
  go: (page: Page, focus?: string) => void
  run: (command: Command) => Promise<boolean>
  quote?: import('./bridge').PlatformClient['quote']
  notify: (message: string) => void
}
