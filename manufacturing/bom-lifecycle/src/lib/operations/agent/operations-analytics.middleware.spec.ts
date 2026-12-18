jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined }
}))

jest.mock('../application/case-operations.service', () => ({ CaseOperationsService: class {} }))
jest.mock('../application/operations-analytics-query.service', () => ({ OperationsAnalyticsQueryService: class {} }))

jest.mock('../../agent/core/define-agent-tool', () => ({
  defineAgentTool: (handler: unknown, fields: { name: string }) => ({ ...fields, handler })
}))

import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import { BOM_OPERATIONS_ANALYTICS_TOOL_NAMES } from '../../constants'
import { OperationsAnalyticsMiddleware } from './operations-analytics.middleware'

describe('OperationsAnalyticsMiddleware', () => {
  const operations = { dashboard: jest.fn(), list: jest.fn() }
  const analytics = { query: jest.fn() }
  const middleware = new OperationsAnalyticsMiddleware(operations as never, analytics as never)

  it('exposes the exact read-only conversational analytics tool set only to the analyst', () => {
    const result = middleware.createMiddleware(undefined, {
      agentKey: BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst,
      organizationId: 'organization-1'
    } as IAgentMiddlewareContext)
    if (result instanceof Promise) throw new Error('Expected synchronous middleware construction')
    expect((result.tools ?? []).map((tool) => tool.name)).toEqual(BOM_OPERATIONS_ANALYTICS_TOOL_NAMES)

    const unauthorized = middleware.createMiddleware(undefined, {
      agentKey: BOM_LIFECYCLE_AGENT_KEYS.orchestrator,
      organizationId: 'organization-1'
    } as IAgentMiddlewareContext)
    if (unauthorized instanceof Promise) throw new Error('Expected synchronous middleware construction')
    expect(unauthorized.tools).toEqual([])
  })

  it('provides defaults for common chat questions and validates custom ranges', () => {
    const result = middleware.createMiddleware(undefined, {
      agentKey: BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst,
      organizationId: 'organization-1'
    } as IAgentMiddlewareContext)
    if (result instanceof Promise) throw new Error('Expected synchronous middleware construction')
    const tool = result.tools?.find((candidate) => candidate.name === 'bom_lifecycle_operations_query_common_metrics')
    const defaults = tool?.schema.safeParse({})
    expect(defaults?.success).toBe(true)
    if (defaults?.success) {
      expect(defaults.data.rangePreset).toBe('last_30_days')
      expect(defaults.data.includeComparison).toBe(true)
      expect(defaults.data.metricGroups).toContain('case_status')
      expect(defaults.data.metricGroups).toContain('sla')
    }
    expect(tool?.schema.safeParse({ rangePreset: 'custom' }).success).toBe(false)
    expect(tool?.schema.safeParse({
      rangePreset: 'custom',
      from: '2026-08-01T00:00:00.000Z',
      to: '2026-08-02T00:00:00.000Z'
    }).success).toBe(true)
  })
})
