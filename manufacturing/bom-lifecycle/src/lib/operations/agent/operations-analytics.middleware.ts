import { OPERATIONS_ANALYTICS_ICON as ICON } from '../../ui/module-icons'
import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { AgentMiddlewareStrategy, type AgentMiddleware, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy, type PromiseOrValue } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import { defineAgentTool } from '../../agent/core/define-agent-tool'
import { withAppRoleGuard } from '../../agent/core/app-role-guard'
import { lifecycleToolFields, scopeFromContext } from '../../agent/core/lifecycle-middleware.shared'
import { BOM_OPERATIONS_ANALYTICS_FEATURE, BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME, BOM_OPERATIONS_ANALYTICS_TOOL_NAMES } from '../../constants'
import { CaseOperationsService } from '../application/case-operations.service'
import { OperationsAnalyticsQueryService } from '../application/operations-analytics-query.service'

const dashboardSchema = z.object({
  from: z.string().datetime(), to: z.string().datetime(),
  caseType: z.enum(['sales_inquiry', 'bom']).optional(), templateKey: z.string().trim().max(120).optional(),
  customerCode: z.string().trim().max(120).optional(), productFamily: z.string().trim().max(160).optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional(), queue: z.string().trim().max(160).optional()
}).strict()
const drilldownSchema = dashboardSchema.extend({
  metricKey: z.enum(['active', 'paused', 'blocked', 'external_waiting', 'completed', 'due_soon', 'overdue', 'lane_risk', 'node_bottleneck', 'high_risk']),
  dimensionValue: z.string().trim().max(160).optional(), page: z.number().int().min(1).max(10_000).default(1), pageSize: z.number().int().min(1).max(200).default(50)
}).strict()
const commonMetricGroups = [
  'case_status', 'case_trend', 'sla', 'cycle_time', 'backlog', 'lane_risk',
  'node_bottleneck', 'flow_funnel', 'blockers', 'external_wait', 'agent_execution', 'high_risk_cases'
] as const
const defaultMetricGroups = [
  'case_status', 'sla', 'cycle_time', 'lane_risk', 'node_bottleneck', 'blockers',
  'external_wait', 'agent_execution', 'high_risk_cases'
] satisfies Array<(typeof commonMetricGroups)[number]>
const commonMetricsSchema = z.object({
  rangePreset: z.enum(['today', 'last_7_days', 'last_30_days', 'last_90_days', 'this_month', 'previous_month', 'custom'])
    .default('last_30_days')
    .describe('Business time range in Asia/Shanghai. Use custom only when both from and to are known.'),
  from: z.string().datetime().optional().describe('Required only for custom range.'),
  to: z.string().datetime().optional().describe('Required only for custom range.'),
  metricGroups: z.array(z.enum(commonMetricGroups)).min(1).max(commonMetricGroups.length).default(defaultMetricGroups)
    .describe('Return only the metric groups needed to answer the user; use the defaults for a general health summary.'),
  includeComparison: z.boolean().default(true).describe('Compare with the immediately preceding period of equal duration.'),
  topN: z.number().int().min(1).max(20).default(5),
  caseType: z.enum(['sales_inquiry', 'bom']).optional(),
  templateKey: z.string().trim().max(120).optional(),
  customerCode: z.string().trim().max(120).optional(),
  productFamily: z.string().trim().max(160).optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional(),
  queue: z.string().trim().max(160).optional()
}).strict().superRefine((input, refinement) => {
  if (input.rangePreset === 'custom' && (!input.from || !input.to)) {
    refinement.addIssue({ code: z.ZodIssueCode.custom, message: 'custom range requires both from and to', path: ['from'] })
  }
})

@Injectable()
@AgentMiddlewareStrategy(BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME)
export class OperationsAnalyticsMiddleware implements IAgentMiddlewareStrategy {
  constructor(
    private readonly operations: CaseOperationsService,
    private readonly analytics: OperationsAnalyticsQueryService
  ) {}
  meta: TAgentMiddlewareMeta = {
    name: BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME,
    label: { en_US: 'Operations Analytics', zh_Hans: '流程运营分析' },
    description: { en_US: 'Read-only organization-scoped metrics, explanations and drilldowns.', zh_Hans: '只读的组织级运营指标、解释与下钻。' },
    icon: ICON,
    features: [BOM_OPERATIONS_ANALYTICS_FEATURE]
  }
  getToolNames(_options?: unknown): readonly string[] {
    return BOM_OPERATIONS_ANALYTICS_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    if (context.agentKey !== BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst) return { name: BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME, tools: [] }
    const scope = scopeFromContext(context)
    const tools: NonNullable<AgentMiddleware['tools']> = [
      defineAgentTool(
        async (input: z.infer<typeof commonMetricsSchema>) => JSON.stringify(await this.analytics.query(scope, input)),
        lifecycleToolFields(
          'operations_query_common_metrics',
          'Primary conversational read tool for common organization-scoped operations metrics. Use it for natural-language questions about Case status, trends, SLA, cycle time, backlog, lane risk, bottlenecks, funnel, blockers, external waiting, Agent execution quality, or high-risk Cases. Prefer a preset time range, request only relevant metricGroups, and report the returned range, filters, comparison deltas, and dataQuality without inventing unavailable values.',
          commonMetricsSchema
        )
      ),
      defineAgentTool(async (input: z.infer<typeof dashboardSchema>) => JSON.stringify(await this.operations.dashboard(scope, { ...input, page: 1, pageSize: 10_000 })), lifecycleToolFields('operations_get_dashboard', 'Read the balanced operations dashboard using governed metric definitions.', dashboardSchema)),
      defineAgentTool(async (input: z.infer<typeof drilldownSchema>) => JSON.stringify(await this.operations.list(scope, {
        ...input,
        operationalStatus: ['active', 'paused', 'completed'].includes(input.metricKey) ? input.metricKey : undefined,
        blocked: input.metricKey === 'blocked' ? true : undefined,
        sla: input.metricKey === 'due_soon' || input.metricKey === 'overdue' ? input.metricKey : undefined
      })), lifecycleToolFields('operations_metric_drilldown', 'Read a Case list that exactly matches a selected operations metric condition.', drilldownSchema))
    ]
    return withAppRoleGuard({ name: BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME, tools }, context, ['operations_executive_analyst'], BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME)
  }
}
