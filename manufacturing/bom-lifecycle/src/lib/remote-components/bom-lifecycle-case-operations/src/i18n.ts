export type Locale = 'zh-Hans' | 'en-US'
const messages = {
  'zh-Hans': {
    title: 'Case 运营管理', subtitle: '组织范围内的 Case、SLA、责任队列、告警与运营审计。', refresh: '刷新投影', export: '导出 CSV', search: '搜索 Case 编号、标题、客户或产品族', all: '全部',
    status: '运营状态', priority: '优先级', sla: 'SLA', active: '进行中', paused: '已暂停', cancelled: '已取消', completed: '已完成', archived: '已归档',
    low: '低', normal: '普通', high: '高', critical: '紧急', dueSoon: '临期', overdue: '超时', blocked: '阻断', cases: 'Case', alerts: '告警', projection: '投影', lastProjected: '最后投影', pendingEvents: '待处理事件', historical: '回溯估算', exact: '精确', projectionFailed: '投影降级', projectionError: '投影失败原因',
    caseNo: 'Case 编号与标题', typeTemplate: '类型 / 模板', customerProduct: '客户 / 产品族', operational: '运营状态', priorityTags: '优先级 / 标签', current: '当前泳道 / 节点', queue: '责任队列', risk: 'SLA / 阻断', promised: '承诺完成', age: 'Case 年龄', activity: '最近活动', empty: '没有符合条件的 Case。', loading: '正在读取运营投影…',
    detail: 'Case 运营详情', overview: '总览', lanes: '泳道 SLA', nodes: '节点 SLA', executions: 'Agent 执行', audit: '运营审计', close: '关闭', save: '保存运营信息', pause: '暂停', resume: '恢复', cancel: '取消 Case', archive: '归档', confirm: '确认执行', confirmDescription: '该动作会改变 Case 的运营状态并写入审计，但不会删除或修改领域制品。', reason: '原因', summary: '运营摘要', tags: '标签（逗号分隔）', promisedAt: '承诺完成时间',
    readyAt: 'Ready 时间', responseDue: '响应截止', completionDue: '完成截止', slaState: 'SLA 状态', lane: '泳道', node: '节点', executionAgent: '执行 Agent', changeSummary: '变更说明', actor: '操作者', time: '时间', error: '操作失败', success: '操作成功',
    firstPage: '首页', previous: '上一页', next: '下一页', page: '页', selected: '已选择', bulk: '批量更新低风险字段', noAlerts: '当前没有运营告警。', openAlerts: '查看告警', takeover: '接管泳道', returnLane: '归还泳道', retry: '重试执行', external: '登记外部完成', waitingVerification: '待业务核验'
  },
  'en-US': {
    title: 'Case Operations', subtitle: 'Organization-scoped Cases, SLA, queues, alerts and operational audit.', refresh: 'Refresh projection', export: 'Export CSV', search: 'Search Case, title, customer or product family', all: 'All',
    status: 'Status', priority: 'Priority', sla: 'SLA', active: 'Active', paused: 'Paused', cancelled: 'Cancelled', completed: 'Completed', archived: 'Archived',
    low: 'Low', normal: 'Normal', high: 'High', critical: 'Critical', dueSoon: 'Due soon', overdue: 'Overdue', blocked: 'Blocked', cases: 'Cases', alerts: 'Alerts', projection: 'Projection', lastProjected: 'Last projected', pendingEvents: 'Pending events', historical: 'Historical estimate', exact: 'Exact', projectionFailed: 'Projection degraded', projectionError: 'Projection failure reason',
    caseNo: 'Case and title', typeTemplate: 'Type / template', customerProduct: 'Customer / product', operational: 'Operations', priorityTags: 'Priority / tags', current: 'Current lane / node', queue: 'Queue', risk: 'SLA / blockers', promised: 'Promised completion', age: 'Case age', activity: 'Last activity', empty: 'No Cases match the filters.', loading: 'Loading operations projection…',
    detail: 'Case operations detail', overview: 'Overview', lanes: 'Lane SLA', nodes: 'Node SLA', executions: 'Agent executions', audit: 'Operations audit', close: 'Close', save: 'Save operations metadata', pause: 'Pause', resume: 'Resume', cancel: 'Cancel Case', archive: 'Archive', confirm: 'Confirm', confirmDescription: 'This changes operational state and writes audit without deleting or mutating domain artifacts.', reason: 'Reason', summary: 'Operations summary', tags: 'Tags (comma-separated)', promisedAt: 'Promised completion',
    readyAt: 'Ready at', responseDue: 'Response due', completionDue: 'Completion due', slaState: 'SLA state', lane: 'Lane', node: 'Node', executionAgent: 'Execution Agent', changeSummary: 'Change summary', actor: 'Actor', time: 'Time', error: 'Action failed', success: 'Action succeeded',
    firstPage: 'First', previous: 'Previous', next: 'Next', page: 'Page', selected: 'selected', bulk: 'Bulk update low-risk fields', noAlerts: 'No operational alerts.', openAlerts: 'View alerts', takeover: 'Take over lane', returnLane: 'Return lane', retry: 'Retry execution', external: 'Record external completion', waitingVerification: 'Pending verification'
  }
} as const
export type MessageKey = keyof typeof messages['zh-Hans']
export function normalizeLocale(value: unknown): Locale { return typeof value === 'string' && value.toLowerCase().startsWith('en') ? 'en-US' : 'zh-Hans' }
export function createI18n(locale: Locale) { return { locale, t: (key: MessageKey) => messages[locale][key], date: (value: unknown) => value ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(String(value))) : '—' } }
