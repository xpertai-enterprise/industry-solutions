import type { Book } from '../domain/types.js'

export type Selection = {
  bookId: string
  period: string
  kind: 'receivables' | 'cashbook' | 'voucher' | 'profit' | 'cash' | 'report'
  focus?: string
  revision: number
}
export type FinanceProjection = Book & {
  followUps?: import('../domain/follow-up-view.js').FollowUpCard[]
  dashboard?: Record<string, import('../domain/page-data.js').PageData>
  operationsAllowed?: string[]
  insights?: import('./insight-model.js').InsightView[]
}
export type PlatformSession = {
  pageKeys?: string[]
  pageKey?: string
  homePage?: string
  /** Presentation only. Never used as a user grant or as an actor in the ledger. */
  assistantRole?: import('./roles.js').FinanceRole
  collaborationCode?: string
  member?: import('./platform/member-record.js').MemberRecord | null
  selection?: Selection | null
  mode: 'platform'
  persistence: 'database'
  version: 1
  /** The host project currently mounting this View, when opened from a Project. */
  projectId?: string
  /** Public ledger selectors for the active frame. No grant of access. */
  bookRefs?: Record<string, string>
  books: FinanceProjection[]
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
