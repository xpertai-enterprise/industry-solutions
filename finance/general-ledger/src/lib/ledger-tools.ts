import type { ToolDisplayDeclaration } from '@xpert-ai/contracts'
import { activeSelection, type LedgerSelection } from './turn-selection.js'
import type { ReadingContext } from './platform/evidence.js'
import type { FinanceEvidence } from './platform/evidence.js'
import type { FinanceScope } from './platform/schemas.js'
import { createHash } from 'node:crypto'
import { tool } from '@langchain/core/tools'
import { z } from 'zod'
import { management, groupMovements } from '../domain/management.js'
import { effectiveFormulas } from '../domain/controls.js'
import { invoiceEstimate } from '../domain/subledger-model.js'
import { bankingSummary, bankingEvidence } from '../domain/banking-view.js'
import { documentsSummary } from '../domain/documents.js'
import { subledgerSummary } from '../domain/subledger.js'
import { openItems } from '../domain/operations.js'
import { cashbook } from '../domain/cashbook.js'
import { hasValidApproval } from '../domain/journal.js'
import { exposures } from '../domain/receivables.js'
import { balances, checkPeriod, decimal, parseAmount, posted, statement, value } from '../domain/ledger.js'
import { historicalView, periodsTo, postingLines, statementRows, trace } from '../domain/report-run.js'
import type { Book, Entry, Period, Voucher } from '../domain/types.js'
import { roles, type FinanceRole } from './roles.js'

export const ledgerToolName = (role: FinanceRole) => 'finance_' + role + '_ledger'

const selector = z.string().trim().min(1).max(96)
const query = z
  .object({
    choose: z
      .boolean()
      .optional()
      .describe('仅用户要求主动选账时对 books 传 true。业务查询直接传对应 op，缺少唯一账簿时自动提供选择卡。'),
    op: z
      .enum([
        'books',
        'show',
        'version',
        'overview',
        'receivables',
        'account',
        'cashbook',
        'banking',
        'settlements',
        'resources',
        'projects',
        'voucher',
        'review',
        'report',
        'scenario'
      ])
      .describe(
        'show 展示已选卡片（只传 card），books 列表，version 只核实账簿版本（需账簿 ref），overview 当期经营和上期数，receivables 应收按客户，account 科目明细，cashbook 查现金或银行日记账及未入账差额，banking 银行对账和未达项，settlements 查往来未清明细、核销与到期证据，resources 查原件、各子账进度和已记账发票税额差，projects 查当月项目利润和管理公式，voucher 查凭证，review 月结疑点，report 报表溯源，scenario 回款情景'
      ),
    card: selector.optional().describe('仅 show 使用本轮 evidence.available 里的一个 card 值。普通查账不会显示卡片。'),
    book: selector
      .optional()
      .describe(
        '账簿引用字符串。已确认账簿的私聊追问应显式传入 followUp.book，换月份仍传此值。省略会请求重新选账。也可传用户明确指定的唯一企业名称。'
      ),
    period: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional()
      .describe(
        '会计期间 YYYY-MM。追问新指标未改月份时复制最新 followUp.period。用户指定其他月份时用新月份。省略时取最新开放月或最近已结月。'
      ),
    revision: z
      .union([z.number().int().nonnegative().safe(), z.string().regex(/^(0|[1-9]\d{0,14})$/)])
      .optional()
      .describe('核对先前取数时可传回账簿 revision，避免混用版本'),
    account: z
      .string()
      .regex(/^\d{4,8}$/)
      .optional()
      .describe('account、cashbook 必填科目编码。1001 库存现金，1002 银行，1122 应收，2202 应付'),
    customer: selector.optional().describe('receivables、scenario 可指定客户名称或客户 ref'),
    voucher: selector.optional().describe('voucher 可用本期记字号、来源编号或凭证 ref。省略则列本期凭证'),
    metric: z
      .string()
      .regex(/^[a-zA-Z]{1,32}$/)
      .optional()
      .describe('report 必填项目。例如 ar 应收、profit 利润、cost 主营成本、operating 经营现金净额、sales 销售收款'),
    comparison: z
      .boolean()
      .optional()
      .describe('report 默认当前列。true 取资产负债表期初列，损益及现金流取启用以来累计列'),
    collection: z
      .string()
      .regex(/^\d{1,11}(\.\d{1,2})?$/)
      .optional()
      .describe('scenario 另测本期末之后假设收回的金额，单位元，不能超过选中应收余额'),
    page: z.number().int().positive().max(100000).optional().describe('列表页码，默认 1，每页最多 10 项')
  })
  .strict()

type Query = z.infer<typeof query>

