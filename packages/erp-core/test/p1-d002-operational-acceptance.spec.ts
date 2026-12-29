import { describe, expect, it } from 'vitest'
import {
  ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION,
  buildErpPipelineOperationalAcceptanceReport,
  erpScopeSchema,
} from '../src/index.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-pipeline', organizationId: 'org-pipeline', projectId: 'project-pipeline' })

function action(action: 'configure' | 'start' | 'approve' | 'reject' | 'fail' | 'retry' | 'cancel' | 'next_round', roundId: string, generation: number, attempt: number) {
  return { action, roundId, generation, attempt, observedAt: '2026-12-29T04:00:00.000Z' }
}

function scenario(scenarioId: string, expectedFinalState: 'approved' | 'rejected' | 'cancelled', actions: ReturnType<typeof action>[]) {
  return {
    schemaVersion: ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION,
    scenarioId,
    scope,
    templateRef: 'procurement.quote_to_ledger@1.0.0',
    expectedFinalState,
    actions,
  }
}

describe('P1-D-002 Project Pipeline operational acceptance contract', () => {
  it('records configure, start, approval, rejection, retry, cancellation, and next-round paths', () => {
    const report = buildErpPipelineOperationalAcceptanceReport({
      reportId: 'operational-report-001',
      generatedAt: '2026-12-29T04:00:10.000Z',
      scenarios: [
        scenario('approve-path', 'approved', [action('configure', 'round-1', 1, 1), action('start', 'round-1', 1, 1), action('approve', 'round-1', 1, 1)]),
        scenario('reject-path', 'rejected', [action('configure', 'round-2', 1, 1), action('start', 'round-2', 1, 1), action('reject', 'round-2', 1, 1)]),
        scenario('retry-path', 'approved', [action('configure', 'round-3', 1, 1), action('start', 'round-3', 1, 1), action('fail', 'round-3', 1, 1), action('retry', 'round-3', 1, 2), action('approve', 'round-3', 1, 2)]),
        scenario('cancel-path', 'cancelled', [action('configure', 'round-4', 1, 1), action('start', 'round-4', 1, 1), action('cancel', 'round-4', 1, 1)]),
        scenario('next-round-path', 'approved', [
          action('configure', 'round-5', 1, 1),
          action('start', 'round-5', 1, 1),
          action('reject', 'round-5', 1, 1),
          action('next_round', 'round-6', 2, 1),
          action('start', 'round-6', 2, 1),
          action('approve', 'round-6', 2, 1),
        ]),
      ],
    })

    expect(report.status).toBe('passed')
    expect(report.scenarios).toHaveLength(5)
    expect(report.scenarios.find((item) => item.scenarioId === 'retry-path')).toMatchObject({
      status: 'passed',
      finalState: 'approved',
      steps: expect.arrayContaining([expect.objectContaining({ action: 'retry', attempt: 2, status: 'passed' })]),
    })
    expect(report.scenarios.find((item) => item.scenarioId === 'next-round-path')).toMatchObject({
      rounds: ['round-5', 'round-6'],
      finalState: 'approved',
    })
  })

  it('returns an inspectable failure report for an invalid retry and round identity', () => {
    const report = buildErpPipelineOperationalAcceptanceReport({
      reportId: 'operational-report-002',
      generatedAt: '2026-12-29T04:00:10.000Z',
      scenarios: [scenario('failure-path', 'approved', [
        action('configure', 'round-failure', 1, 1),
        action('start', 'round-failure', 1, 1),
        action('retry', 'round-failure', 1, 2),
        action('approve', 'other-round', 1, 1),
      ])],
    })

    expect(report.status).toBe('blocked')
    expect(report.scenarios[0]).toMatchObject({ status: 'blocked', finalState: 'running' })
    expect(report.scenarios[0].blockers.map((item) => item.code)).toEqual(['invalid_transition', 'round_mismatch', 'expected_state_mismatch'])
    expect(report.scenarios[0].steps).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'retry', status: 'blocked', issueCode: 'invalid_transition' }),
      expect.objectContaining({ action: 'approve', status: 'blocked', issueCode: 'round_mismatch' }),
    ]))
  })
})
