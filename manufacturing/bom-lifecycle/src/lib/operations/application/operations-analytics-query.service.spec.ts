jest.mock('./case-operations.service', () => ({ CaseOperationsService: class {} }))

import type { LifecycleScope } from '../../domain/types'
import type { CaseOperationsRow, OperationsDashboardProjection } from '../domain/operations.types'
import { OperationsAnalyticsQueryService, resolveMetricRange } from './operations-analytics-query.service'

describe('OperationsAnalyticsQueryService', () => {
  const scope = { organizationId: 'organization-1' } satisfies LifecycleScope

  it('resolves conversational time presets in Asia/Shanghai', () => {
    expect(resolveMetricRange('today', '2026-08-27T06:30:00.000Z')).toEqual({
      from: '2026-08-26T16:00:00.000Z',
      to: '2026-08-27T06:30:00.000Z'
    })
    expect(resolveMetricRange('this_month', '2026-08-27T06:30:00.000Z').from).toBe('2026-07-31T16:00:00.000Z')
    expect(resolveMetricRange('previous_month', '2026-08-27T06:30:00.000Z')).toEqual({
      from: '2026-06-30T16:00:00.000Z',
      to: '2026-07-31T16:00:00.000Z'
    })
  })

  it('rejects incomplete, inverted and overlong custom ranges', () => {
    expect(() => resolveMetricRange('custom')).toThrow('operations_invalid_metric_range')
    expect(() => resolveMetricRange('custom', undefined, '2026-08-02T00:00:00.000Z', '2026-08-01T00:00:00.000Z')).toThrow('operations_invalid_metric_range')
    expect(() => resolveMetricRange('custom', undefined, '2025-01-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z')).toThrow('operations_invalid_metric_range')
  })

  it('returns only requested common metrics with a compact previous-period comparison', async () => {
    const current = dashboard('2026-07-28T06:30:00.000Z', '2026-08-27T06:30:00.000Z', {
      active: 12, completed: 8, blocked: 3, overdue: 2
    })
    const previous = dashboard(current.range.comparisonFrom, current.range.comparisonTo, {
      active: 10, completed: 5, blocked: 4, overdue: 1
    })
    const operations = { dashboard: jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(previous) }
    const service = new OperationsAnalyticsQueryService(operations as never)

    const result = await service.query(scope, {
      rangePreset: 'last_30_days',
      asOf: '2026-08-27T06:30:00.000Z',
      metricGroups: ['case_status', 'sla', 'lane_risk', 'high_risk_cases'],
      includeComparison: true,
      topN: 1,
      caseType: 'bom'
    })

    expect(operations.dashboard).toHaveBeenCalledTimes(2)
    expect(operations.dashboard).toHaveBeenNthCalledWith(1, scope, expect.objectContaining({
      caseType: 'bom', from: '2026-07-28T06:30:00.000Z', to: '2026-08-27T06:30:00.000Z'
    }))
    expect(result.current).toEqual(expect.objectContaining({
      caseStatus: expect.objectContaining({ active: 12, completed: 8 }),
      sla: current.sla,
      laneRisk: [current.laneRisk[1]],
      highRiskCases: [expect.objectContaining({ caseNo: 'CASE-001' })]
    }))
    expect(result.current).not.toHaveProperty('caseTrend')
    expect(result.current).not.toHaveProperty('agentExecution')
    expect(result.comparison?.deltas).toEqual(expect.objectContaining({
      activeCases: 2,
      completedCases: 3,
      blockedCases: -1,
      overdueItems: 1,
      nodeSlaRatePoints: 10
    }))
    expect(result.dataQuality.calculationMode).toBe('mixed_historical_estimate')
  })
})

function dashboard(from: string, to: string, summary: Record<string, number>): OperationsDashboardProjection {
  const duration = new Date(to).getTime() - new Date(from).getTime()
  return {
    range: {
      from,
      to,
      comparisonFrom: new Date(new Date(from).getTime() - duration).toISOString(),
      comparisonTo: from
    },
    projection: {
      lastProjectedAt: '2026-08-27T06:31:00.000Z',
      pendingEventCount: 0,
      failedEventCount: 0,
      caseCount: 20,
      coverageStartedAt: '2026-08-01T00:00:00.000Z',
      calendarKey: 'cn-standard-work-calendar@1',
      slaPolicyKey: 'bom-lifecycle-node-sla@1'
    },
    summary: { active: 0, paused: 0, blocked: 0, externalWaiting: 0, completed: 0, dueSoon: 0, overdue: 0, ...summary },
    comparisonSummary: {},
    summaryDelta: {},
    caseTrend: [{ date: to.slice(0, 10), created: 2, completed: 1 }],
    sla: [
      { scope: 'node', achieved: summary.active ?? 0, dueSoon: 0, overdue: summary.overdue ?? 0, total: 10, rate: summary.active === 12 ? 90 : 80 },
      { scope: 'lane', achieved: 8, dueSoon: 1, overdue: 1, total: 10, rate: 80 }
    ],
    cycleTime: { totalMedianMinutes: 480, totalP90Minutes: 960, controllableMedianMinutes: 360, controllableP90Minutes: 720 },
    backlogAge: [{ bucket: '0–1天', count: 3 }],
    laneRisk: [
      { laneKey: 'inquiry', active: 4, dueSoon: 0, overdue: 0 },
      { laneKey: 'bom-engineering', active: 2, dueSoon: 1, overdue: 1 }
    ],
    nodeHeatmap: [{ nodeKey: 'technical-bom-draft', active: 2, blocked: 1, overdue: 1, medianMinutes: 500 }],
    funnel: [{ nodeKey: 'source-package', reached: 10, completed: 9, conversionRate: 90 }],
    blockerReasons: [{ reason: 'missing_pbom', count: 2 }],
    externalWaitRatio: 12.5,
    agentExecution: { succeeded: 8, failed: 2, interrupted: 0, retried: 1, successRate: 80 },
    highRiskCases: [caseRow()],
    placeholders: {
      processEfficiency: { metrics: [], gaps: [] },
      businessOutcome: { metrics: [], gaps: [] }
    }
  }
}

function caseRow(): CaseOperationsRow {
  return {
    caseId: '11111111-1111-4111-8111-111111111111',
    caseNo: 'CASE-001',
    title: '电驱总成 BOM Case',
    caseType: 'bom',
    flowTemplateKey: 'full_lifecycle',
    flowTemplateVersion: 3,
    operationalStatus: 'active',
    priority: 'high',
    tags: [],
    currentLaneKey: 'bom-engineering',
    currentNodeKey: 'technical-bom-draft',
    responsibleAssistantQueue: 'bom-lifecycle-bom-engineer',
    dueSoonCount: 1,
    overdueCount: 1,
    blockerCount: 1,
    externalWaitingCount: 0,
    ageMinutes: 1_200,
    createdAt: '2026-08-26T00:00:00.000Z',
    lastActivityAt: '2026-08-27T00:00:00.000Z',
    revision: 1,
    historicalEstimate: false,
    projectionStatus: 'applied'
  }
}