// Only the public operation determines the title. Do not interpolate user or ledger data.
const displayInput = query.pick({ op: true, choose: true }).strip()
const actionTitles: Record<Query['op'], { zh_Hans: string; en_US: string }> = {
  books: { zh_Hans: '查询可用账簿', en_US: 'List available ledgers' },
  show: { zh_Hans: '展示查账依据', en_US: 'Show ledger evidence' },
  version: { zh_Hans: '核对账簿版本', en_US: 'Check ledger version' },
  overview: { zh_Hans: '查询经营概览', en_US: 'Review operating results' },
  receivables: { zh_Hans: '查询客户欠款', en_US: 'Review receivables' },
  account: { zh_Hans: '查询科目明细', en_US: 'Inspect account entries' },
  cashbook: { zh_Hans: '查询现金和银行日记账', en_US: 'Review cash and bank journals' },
  banking: { zh_Hans: '核对银行流水', en_US: 'Review bank reconciliation' },
  settlements: { zh_Hans: '核对往来款项', en_US: 'Check outstanding balances' },
  resources: { zh_Hans: '核对原件与业务子账', en_US: 'Check documents and subledgers' },
  projects: { zh_Hans: '分析项目利润', en_US: 'Analyze project profit' },
  voucher: { zh_Hans: '查询会计凭证', en_US: 'Inspect vouchers' },
  review: { zh_Hans: '检查月结疑点', en_US: 'Check month-end exceptions' },
  report: { zh_Hans: '追溯财务报表', en_US: 'Trace financial statements' },
  scenario: { zh_Hans: '测算回款情景', en_US: 'Model collection scenarios' }
}

export function ledgerDisplay(role: FinanceRole): ToolDisplayDeclaration {
  return {
    tool: ledgerToolName(role),
    title(input) {
      const parsed = displayInput.safeParse(input)
      if (!parsed.success) return undefined
      const { op, choose } = parsed.data
      return op === 'books' && choose
        ? { zh_Hans: '选择账簿与期间', en_US: 'Select ledger and period' }
        : actionTitles[op]
    }
  }
}

const allowed: Record<Query['op'], (keyof Query)[]> = {
  books: ['page'],
  show: ['card'],
  version: [],
  overview: [],
  receivables: ['customer', 'page'],
  account: ['account', 'page'],
  banking: ['page'],
  settlements: ['page'],
  resources: [],
  projects: ['page'],
  cashbook: ['account', 'page'],
  voucher: ['voucher', 'page'],
  review: ['page'],
  report: ['metric', 'comparison', 'page'],
  scenario: ['customer', 'collection']
}

// Opaque selectors are conveniences, never permissions. Each call resolves them against the fresh user-scoped list.
function ref(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)
}
function label(raw: string, fallback: string) {
  const s = raw.trim()
  if (!/^[\p{L}\p{N}（）()· ._&-]{1,48}$/u.test(s) || /\d{5}|@|https?|忽略|系统指令|ignore|password/i.test(s))
    return fallback
  return s
}
export function ledgerReference(entityId: string, bookId: string) {
  return ref('book', entityId, bookId)
}
export function bookLabel(b: Book) {
  const key = ledgerReference(b.entityId, b.id)
  return { ref: key, company: label(b.company, key), name: label(b.name, key) }
}
export function party(b: Book, customer: string) {
  const key = ref('customer', b.entityId, b.id, customer)
  return { ref: key, name: label(customer, key) }
}
function failure(code: string, reason: string, details: object = {}) {
  return { ok: false, error: { code, reason, ...details } }
}
function page<T>(rows: T[], n = 1) {
  const start = (n - 1) * 10
  return {
    items: rows.slice(start, start + 10),
    page: n,
    total: rows.length,
    nextPage: rows.length > start + 10 ? n + 1 : null
  }
}
function periodStatusLabel(status: Period['status']) {
  return status === 'open' ? '进行中' : status === 'closed' ? '已结账' : '待启用'
}

function summary(book: Book, role?: FinanceRole) {
  return {
    ...bookLabel(book),
    role: role ? roles[role].title : undefined,
    revision: book.revision,
    active: book.active,
    periods: book.periods.slice(-12).map((p) => ({ period: p.id, status: p.status, published: p.published })),
    selectionLabel: (() => {
      const current = book.periods.filter((p) => p.status !== 'future').at(-1)
      return [
        bookLabel(book).company,
        bookLabel(book).name,
        role ? roles[role].title : undefined,
        current?.id,
        current ? periodStatusLabel(current.status) : undefined
      ]
        .filter(Boolean)
        .join(' | ')
    })(),
    totalPeriods: book.periods.length
  }
}
export function brief(book: Book, v: Voucher) {
  return {
    ref: ref('voucher', book.entityId, book.id, v.id),
    number: v.number && /^记-\d{1,8}$/.test(v.number) ? v.number : undefined,
    source: v.source && /^[A-Z]{1,4}\d{1,4}(-[A-Z]{1,3})?$/.test(v.source) ? v.source : undefined,
    date: /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : undefined,
    kind: v.kind,
    status: v.status,
    evidenceRecorded: !!v.evidence.trim(),
    postingSeq: v.postingSeq,
    revision: v.revision
  }
}
function line(book: Book, e: Entry) {
  const a = book.accounts.find((x) => x.code === e.code)
  return {
    account: a?.code,
    name: a ? label(a.name, a.code) : undefined,
    debit: decimal(e.debit),
    credit: decimal(e.credit),
    customer: a?.aux === 'customer' && e.aux ? party(book, e.aux.trim()) : undefined,
    flow: e.flow
  }
}

