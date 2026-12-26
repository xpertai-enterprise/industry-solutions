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
export type Draft = {
  date: string
  summary: string
  entries: Entry[]
  evidence: string
  attachmentCount?: number
  note?: string
}
/** One movement, in fen. A transfer has two account views but only one stored record. */
export type CashInput = {
  date: string
  summary: string
  category: string
  party?: string
  account: string
  counter: string
  aux?: string
  income: number
  expense: number
  flow: Flow
  document?: string
}
export type CashRecord = CashInput & { id: string; number: string; revision: number; voucherId?: string }
export type CashCommand =
  | { type: 'cashAdd'; records: CashInput[] }
  | {
      type: 'cashBatch'
      rows: { id: string; revision: number }[]
      change: { type: 'delete' } | { type: 'summary' | 'category' | 'party'; value: string }
    }
  | { type: 'cashEdit'; id: string; revision: number; record: CashInput }
  | { type: 'cashDelete'; id: string; revision: number }
  | { type: 'cashGenerate'; recordIds: string[] }
  | { type: 'cashLink'; id: string; voucherId: string }
  | { type: 'cashUnlink'; id: string }
export type Approval = {
  /** The approved revision, retained when posting advances the voucher revision. */
  revision: number
  reviewer: string
  contentKey: string
}
export type Voucher = Draft & {
  id: string
  source?: string
  /** Assigned only by cashGenerate. Linking an existing voucher never transfers its ownership. */
  cashOriginId?: string
  bankOrigins?: { id: string; amount: number }[]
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
  /** Internal work and immutable handoffs. Removed before projecting a Book. */
  monthClose?: import('./month-close.js').MonthClose
  monthCloseStatus?: import('./month-close.js').MonthCloseStatus
  id: string
  status: 'open' | 'closed' | 'future'
  vouchers: Voucher[]
  /** Posted-voucher count for summary projections that intentionally omit voucher details. */
  postedVoucherCount?: number
  sources: Source[]
  published: boolean
  sequence?: number
  cashSequence?: number
  cashRecords?: CashRecord[]
  closeRun?: CloseRun
  reportRun?: ReportRun
  decisions?: Decision[]
}
export type Book = {
  /** Explicit workflow for newly created books. Missing values retain legacy personal-book behavior. */
  workflowMode?: 'solo' | 'collaborative'
  monthCloseProjectId?: string
  pendingPayroll?: string[]
  payroll?: import('./payroll.js').PayrollState
  controls?: import('./controls.js').ControlState
  migration?: import('./migration.js').MigrationState
  team?: import('./access.js').Team
  banking?: import('./banking.js').BankingState
  documents?: import('./documents.js').DocumentsState
  subledger?: import('./subledger.js').SubledgerState
  operations?: import('./operations.js').OperationsState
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
/** Personal books have no collaboration team and use the signed-in user for every duty. */
export function isSoloBook(book: Pick<Book, 'team' | 'workflowMode'>): boolean {
  return !book.team && book.workflowMode !== 'collaborative'
}
export type Command =
  | import('./payroll.js').PayrollCommand
  | import('./controls.js').ControlCommand
  | import('./migration.js').MigrationCommand
  | import('./access.js').AccessCommand
  | import('./banking.js').BankingCommand
  | import('./documents.js').DocumentsCommand
  | import('./subledger.js').SubledgerCommand
  | import('./operations.js').OperationsCommand
  | CashCommand
  | ({ type: 'decision' } & Decision)
  | { type: 'generate'; sources: string[] }
  | { type: 'save'; draft: Draft; id?: string; revision?: number; submit?: boolean }
  | { type: 'submit' | 'approve' | 'post' | 'reject'; ids: string[]; reason?: string }
  | { type: 'discard'; id: string }
  | { type: 'withdrawReturnedClosing'; id: string; revision: number }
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
