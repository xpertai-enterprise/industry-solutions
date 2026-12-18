jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { emptySuperBomModel, upsertSuperBomFeature, superBomFeatureSchema } from '../../domain/super-bom-model'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { ProductRequirementGapEntity } from './entities'
import { featureGapSchema } from './contracts'
import { requirementFeatureMapping } from './requirement-feature-mapping'

function automotiveMappingFixture() {
  const model = emptySuperBomModel()
  model.requirementCategories = [{ code: 'electrical', name: '汽车电机电气性能', position: 0, evidenceIds: [] }]
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({ key: 'efficiency_class', name: '能效等级', aliases: ['能效'], valueType: 'enum', options: [{ value: 'IE3', label: 'IE3 / GB18613-2020 3级' }], ownerKind: 'root', ownerRef: 'root', definitionRef: 'efficiency_class', definitionRevision: 1, revision: 1, categoryKey: 'electrical', purposes: ['display'], requirementCategoryCode: 'electrical' }))
  const evidence = [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'automotive-clause', quote: '汽车电机能效等级为 IE3，符合 GB18613-2020。' }]
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'gap-auto', caseId: 'case-auto', productLineId: 'product-auto', contextArtifactId: 'context-auto', status: 'open', input: featureGapSchema.parse({ label: '能效等级 IE3 / GB18613-2020', featureKey: 'efficiency_class', category: 'alias', value: 'IE3', explanation: '汽车电机合同能效要求', evidence }) })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: gap.productLineId, caseId: gap.caseId, artifacts: { context: gap.contextArtifactId }, input: { sourceReferences: [{ sourceId: evidence[0].sourceId }] }, observations: [{ featureKey: 'efficiency_class', value: 'IE3', confidence: 0.9, evidence }] })
  const sources = [Object.assign(new LifecycleSourceDocumentEntity(), { id: evidence[0].sourceId, status: 'recognized', snapshotRevision: 'R1' })]
  return { model, gap, product, sources }
}

it('associates a valid existing automotive feature with exact current clause evidence without implying rule evolution', () => {
  const h = automotiveMappingFixture()
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toEqual({ featureKey: 'efficiency_class', state: 'identified', qualified: false })
  expect(h.gap.status).toBe('open') // Identification never approves or discards the requirement.
})
it('uses an available model field before extraction and recomputes the association when extraction fills it', () => {
  const h = automotiveMappingFixture(); h.product.observations = []
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('available')
  h.product.observations = automotiveMappingFixture().product.observations
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('identified')
})
it('requires both an explicit human requirement decision and current confirmed features', () => {
  const h = automotiveMappingFixture(); h.product.artifacts.features = 'features-auto'
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('identified')
  h.gap.status = 'adopted'; h.gap.resolvedById = 'reviewer-auto'
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('confirmed')
  delete h.product.artifacts.features
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('identified')
})
it.each(['source', 'context', 'product', 'case', 'unreadable'] as const)('does not inherit association from a changed %s scope', reason => {
  const h = automotiveMappingFixture()
  if (reason === 'source') h.sources[0].snapshotRevision = 'R2'
  if (reason === 'context') h.product.artifacts.context = 'other-context'
  if (reason === 'product') h.gap.productLineId = 'other-product'
  if (reason === 'case') h.gap.caseId = 'other-case'
  if (reason === 'unreadable') h.sources[0].status = 'failed'
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toBeUndefined()
})
it('does not treat a longer passage that merely contains the requirement sentence as the same clause', () => {
  const h = automotiveMappingFixture()
  const quote = h.gap.input.evidence[0].quote
  h.product.observations[0].evidence = [{ ...h.gap.input.evidence[0], quote: `其他汽车说明。${quote}后续交付条款。` }]
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('available')
})
it('treats the same clause as equal when only whitespace differs', () => {
  const h = automotiveMappingFixture()
  const quote = h.gap.input.evidence[0].quote
  h.product.observations[0].evidence = [{ ...h.gap.input.evidence[0], quote: quote.replace(' IE3', ' \nIE3') }]
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('identified')
})
it('does not treat another clause in the same chunk as evidence for the requirement', () => {
  const h = automotiveMappingFixture()
  h.product.observations[0].evidence = [{ ...h.gap.input.evidence[0], quote: '其他汽车产品的能效等级为 IE3。' }]
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)?.state).toBe('available')
})
it.each(['conflicting', 'invalid', 'missing_field', 'new_feature', 'enum_extension', 'source_conflict', 'clarification'] as const)('preserves a real %s requirement', reason => {
  const h = automotiveMappingFixture()
  if (reason === 'conflicting') h.product.observations.push({ ...h.product.observations[0], value: 'IE4' })
  else if (reason === 'invalid') h.gap.input.value = 'IE4'
  else if (reason === 'missing_field') h.gap.input.featureKey = 'automotive_missing_field'
  else h.gap.input.category = reason
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toBeUndefined()
})
it('retains standards and qualified obligations separately from the mapped feature value', () => {
  const h = automotiveMappingFixture()
  h.gap.input.detail = { subject: '汽车电机能效', condition: '额外的低温试验条件', applicability: 'applies', strength: 'mandatory', relation: 'tightens', relatedClause: '附加试验', constraint: 'IE3 且须完成低温试验', unresolved: [] }
  const before = JSON.stringify(h.gap.input)
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toMatchObject({ state: 'identified', qualified: true })
  expect(JSON.stringify(h.gap.input)).toBe(before)
  expect(h.gap.status).toBe('open')
  h.gap.input.detail.unresolved = ['低温试验标准未明确']
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toBeUndefined()
})
it.each(['dismissed', 'resolved'] as const)('does not reopen an explicitly %s requirement', status => {
  const h = automotiveMappingFixture(); h.gap.status = status
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toBeUndefined()
})
it('preserves an existing model request and rejects a retired or inactive option', () => {
  const h = automotiveMappingFixture(); h.gap.requestId = 'existing-model-request'
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toBeUndefined()
  h.gap.requestId = null; h.model.featureDefinitions[0].options[0]['active'] = false
  expect(requirementFeatureMapping(h.model, h.gap, h.product, h.sources)).toBeUndefined()
})