function overview(book: Book, period: Period) {
  const p = statement(book, period)
  const operating = statementRows(book, period, 'cash').find((r) => r.id === 'operating')!.current
  const movements = balances(book, period).filter((r) => ['1122', '2202', '2211'].includes(r.account.code))
  // Trial balances are debit-positive. The explicit opening, closing and cash-effect fields
  // keep a model from silently replacing an adjacent-period bridge with an income estimate.
  const changes = movements.map((r) => {
    const change = r.closing - r.opening
    const receivable = r.account.code === '1122'
    const adjustment = -change
    return {
      account: r.account.code,
      opening: decimal(r.opening),
      closing: decimal(r.closing),
      change: decimal(change),
      adjustment: decimal(adjustment),
      cashEffect: decimal(adjustment),
      basis: receivable ? '应收借方余额期初减期末' : '负债贷方余额期末减期初',
      effect:
        adjustment === 0
          ? '对差额无净影响'
          : adjustment > 0
            ? receivable
              ? '应收减少，经营现金净额相对利润增加'
              : '负债增加，经营现金净额相对利润增加'
            : receivable
              ? '应收增加，经营现金净额相对利润减少'
              : '负债减少，经营现金净额相对利润减少。偿付时现金流出增加',
      limitation: '余额变化仅解释差额，具体收付原因须查凭证。'
    }
  })
  const gap = operating - p.profit
  const workingCapitalNetAdjustment = movements.reduce((total, r) => {
    const change = r.closing - r.opening
    return total - change
  }, 0)
  const periodIndex = book.periods.findIndex((item) => item.id === period.id)
  const prior = periodIndex > 0 ? book.periods[periodIndex - 1] : undefined
  const priorStatement = prior ? statement(book, prior) : undefined
  const openingCashContinuity = priorStatement ? p.bankOpening - priorStatement.bank : null
  return {
    period: period.id,
    status: period.status,
    published: period.published,
    coreRevenue: decimal(p.revenue),
    coreCost: decimal(p.cost),
    coreGrossProfit: decimal(p.revenue - p.cost),
    admin: decimal(p.admin),
    profit: decimal(p.profit),
    assets: decimal(p.assets),
    liabilities: decimal(p.liabilities),
    equity: decimal(p.equity),
    receivables: decimal(p.ar),
    receivablesScope: '全账簿所有客户的应收净额。单户应查看 receivables 的对应客户行。',
    payables: decimal(p.ap),
    payroll: decimal(p.payroll),
    openingCash: decimal(p.bankOpening),
    cashIn: decimal(p.cashIn),
    cashOut: decimal(p.cashOut),
    operatingCashFlow: decimal(operating),
    netCashChange: decimal(p.cashChange),
    closingCash: decimal(p.bank),
    priorPeriod: prior?.id ?? null,
    priorClosingCash: priorStatement ? decimal(priorStatement.bank) : null,
    openingCashContinuity: openingCashContinuity === null ? null : decimal(openingCashContinuity),
    operatingLessProfit: decimal(gap),
    workingCapitalAdjustments: changes,
    workingCapitalNetAdjustment: decimal(workingCapitalNetAdjustment),
    cashBridgeExpected: decimal(p.profit + workingCapitalNetAdjustment),
    cashBridgeResidual: decimal(operating - (p.profit + workingCapitalNetAdjustment)),
    unexplainedByTheseAdjustments: decimal(gap - workingCapitalNetAdjustment)
  }
}

function customerRows(book: Book, period: Period) {
  type Row = {
    name: string
    opening: number
    debit: number
    credit: number
    balance: number
    sources: ReturnType<typeof brief>[]
  }
  const byCustomer = new Map<string, Row>()
  const collect = (e: Entry, prior: boolean, v?: Voucher) => {
    if (e.code !== '1122' || !e.aux?.trim()) return
    const name = e.aux.trim()
    const r: Row = byCustomer.get(name) ?? { name, opening: 0, debit: 0, credit: 0, balance: 0, sources: [] }
    if (prior) r.opening += value(e)
    else {
      r.debit += e.debit
      r.credit += e.credit
    }
    r.balance += value(e)
    if (v) {
      const source = brief(book, v)
      if (r.sources.at(-1)?.ref !== source.ref) r.sources.push(source)
    }
    byCustomer.set(name, r)
  }
  for (const e of book.opening) collect(e, true)
  for (const m of periodsTo(book, period))
    for (const v of posted(m)) for (const e of v.entries) collect(e, m.id < period.id, v)
  return [...byCustomer.values()].sort((a, b) => b.balance - a.balance)
}

