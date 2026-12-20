import { decimal, parseAmount } from '../domain/ledger.js'
import { monthEnd } from '../domain/book.js'
import {
  activeRows,
  assetCard,
  billState,
  label,
  settlementLimit,
  payrollBasis,
  recordStatus,
  related,
  subledgerEvent,
  type Group,
  type SubledgerEvent,
  type SubledgerRecord
} from '../domain/subledger.js'
import type { FinanceProps } from './view-types'

export type Action = Exclude<SubledgerEvent['kind'], 'invoice'> | 'expense' | 'issue'
export const groups: Group[] = ['invoice', 'payroll', 'asset', 'stock', 'bill']
export const actions: Record<Group, Action[]> = {
  invoice: ['expense', 'issue', 'supplement'],
  payroll: ['payroll'],
  asset: ['asset'],
  stock: ['receipt', 'sale', 'count'],
  bill: ['bill']
}
export const actionOf = (e: SubledgerEvent): Action =>
  e.kind === 'invoice' ? (e.route === 'expense' ? 'expense' : 'issue') : e.kind
export function labels(p: FinanceProps) {
  const t = label(p.locale)
  const group: Record<Group, string> = {
    invoice: t('发票与费用', 'Invoices & expenses'),
    payroll: t('工资与个税', 'Payroll'),
    asset: t('固定资产', 'Fixed assets'),
    stock: t('进销存', 'Inventory'),
    bill: t('资金票据', 'Bills receivable')
  }
  const action: Record<Action, string> = {
    credit: t('补票红冲', 'Credit late invoice'),
    change: t('变更估计', 'Revise estimate'),
    count: t('库存盘点', 'Count stock'),
    recover: t('追索回款', 'Recover funds'),
    expense: t('费用报销', 'Expense claim'),
    issue: t('销项开票', 'Invoiced sale'),
    supplement: t('关联补票', 'Attach invoice'),
    red: t('全额红冲', 'Full credit'),
    settle: t('登记收付', 'Settlement'),
    payroll: t('工资汇总', 'Payroll accrual'),
    pay: t('工资发放', 'Pay wages'),
    asset: t('购置建卡', 'New asset'),
    depreciate: t('计提折旧', 'Depreciation'),
    transfer: t('部门调拨', 'Transfer'),
    retire: t('资产报废', 'Retirement'),
    receipt: t('采购入库', 'Receive goods'),
    sale: t('销售出库', 'Sell goods'),
    return: t('退货', 'Return'),
    bill: t('收票登记', 'Receive bill'),
    discount: t('无追索权贴现', 'Discount without recourse'),
    endorse: t('背书支付', 'Endorse'),
    redeem: t('到期兑付', 'Collect bill'),
    recourse: t('拒付追索', 'Dishonor')
  }
  const status: Record<ReturnType<typeof recordStatus>, string> = {
    draft: t('凭证草稿', 'Voucher draft'),
    pending: t('待复核', 'In review'),
    approved: t('待记账', 'Approved'),
    posted: t('已记账', 'Posted'),
    returned: t('已退回', 'Returned'),
    registered: t('待制证', 'Registered'),
    linked: t('已关联', 'Linked'),
    mismatch: t('待核对', 'Mismatch'),
    void: t('已撤销', 'Voided')
  }
  return { t, action, group, status }
}
export function nextActions(p: FinanceProps, r: SubledgerRecord): Action[] {
  const rows = activeRows(p.book, p.period)
  const children = related(rows, r.id)
  if (
    !['posted', 'linked'].includes(recordStatus(p.book, r)) ||
    children.some((s) => !['posted', 'linked'].includes(recordStatus(p.book, s)))
  )
    return []
  const settle: Action[] = settlementLimit(p.book, p.period, rows, r) > 0 ? ['settle'] : []
  switch (r.event.kind) {
    case 'invoice':
      return children.length ? settle : [...settle, 'red']
    case 'supplement':
      return children.reduce((n, x) => n + x.amount, 0) < r.amount ? ['credit'] : []
    case 'payroll':
      return children.length ? [] : ['pay']
    case 'asset': {
      const card = assetCard(rows, r)
      if (card.retired) return settle
      const due = card.charge(p.period.id) > 0
      return [
        ...settle,
        'transfer',
        ...(due
          ? ['depreciate' as const]
          : [...(card.change?.period === p.period.id ? [] : ['change' as const]), 'retire' as const])
      ]
    }
    case 'bill': {
      const state = billState(rows, r)
      if (state.claim > 0) return ['recover']
      if (!state.held) return []
      return [
        ...(!children.length && r.event.due > p.period.id + '-01' ? ['discount' as const, 'endorse' as const] : []),
        ...(r.event.due <= monthEnd(p.period.id) ? ['redeem' as const, 'recourse' as const] : [])
      ]
    }
    case 'receipt':
    case 'sale':
      return settle.length ? [...settle, 'return'] : []
    default:
      return []
  }
}

