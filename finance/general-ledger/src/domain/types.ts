import type { Log } from './audit.js'
import type { Decision } from './receivables.js'
import type { CloseRun, ReportRun } from './report-run.js'
export type Locale = 'zh-CN' | 'en-US'
export type Flow =
  | 'sales'
  | 'vendor'
  | 'staff'
  | 'otherIn'
  | 'otherOut'
  | 'investIn'
  | 'investOut'
  | 'financeIn'
  | 'financeOut'
  | 'transfer'
export type Category = 'asset' | 'liability' | 'equity' | 'income' | 'expense'
export type Account = {
  code: string
  name: string
  category: Category
  aux?: 'customer' | 'supplier' | 'department'
  cash?: boolean
}
export type Entry = { code: string; debit: number; credit: number; aux?: string; flow?: Flow; memo?: string }
export type Kind = 'regular' | 'reversal' | 'replacement' | 'closing'
export type Draft = { date: string; summary: string; entries: Entry[]; evidence: string }
export type Approval = {
  /** The approved revision, retained when posting advances the voucher revision. */
  revision: number
  reviewer: string
  contentKey: string
}
export type Voucher = Draft & {
  id: string
  source?: string
  kind: Kind
  revision: number
  status: 'draft' | 'returned' | 'pending' | 'approved' | 'posted'
  reason?: string
  number?: string
  corrects?: string
  author: string
  reviewer?: string
  approval?: Approval
  postedBy?: string
  /** Book-wide order of posting, independent of each period's official number. */
  postingSeq?: number
}
export type Source = Draft & { id: string; kind: Kind; corrects?: string }
export type Period = {
  id: string
  status: 'open' | 'closed' | 'future'
  vouchers: Voucher[]
  sources: Source[]
  published: boolean
  sequence?: number
  closeRun?: CloseRun
  reportRun?: ReportRun
  decisions?: Decision[]
}
export type Book = {
  entityId: string
  revision: number
  currency: 'CNY'
  id: string
  name: string
  company: string
  accounts: Account[]
  opening: Entry[]
  openingPreparedBy?: string
  openingReviewedBy?: string
  active: boolean
  periods: Period[]
  logs: Log[]
  sample: boolean
}
export type Command =
  | ({ type: 'decision' } & Decision)
  | { type: 'generate'; sources: string[] }
  | { type: 'save'; draft: Draft; id?: string; revision?: number; submit?: boolean }
  | { type: 'submit' | 'approve' | 'post' | 'reject'; ids: string[]; reason?: string }
  | { type: 'discard'; id: string }
  | { type: 'correct'; id: string; reason: string }
  | { type: 'closing' | 'close' | 'publish' }
  | { type: 'opening'; entries: Entry[]; activate: boolean }
  | { type: 'account'; account: Account }
export type Balance = { account: Account; opening: number; debit: number; credit: number; closing: number }
export type Statement = {
  bank: number
  ar: number
  ap: number
  payroll: number
  capital: number
  result: number
  revenue: number
  cost: number
  admin: number
  profit: number
  assets: number
  liabilities: number
  equity: number
  cashIn: number
  cashOut: number
  cashChange: number
  bankOpening: number
  flows: Record<Flow, number>
  otherAssets: number
  otherLiabilities: number
  otherEquity: number
  otherIncome: number
  otherExpenses: number
}
