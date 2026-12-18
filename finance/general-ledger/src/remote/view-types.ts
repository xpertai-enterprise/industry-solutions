import type { Locale, Book, Period, Command } from '../domain/types'
export type Page =
  | 'overview'
  | 'setup'
  | 'opening'
  | 'accounts'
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
  focus?: string
  go: (page: Page, focus?: string) => void
  run: (command: Command) => Promise<boolean>
  quote?: import('./bridge').PlatformClient['quote']
  notify: (message: string) => void
}
