import type { Book } from '../domain/types.js'
import type { LedgerPicker } from './platform/ledger-picker.js'

export const prepareVoucherName = 'finance_prepare_voucher'
export const selectLedgerName = 'finance_select_ledger'
export type BoundPicker = ReturnType<LedgerPicker['bindTurn']>

/** A confirmed scope lasts until the next human message, including card resumption. */
export function periodScope(period: string, includesOverview: boolean) {
  return (
    `本轮已确认 ${period}，选账卡、账簿和期间在本轮固定。更改参数或再次选账均不能切换期间。` +
    (includesOverview
      ? '跨月比较请采用所选月 overview 内的 previous（上月）、comparison（余额及占比变化）和 sinceActivation.months（分月数据）。如果已经取得这些结果，可直接回答。'
      : '') +
    '如仍缺其他期间的独立数据，请说明缺口，用户下一条消息可切换月份。'
  )
}

export function scopeConflict(overview: boolean, selectedPeriod?: string, requestedPeriod?: string) {
  const reason =
    selectedPeriod && requestedPeriod && selectedPeriod !== requestedPeriod
      ? periodScope(selectedPeriod, overview)
      : '查询与本轮选定的账簿、期间或版本冲突。请核对当前引用，切换后重新提问。'
  return { ok: false, error: { code: 'SELECTION_CONFLICT', reason, executed: false, selectedPeriod, requestedPeriod } }
}

export async function selectionDenied(check?: () => Promise<boolean>) {
  if (!check) return
  try {
    if (await check()) return
    return { ok: false, error: 'FINANCE_OPERATION_DENIED', executed: false }
  } catch {
    return { ok: false, error: 'FINANCE_APPOINTMENT_INVALID', executed: false }
  }
}

// Both an explicit switch and a query missing its scope use the same server receipt.
// Neither operation can choose from model-supplied candidates.
export async function offerSelection(picker: BoundPicker, candidates: Book[], period?: string, toolCallId?: string) {
  if (!candidates.some((b) => b.active && b.periods.some((p) => p.status !== 'future')))
    return { ok: false, error: 'NO_ACTIVE_BOOK', executed: false }
  try {
    const offer = await picker.issue(period, toolCallId)
    return { ...offer, executed: false, ...(offer.ok ? { status: 'awaiting_selection' } : {}) }
  } catch {
    return {
      ok: false,
      error: 'WIDGET_PUBLICATION_UNKNOWN',
      executed: false,
      next: '请核对当前消息中的选账卡。发布结果未知，请勿重复发卡。'
    }
  }
}

export function selectionWait(receipt: Awaited<ReturnType<BoundPicker['selection']>>) {
  if (receipt?.status === 'cancelled')
    return {
      ok: false,
      status: 'cancelled',
      executed: false,
      reason: 'USER_CANCELLED',
      decision: '用户已取消，未查询账簿。请告知已取消，无需重试、追问或另选账簿。'
    }
  if (receipt?.status === 'pending')
    return { ok: true, executed: false, status: 'awaiting_selection', widgetId: receipt.widgetId }
  return undefined
}