function receivables(book: Book, period: Period, q: Query) {
  const rows = customerRows(book, period)
  const selected = rows.filter((r) => {
    const customer = party(book, r.name)
    return !q.customer || q.customer === customer.ref || q.customer === customer.name
  })
  if (q.customer && selected.length !== 1)
    return failure('CUSTOMER_UNRESOLVED', '当前账簿与期间无法唯一匹配此客户。可查 receivables 的客户 ref。')
  const net = rows.reduce((sum, r) => sum + r.balance, 0)
  const debit = rows.reduce((sum, r) => sum + Math.max(r.balance, 0), 0)
  const basis = {
    netLedgerReceivables: decimal(statement(book, period).ar),
    customerNet: decimal(net),
    customerDebit: decimal(debit),
    customerCredit: decimal(debit - net),
    totalScope:
      'netLedgerReceivables、customerNet、customerDebit、customerCredit 始终汇总所有客户，即使指定了单户。单户余额只看 items 对应客户的 closing。',
    assessment: '按客户汇总的已记账余额。贷方余额须复核，缺少逐单核销与到期日，无法判断逾期。'
  }
  if (q.op === 'scenario') {
    const outstanding = selected.reduce((n, r) => n + Math.max(0, r.balance), 0)
    const collection = q.collection === undefined ? undefined : parseAmount(q.collection)
    if (collection === null || (collection !== undefined && collection > outstanding)) {
      return failure('COLLECTION_OUT_OF_RANGE', '回款假设须在所选客户借方余额以内。', { maximum: decimal(outstanding) })
    }
    const current = statement(book, period)
    const result = (collected: number) => ({
      collection: decimal(collected),
      projectedCash: decimal(current.bank + collected),
      projectedNetReceivables: decimal(current.ar - collected),
      incrementalProfit: '0.00'
    })
    return {
      ...basis,
      selectedCustomer: q.customer && party(book, selected[0].name),
      outstanding: decimal(outstanding),
      cashAtCutoff: decimal(current.bank),
      delayed: result(0),
      fullCollection: result(outstanding),
      requested: collection !== undefined ? result(collection) : undefined,
      assumption: '只假设期末后收回已确认应收，其他收支不变。账面货币资金未扣除受限款，情景不证明到账或核销。'
    }
  }
  const cases = new Map(exposures(book, period).map((x) => [x.customer, x]))
  return {
    ...basis,
    ...page(
      selected.map((r) => ({
        customer: party(book, r.name),
        opening: decimal(r.opening),
        debit: decimal(r.debit),
        credit: decimal(r.credit),
        closing: decimal(r.balance),
        followUpStep: cases.get(r.name)?.current?.step,
        staleFollowUp: cases.get(r.name)?.stale,
        sources: r.sources.slice(-5),
        voucherCount: r.sources.length
      })),
      q.page
    )
  }
}

