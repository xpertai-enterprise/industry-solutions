jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { requirementAdoptionProgress } from './adoption-progress'
import { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { FeatureChangeRequestEntity, ProductModelAdoptionEntity, ProductRequirementGapEntity } from './entities'
import { featureGapSchema } from './contracts'
const input = featureGapSchema.parse({ category: 'new_feature', label: '汽车电机颜色', value: 'blue', explanation: '缺少颜色字段', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'paint', quote: '颜色蓝色' }] })
it('keeps adopted requirements visible until fresh extraction and human confirmation', () => {
  const gap = Object.assign(new ProductRequirementGapEntity(), { status: 'adopted', input })
  const request = Object.assign(new FeatureChangeRequestEntity(), { candidate: { kind: 'new_feature', feature: { key: 'auto_color' } } })
  const adoption = Object.assign(new ProductModelAdoptionEntity(), { contextId: 'new-context' })
  const product = Object.assign(new LifecycleCaseProductEntity(), { artifacts: { context: 'new-context' }, extractionComplete: false, observations: [] })
  const progress = () => requirementAdoptionProgress(gap, request, adoption, product)
  expect(progress()).toBe('needs_extraction')
  product.extractionComplete = true
  expect(progress()).toBe('needs_review')
  product.observations = [{ featureKey: 'auto_color', value: 'blue', evidence: input.evidence }]
  expect(progress()).toBe('needs_review')
  product.artifacts.features = 'confirmed-features'
  expect(progress()).toBe('confirmed')
  product.observations[0].evidence = [{ ...input.evidence[0], sourceRevision: 'old' }]
  expect(progress()).toBe('needs_review')
  product.artifacts.context = 'another-model'
  expect(progress()).toBeUndefined()
})
