import { MAX_LINE_FEN } from '../domain/amount.js'
import { decimal, manualAccount } from '../domain/ledger.js'
import type { Book, Entry, Flow, Voucher } from '../domain/types.js'
import type { Copy } from './vouchers.locale'

// The period's creation sequence survives sorting and discarded drafts. Only posting assigns the official number.
export function voucherLabel(v: Voucher, periodId: string, t: Copy) {
  if (v.number) return v.number
  const prefix = periodId + '-'
  const sequence = v.id.startsWith(prefix) ? v.id.slice(prefix.length) : ''
  if (!/^[1-9]\d*$/.test(sequence) || v.status === 'posted') return t.noNumber
  const format = v.status === 'draft' || v.status === 'returned' ? t.draftRef : t.pendingRef
  return format(sequence.padStart(3, '0'))
}

const digits = '零壹贰叁肆伍陆柒捌玖'
const units = ['', '拾', '佰', '仟']
const groups = ['', '万', '亿', '万亿']

/** Spell the exact, nonnegative fen total. Skip empty four-digit groups without losing intervening zeroes. */
export function uppercaseCny(fen: number): string {
  if (!Number.isSafeInteger(fen) || fen < 0) return '—'
  const integer = Math.floor(fen / 100)
  let result = ''
  let gap = false
  const chunks =
    String(integer)
      .padStart(Math.ceil(String(integer).length / 4) * 4, '0')
      .match(/.{4}/g) ?? []
  chunks.forEach((chunk, i) => {
    let significant = false
    for (let j = 0; j < 4; j++) {
      const digit = Number(chunk[j])
      if (!digit) {
        if (result) gap = true
        continue
      }
      if (gap) result += digits[0]
      result += digits[digit] + units[3 - j]
      significant = true
      gap = false
    }
    if (significant) result += groups[chunks.length - i - 1]
  })
  result = (result || digits[0]) + '元'
  const jiao = Math.floor((fen % 100) / 10)
  const remainder = fen % 10
  if (!jiao && !remainder) return result + '整'
  if (jiao) result += digits[jiao] + '角'
  else if (integer) result += digits[0]
  if (remainder) result += digits[remainder] + '分'
  return result
}

export function documentCount(raw: string) {
  const text = raw.normalize('NFKC').trim()
  if (!text) return undefined
  return /^\d{1,4}$/.test(text) ? Number(text) : null
}

/** Compute all replacement lines in one pass over the amounts. Only the row being replaced may be invalid. */
export function balancingAmounts(entries: Entry[]) {
  let net = 0
  let invalid = 0
  const values = entries.map(({ debit, credit }) => {
    if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit) || (debit && credit)) {
      invalid++
      return null
    }
    net += debit - credit
    return debit - credit
  })
  return values.map((value) => {
    if (invalid > (value === null ? 1 : 0)) return null
    const delta = net - (value ?? 0)
    if (!Number.isSafeInteger(net) || !delta || Math.abs(delta) > MAX_LINE_FEN) return null
    return { debit: delta < 0 ? decimal(-delta) : '', credit: delta > 0 ? decimal(delta) : '' }
  })
}

export const MAX_VOUCHER_LINES = 500
export type LineTemplate = {
  key: string
  custom?: boolean
  origin?: string
  summary: string
  entries: Entry[]
}
export function voucherTemplates(book: Book, t: Copy): LineTemplate[] {
  const line = (code: string, flow?: Flow): Entry => ({ code, flow, debit: 0, credit: 0 })
  const templates: LineTemplate[] = [
    ...[...(book.team?.as ? [] : (book.documents?.templates ?? []))].reverse().map((tpl) => ({
      key: tpl.id,
      custom: true,
      origin: tpl.name + ' · v' + tpl.version,
      summary: tpl.summary,
      entries: tpl.entries
    })),
    { key: 'wage', summary: t.wage, entries: [line('5602'), line('2211')] },
    { key: 'payout', summary: t.payout, entries: [line('2211'), line('1002', 'staff')] },
    { key: 'collect', summary: t.collect, entries: [line('1002', 'sales'), line('1122')] },
    { key: 'vendorPayment', summary: t.vendorPayment, entries: [line('2202'), line('1002', 'vendor')] }
  ]
  for (const p of [...book.periods].reverse()) {
    const originals = new Set(p.vouchers.filter((v) => v.corrects).map((v) => v.corrects))
    for (const v of [...p.vouchers].reverse()) {
      if (v.status !== 'posted' || v.kind !== 'regular' || originals.has(v.id)) continue
      templates.push({
        key: p.id + '/' + v.id,
        origin: [p.id, v.number].join(' · '),
        summary: v.summary,
        entries: v.entries
      })
    }
  }
  const available = new Set(book.accounts.filter(manualAccount).map((a) => a.code))
  return templates.filter(
    (tpl) => tpl.entries.length <= MAX_VOUCHER_LINES && tpl.entries.every((e) => available.has(e.code))
  )
}

export function applyTemplate(template: LineTemplate, layoutOnly: boolean) {
  return {
    summary: template.summary,
    entries: template.entries.map((e) =>
      layoutOnly
        ? { code: e.code, flow: e.flow, debit: 0, credit: 0 }
        : { code: e.code, flow: e.flow, debit: e.debit, credit: e.credit, memo: e.memo, aux: e.aux }
    )
  }
}
