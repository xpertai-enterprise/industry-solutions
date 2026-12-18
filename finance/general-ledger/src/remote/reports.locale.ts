import { flowNames } from '../domain/ledger'
import type { Locale, Period } from '../domain/types'
import { isFlow, type Metric } from './reports.model'

const zh = {
  assets: '资产负债表',
  income: '利润表',
  cash: '现金流量表',
  balance: '科目余额表',
  general: '总账',
  detail: '明细账',
  auxiliary: '辅助账',
  account: '会计科目',
  dimension: '辅助项',
  all: '全部辅助项',
  unassigned: '未分配',
  accountSearch: '查科目编码或名称',
  period: '会计期间',
  opening: '期初余额',
  closing: '期末余额',
  openingShort: '期初',
  closingShort: '期末',
  debit: '借方',
  credit: '贷方',
  dr: '借',
  cr: '贷',
  zero: '平',
  direction: '方向',
  debitPeriod: '本期借方',
  creditPeriod: '本期贷方',
  activity: '本期发生额',
  total: '合计',
  subtotal: '筛选小计',
  periodTotal: '本期合计',
  date: '日期',
  summary: '分录摘要',
  number: '凭证号',
  running: '余额',
  amount: '本期金额',
  item: '报表项目',
  source: '来源依据',
  inspect: '查看凭证',
  trace: '取数明细',
  contribution: '贡献金额',
  credited: '贷方净额',
  debited: '借方净额',
  book: '账簿',
  company: '编报单位',
  version: '版本',
  currency: '人民币元',
  posted: '仅含已记账凭证',
  working: '未结账 · 草表',
  unissued: '已结账 · 未发布',
  published: (version: number) => '已结账 · 已发布 v' + version,
  definition: (version: number) => '报表口径 v' + version,
  cutoff: (seq: number) => '截至过账序号 ' + seq,
  closeRun: '结账批次',
  reportRun: '报告编号',
  publishedBy: '签发人',
  close: '关闭',
  toClose: '去结账',
  cancel: '取消',
  export: '导出 CSV',
  exportError: '导出失败，请检查浏览器下载设置后重试。',
  publish: '发布报表',
  confirm: '确认发布',
  prompt: '发布本期三张报表？',
  publication: (book: string, period: string) =>
    '将「' + book + '」' + period + ' 的资产负债表、利润表和现金流量表一起标为已发布 v1。仅在本账簿记录，不对外发送。',
  inactive: '请先核准期初并启用账簿。',
  future: '上期结账后，才能查询本期账表。',
  activate: '查看期初',
  blank: '没有符合条件的记录。',
  noEntries: '本期没有已记账的发生额。',
  noAccount: '未配置对应科目。',
  noAux: '此科目截至本期没有辅助明细。',
  reset: '清空筛选',
  from: (start: string) => '自 ' + start + ' 累计',
  basis: (start: string) => '账簿于 ' + start + ' 启用，启用前比较数据未提供。',
  periods: (n: number) => '已记账 ' + n + ' 张',
  balanced: '全账试算平衡',
  tie: '资产与负债及权益合计一致',
  cashTied: '净增加额与资金余额变动一致',
  mismatch: (n: string) => '差额 ' + n + '，请核查',
  trialText: (d: string, c: string) =>
    '我核对了全账本期发生额，借方 ' + d + '，贷方 ' + c + '。点科目名称可检查分录与凭证。',
  ledgerText: (name: string, start: string, end: string) =>
    '我按已记账分录复算了' + name + '，期初' + start + '，期末' + end + '。点凭证号可核对业务依据。',
  generalText: (name: string, end: string) => '我查到' + name + '本期期末' + end + '。点本期月份可逐笔检查余额变动。',
  auxText: (name: string, end: string) =>
    '我按辅助对象汇总了' + name + '，期末净余额' + end + '。点对象名称可查看发生明细，核销关系请核对原件。',
  bsText: (n: string, ar: string) =>
    '我算得期末资产 ' + n + '，其中应收账款 ' + ar + '。点应收账款可按客户核对验收和回款。',
  plText: (revenue: string, cost: string, profit: string) =>
    '我剔除了损益结转分录。主营收入 ' +
    revenue +
    '，主营成本 ' +
    cost +
    '，本期利润 ' +
    profit +
    '。点主营业务成本可核对业务依据。',
  cashText: (cash: string, profit: string, gap: string) =>
    '我算得经营现金净额 ' + cash + '，本期利润 ' + profit + '，前者减后者为 ' + gap + '。先核对销售收款与应收变动。',
  cashBridge: (profit: string, cash: string, gap: string, ar: string, ap: string, payroll: string) =>
    '我核对了经营现金净额 ' +
    cash +
    ' 与利润 ' +
    profit +
    ' 的差额 ' +
    gap +
    '。应收、应付和应付薪酬分别调整 ' +
    ar +
    '、' +
    ap +
    '、' +
    payroll +
    '。点销售收款可查回单。',
  excluded: (n: number) => '另有 ' + n + ' 张未记账，未计入',
  formulaClosing: '期末余额取期初余额加本期已记账净发生额。',
  formulaOpening: '取查询起点的科目余额。',
  formulaIncome: '按已记账分录的净发生额取数，剔除损益结转。',
  formulaCash: '按资金行的现金流项目取数，流出为负，剔除内部划转。已完成的更正只计有效重制凭证。',
  formulaProfit: '收入减成本及费用，包含冲回和重制的净影响。',
  formulaResult: '本年利润科目加尚未结转的损益。',
  lineHint: '点击项目或金额查看取数明细',
  flowHint: '流出以负数列示，内部划转不计入净增加额。',
  correction: '更正记录',
  original: '原凭证',
  replacement: '重制',
  reversal: '冲回',
  earlier: '切换到凭证所在月份并查看',
  priorOpening: '期初承接',
  detailLink: '查看明细账',
  auxiliaryLink: '查看辅助账',
  breakdown: '辅助对象',
  totals: '本期发生',
  openingLink: '查看建账期初',
  openingOrigin: '启用期初',
  drillError: '贡献金额与报表不一致，请先复核取数范围。',
  priorHint: '查看上期明细请切换会计期间。',
  groupNames: {
    bank: '货币资金',
    ar: '应收账款',
    otherAssets: '其他资产',
    assets: '资产合计',
    ap: '应付账款',
    payroll: '应付职工薪酬',
    otherLiabilities: '其他负债',
    liabilities: '负债合计',
    capital: '实收资本',
    result: '本年利润（含未结转）',
    otherEquity: '其他所有者权益',
    equity: '所有者权益合计',
    combined: '负债和所有者权益合计',
    revenue: '主营业务收入',
    otherIncome: '其他收入',
    cost: '主营业务成本',
    admin: '管理费用',
    otherExpenses: '其他费用',
    profit: '本期利润',
    operating: '经营活动现金流量净额',
    investing: '投资活动现金流量净额',
    financing: '筹资活动现金流量净额',
    cashChange: '现金净增加额',
    bankOpening: '期初现金余额'
  },
  cashEnd: '期末现金余额'
}