export type Field = { key: string; name: string; type: 'text' | 'date' | 'money' | 'qty' }
export function fields(p: FinanceProps, kind: Action) {
  const t = label(p.locale)
  const list: Field[] = []
  const add = (key: string, name: string, type: Field['type'] = 'text') => list.push({ key, name, type })
  const money = (key: string, name: string) => add(key, name + t('（元）', ' (CNY)'), 'money')
  const party = (supplier = false) => add('party', supplier ? t('供应商', 'Vendor') : t('客户', 'Customer'))
  const dept = () => add('department', t('部门', 'Department'))
  add('date', t('业务日期', 'Business date'), 'date')
  if (kind !== 'payroll' && kind !== 'pay')
    add(
      'ref',
      ['expense', 'issue', 'supplement', 'red', 'credit'].includes(kind)
        ? t('发票号码', 'Invoice number')
        : kind === 'bill'
          ? t('票据号码', 'Bill number')
          : kind === 'asset'
            ? t('资产卡片号', 'Asset ID')
            : t('单据号', 'Document ID')
    )
  switch (kind) {
    case 'supplement':
    case 'expense':
    case 'issue':
      if (kind !== 'supplement') party(kind === 'expense')
      if (kind === 'expense') dept()
      money('amount', t('价税合计', 'Gross total'))
      money('tax', t('票面税额', 'Tax'))
      break
    case 'credit':
      money('amount', t('红字价税合计', 'Gross credit'))
      money('tax', t('红字税额', 'Tax credit'))
      break
    case 'change':
      add('months', t('剩余月数', 'Remaining months'), 'qty')
      money('residual', t('修订净残值', 'New residual'))
      add('reason', t('变更依据', 'Reason'))
      break
    case 'count':
      add('sku', t('商品编码', 'SKU'))
      add('warehouse', t('仓库', 'Warehouse'))
      add('counted', t('实盘数量', 'Counted quantity'), 'qty')
      dept()
      add('reason', t('盘点依据', 'Count reference'))
      break
    case 'settle':
      money('amount', t('本次收付', 'Settlement amount'))
      break
    case 'payroll':
      add('people', t('人数', 'Headcount'), 'qty')
      money('base', t('基本工资', 'Base pay'))
      money('bonus', t('奖金津贴', 'Bonus'))
      money('leave', t('考勤扣减', 'Absence'))
      money('insurance', t('个人社保合计', 'Social insurance'))
      money('housing', t('个人公积金合计', 'Housing fund'))
      money('withheld', t('代扣个税合计', 'Tax withheld'))
      break
    case 'pay':
      add('receipt', t('模拟回单号', 'Practice reference'))
      money('amount', t('实发回单金额', 'Bank payment'))
      break
    case 'asset':
      add('name', t('资产名称', 'Asset name'))
      party(true)
      dept()
      money('amount', t('原值', 'Cost'))
      money('residual', t('预计净残值', 'Residual'))
      add('months', t('使用月数', 'Useful life in months'), 'qty')
      break
    case 'transfer':
      dept()
      break
    case 'receipt':
    case 'sale':
      party(kind === 'receipt')
      add('sku', t('商品编码', 'SKU'))
      add('warehouse', t('仓库', 'Warehouse'))
      if (kind === 'receipt') {
        add('order', t('采购单号', 'Purchase order'))
        add('ordered', t('订购总数', 'Units ordered'), 'qty')
      }
      add('qty', t('本次数量', 'Units'), 'qty')
      money('amount', kind === 'receipt' ? t('采购总成本', 'Purchase cost') : t('销售总价', 'Total sale'))
      break
    case 'return':
      add('qty', t('退货数量', 'Units returned'), 'qty')
      break
    case 'bill':
      party()
      money('amount', t('票面金额', 'Face value'))
      add('due', t('到期日', 'Maturity'), 'date')
      break
    case 'discount':
      money('fee', t('贴现息', 'Fee'))
      money('amount', t('银行净到账', 'Net proceeds'))
      break
    case 'endorse':
      add('supplier', t('供应商', 'Vendor'))
      break
    case 'recover':
    case 'redeem':
      money('amount', t('到账金额', 'Bank receipt'))
      break
  }
  return list
}
export type Values = Record<string, string>
export function formDefaults(p: FinanceProps, kind: Action, r?: SubledgerRecord): Values {
  const rows = activeRows(p.book, p.period)
  const date = monthEnd(p.period.id)
  const data: Values = {
    date,
    bonus: '0',
    leave: '0',
    insurance: '0',
    housing: '0',
    withheld: '0',
    residual: '0',
    tax: '0'
  }
  if (r) {
    if (kind === 'pay' && r.event.kind === 'payroll') data.amount = decimal(payrollBasis(r.event).net)
    if (kind === 'settle') data.amount = decimal(settlementLimit(p.book, p.period, rows, r))
    if (kind === 'redeem' || kind === 'recover') {
      const state = billState(rows, r)
      data.amount = decimal(kind === 'redeem' ? state.held : state.claim)
    }
    if (kind === 'credit' && r.event.kind === 'supplement') {
      const children = related(rows, r.id)
      data.amount = decimal(r.amount - children.reduce((n, x) => n + x.amount, 0))
      data.tax = decimal(r.event.tax - children.reduce((n, x) => n + (x.event.kind === 'credit' ? x.event.tax : 0), 0))
    }
    if (kind === 'change') {
      const card = assetCard(rows, r)
      data.months = String(Math.max(1, card.term - card.months))
      data.residual = decimal(card.residual)
    }
    if ((kind === 'discount' || kind === 'endorse') && r.event.kind === 'bill')
      data.date = r.event.date > p.period.id + '-01' ? r.event.date : p.period.id + '-01'
  }
  return data
}
export function parseForm(p: FinanceProps, kind: Action, values: Values, parent?: SubledgerRecord) {
  const input: Record<string, unknown> = { kind }
  for (const field of fields(p, kind)) {
    const v = values[field.key] ?? ''
    input[field.key] =
      field.type === 'money'
        ? v.trim()
          ? parseAmount(v)
          : null
        : field.type === 'qty'
          ? /^\d+$/.test(v)
            ? Number(v)
            : null
          : v
  }
  if (kind === 'issue' || kind === 'expense') {
    input.kind = 'invoice'
    input.route = kind === 'issue' ? 'sale' : 'expense'
  }
  if (kind === 'supplement') {
    input.original = values.original
    input.party = values.party
  }
  if (['issue', 'expense', 'supplement'].includes(kind)) input.format = values.format || 'manual'
  if (kind === 'asset') input.category = values.category ?? 'fixed'
  if (kind === 'discount') input.nonRecourse = values.confirm === 'yes'
  if (kind === 'settle') {
    const also = Object.entries(values)
      .filter(([key, v]) => key.startsWith('also-') && v.trim() && parseAmount(v) !== 0)
      .map(([key, v]) => ({ parent: key.slice(5), amount: parseAmount(v) }))
    if (also.length) input.also = also
  }
  if (parent) input.parent = parent.id
  return subledgerEvent.safeParse(input)
}

