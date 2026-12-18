import type { Locale } from './types'

const en = {
  created: 'Created', revision_created: 'Revision created', validated: 'Validated', imported: 'Imported',
  drafts_saved: 'Drafts saved', reviewed: 'Reviewed', sealed: 'Sealed', exported: 'Exported', preview: 'Recorded',
  unlinked: 'No associated conversation',
  history: 'Execution records', title: 'Execution record', run: 'Reconciliation', audit: 'Activity',
  marker: '{role} · {sequence} · {status} · {time} — open execution record',
  loading: 'Loading execution record…', retry: 'Retry', empty: 'No execution records yet',
  status: 'Status', phase: 'Phase', progress: 'Progress', started: 'Started', finished: 'Finished',
  metrics: 'Results from this execution', events: 'Audit trail', error: 'Failure reason',
  recorded: 'Recorded', queued: 'Queued', running: 'Running', success: 'Succeeded',
  failed: 'Failed', cancelled: 'Cancelled', completed: 'Completed', loadingPhase: 'Loading sources',
  matching: 'Matching', missing: 'This execution record is unavailable',
  invoiceCount: 'Invoices', matchedCount: 'Matched invoices', exceptionCount: 'Exceptions',
  sapGross: 'SAP gross', goldenGross: 'Golden Tax gross', differenceGross: 'Gross difference',
  blockingCount: 'Blocking exceptions', customerCount: 'Customers', detail: 'Recorded details',
  identity: 'Record identifier', snapshot: 'Historical results are shown as recorded at execution time.'
}
export type ExecutionMessage = keyof typeof en
const zh: Record<ExecutionMessage, string> = {
  created: '已创建', revision_created: '已创建修订', validated: '校验通过', imported: '已导入',
  drafts_saved: '草稿已保存', reviewed: '已复核', sealed: '已封账', exported: '已导出', preview: '已记录',
  unlinked: '未关联对话记录',
  history: '执行记录', title: '执行记录详情', run: '销售对账', audit: '操作活动',
  marker: '{role} · 第 {sequence} 次 · {status} · {time} — 打开执行记录',
  loading: '正在加载执行记录…', retry: '重试', empty: '暂无执行记录',
  status: '状态', phase: '阶段', progress: '进度', started: '开始时间', finished: '结束时间',
  metrics: '本次执行结果', events: '审计轨迹', error: '失败原因',
  recorded: '已记录', queued: '排队中', running: '运行中', success: '成功',
  failed: '失败', cancelled: '已取消', completed: '已完成', loadingPhase: '加载源数据',
  matching: '匹配中', missing: '此执行记录不可用',
  invoiceCount: '发票数量', matchedCount: '匹配数量', exceptionCount: '异常数量',
  sapGross: 'SAP 含税金额', goldenGross: '金税含税金额', differenceGross: '含税差额',
  blockingCount: '阻断异常', customerCount: '客户数量', detail: '记录详情',
  identity: '记录标识', snapshot: '历史结果展示该次执行时保存的数据。'
}
const catalogs: Record<Locale, Record<ExecutionMessage, string>> = { 'en-US': en, 'zh-Hans': zh }
export function executionText(locale: Locale, key: ExecutionMessage, values: Record<string, string | number> = {}) {
  return catalogs[locale][key].replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match))
}
export function executionValueLabel(locale: Locale, value: string) {
  if (value === 'loading') return executionText(locale, 'loadingPhase')
  return Object.prototype.hasOwnProperty.call(en, value) ? executionText(locale, value as ExecutionMessage) : value
}
