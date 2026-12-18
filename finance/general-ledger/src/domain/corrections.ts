import type { Entry, Period, Source, Voucher } from './types.js'

export function reverse(lines: Entry[]) {
  const inverse = {
    sales: 'otherOut',
    vendor: 'otherIn',
    staff: 'otherIn',
    otherIn: 'otherOut',
    otherOut: 'otherIn',
    financeIn: 'financeOut',
    financeOut: 'financeIn',
    investIn: 'investOut',
    investOut: 'investIn',
    transfer: 'transfer'
  } as const
  return lines.map((r) => ({ ...r, debit: r.credit, credit: r.debit, flow: r.flow ? inverse[r.flow] : undefined }))
}

export function canStartCorrection(period: Period, original: Voucher) {
  return (
    period.status === 'open' &&
    original.status === 'posted' &&
    original.kind !== 'closing' &&
    original.kind !== 'reversal' &&
    !period.vouchers.some((v) => v.kind === 'closing' || v.corrects === original.id) &&
    !(original.source && period.sources.some((s) => s.corrects === original.source))
  )
}

export function completePairs(selected: Source[], period: Period) {
  const pairs = new Map<string, Source[]>()
  for (const item of selected) {
    if (item.kind === 'regular') {
      if (item.corrects) return false
      continue
    }
    if (!item.corrects || item.kind === 'closing') return false
    const group = pairs.get(item.corrects) ?? []
    group.push(item)
    pairs.set(item.corrects, group)
  }
  for (const [key, group] of pairs) {
    if (group.length !== 2 || !group.some((s) => s.kind === 'reversal') || !group.some((s) => s.kind === 'replacement'))
      return false
    const original = period.vouchers.find((v) => v.source === key)
    if (
      original &&
      (original.kind === 'closing' ||
        original.kind === 'reversal' ||
        period.vouchers.some((v) => v.corrects === original.id))
    )
      return false
    if (!original && !selected.some((s) => s.id === key && s.kind === 'regular')) return false
  }
  return true
}

// Editing an unposted original invalidates both approvals. Keep the replacement's authored contents.
export function refreshCorrections(period: Period, original: Voucher, actor: string): boolean {
  const group = period.vouchers.filter((v) => v.corrects === original.id)
  if (!group.length) return true
  const mirror = group.find((v) => v.kind === 'reversal')
  if (
    !mirror ||
    group.length !== 2 ||
    !group.some((v) => v.kind === 'replacement') ||
    group.some((v) => v.status === 'posted')
  )
    return false
  mirror.entries = reverse(original.entries)
  mirror.author = actor
  for (const item of group) {
    item.revision++
    item.status = 'draft'
    item.approval = undefined
    item.reviewer = undefined
    item.reason = undefined
  }
  return true
}