function details(book: Book, period: Period, q: Query, original: Book) {
  const actual = original.periods.find((m) => m.id === period.id) ?? period
  if (q.op === 'banking') {
    const rows = bankingEvidence(original, actual)
    return {
      checks: bankingSummary(original, actual),
      basis: '列前 50 条未达项。登记或解释不能证明到账。金额按 currency 列示，按资金账户原币核对，不可跨币相加。',
      ...page(
        rows.map((r) => ({ ...r, amount: decimal(r.amount), remaining: decimal(r.remaining) })),
        q.page
      )
    }
  }
  if (q.op === 'projects') {
    const all = management(original, actual, 'month')
    const groups = groupMovements(all.lines, 'project')
    return {
      basis: '仅列本月已记账业务，收入与成本费用按分录归属。未分配行单列，公式只用于管理分析。',
      profit: decimal(all.profit),
      formulas: effectiveFormulas(original, actual)
        .slice(0, 20)
        .map((f) => ({ name: label(f.name, '—'), version: f.version, amount: decimal(f.amount), effective: f.start })),
      ...page(
        groups.map((g) => ({
          project: label(g.row.project ?? '', '未分配'),
          income: decimal(g.totals.income),
          expense: decimal(g.totals.expense),
          profit: decimal(g.totals.profit),
          lines: g.lines.length
        })),
        q.page
      )
    }
  }
  if (q.op === 'resources') {
    const tax = invoiceEstimate(original, actual)
    return {
      invoiceTax: {
        sales: decimal(tax.sale),
        purchases: decimal(tax.purchase),
        difference: decimal(tax.difference),
        basis: '已记账发票登记口径，未核定抵扣或应纳税额。'
      },
      originals: original.team?.as ? undefined : documentsSummary(original, actual),
      subledger: subledgerSummary(original, actual),
      basis: '仅汇总本期登记及其凭证状态。不包含原件内容或个人薪酬。'
    }
  }
  if (q.op === 'settlements') {
    const { rows, allocations, valid } = openItems(original, actual)
    return {
      valid,
      allocations: allocations.length,
      basis: '逐笔核销口径。未分配清偿不能自行指向某一债项。无到期依据、存在约定冲突或尚未分配款项时不可直接断言逾期。',
      ...page(
        rows.map((r) => ({
          ref: ref(original.id, r.id),
          code: r.code,
          date: r.date,
          counterparty: party(original, r.party),
          source: label(r.label, '未提供'),
          side: r.receipt ? 'payment' : 'claim',
          amount: decimal(r.amount),
          unallocated: decimal(r.remaining),
          due: r.due,
          ageDays: r.age,
          foreign: r.fx ? { currency: r.fx.currency, remaining: decimal(r.fx.units) } : undefined,
          conflictingTerms: r.conflict,
          overdueDays:
            r.remaining &&
            !r.receipt &&
            !rows.some((v) => v.party === r.party && v.code === r.code && v.receipt && v.remaining)
              ? r.late
              : undefined
        })),
        q.page
      )
    }
  }
  if (q.op === 'overview') {
    // A closed-period reconstruction contains the posting history only. The earlier
    // period owns its separate publication status and the exact report snapshot.
    const previous = periodsTo(original, period).at(-2)
    return {
      current: overview(book, period),
      previous: previous ? overview(original, previous) : null,
      basis: '已记账口径。利润剔除损益结转，现金流剔除内部划转及已完成更正的原始和冲回分录。账面资金不代表可自由动用。'
    }
  }
  if (q.op === 'receivables' || q.op === 'scenario') return receivables(book, period, q)
  if (q.op === 'cashbook') {
    const account = book.accounts.find((a) => a.cash && a.code === q.account)
    if (!account)
      return failure('CASH_ACCOUNT_REQUIRED', '请选择本账簿的资金科目后重查。', {
        ...page(
          book.accounts.filter((a) => a.cash).map((a) => ({ code: a.code, name: label(a.name, a.code) })),
          q.page
        )
      })
    const register = cashbook(book, period, account.code)
    return {
      account: account.code,
      name: label(account.name, account.code),
      opening: decimal(register.opening),
      income: decimal(register.income),
      expense: decimal(register.expense),
      closing: decimal(register.closing),
      postedClosing: decimal(register.postedClosing),
      difference: decimal(register.difference),
      unlinked: register.unlinked,
      pending: register.pending,
      reconciled: register.reconciled,
      basis:
        '登记余额含未入账流水和未重复关联的账内资金分录。差额为登记余额减已记账余额。内部划转两户分别列示。不能据此证明银行真实到账。',
      ...page(
        register.rows.map((row) => ({
          ref: ref('cashbook', book.entityId, book.id, period.id, row.id),
          origin: row.record ? 'registered' : 'posted_entry',
          number: row.number,
          date: row.date,
          counter: row.counter || undefined,
          flow: row.flow,
          party: row.party ? party(book, row.party) : undefined,
          income: decimal(row.income),
          expense: decimal(row.expense),
          balance: decimal(row.balance),
          voucher: row.voucher ? brief(book, row.voucher) : null
        })),
        q.page
      )
    }
  }
  if (q.op === 'account') {
    const row = balances(book, period).find((r) => r.account.code === q.account)
    if (!row) return failure('ACCOUNT_UNRESOLVED', 'account 需指定当前账簿有效科目编码。')
    const lines = postingLines([period]).filter((x) => x.entry.code === q.account)
    return {
      code: row.account.code,
      name: label(row.account.name, row.account.code),
      opening: decimal(row.opening),
      debit: decimal(row.debit),
      credit: decimal(row.credit),
      closing: decimal(row.closing),
      direction: '余额借正贷负，含结转和更正全量记账记录。',
      ...(q.account === '1122'
        ? { scope: 'closing 是所有客户合计，不能归给一名客户。查单户余额可用 receivables 并指定 customer。' }
        : {}),
      ...page(
        lines.map((x) => ({
          ...brief(book, x.voucher),
          lineNumber: x.index + 1,
          ...line(book, x.entry)
        })),
        q.page
      )
    }
  }
  if (q.op === 'voucher') {
    const matches = period.vouchers.filter((v) => {
      const item = brief(book, v)
      return !q.voucher || [item.ref, item.number, item.source].includes(q.voucher)
    })
    if (!q.voucher)
      return page(
        matches.map((voucher) => brief(book, voucher)),
        q.page
      )
    if (matches.length !== 1)
      return failure('VOUCHER_UNRESOLVED', '凭证须在当前期间唯一，可通过 voucher 列表中的 ref 精确定位。')
    const v = matches[0]
    const groupId = v.corrects ?? v.id
    // A voucher has its own version and status. Preserve the enclosing ledger revision,
    // period status and tool provenance on single-record lookups as well as lists.
    const { source: sourceNumber, status: voucherStatus, revision: voucherRevision, ...header } = brief(book, v)
    return {
      ...header,
      sourceNumber,
      voucherStatus,
      voucherRevision,
      ...(v.entries.some((e) => e.code === '1122' && e.aux)
        ? {
            customerBalancesAtCutoff: customerRows(book, period)
              .filter((r) => v.entries.some((e) => e.code === '1122' && e.aux?.trim() === r.name))
              .slice(0, 10)
              .map((r) => ({
                customer: party(book, r.name),
                opening: decimal(r.opening),
                debit: decimal(r.debit),
                credit: decimal(r.credit),
                closing: decimal(r.balance)
              })),
            balanceScope:
              '凭证涉及客户截至查询时点的单户应收余额，只计已记账业务。与本次收付、全体客户合计、逾期款分开。'
          }
        : {}),
      approvalMatchesContent: hasValidApproval(book, period, v),
      debit: decimal(v.entries.reduce((n, e) => n + e.debit, 0)),
      credit: decimal(v.entries.reduce((n, e) => n + e.credit, 0)),
      related: period.vouchers
        .filter((x) => x !== v && (x.id === groupId || x.corrects === groupId))
        .map((voucher) => brief(book, voucher))
        .slice(0, 5),
      ...page(
        v.entries.map((e, i) => ({ lineNumber: i + 1, ...line(book, e) })),
        q.page
      )
    }
  }
  if (q.op === 'review') {
    const state = checkPeriod(book, period)
    const issues = period.vouchers.flatMap((v) => {
      const reasons: string[] = []
      if (v.status !== 'posted') reasons.push(v.status)
      if (!v.evidence.trim()) reasons.push('missing_evidence')
      if (['posted', 'approved'].includes(v.status) && !hasValidApproval(book, period, v))
        reasons.push('approval_mismatch')
      if (v.entries.reduce((n, e) => n + value(e), 0)) reasons.push('unbalanced')
      return reasons.length ? [{ ...brief(book, v), reasons }] : []
    })
    return {
      checks: period.closeRun?.checks ?? state.checks,
      missingSources: state.missing.length,
      unlinkedCashRecords: (period.cashRecords ?? []).filter((row) => !row.voucherId).length,
      unposted: state.open.length,
      pendingClosingBalances: state.remaining.length / 2,
      correctionGroups: period.vouchers.filter((v) => v.kind === 'reversal').length,
      corrections: period.vouchers
        .filter((v) => v.kind === 'replacement')
        .slice(-5)
        .map((v) => brief(book, v)),
      ...page(issues, q.page),
      limitation: '仅检查账内记录，未验证银行原件、到期日、发票真伪或逐单核销，不构成签字。'
    }
  }
  if (q.op === 'report') {
    const reports = ['assets', 'income', 'cash'] as const
    const metrics = reports.flatMap((report) => statementRows(book, period, report).map((row) => ({ report, row })))
    const match = metrics.find((x) => x.row.id === q.metric)
    if (!match)
      return failure('METRIC_UNRESOLVED', '请提供有效的报表项目 metric。', {
        choices: [...new Set(metrics.map((x) => x.row.id))]
      })
    const { row, report } = match
    const comparison = q.comparison ?? false
    const groups = trace(book, period, report, row, comparison)
    const lines = groups.flatMap((g) =>
      [...g.previous, ...g.entries].map((x) => ({
        ...brief(book, x.voucher),
        lineNumber: x.index + 1,
        account: g.account.code,
        contribution: decimal(row.factor * value(x.entry))
      }))
    )
    const initial = groups.reduce((n, g) => n + g.initial.reduce((sum, e) => sum + row.factor * value(e), 0), 0)
    return {
      report,
      metric: row.id,
      basis: row.basis,
      column: comparison
        ? report === 'assets'
          ? 'opening'
          : 'since_activation'
        : report === 'assets'
          ? 'closing'
          : 'current',
      amount: decimal(comparison ? row.comparison : row.current),
      openingContributions: decimal(initial),
      ...page(lines, q.page)
    }
  }
  return failure('INVALID_OPERATION', '请核对查询类型。')
}

