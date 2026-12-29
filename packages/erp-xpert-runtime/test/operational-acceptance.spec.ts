import { describe, expect, it } from 'vitest'
import { ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION, erpScopeSchema } from '@xpert-ai/erp-core'
import { ErpProjectPipelineOperationalAcceptance } from '../src/operational-acceptance.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-runtime-pipeline', organizationId: 'org-runtime-pipeline', projectId: 'project-runtime-pipeline' })

describe('ERP Xpert runtime operational acceptance', () => {
  it('runs the platform acceptance fixture through the runtime facade', () => {
    const report = new ErpProjectPipelineOperationalAcceptance().evaluate({
      reportId: 'runtime-operational-report-001',
      generatedAt: '2026-12-29T04:10:00.000Z',
      scenarios: [{
        schemaVersion: ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION,
        scenarioId: 'runtime-cancel-path',
        scope,
        templateRef: 'procurement.quote_to_ledger@1.0.0',
        expectedFinalState: 'cancelled',
        actions: [
          { action: 'configure', roundId: 'runtime-round-1', generation: 1, attempt: 1, observedAt: '2026-12-29T04:10:00.000Z' },
          { action: 'start', roundId: 'runtime-round-1', generation: 1, attempt: 1, observedAt: '2026-12-29T04:10:01.000Z' },
          { action: 'cancel', roundId: 'runtime-round-1', generation: 1, attempt: 1, observedAt: '2026-12-29T04:10:02.000Z' },
        ],
      }],
    })

    expect(report).toMatchObject({ status: 'passed', scenarios: [{ status: 'passed', finalState: 'cancelled' }] })
  })
})