// Never persist the source text. Read a single document, avoid external entities, require
// an explicit total and tax, and reject ambiguous repeated header values instead of guessing.
export function parseInvoice(source: string, side: 'sale' | 'purchase'): Values | null {
  if (source.length > 262144 || /<!DOCTYPE|<!ENTITY/i.test(source)) return null
  const xml = source.trimStart().startsWith('<')
  try {
    const values = new Map<string, string[]>()
    const put = (key: string, s: string) => values.set(key, [...(values.get(key) ?? []), s.trim()])
    if (xml) {
      const doc = new DOMParser().parseFromString(source, 'application/xml')
      if (doc.querySelector('parsererror')) return null
      for (const el of Array.from(doc.getElementsByTagName('*')))
        if (!el.childElementCount) put(el.localName, el.textContent ?? '')
    } else {
      const data = JSON.parse(source)
      if (!data || Array.isArray(data) || typeof data !== 'object') return null
      for (const [k, v] of Object.entries(data)) if (typeof v === 'string') put(k, v)
    }
    const pick = (...keys: string[]) => {
      const distinct = new Set(keys.flatMap((k) => values.get(k) ?? []))
      return distinct.size === 1 ? [...distinct][0] : ''
    }
    const ref = pick('invoiceNumber', 'InvoiceNumber', 'EIid', 'InvoiceNo', '发票号码')
    const party =
      side === 'sale' ? pick('BuyerName', 'buyer', '购买方名称') : pick('SellerName', 'seller', '销售方名称')
    const rawDate = pick('IssueTime', 'IssueDate', 'date', '开票日期')
    const date = rawDate.slice(0, 10)
    const amount = pick('TotalTax-includedAmount', 'TotalTaxIncludedAmount', 'TotalAmountWithTax', 'gross', '价税合计')
    const tax = pick('TotalTaxAm', 'TotalTaxAmount', 'tax', '税额')
    const net = pick('TotalAm', 'net', '不含税金额')
    if (!ref || !party || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !amount || !tax) return null
    const a = parseAmount(amount),
      b = parseAmount(tax)
    if (a === null || b === null || a <= b || (net && parseAmount(net) !== a - b)) return null
    return { ref, party, date, amount, tax, format: xml ? 'xml' : 'json' }
  } catch {
    return null
  }
}