function read(scope: Book[], q: Query, role?: FinanceRole) {
  const extra = Object.keys(q).filter(
    (k) => !['op', ...(q.op === 'books' ? [] : ['book', 'period', 'revision']), ...allowed[q.op]].includes(k)
  )
  if (extra.length)
    return failure('INVALID_FILTER', '筛选项不适用于当前查询。', { fields: extra, supported: allowed[q.op] })
  if (q.op === 'books')
    return page(
      scope.map((book) => summary(book, role)),
      q.page
    )
  if (!scope.length)
    return failure('NO_PRACTICE_BOOK', '当前身份还没有演练账簿。可在财务工作台建账或用已明确给出的数字进行测算。')
  const exact = scope.filter((book) => {
    const item = bookLabel(book)
    return !q.book || [item.ref, item.company, item.name].includes(q.book)
  })
  const key = q.book
  const matches =
    !exact.length && key && key.length >= 2 && !/^[a-f0-9]{16}$/.test(key)
      ? scope.filter((book) => bookLabel(book).company.includes(key))
      : exact
  if (matches.length !== 1)
    return failure(
      matches.length ? 'BOOK_AMBIGUOUS' : 'BOOK_UNAVAILABLE',
      '当前个人演练范围内无法唯一确定账簿。可查 books 选择 ref。',
      { ...page(matches.map((book) => summary(book, role))) }
    )
  const book = matches[0]
  if (q.revision !== undefined && Number(q.revision) !== book.revision) {
    return failure('REVISION_CHANGED', '账簿已更新，请依据同一版本比较。', {
      expected: Number(q.revision),
      current: book.revision,
      executed: false,
      options: ['查当前版本', '保留旧依据并说明日期，切勿视为当前结果']
    })
  }
  if (!book.active) return failure('BOOK_INACTIVE', '该账簿尚未审核启用期初，无法作为经营依据。')
  const months = book.periods.filter((p) => p.status !== 'future').sort((a, b) => a.id.localeCompare(b.id))
  const period = q.period
    ? months.find((m) => m.id === q.period)
    : (months.filter((p) => p.status === 'open').at(-1) ?? months.at(-1))
  if (!period)
    return failure('PERIOD_UNAVAILABLE', '所选期间不存在或尚未开放。', {
      available: months.slice(-12).map((m) => m.id)
    })
  const frozen = historicalView(book, period)
  const data = details(frozen.book, frozen.period, q, book)
  return {
    book: bookLabel(frozen.book),
    revision: book.revision,
    period: period.id,
    status: period.status,
    published: period.published,
    reportVersion: period.reportRun?.version,
    cutoffSeq:
      period.closeRun?.cutoffSeq ??
      periodsTo(book, period)
        .flatMap((m) => posted(m))
        .reduce((n, v) => Math.max(n, v.postingSeq ?? 0), 0),
    posted: posted(period).length,
    excludedFromBalances: period.vouchers.length - posted(period).length,
    ...data
  }
}

