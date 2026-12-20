import {
  bankFields,
  bankLineSchema,
  type BankField,
  type BankProvider,
  type BankMapping,
  type ImportRow
} from '../domain/banking-model.js'
import { parseAmount } from '../domain/ledger.js'
import type { Locale } from '../domain/types.js'

export const bankHeaders: Record<BankField, [string, string]> = {
  date: ['交易日期', 'Date'],
  transaction: ['交易号', 'Transaction'],
  amount: ['金额', 'Amount'],
  inflow: ['收入', 'Inflow'],
  outflow: ['支出', 'Outflow'],
  direction: ['收支方向', 'Direction'],
  currency: ['币种', 'Currency'],
  rate: ['汇率', 'Rate'],
  rateSource: ['汇率来源', 'Rate source'],
  kind: ['交易类型', 'Type'],
  category: ['收支类别', 'Category'],
  summary: ['摘要', 'Summary']
}
const aliases: Record<BankField, string[]> = {
  date: [
    '日期',
    '记账日期',
    '入账日期',
    '交易时间',
    '创建时间',
    '付款时间',
    '交易成功时间',
    '发生时间',
    '交易创建时间',
    '交易完成时间',
    '交易日期时间',
    'time'
  ],
  transaction: [
    '交易单号',
    '单号',
    '商户单号',
    '交易流水号',
    '流水号',
    '银行流水号',
    '支付宝交易号',
    '微信支付订单号',
    '商户订单号',
    '业务流水号',
    '凭证号',
    '凭证字号',
    'reference',
    'transactionid',
    'id'
  ],
  amount: [
    '交易金额',
    '金额元',
    '金额(元)',
    '发生额',
    '发生金额',
    '交易金额(元)',
    '实收金额',
    '净额',
    '收支金额',
    '交易总金额',
    'value'
  ],
  inflow: ['收入金额', '收入金额(元)', '贷方金额(银行)', '收入(元)', '存入'],
  outflow: ['支出金额', '支出金额(元)', '借方金额(银行)', '支出(元)', '支取'],
  direction: ['收支', '收/支', '收支类型', '资金方向', '借贷标志'],
  currency: ['币别', 'currencycode'],
  rate: ['折算汇率', '兑换汇率', 'fxrate'],
  rateSource: ['汇率依据', '汇率凭据', 'fxsource'],
  kind: ['类型', '交易种类', '业务类型', '交易分类'],
  category: ['分类', '类别', '用途', '费用类型'],
  summary: ['商品', '交易备注', '商品说明', '商品名称', '备注', '交易摘要', '附言', '交易对方', 'description', 'memo']
}
const clean = (s: string) => s.trim().normalize('NFKC').replace(/\s+/g, '').toLowerCase()
const debit = ['借方', '借方金额', '借方发生额', 'debit']
const credit = ['贷方', '贷方金额', '贷方发生额', 'credit']
const references: Record<BankProvider, string[]> = {
  bank: ['交易流水号', '银行流水号'],
  alipay: ['支付宝交易号', '交易订单号'],
  wechat: ['交易单号', '微信支付订单号'],
  wecom: ['企业支付订单号', '微信支付订单号', '交易单号'],
  ledger: ['凭证字号', '凭证号']
}
export function defaultMapping(header: string[], provider: BankProvider = 'bank') {
  const result: BankMapping = {}
  for (const field of bankFields) {
    // A debit in a company's own account increases it. The bank's statement is from the opposite side.
    const priority =
      field === 'transaction'
        ? references[provider]
        : field === 'inflow'
          ? provider === 'ledger'
            ? debit
            : credit
          : field === 'outflow'
            ? provider === 'ledger'
              ? credit
              : debit
            : []
    const keys = [...priority, ...bankHeaders[field], ...aliases[field]].map(clean)
    const name = keys.map((k) => header.find((h) => clean(h) === k)).find(Boolean)
    if (name) result[field] = name
  }
  if (result.amount) {
    delete result.inflow
    delete result.outflow
  }
  return result
}
export const bankFileLimit = 512 * 1024
export function parseFile(input: string) {
  const text = input.replace(/^\uFEFF/, '')
  if (!text.trim() || text.length > bankFileLimit || text.includes('\0')) return null
  const head = text.split(/\r?\n/, 1)[0]
  const sep = head.includes('\t') ? '\t' : head.includes(';') && !head.includes(',') ? ';' : ','
  const rows: { row: number; cells: string[] }[] = []
  let field = '',
    cells: string[] = [],
    quoted = false,
    closed = false,
    row = 1,
    line = 1
  for (let i = 0; i <= text.length; i++) {
    const c = i === text.length ? '\n' : text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += c
        i++
      } else if (c === '"') {
        quoted = false
        closed = true
      } else {
        field += c
        if (c === '\n') line++
      }
    } else if (c === sep || c === '\n' || c === '\r') {
      cells.push(field.trim().replace(/^`/, ''))
      field = ''
      closed = false
      if (c !== sep) {
        if (c === '\r' && text[i + 1] === '\n') i++
        if (cells.some(Boolean)) rows.push({ row, cells })
        if (rows.length > 501) return null
        row = ++line
        cells = []
      }
    } else if (closed) return null
    else if (c === '"') {
      if (field) return null
      quoted = true
    } else field += c
  }
  const header = rows.shift()?.cells
  if (
    quoted ||
    !header?.length ||
    header.some((h) => !h || h.length > 100) ||
    new Set(header).size !== header.length ||
    header.length > 80 ||
    !rows.length
  )
    return null
  return { header, rows }
}
export function enteredAmount(value: string) {
  const raw = value.trim().normalize('NFKC').replace(/[¥￥]/g, '').replace(/^−/, '-')
  if (!raw || /^[-+]$/.test(raw)) return null
  const n = parseAmount(raw.replace(/^[-+]/, ''))
  return n === null ? null : raw.startsWith('-') ? -n : n
}
export function mappedRows(
  file: NonNullable<ReturnType<typeof parseFile>>,
  mapping: BankMapping,
  locale: Locale,
  provider: BankProvider = 'bank'
) {
  const fail = (zh: string, en: string) => ({ error: locale === 'zh-CN' ? zh : en, rows: [] as ImportRow[] })
  const cols = Object.values(mapping).filter(Boolean)
  if (
    new Set(cols).size !== cols.length ||
    !mapping.date ||
    !mapping.transaction ||
    !!mapping.amount === !!(mapping.inflow || mapping.outflow)
  )
    return fail(
      '请指定日期、交易号和金额。金额列与收入支出分列二选一，每列仅映射一次。',
      'Map date and transaction. Use either a signed amount or inflow/outflow columns. Map each column once.'
    )
  const rows: ImportRow[] = []
  for (const { cells, row } of file.rows) {
    const invalid = () =>
      fail(
        '第 ' + row + ' 行有误，请核对列、日期、交易号、币种和金额方向。',
        'Check columns, date, reference, currency and amount direction at row ' + row
      )
    if (cells.length !== file.header.length) return invalid()
    const read = (name: BankField) => cells[file.header.indexOf(mapping[name] ?? '')] ?? ''
    const day = /^(\d{4})[-/.年]?(\d{1,2})[-/.月]?(\d{1,2})日?(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(read('date'))
    if (!day) return invalid()
    const date = [day[1], day[2].padStart(2, '0'), day[3].padStart(2, '0')].join('-')
    const currency = read('currency').toUpperCase()
    const direction = clean(read('direction'))
    let amount = enteredAmount(read('amount'))
    if (!mapping.amount) {
      const incoming = enteredAmount(read('inflow') || '0'),
        outgoing = enteredAmount(read('outflow') || '0')
      if (incoming === null || outgoing === null || incoming < 0 || outgoing < 0 || !!incoming === !!outgoing)
        return invalid()
      amount = incoming - outgoing
    }
    if (!amount) return invalid()
    if (direction) {
      const incoming = [
        '收入',
        '收',
        '入',
        '收款',
        '入账',
        'in',
        'inflow',
        ...(provider === 'ledger' ? ['借', ...debit] : ['贷', ...credit])
      ].includes(direction)
      const outgoing = [
        '支出',
        '支',
        '出',
        '付款',
        '出账',
        'out',
        'outflow',
        ...(provider === 'ledger' ? ['贷', ...credit] : ['借', ...debit])
      ].includes(direction)
      if ((!incoming && !outgoing) || (incoming && amount < 0) || (outgoing && amount > 0 && !mapping.amount))
        return invalid()
      if (outgoing) amount = -Math.abs(amount)
    }
    const raw = read('kind')
    const kind = /冲正|冲销|reversal/i.test(raw)
      ? 'reversal'
      : /退款|退回|refund/i.test(raw)
        ? 'refund'
        : /手续费|服务费|fee/i.test(raw)
          ? 'fee'
          : 'normal'
    const parsed = bankLineSchema.safeParse({
      ...(read('rate') || read('rateSource') ? { fx: { rate: read('rate'), source: read('rateSource') } } : {}),
      row,
      date,
      transaction: read('transaction'),
      summary: read('summary'),
      category: read('category') || raw || undefined,
      amount,
      currency: ['', '人民币', '人民币元', 'RMB', '元'].includes(currency) ? 'CNY' : currency,
      kind
    })
    if (!parsed.success) return invalid()
    rows.push(parsed.data)
  }
  return { rows, error: '' }
}
export function exampleStatement(period: string, locale: Locale) {
  const h =
    locale === 'zh-CN' ? '交易日期,交易号,金额,币种,交易类型,摘要' : 'Date,Transaction,Amount,Currency,Type,Summary'
  const sample = locale === 'zh-CN' ? '模拟收款' : 'Practice receipt'
  return [h, period + '-20,T001,2000.00,CNY,normal,' + sample, period + '-20,T002,1500.00,CNY,normal,' + sample].join(
    '\n'
  )
}