export type Labels = typeof zh

const en: Labels = {
  assets: 'Balance sheet',
  income: 'Income statement',
  cash: 'Cash flows',
  balance: 'Trial balance',
  general: 'General ledger',
  detail: 'Details',
  auxiliary: 'Subsidiary ledger',
  account: 'Account',
  dimension: 'Dimension',
  all: 'All dimensions',
  unassigned: 'Unassigned',
  accountSearch: 'Search code or name',
  period: 'Period',
  opening: 'Opening balance',
  closing: 'Closing balance',
  openingShort: 'Opening',
  closingShort: 'Closing',
  debit: 'Debit',
  credit: 'Credit',
  dr: 'Dr',
  cr: 'Cr',
  zero: 'Even',
  direction: 'Side',
  debitPeriod: 'Period debit',
  creditPeriod: 'Period credit',
  activity: 'Period activity',
  total: 'Total',
  subtotal: 'Filtered subtotal',
  periodTotal: 'Period total',
  date: 'Date',
  summary: 'Entry memo',
  number: 'Voucher',
  running: 'Balance',
  amount: 'Current period',
  item: 'Line item',
  source: 'Evidence',
  inspect: 'View voucher',
  trace: 'Calculation details',
  contribution: 'Contribution',
  credited: 'Net credit',
  debited: 'Net debit',
  book: 'Book',
  company: 'Entity',
  version: 'Version',
  currency: 'CNY',
  posted: 'Posted vouchers only',
  working: 'Open · Draft',
  unissued: 'Closed · Unpublished',
  published: (version) => 'Closed · Published v' + version,
  definition: (version) => 'Definition v' + version,
  cutoff: (seq) => 'Through posting ' + seq,
  closeRun: 'Closing batch',
  reportRun: 'Report ID',
  publishedBy: 'Published by',
  close: 'Close',
  toClose: 'Review closing',
  cancel: 'Cancel',
  export: 'Export CSV',
  exportError: 'Export failed. Check download settings and try again.',
  publish: 'Publish reports',
  confirm: 'Publish',
  prompt: 'Publish all three statements?',
  publication: (book, period) =>
    'Mark the balance sheet, income statement and cash flow statement for ' +
    book +
    ' · ' +
    period +
    ' as published v1. This records an internal version only.',
  inactive: 'Confirm the opening balances and activate this book first.',
  future: 'Close the previous month before viewing this period.',
  activate: 'Review opening',
  blank: 'No matching records.',
  noEntries: 'No posted activity in this period.',
  noAccount: 'No accounts mapped.',
  noAux: 'No subsidiary entries through this period.',
  reset: 'Clear filters',
  from: (start) => 'Since ' + start,
  basis: (start) => 'Book opened in ' + start + '. Earlier comparative data unavailable.',
  periods: (n) => n + ' posted',
  balanced: 'Book debits equal credits',
  tie: 'Assets equal liabilities plus equity',
  cashTied: 'Net movement matches cash balances',
  mismatch: (n) => 'Difference of ' + n + ' needs review',
  trialText: (d, c) =>
    'I checked period movements across the book. Debits total ' +
    d +
    ' and credits ' +
    c +
    '. Select an account to inspect its entries.',
  ledgerText: (name, start, end) =>
    'I traced ' + name + ' from ' + start + ' to ' + end + '. Select a voucher number for evidence.',
  generalText: (name, end) =>
    'I found a closing balance of ' + end + ' in ' + name + '. Select the current month for individual movements.',
  auxText: (name, end) =>
    'I grouped ' +
    name +
    ' by dimension. The net closing balance is ' +
    end +
    '. Select a name and check evidence before matching settlements.',
  bsText: (n, ar) =>
    'I found total assets of ' +
    n +
    ', including ' +
    ar +
    ' receivable. Select receivables to check receipts by customer.',
  plText: (revenue, cost, profit) =>
    'I excluded closing entries. Core revenue is ' +
    revenue +
    ', cost is ' +
    cost +
    ' and profit is ' +
    profit +
    '. Select cost to check the supporting evidence.',
  cashText: (cash, profit, gap) =>
    'I found operating cash flow of ' +
    cash +
    ' less profit of ' +
    profit +
    ' gives ' +
    gap +
    '. Compare receipts with receivable movements.',
  cashBridge: (profit, cash, gap, ar, ap, payroll) =>
    'I reconciled profit of ' +
    profit +
    ' to operating cash flow of ' +
    cash +
    ' (gap ' +
    gap +
    ')' +
    '. Adjustments for receivables, payables and payroll are ' +
    ar +
    ', ' +
    ap +
    ' and ' +
    payroll +
    '. Select receipts for bank evidence.',
  excluded: (n) => n + ' unposted excluded',
  formulaClosing: 'Closing balance includes opening balances plus posted activity.',
  formulaOpening: 'Balance at the start of the selected range.',
  formulaIncome: 'Posted movements excluding profit and loss closing entries.',
  formulaCash:
    'Cash entries grouped by activity. Outflows are negative and internal transfers excluded. Completed corrections count only the effective replacement.',
  formulaProfit: 'Income less cost and expenses, including net corrections.',
  formulaResult: 'Current-year earnings plus unclosed income and expenses.',
  lineHint: 'Select a line or amount for the calculation',
  flowHint: 'Outflows are negative. Internal transfers are excluded.',
  correction: 'Correction history',
  original: 'Original',
  replacement: 'Replacement',
  reversal: 'Reversal',
  earlier: 'Switch to this month and open the voucher',
  priorOpening: 'Opening brought forward',
  detailLink: 'Open details',
  auxiliaryLink: 'Open subsidiary ledger',
  breakdown: 'By dimension',
  totals: 'Period activity',
  openingLink: 'View initial opening',
  openingOrigin: 'Initial opening',
  drillError: 'Contributions differ from the statement. Review the account selection.',
  priorHint: 'Change the accounting period for prior details.',
  groupNames: {
    bank: 'Cash and bank balances',
    ar: 'Accounts receivable',
    otherAssets: 'Other assets',
    assets: 'Total assets',
    ap: 'Accounts payable',
    payroll: 'Payroll payable',
    otherLiabilities: 'Other liabilities',
    liabilities: 'Total liabilities',
    capital: 'Paid-in capital',
    result: 'Current-year profit incl. unclosed P&L',
    otherEquity: 'Other equity',
    equity: 'Total equity',
    combined: 'Total liabilities and equity',
    revenue: 'Core revenue',
    otherIncome: 'Other income',
    cost: 'Cost of revenue',
    admin: 'Administrative expenses',
    otherExpenses: 'Other expenses',
    profit: 'Period profit',
    operating: 'Net operating cash flow',
    investing: 'Net investing cash flow',
    financing: 'Net financing cash flow',
    cashChange: 'Net change in cash',
    bankOpening: 'Opening cash'
  },
  cashEnd: 'Closing cash'
}

export const labels: Record<Locale, Labels> = { 'zh-CN': zh, 'en-US': en }
export const version = (t: Labels, period: Period) =>
  period.published ? t.published(period.reportRun?.version ?? 1) : period.status === 'closed' ? t.unissued : t.working
export function metricName(locale: Locale, id: Metric, cash: boolean) {
  const t = labels[locale]
  if (cash && id === 'bank') return t.cashEnd
  if (isFlow(id)) return flowNames[id][locale === 'en-US' ? 1 : 0]
  return t.groupNames[id]
}
