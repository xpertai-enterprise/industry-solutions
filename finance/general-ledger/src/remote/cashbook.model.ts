import { remoteText, translateRemote } from './remote.locale'
import type { Book, CashCommand, CashInput, Flow, Locale, Period } from '../domain/types.js'
import { decimal, flowNames, parseAmount } from '../domain/ledger.js'
import { cashbook, duplicateCashDocument, validateCashInput } from '../domain/cashbook.js'
import { csv } from './reports.model.js'
import { voucherText } from './vouchers.locale.js'

export type CashSheet = ReturnType<typeof cashbook>
export type Row = CashSheet['rows'][number]
export const cashFlows: Flow[] = [
  'sales',
  'vendor',
  'staff',
  'otherIn',
  'otherOut',
  'investIn',
  'investOut',
  'financeIn',
  'financeOut',
  'transfer'
]
export const flowLabel = (flow: Flow, locale: Locale) => flowNames[flow][locale === 'zh-CN' ? 0 : 1]
export const statusLabel = (row: Row, locale: Locale) =>
  row.voucher ? voucherText[locale][row.voucher.status] : translateRemote(locale, remoteText.cashbook.model.unlinked)
export const voucherNumber = (row: Row, locale: Locale) =>
  row.voucher ? (row.voucher.number ?? translateRemote(locale, remoteText.cashbook.forms.unnumbered)) : ''

type CashBatch = Extract<CashCommand, { type: 'cashBatch' }>
export type BatchField = CashBatch['change']['type']
export const batchLength = { summary: 1000, category: 120, party: 240 }

/** A preview remains tied to the original records even for mirrored transfers. */
export function batchCommand(rows: Row[], field: BatchField, input: string, clearParty = false): CashBatch | null {
  if (!rows.length || rows.length > 500) return null
  const refs: CashBatch['rows'] = []
  const seen = new Set<string>()
  for (const { record, voucher } of rows) {
    if (!record || voucher || record.voucherId || seen.has(record.id)) return null
    seen.add(record.id)
    refs.push({ id: record.id, revision: record.revision })
  }
  if (field === 'delete') return { type: 'cashBatch', rows: refs, change: { type: 'delete' } }
  const clearing = field === 'party' && clearParty
  const value = clearing ? '' : input.trim()
  if ((!value && !clearing) || value.length > batchLength[field] || value.includes('\0')) return null
  if (rows.every((row) => (row[field] ?? '') === value)) return null
  return { type: 'cashBatch', rows: refs, change: { type: field, value } }
}
export function monthBounds(id: string) {
  const [year, month] = id.split('-').map(Number)
  return { from: id + '-01', to: id + '-' + new Date(Date.UTC(year, month, 0)).getUTCDate() }
}
export const defaultFilters = (id: string) => ({ ...monthBounds(id), search: '', status: 'all' })
export type Filters = ReturnType<typeof defaultFilters>
const normalized = (s: string) => s.trim().normalize('NFKC').toUpperCase()

/** Search and status affect totals only. Balances include all activity through the transaction date. */
export function cashView(sheet: CashSheet, filter: Filters, id: string) {
  const dates = monthBounds(id),
    { search, status } = filter
  const from = filter.from || dates.from,
    to = filter.to || dates.to
  const invalid = from > to || from < dates.from || to > dates.to
  const query = normalized(search)
  let opening = sheet.opening,
    closing = sheet.opening,
    income = 0,
    expense = 0
  const rows = sheet.rows.filter((row) => {
    if (invalid || row.date > to) return false
    closing = row.balance
    if (row.date < from) {
      opening = row.balance
      return false
    }
    if (
      (status === 'unlinked' && row.voucher) ||
      (status === 'pending' && (!row.voucher || row.voucher.status === 'posted')) ||
      (status === 'posted' && row.voucher?.status !== 'posted')
    )
      return false
    if (
      query &&
      ![row.number, row.summary, row.category, row.document, row.party, row.aux, row.counter, row.voucher?.number].some(
        (s) => s && normalized(s).includes(query)
      )
    )
      return false
    income += row.income
    expense += row.expense
    return true
  })
  return { rows, from, to, invalid, opening, closing, income, expense, filtered: !!query || status !== 'all' }
}

type PreviewLine = { line: number; input: CashInput; error: string }
type Preview = { error: string; lines: PreviewLine[] }
const columns = {
  'zh-CN': ['日期', '摘要', '收支类别', '往来单位', '收入', '支出', '对方科目', '辅助核算', '现金流项目', '单据号'],
  'en-US': [
    'Date',
    'Summary',
    'Category',
    'Party',
    'Income',
    'Expense',
    'Counter account',
    'Dimension',
    'Cash flow',
    'Document'
  ]
}
export const template = (locale: Locale, example?: string[]) =>
  csv(example ? [columns[locale], example] : [columns[locale]])