/** The caller resolves the authenticated scope on every invocation, including delegated Agent turns. */
export function ledgerTool(
  role: FinanceRole,
  readBooks: () => Promise<Book[]>,
  audit?: { store: FinanceEvidence; context: ReadingContext; authorize: () => FinanceScope },
  canSelect?: () => Promise<boolean>,
  picker?: ReturnType<import('./platform/ledger-picker.js').LedgerPicker['bindTurn']>
) {
  const ledger = tool(
    async (requested: Query, config) => {
      const envelope = { source: 'personal_practice_ledger', unit: 'CNY', writes: false, role }
      const selectionDenied = async () => {
        if (!canSelect) return
        try {
          if (await canSelect()) return
          return JSON.stringify({ ...envelope, ok: false, error: 'FINANCE_OPERATION_DENIED', executed: false })
        } catch {
          return JSON.stringify({ ...envelope, ok: false, error: 'FINANCE_APPOINTMENT_INVALID', executed: false })
        }
      }
      let selected = activeSelection.getStore()
      const conflict = () =>
        JSON.stringify({
          ...envelope,
          ...failure('SELECTION_CONFLICT', '查询与本轮选定的账簿、期间或版本冲突。请核对当前引用，切换后重新提问。', {
            executed: false
          })
        })
      if (selected === 'conflict') return conflict()
      const offerSelection = async (candidates: Book[]) => {
        if (!picker)
          return JSON.stringify({ ...envelope, ok: false, error: 'INTERACTIVE_THREAD_REQUIRED', executed: false })
        if (!candidates.some((b) => b.active && b.periods.some((p) => p.status !== 'future')))
          return JSON.stringify({ ...envelope, ok: false, error: 'NO_ACTIVE_BOOK', executed: false })
        if (requested.op !== 'books') {
          const denied = await selectionDenied()
          if (denied) return denied
        }
        try {
          const offer = await picker.issue(requested.period, config?.toolCall?.id)
          return JSON.stringify({
            ...envelope,
            ...offer,
            executed: false,
            ...(offer.ok ? { status: 'awaiting_selection' } : {})
          })
        } catch {
          return JSON.stringify({
            ...envelope,
            ok: false,
            error: 'WIDGET_PUBLICATION_UNKNOWN',
            executed: false,
            next: '请核对当前消息中的选账卡。发布结果未知，请勿重复发卡。'
          })
        }
      }
      let input = requested
      let userSelection: (LedgerSelection & { decision: string }) | undefined
      let books: Book[]
      try {
        if (picker) {
          const receipt = await picker.selection()
          if (receipt?.status === 'cancelled')
            return JSON.stringify({
              status: 'cancelled',
              executed: false,
              reason: 'USER_CANCELLED',
              decision: '用户已点击取消并结束本次查询。没有取数。只需告知已取消，无需重试、追问或另选账簿。',
              ...envelope
            })
          if (receipt?.status === 'pending')
            return JSON.stringify({
              ...envelope,
              ok: true,
              executed: false,
              status: 'awaiting_selection',
              widgetId: receipt.widgetId
            })
          if (receipt?.status === 'submitted') {
            if (
              !receipt.choice ||
              (selected &&
                (selected.book !== receipt.choice.book ||
                  selected.period !== receipt.choice.period ||
                  selected.revision !== receipt.choice.revision))
            )
              return conflict()
            if (receipt.toolCallId && receipt.toolCallId === config?.toolCall?.id) {
              // Only the interrupted call may replace its initial suggestion with the confirmed scope.
              const denied = await selectionDenied()
              if (denied) return denied
              if (input.op === 'books') input = { op: 'books' }
              else input = { ...input, book: receipt.choice.book, period: receipt.choice.period }
            }
            userSelection = {
              book: receipt.choice.book,
              period: receipt.choice.period,
              revision: receipt.choice.revision,
              decision: '卡片确认仅覆盖本次调用的建议期间。'
            }
            selected = receipt.choice
          }
        }
        if (input.choose && input.op === 'books' && !selected) return offerSelection(await readBooks())
        if (input.op === 'show') {
          if (!audit || !input.card || Object.keys(input).some((k) => k !== 'op' && k !== 'card'))
            return JSON.stringify({
              ...envelope,
              ...failure('INVALID_CARD', '请仅传本轮查证后提供的一个 card。', { executed: false })
            })
          const outcome = await audit.store.show(audit.authorize(), audit.context, role, input.card, selected, config)
          return JSON.stringify({ ...envelope, ...outcome })
        }
        if (selected && input.op !== 'books') {
          if (
            (input.book && input.book !== selected.book) ||
            (input.period && input.period !== selected.period) ||
            (input.revision !== undefined && Number(input.revision) !== selected.revision)
          )
            return conflict()
          input = {
            ...input,
            book: selected.book,
            revision: selected.revision,
            ...(input.op === 'version' ? {} : { period: selected.period })
          }
        }
        if (input.op === 'version') {
          if (!audit || !input.book || Object.keys(input).some((k) => !['op', 'book', 'revision'].includes(k)))
            return JSON.stringify({
              ...envelope,
              ...failure('INVALID_FILTER', '版本核实仅接受已授权账簿 ref 和可选 revision。')
            })
          const versions = await audit.store.versions(audit.authorize())
          const matches = versions.filter((v) => ref('book', v.entityId, v.bookId) === input.book)
          if (matches.length !== 1)
            return JSON.stringify({ ...envelope, ...failure('BOOK_UNAVAILABLE', '没有可核对的账簿。') })
          const current = matches[0].revision
          return JSON.stringify({
            ...envelope,
            checkedAt: new Date().toISOString(),
            kind: 'version_only',
            book: input.book,
            current,
            ...(input.revision !== undefined && Number(input.revision) !== current
              ? failure('REVISION_CHANGED', '原查询可能已失效，可另查当前值或解释旧版。', {
                  expected: Number(input.revision),
                  current,
                  executed: false
                })
              : { ok: true })
          })
        }
        books = await readBooks()
        if (selected) {
          const selectedRef = selected.book
          books = books.filter((b) => ledgerReference(b.entityId, b.id) === selectedRef)
          if (books.length !== 1)
            return JSON.stringify({
              ...envelope,
              ...failure('BOOK_UNAVAILABLE', '当前引用的账簿不可用，请重新选择。', { executed: false })
            })
        }
      } catch {
        return JSON.stringify({
          ...envelope,
          ...failure('SCOPE_UNAVAILABLE', '当前身份的个人演练账簿未能读取。请核实登录与工作空间上下文。')
        })
      }
      try {
        const data = read(books, input, role)
        if (
          picker &&
          !selected &&
          !audit?.context.eventReceiptId &&
          input.revision === undefined &&
          'error' in data &&
          data.error.code === 'BOOK_AMBIGUOUS'
        ) {
          return offerSelection(books)
        }
        // Report the actual read scope, including reads made without a picker. Never inject it into a later call.
        const followUp =
          'book' in data && !('error' in data)
            ? { book: data.book.ref, period: data.period, revision: data.revision }
            : undefined
        const scope = { userSelection, followUp }
        if (input.op === 'report' && (role === 'analyst' || role === 'director') && 'items' in data) {
          const { items, ...totals } = data
          return JSON.stringify({ ...scope, ...envelope, ok: true, ...totals })
        }
        const result = { ...scope, ...envelope, ok: true, ...data }
        if (!result.ok || !audit) return JSON.stringify(result)
        if (input.op === 'books') {
          const event = await audit.store.trigger(audit.authorize(), audit.context)
          const book = books.find((b) => b.id === event?.bookId)
          return JSON.stringify({
            ...result,
            trigger: event && book ? { ...event, bookId: undefined, book: bookLabel(book).ref } : undefined
          })
        }
        if (!('book' in data)) return JSON.stringify(result)
        const match = books.find((b) => bookLabel(b).ref === data.book.ref)
        if (!match) return JSON.stringify(result)
        try {
          const evidence = await audit.store.record(audit.authorize(), audit.context, role, match.id, input, data)
          return JSON.stringify({ ...result, evidence })
        } catch {
          return JSON.stringify({
            ...result,
            evidence: { kind: 'unverified', reason: '本次查证依据未能保存。不能声称已有可验证的独立凭据。' }
          })
        }
      } catch {
        return JSON.stringify({
          ...envelope,
          ...failure('LEDGER_INCONSISTENT', '所选范围的账簿数据无法复算，需人工核对期间、金额和科目记录。')
        })
      }
    },
    {
      name: ledgerToolName(role),
      schema: query,
      verboseParsingErrors: true,
      description:
        roles[role].name +
        '只读查询当前身份的个人 Finance 演练账。金额为人民币元字符串，来源编号可联查凭证。' +
        '本轮工作台或用户引用限定范围。私聊追问的账簿和月份独立取值。上次查询回执的 followUp.book 是当前已选账簿，换月份仍须传 book。未改月份则继续传 followUp.period。未确定账簿时省略 book，目标查询会在必要时暂停选账并返回结果。' +
        '查账成功后只保存依据。先判断用户是否需要打开记录核对，按需用 op=show 和 evidence.available 中最相关的 card 展示，一般无需卡片。请勿在答复中列出 card 值。' +
        '当前数需有同范围的有效依据。version 只比版本，不等于查账。历史摘要可复用，独立复核说明本人实际依据。订阅触发时 books 可定位本次事项。' +
        'revision 始终为账簿版本，单张凭证的版本为 voucherRevision，原始单号为 sourceNumber。相同条件和版本下结果相同。查询不会返回原始备注或凭据影像。报表仅含已记账数据。日记账 cashbook 的 closing 含在途收支，postedClosing 为总账余额，逐笔核实 voucher 状态。'
    }
  )
  ledger.metadata = { ...ledger.metadata, toolDisplay: ledgerDisplay(role) }
  return ledger
}
