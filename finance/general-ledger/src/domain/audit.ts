import type { CashCommand, Locale } from './types.js'
import type { Step } from './receivables.js'

export type AuditAction =
  | 'payroll'
  | 'controls'
  | 'migration'
  | 'banking'
  | 'documents'
  | 'subledger'
  | 'operations'
  | 'access'
  | CashCommand['type']
  | 'cashUnlinkDiscard'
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
  | 'withdrawReturnedClosing'
  | 'close'
  | 'publish'
  | 'supplementBrief'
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
    payroll: '薪资档案已更新',
    controls: '核算设置已更新',
    migration: '迁移核对已更新',
    banking: '资金对账已更新',
    documents: '凭证资料已更新',
    subledger: '业务子账已更新',
    operations: '账务处理已记录',
    access: '协作授权已更新',
    cashAdd: '已登记日记账',
    cashBatch: '已批量处理日记账',
    cashEdit: '已修改日记账',
    cashDelete: '已删除日记账记录',
    cashGenerate: '日记账已生成凭证草稿',
    cashLink: '已关联日记账与凭证',
    cashUnlink: '已解除日记账关联',
    cashUnlinkDiscard: '已解除关联并撤销日记账生成的凭证草稿',
    establish: '建立账簿',
    openingSaved: '期初已暂存',
    openingActivated: '期初已审核，账簿已启用',
    account: '科目已新增',
    generate: '已生成凭证草稿',
    save: '草稿已保存',
    discard: '手工草稿已取消',
    correct: '已拟冲回、重制两张草稿，请核对重制内容',
    closing: '结转凭证已生成并送审',
    withdrawReturnedClosing: '已撤回退回的结转凭证',
    close: '已结账 · 历史分录锁定',
    publish: '三张报表已签发',
    supplementBrief: '真人补交经营简报已登记',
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
    withdrawReturnedClosing: 'Returned transfer withdrawn',
    payroll: 'Payroll updated',
    controls: 'Reporting settings changed',
    migration: 'Migration updated',
    banking: 'Bank reconciliation updated',
    documents: 'Voucher resources updated',
    subledger: 'Subledger updated',
    operations: 'Ledger operation recorded',
    access: 'Access updated',
    cashAdd: 'Cashbook entries recorded',
    cashBatch: 'Cashbook batch applied',
    cashEdit: 'Cashbook entry updated',
    cashDelete: 'Cashbook entry deleted',
    cashGenerate: 'Cashbook vouchers generated',
    cashLink: 'Cashbook entry linked',
    cashUnlink: 'Cashbook entry unlinked',
    cashUnlinkDiscard: 'Cashbook entry unlinked and generated voucher draft discarded',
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
    supplementBrief: 'Human brief registered',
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
  if (entry.action === 'cashAdd' || entry.action === 'cashBatch')
    return label + ' · ' + n + (locale === 'zh-CN' ? ' 笔' : n === 1 ? ' entry' : ' entries')
  return label + ' · ' + n + (locale === 'zh-CN' ? ' 张' : n === 1 ? ' voucher' : ' vouchers')
}