/** Quoted CSV including escaped quotes and multiline notes, or tab-separated pasted cells. */
function readRows(text: string): string[][] | null {
  const delimiter = text.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ','
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false
  for (let i = 0; i <= text.length; i++) {
    const ch = i === text.length ? '\n' : text[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (ch === delimiter || ch === '\n' || ch === '\r') {
      row.push(cell.trim())
      cell = ''
      closed = false
      if (ch !== delimiter) {
        if (ch === '\r' && text[i + 1] === '\n') i++
        if (row.length > 1 || row[0]) rows.push(row)
        row = []
        if (rows.length > 501) return rows
      }
    } else if (closed) return null
    else if (ch === '"') {
      if (cell) return null
      quoted = true
    } else cell += ch
  }
  return quoted ? null : rows
}

export const csvLimit = 1024 * 1024
export function previewCsv(text: string, book: Book, period: Period, account: string, locale: Locale): Preview {
  const t = (zh: string, en: string) => translateRemote(locale, [zh, en])
  const error = (error: string): Preview => ({ error, lines: [] })
  if (!text.trim()) return error('')
  if (text.length > csvLimit) return error(t(...remoteText.cashbook.model.splitFilesLargerThan1Mb))
  const rows = readRows(text.replace(/^\uFEFF/, ''))
  if (!rows) return error(t(...remoteText.cashbook.model.invalidCsvQuoting))
  const [header, ...data] = rows
  if (
    !header ||
    !Object.values(columns).some(
      (expected) =>
        expected.length === header.length && expected.every((v, i) => normalized(v) === normalized(header[i]))
    )
  )
    return error(t(...remoteText.cashbook.model.keepTheTemplateHeaderAndColumnOrder))
  if (!data.length || data.length > 500) return error(t(...remoteText.cashbook.model.import1500RecordsPerBatch))
  const lines: PreviewLine[] = []
  const checked: Period = { ...period, cashRecords: [...(period.cashRecords ?? [])] }
  data.forEach((cells, i) => {
    const [date, summary, category, party, inText, outText, counter, aux, flowText, document] = cells
    const income = parseAmount(inText ?? ''),
      expense = parseAmount(outText ?? '')
    const flow = cashFlows.find((f) => [f, ...flowNames[f]].some((x) => normalized(x) === normalized(flowText ?? '')))
    const input: CashInput = {
      account,
      date,
      summary,
      category,
      party: party || undefined,
      counter,
      aux: aux || undefined,
      income: income ?? 0,
      expense: expense ?? 0,
      flow: flow ?? 'otherIn',
      document: document || undefined
    }
    const problem =
      cells.length !== header.length
        ? t(...remoteText.cashbook.model.wrongNumberOfColumns)
        : income === null || expense === null
          ? t(...remoteText.cashbook.model.invalidAmount)
          : !flow
            ? t(...remoteText.cashbook.model.unknownCashFlowItem)
            : validateCashInput(book, period, input, locale) ||
              (duplicateCashDocument(checked, input) ? t(...remoteText.cashbook.model.duplicateDocument) : '')
    lines.push({ line: i + 2, input, error: problem })
    if (!problem) checked.cashRecords?.push({ ...input, id: 'preview-' + i, number: '', revision: 1 })
  })
  return { lines, error: '' }
}

export function cashExport(
  title: string,
  detail: string,
  view: ReturnType<typeof cashView>,
  locale: Locale,
  kind: 'csv' | 'html'
) {
  const t = (zh: string, en: string) => translateRemote(locale, [zh, en])
  const head = [
    t(...remoteText.cashbook.model.no),
    ...columns[locale].slice(0, 6),
    t(...remoteText.cashbook.model.balance),
    ...columns[locale].slice(6),
    t(...remoteText.cashbook.model.voucher),
    t(...remoteText.banking.forms.status)
  ]
  const total = (name: string, balance: number, income: number | string = '', expense: number | string = '') => [
    '',
    '',
    name,
    '',
    '',
    income,
    expense,
    balance,
    '',
    '',
    '',
    '',
    '',
    ''
  ]
  const rows = [
    total(t(...remoteText.cashbook.model.rangeOpening), view.opening),
    ...view.rows.map((r) => [
      r.number,
      r.date,
      r.summary,
      r.category,
      r.party ?? '',
      r.income || '',
      r.expense || '',
      r.balance,
      r.counter,
      r.aux ?? '',
      flowLabel(r.flow, locale),
      r.document ?? '',
      voucherNumber(r, locale),
      statusLabel(r, locale)
    ]),
    total(t(...remoteText.cashbook.model.shownTotalsEndingBalance), view.closing, view.income, view.expense)
  ]
  if (kind === 'csv') return csv([[title], [detail], head, ...rows])
  const safe = (value: string | number) =>
    (typeof value === 'number' ? decimal(value) : value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const cells = (row: (string | number)[]) =>
    '<tr>' + row.map((cell) => '<td>' + safe(cell) + '</td>').join('') + '</tr>'
  return (
    '<!doctype html><html lang="' +
    locale +
    '"><meta charset="utf-8"><title>' +
    safe(title) +
    '</title><style>@page{size:landscape;margin:9mm}body{font:12px system-ui}table{width:100%;border-collapse:collapse;font-size:10px}td{border:1px solid #adb7c0;padding:5px;overflow-wrap:anywhere}tr{break-inside:avoid}thead,tr:last-child{font-weight:bold}td:nth-child(n+6):nth-child(-n+8){text-align:right;white-space:nowrap}</style><h2>' +
    safe(title) +
    '</h2><p>' +
    safe(detail) +
    '</p><table><thead>' +
    cells(head) +
    '</thead><tbody>' +
    rows.map(cells).join('') +
    '</tbody></table></html>'
  )
}
