import type { Book } from '../domain/types.js'

export type Selection = {
  bookId: string
  period: string
  kind: 'receivables' | 'cashbook' | 'voucher' | 'profit' | 'cash' | 'report'
  focus?: string
  revision: number
}
export type PlatformSession = {
  collaborationCode?: string
  member?: import('./platform/member-record.js').MemberRecord | null
  selection?: Selection | null
  mode: 'platform'
  persistence: 'database'
  version: 1
  /** Public ledger selectors for the active frame. No grant of access. */
  bookRefs?: Record<string, string>
  books: Book[]
}
/** Only the separate offline build accepts a session-local exercise. */
export const SIMULATION = {
  mode: 'simulation',
  persistence: 'session',
  version: 1
} as const

export type SessionDescriptor = typeof SIMULATION
export type WorkbenchLocale = 'zh-CN' | 'en-US'

export function workbenchLocale(locale?: string): WorkbenchLocale {
  return locale?.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN'
}
