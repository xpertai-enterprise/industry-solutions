import { remoteText } from './remote.locale'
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
    invoice: t(...remoteText.subledger.model.invoicesExpenses),
    payroll: t(...remoteText.subledger.model.payroll),
    asset: t(...remoteText.subledger.model.fixedAssets),
    stock: t(...remoteText.subledger.model.inventory),
    bill: t(...remoteText.subledger.model.billsReceivable)
  }
  const action: Record<Action, string> = {
    credit: t(...remoteText.subledger.model.creditLateInvoice),
    change: t(...remoteText.subledger.model.reviseEstimate),
    count: t(...remoteText.subledger.model.countStock),
    recover: t(...remoteText.subledger.model.recoverFunds),
    expense: t(...remoteText.subledger.model.expenseClaim),
    issue: t(...remoteText.subledger.model.invoicedSale),
    supplement: t(...remoteText.subledger.model.attachInvoice),
    red: t(...remoteText.subledger.model.fullCredit),
    settle: t(...remoteText.subledger.model.settlement),
    payroll: t(...remoteText.subledger.model.payrollAccrual),
    pay: t(...remoteText.subledger.model.payWages),
    asset: t(...remoteText.subledger.model.newAsset),
    depreciate: t(...remoteText.subledger.model.depreciation),
    transfer: t(...remoteText.subledger.model.transfer),
    retire: t(...remoteText.subledger.model.retirement),
    receipt: t(...remoteText.subledger.model.receiveGoods),
    sale: t(...remoteText.subledger.model.sellGoods),
    return: t(...remoteText.subledger.model.return),
    bill: t(...remoteText.subledger.model.receiveBill),
    discount: t(...remoteText.subledger.model.discountWithoutRecourse),
    endorse: t(...remoteText.subledger.model.endorse),
    redeem: t(...remoteText.subledger.model.collectBill),
    recourse: t(...remoteText.subledger.model.dishonor)
  }
  const status: Record<ReturnType<typeof recordStatus>, string> = {
    draft: t(...remoteText.subledger.model.voucherDraft),
    pending: t(...remoteText.subledger.model.inReview),
    approved: t(...remoteText.migration.approved),
    posted: t(...remoteText.cashbook.posted),
    returned: t(...remoteText.migration.returned),
    registered: t(...remoteText.subledger.model.registered),
    linked: t(...remoteText.subledger.model.linked),
    mismatch: t(...remoteText.subledger.model.mismatch),
    void: t(...remoteText.subledger.model.voided)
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
  const money = (key: string, name: string) => add(key, name + t(...remoteText.subledger.model.cny), 'money')
  const party = (supplier = false) => add('party', supplier ? t(...remoteText.subledger.model.vendor) : t(...remoteText.analysis.customer))
  const dept = () => add('department', t(...remoteText.analysis.department))
  add('date', t(...remoteText.subledger.model.businessDate), 'date')
  if (kind !== 'payroll' && kind !== 'pay')
    add(
      'ref',
      ['expense', 'issue', 'supplement', 'red', 'credit'].includes(kind)
        ? t(...remoteText.subledger.model.invoiceNumber)
        : kind === 'bill'
          ? t(...remoteText.subledger.model.billNumber)
          : kind === 'asset'
            ? t(...remoteText.subledger.model.assetId)
            : t(...remoteText.subledger.model.documentId)
    )
  switch (kind) {
    case 'supplement':
    case 'expense':
    case 'issue':
      if (kind !== 'supplement') party(kind === 'expense')
      if (kind === 'expense') dept()
      money('amount', t(...remoteText.subledger.model.grossTotal))
      money('tax', t(...remoteText.subledger.model.tax))
      break
    case 'credit':
      money('amount', t(...remoteText.subledger.model.grossCredit))
      money('tax', t(...remoteText.subledger.model.taxCredit))
      break
    case 'change':
      add('months', t(...remoteText.subledger.model.remainingMonths), 'qty')
      money('residual', t(...remoteText.subledger.model.newResidual))
      add('reason', t(...remoteText.subledger.model.reason))
      break
    case 'count':
      add('sku', t(...remoteText.subledger.model.sku))
      add('warehouse', t(...remoteText.subledger.model.warehouse))
      add('counted', t(...remoteText.subledger.model.countedQuantity), 'qty')
      dept()
      add('reason', t(...remoteText.subledger.model.countReference))
      break
    case 'settle':
      money('amount', t(...remoteText.subledger.model.settlementAmount))
      break
    case 'payroll':
      add('people', t(...remoteText.subledger.model.headcount), 'qty')
      money('base', t(...remoteText.subledger.model.basePay))
      money('bonus', t(...remoteText.subledger.model.bonus))
      money('leave', t(...remoteText.subledger.model.absence))
      money('insurance', t(...remoteText.subledger.model.socialInsurance))
      money('housing', t(...remoteText.subledger.model.housingFund))
      money('withheld', t(...remoteText.subledger.model.totalTaxWithheld))
      break
    case 'pay':
      add('receipt', t(...remoteText.subledger.model.practiceReference))
      money('amount', t(...remoteText.subledger.model.bankPayment))
      break
    case 'asset':
      add('name', t(...remoteText.subledger.model.assetName))
      party(true)
      dept()
      money('amount', t(...remoteText.subledger.model.cost))
      money('residual', t(...remoteText.subledger.model.residual))
      add('months', t(...remoteText.subledger.model.usefulLifeInMonths), 'qty')
      break
    case 'transfer':
      dept()
      break
    case 'receipt':
    case 'sale':
      party(kind === 'receipt')
      add('sku', t(...remoteText.subledger.model.sku))
      add('warehouse', t(...remoteText.subledger.model.warehouse))
      if (kind === 'receipt') {
        add('order', t(...remoteText.subledger.model.purchaseOrder))
        add('ordered', t(...remoteText.subledger.model.unitsOrdered), 'qty')
      }
      add('qty', t(...remoteText.subledger.model.units), 'qty')
      money('amount', kind === 'receipt' ? t(...remoteText.subledger.model.purchaseCost) : t(...remoteText.subledger.model.totalSale))
      break
    case 'return':
      add('qty', t(...remoteText.subledger.model.unitsReturned), 'qty')
      break
    case 'bill':
      party()
      money('amount', t(...remoteText.subledger.model.faceValue))
      add('due', t(...remoteText.subledger.model.maturity), 'date')
      break
    case 'discount':
      money('fee', t(...remoteText.subledger.model.fee))
      money('amount', t(...remoteText.subledger.model.netProceeds))
      break
    case 'endorse':
      add('supplier', t(...remoteText.subledger.model.vendor))
      break
    case 'recover':
    case 'redeem':
      money('amount', t(...remoteText.subledger.model.bankReceipt))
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
