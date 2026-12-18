jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, PluginJobProcessor: () => () => undefined }))
import type { ManagedQueueJob, ManagedQueueJobContext } from '@xpert-ai/plugin-sdk'
import { FeatureExtractionBatchProcessor } from './feature-extraction-batch.processor'
import { FeatureExtractionBatchService, type FeatureBatchWatch } from './feature-extraction-batch.service'

const data: FeatureBatchWatch = { caseId: 'automotive-case', generation: 'batch-1', pass: 2 }
const context = { tenantId: 'tenant', organizationId: 'organization', userId: 'original-user', pluginName: 'bom-lifecycle', queueName: 'feature-extraction-batch', jobName: 'reconcile-feature-batch' } as ManagedQueueJobContext
function fixture(attemptsMade: number, attempts = 5) {
  const pause = jest.fn(async () => undefined)
  const batches = { recoveryFence: jest.fn(async () => 'progress-version'), reconcile: jest.fn(async () => { throw new Error('receipt lookup unavailable') }), pause, schedule: jest.fn() }
  const processor = new FeatureExtractionBatchProcessor(batches as unknown as FeatureExtractionBatchService)
  const job: ManagedQueueJob<FeatureBatchWatch> = { name: 'reconcile-feature-batch', data, attemptsMade, opts: { attempts }, updateData: jest.fn() }
  return { processor, job, batches }
}
it('retains retry eligibility before the existing budget is exhausted', async () => {
  const f = fixture(3)
  await expect(f.processor.handle(f.job, context)).rejects.toThrow('receipt lookup unavailable')
  expect(f.batches.pause).not.toHaveBeenCalled()
})
it.each([5, 3])('pauses with the observed progress fence after %i configured attempts', async attempts => {
  const f = fixture(attempts - 1, attempts)
  await expect(f.processor.handle(f.job, context)).rejects.toThrow('receipt lookup unavailable')
  expect(f.batches.pause).toHaveBeenCalledWith({ tenantId: 'tenant', organizationId: 'organization', userId: 'original-user' }, data, 'feature_batch_recovery_failed', 'progress-version')
  expect(f.batches.schedule).not.toHaveBeenCalled()
})
