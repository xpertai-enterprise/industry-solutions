jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  PluginJobProcessor: () => () => undefined }))

import { featureExtractionBatchView, featureExtractionSkipReason } from './feature-extraction-batch'
import { LifecycleCaseProductEntity } from './document-bom.entities'
import { FeatureExtractionBatchEntity } from './feature-extraction-batch.entity'

const product = () => Object.assign(new LifecycleCaseProductEntity(), { phase: 'features_draft' as const, artifacts: { context: 'context-1' }, observations: [], extractionComplete: false })

it('includes unfinished products with a bound feature context', () => {
  expect(featureExtractionSkipReason(product())).toBeUndefined()
})

it.each(['locked', 'reused', 'features_confirmed', 'matched', 'bom_draft'] as const)('preserves the %s product', phase => {
  expect(featureExtractionSkipReason({ ...product(), phase })).toBe('already_completed')
})

it('preserves completed extraction and attributed manual changes', () => {
  expect(featureExtractionSkipReason({ ...product(), extractionComplete: true })).toBe('already_completed')
  const manual = { featureKey: 'motor_voltage', value: 400, confidence: 1, evidence: [],
    humanReview: { artifactId: 'review-1', reviewedById: 'user-1', reviewedAt: '2026-12-03', reason: 'Reviewed automotive motor specification' } }
  expect(featureExtractionSkipReason({ ...product(), observations: [manual] })).toBe('manual_features_preserved')
  expect(featureExtractionSkipReason({ ...product(), artifacts: {} })).toBe('feature_context_required')
})

it('reports partial completion without exposing dispatch credentials or considering failures complete', () => {
  const batch = Object.assign(new FeatureExtractionBatchEntity(), { status: 'running' as const, state: {
    operationId: 'batch-1', userId: 'user-1', requesterXpertId: 'assistant-1', requesterAgentKey: 'Agent_BomEngineer',
    items: [
      { productLineId: 'product-1', operationId: 'operation-1', revision: 2, status: 'completed' as const },
      { productLineId: 'product-2', operationId: 'operation-2', revision: 2, status: 'failed' as const, reason: 'source_missing' },
      { productLineId: 'product-3', operationId: 'operation-3', revision: 2, status: 'running' as const }
    ] } })
  expect(featureExtractionBatchView(batch, 1)).toEqual({ status: 'running', eligible: 1, total: 3, pending: 0, running: 1,
    completed: 1, failed: 1, skipped: 0, reason: undefined, page: 1, pageSize: 20, totalPages: 1,
    items: [{ productLineId: 'product-2', status: 'failed', reason: 'source_missing' }] })
  expect(featureExtractionBatchView(null, 5)).toMatchObject({ status: 'idle', eligible: 5, total: 0, items: [] })
})


it('bounds failure details while preserving totals for the entire batch', () => {
  const batch = Object.assign(new FeatureExtractionBatchEntity(), { status: 'completed', state: {
    items: Array.from({ length: 47 }, (_, index) => ({ productLineId: `automotive-product-${index}`, status: 'failed' })) } })
  expect(featureExtractionBatchView(batch, 0, 2)).toMatchObject({ failed: 47, total: 47, page: 2, pageSize: 20, totalPages: 3 })
  expect(featureExtractionBatchView(batch, 0, 2).items).toHaveLength(20)
  expect(featureExtractionBatchView(batch, 0, 99).items).toHaveLength(7)
})
