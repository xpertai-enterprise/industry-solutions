export type Locale = 'zh-Hans' | 'en-US'

const messages = {
  'zh-Hans': {
    title: '流程运营驾驶舱', subtitle: '组织级只读指标、口径解释与 Case 下钻。', refresh: '刷新数据', export: '导出 CSV', applyFilters: '应用筛选',
    balanced: '平衡运营驾驶舱', efficiency: '流程效率分析', outcome: '业务结果分析', active: '活跃 Case', paused: '暂停 Case',
    blocked: '阻断 Case', externalWaiting: '外部等待', completed: '完成 Case', dueSoon: '临期', overdue: '超时',
    trend: '新增与完成趋势', trendDescription: '对比选定周期内每天新增和完成的 Case。', sla: 'SLA 达成', slaDescription: '柱形表示达成率，折线表示临期与超时数量。',
    cycle: '端到端周期', cycleDescription: '对比总周期与剔除外部等待后的可控工作周期。', backlog: '积压年龄', backlogDescription: '当前活跃 Case 按存续时间分布。',
    laneRisk: '泳道负荷与风险', laneRiskDescription: '按泳道比较活跃、临期和超时工作量。', bottleneck: '节点瓶颈热力图', bottleneckDescription: '颜色越深表示负荷、阻断、超时或耗时越高。',
    funnel: '模板流程漏斗', funnelDescription: '各节点到达、完成和转化情况。', blockers: '阻断原因', blockersDescription: '当前阻断原因的构成分布。',
    agent: 'Agent 执行质量', agentDescription: 'Agent 执行成功、失败、中断及重试情况。', highRisk: '高风险 Case', highRiskDescription: '按超时、阻断和临期数量识别优先关注对象。',
    externalWaitRatio: '外部等待占比', externalWaitDescription: '外部等待时间占节点总周期的比例。', median: '中位数', p90: 'P90', total: '总周期', controllable: '可控工作周期',
    from: '开始日期', to: '结束日期', empty: '暂无数据', loading: '正在读取运营指标…', drilldown: '指标下钻 Case', close: '关闭',
    caseNo: 'Case 编号', status: '状态', queue: '责任队列', risk: '风险', age: '年龄', historical: '回溯估算',
    plannedMetrics: '规划指标', dataGaps: '数据缺口', noSimulation: '该页签不展示模拟数据；仅列出后续指标和当前数据缺口。',
    projection: '最后投影', pending: '待处理事件', table: '数据表', chart: '图表', displayMode: '显示方式', caseType: 'Case 类型',
    template: '流程模板', customer: '客户', product: '产品族', priority: '优先级', date: '日期', created: '新增', node: '节点', lane: '泳道',
    scope: '范围', achievementRate: '达成率', statistic: '统计口径', ageBucket: '年龄区间', caseCount: 'Case 数', reached: '到达', conversionRate: '转化率',
    reason: '原因', count: '数量', ratio: '占比', succeeded: '成功', failed: '失败', interrupted: '中断', retried: '重试', successRate: '成功率', unknown: '未知',
    'filter.all': '全部', 'filter.sales_inquiry': '销售征询', 'filter.bom': 'BOM Case', 'filter.low': '低', 'filter.normal': '普通', 'filter.high': '高', 'filter.critical': '紧急'
  },
  'en-US': {
    title: 'Operations Dashboard', subtitle: 'Organization-scoped read-only metrics, definitions and Case drilldowns.', refresh: 'Refresh data', export: 'Export CSV', applyFilters: 'Apply filters',
    balanced: 'Balanced operations', efficiency: 'Process efficiency', outcome: 'Business outcomes', active: 'Active Cases', paused: 'Paused Cases',
    blocked: 'Blocked Cases', externalWaiting: 'External waiting', completed: 'Completed Cases', dueSoon: 'Due soon', overdue: 'Overdue',
    trend: 'Created and completed trend', trendDescription: 'Daily created and completed Cases in the selected period.', sla: 'SLA achievement', slaDescription: 'Bars show achievement rate; lines show due-soon and overdue counts.',
    cycle: 'End-to-end cycle', cycleDescription: 'Compares total cycle time with controllable time excluding external waits.', backlog: 'Backlog age', backlogDescription: 'Current active Cases grouped by age.',
    laneRisk: 'Lane load and risk', laneRiskDescription: 'Compares active, due-soon and overdue workload by lane.', bottleneck: 'Node bottleneck heatmap', bottleneckDescription: 'Darker cells indicate higher load, blockers, overdue work or duration.',
    funnel: 'Template funnel', funnelDescription: 'Node reach, completion and conversion across templates.', blockers: 'Blocker reasons', blockersDescription: 'Composition of current blocker reasons.',
    agent: 'Agent execution quality', agentDescription: 'Succeeded, failed, interrupted and retried Agent executions.', highRisk: 'High-risk Cases', highRiskDescription: 'Prioritizes Cases by overdue, blocked and due-soon counts.',
    externalWaitRatio: 'External wait ratio', externalWaitDescription: 'External waiting time as a share of total node cycle time.', median: 'Median', p90: 'P90', total: 'Total cycle', controllable: 'Controllable work cycle',
    from: 'From', to: 'To', empty: 'No data', loading: 'Loading operations metrics…', drilldown: 'Metric Case drilldown', close: 'Close',
    caseNo: 'Case', status: 'Status', queue: 'Queue', risk: 'Risk', age: 'Age', historical: 'Historical estimate', plannedMetrics: 'Planned metrics',
    dataGaps: 'Data gaps', noSimulation: 'This tab shows no simulated data; it lists future metrics and current data gaps only.', projection: 'Last projected', pending: 'Pending events',
    table: 'Data table', chart: 'Chart', displayMode: 'Display mode', caseType: 'Case type', template: 'Flow template', customer: 'Customer', product: 'Product family', priority: 'Priority',
    date: 'Date', created: 'Created', node: 'Node', lane: 'Lane', scope: 'Scope', achievementRate: 'Achievement rate', statistic: 'Statistic', ageBucket: 'Age bucket', caseCount: 'Cases', reached: 'Reached',
    conversionRate: 'Conversion rate', reason: 'Reason', count: 'Count', ratio: 'Ratio', succeeded: 'Succeeded', failed: 'Failed', interrupted: 'Interrupted', retried: 'Retried', successRate: 'Success rate', unknown: 'Unknown',
    'filter.all': 'All', 'filter.sales_inquiry': 'Sales inquiry', 'filter.bom': 'BOM Case', 'filter.low': 'Low', 'filter.normal': 'Normal', 'filter.high': 'High', 'filter.critical': 'Critical'
  }
} as const

export type MessageKey = keyof typeof messages['zh-Hans'] | 'vsPrevious'
export function normalizeLocale(value: unknown): Locale { return typeof value === 'string' && value.toLowerCase().startsWith('en') ? 'en-US' : 'zh-Hans' }
export function createI18n(locale: Locale) {
  return {
    locale,
    t: (key: MessageKey) => key === 'vsPrevious' ? (locale === 'zh-Hans' ? '较前一周期' : 'vs previous period') : messages[locale][key],
    date: (value: unknown) => value ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(String(value))) : '—',
    number: (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
  }
}
