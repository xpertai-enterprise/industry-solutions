jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { OutboxEventEntity } from '../../infrastructure/entities'
import { ProductRequirementGapEntity } from './entities'
import { dispatchPresentation } from './dispatch-presentation'

it('projects only matching product context and maps the exact legacy identity error', () => {
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'auto-gap', productLineId: 'auto-product', contextArtifactId: 'context-auto', status: 'open', input: { category: 'new_feature' } })
  const now = new Date('2026-09-01T10:00:00Z')
  const event = Object.assign(new OutboxEventEntity(), { id: 'event-auto', aggregateId: gap.productLineId, createdAt: now, updatedAt: now, status: 'failed', payload: { gapId: gap.id, contextId: gap.contextArtifactId, automatic: false, dispatchError: 'Evolution cannot proceed: identity_mismatch' } })
  expect(dispatchPresentation([event], [gap])[0]).toMatchObject({ gapIds: [gap.id], status: 'failed', errorCode: 'feature_dispatch_identity_mismatch' })
  expect(dispatchPresentation([event], [Object.assign(new ProductRequirementGapEntity(), gap, { productLineId: 'other-product' })])).toEqual([])
  expect(dispatchPresentation([event], [Object.assign(new ProductRequirementGapEntity(), gap, { contextArtifactId: 'new-context' })])).toEqual([])
  event.payload['dispatchError'] = 'User text mentioning identity_mismatch'
  expect(dispatchPresentation([event], [gap])[0].errorCode).toBeNull()
  event.payload['completedGapIds'] = [gap.id]
  expect(dispatchPresentation([event], [gap])).toEqual([])
})
