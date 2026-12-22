import { flowNames } from '../domain/ledger.js'
import { reportRows, type Metric } from '../domain/report-run.js'

// Only fixed report definitions and public metric labels may enter the timeline.
export const reportNames: Record<Metric, [string, string]> = {
  ...flowNames,
  bank: ['货币资金', 'Cash and bank balances'],
  ar: ['应收账款', 'Accounts receivable'],
  otherAssets: ['其他资产', 'Other assets'],
  assets: ['资产合计', 'Total assets'],
  ap: ['应付账款', 'Accounts payable'],
  payroll: ['应付职工薪酬', 'Payroll payable'],
  otherLiabilities: ['其他负债', 'Other liabilities'],
  liabilities: ['负债合计', 'Total liabilities'],
  capital: ['实收资本', 'Paid-in capital'],
  result: ['本年利润（含未结转）', 'Current-year profit incl. unclosed P&L'],
  otherEquity: ['其他所有者权益', 'Other equity'],
  equity: ['所有者权益合计', 'Total equity'],
  combined: ['负债和所有者权益合计', 'Total liabilities and equity'],
  revenue: ['主营业务收入', 'Core revenue'],
  otherIncome: ['其他收入', 'Other income'],
  cost: ['主营业务成本', 'Cost of revenue'],
  admin: ['管理费用', 'Administrative expenses'],
  otherExpenses: ['其他费用', 'Other expenses'],
  profit: ['利润', 'Profit'],
  operating: ['经营活动现金流量净额', 'Net operating cash flow'],
  investing: ['投资活动现金流量净额', 'Net investing cash flow'],
  financing: ['筹资活动现金流量净额', 'Net financing cash flow'],
  cashChange: ['现金净增加额', 'Net change in cash'],
  bankOpening: ['期初现金余额', 'Opening cash']
}

export const reports = ['assets', 'income', 'cash'] as const

const aliases = new Map<string, Metric>([
  ['payables', 'ap'],
  ['receivables', 'ar'],
  ['salesReceipts', 'sales'],
  ['coreRevenue', 'revenue'],
  ['coreCost', 'cost'],
  ['operatingCashFlow', 'operating'],
  ['netCashChange', 'cashChange']
])

export const metricKey = (name?: string) => name && (aliases.get(name) ?? name)

export const reportHelp = [
  'report 必填项目 metric。应付账款 payables 对应 ap，销售收款 sales 与经营现金净额 operating 须分别核对。',
  ...reports.map((report) => reportRows[report].map(({ id }) => id + ' ' + reportNames[id][0]).join('、'))
].join(' ')
