import type { Locale } from './types.js'
import type { Step } from './receivables.js'

export type AuditAction =
  | Step
  | 'establish'
  | 'openingSaved'
  | 'openingActivated'
  | 'account'
  | 'generate'
  | 'save'
  | 'discard'
  | 'correct'
  | 'closing'
  | 'close'
  | 'publish'
  | 'submit'
  | 'approve'
  | 'reject'
  | 'post'

export type Log = {
  period: string
  date: string
  actor: string
  action: AuditAction
  count?: number
  detail: string
}

const labels: Record<Locale, Record<AuditAction, string>> = {
  'zh-CN': {
    establish: '建立账簿',
    openingSaved: '期初已暂存',
    openingActivated: '期初已审核，账簿已启用',
    account: '科目已新增',
    generate: '已生成凭证草稿',
    save: '草稿已保存',
    discard: '手工草稿已取消',
    correct: '已拟冲回、重制两张草稿，请核对重制内容',
    closing: '结转凭证已生成并送审',
    close: '已结账 · 历史分录锁定',
    publish: '三张报表已签发',
    submit: '送审',
    approve: '审核通过',
    reject: '退回',
    post: '已记账',
    assign: '交办应收核对',
    reconcile: '归集应收明细',
    verify: '复核账面依据',
    analyze: '测算回款情景',
    adopt: '同意对账 · 已拟函',
    defer: '暂缓跟进'
  },
  'en-US': {
    establish: 'Book created',
    openingSaved: 'Draft opening saved',
    openingActivated: 'Opening approved · book active',
    account: 'Account added',
    generate: 'Voucher drafts generated',
    save: 'Draft saved',
    discard: 'Manual draft discarded',
    correct: 'Two correction drafts created. Check the replacement.',
    closing: 'Closing voucher submitted for review',
    close: 'Period closed · entries locked',
    publish: 'Three statements published',
    submit: 'Submitted for review',
    approve: 'Approved',
    reject: 'Returned',
    post: 'Posted',
    assign: 'Receivables review assigned',
    reconcile: 'Movements reconciled',
    verify: 'Evidence reviewed',
    analyze: 'Cash scenario prepared',
    adopt: 'Reconciliation draft approved',
    defer: 'Follow-up deferred'
  }
}

/** Render facts in the reader's locale without translating user-entered evidence. */
export function auditLabel(entry: Pick<Log, 'action' | 'count'>, locale: Locale) {
  const label = labels[locale][entry.action]
  const n = entry.count
  if (n === undefined) return label
  return label + ' · ' + n + (locale === 'zh-CN' ? ' 张' : n === 1 ? ' voucher' : ' vouchers')
}
