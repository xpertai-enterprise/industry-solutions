jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import type { EvolutionChangeEvaluation } from '@xpert-ai/contracts'
import { presentChecks } from './check-presentation'
import { DocumentBomArtifactEntity } from '../runtime/document-bom.entities'
import { FeatureChangeRequestEntity } from './entities'

it('shows persisted review expectations and outputs without changing the evaluation verdict', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const scope = { tenantId: 'auto-tenant', organizationId: 'auto-org' }
  const id = '11111111-1111-4111-8111-111111111111'
  const request = Object.assign(new FeatureChangeRequestEntity(), { id: 'auto-request', caseId: 'auto-case', productLineId: 'auto-product' })
  const review = Object.assign(new DocumentBomArtifactEntity(), { id, kind: 'feature_review', payload: { featureKey: 'auto_color', mode: 'custom', contextId: 'context', sourceHash: 'source', previous: [], selected: { featureKey: 'auto_color', value: 'blue', confidence: 1, evidence: [] }, reason: 'Reviewed automotive source', reviewedById: 'reviewer', reviewedAt: '2026-09-01' } })
  const result = Object.assign(new DocumentBomArtifactEntity(), { kind: 'extraction_evaluation', payload: { requestId: request.id, records: [{ id: `feedback_${id}`, output: { status: 'not_found', reason: 'No applicable value', observations: [] } }] } })
  const find = jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockResolvedValueOnce([review]).mockResolvedValueOnce([result])
  const evaluation: EvolutionChangeEvaluation = { runId: 'eval', passed: false, datasetVersion: 'auto@1', datasetHash: 'hash', baselineHash: 'base', candidateHash: 'candidate', evidenceHash: 'evidence', completedAt: '2026-09-01', readiness: [], checks: [{ checkId: `raw_feedback_${id}`, title: 'review', kind: 'regression', origin: 'maintained_regression', passed: false, blocking: true, details: 'Original result', evidenceRefs: [] }] }
  const display = await presentChecks(ds.manager, scope, request, evaluation)
  expect(display?.passed).toBe(false)
  expect(display?.checks[0]).toMatchObject({ featureName: 'auto_color', passed: false, blocking: true, summary: { en_US: expect.stringContaining('blue'), zh_Hans: expect.stringContaining('本次未提取到值') } })
  expect(evaluation.checks[0]).not.toHaveProperty('summary')
  expect(find).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: expect.objectContaining(scope) }))
  expect(find).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: expect.objectContaining({ ...scope, caseId: request.caseId, productLineId: request.productLineId }) }))
})
