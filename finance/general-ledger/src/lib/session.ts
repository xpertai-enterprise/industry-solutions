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
export type CloseProjectOption = {
  id: string
  name: string
  role: 'owner' | 'manager' | 'editor' | 'member' | 'assistant'
  canManage: boolean
  assistantBound: boolean
  /** Whether the installed Finance application can accept a binding for this project. */
  applicationReady?: boolean
}
export type CurrentProject = {
  id: string
  name: string
  status?: string | null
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
  /** Public ledger selectors for the active frame. No grant of access. */
  bookRefs?: Record<string, string>
  /** The host Project currently supplying this View, when one is selected. */
  currentProject?: CurrentProject | null
  /** Finance Projects readable by the current actor and eligible for binding inspection. */
  closeProjects?: CloseProjectOption[]
  /** Whether the host was able to resolve Project access for binding diagnostics. */
  closeProjectAccess?: boolean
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
