jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { resolveI18nText } from '@xpert-ai/contracts'
import { emptySuperBomModel, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { documentProductInputSchema } from '../runtime/contracts'
import { featureGapSchema, featureChangeCandidateSchema } from './contracts'
import { FeatureChangeRequestEntity } from './entities'
import { featureChangeBusinessDetails } from './feature-change-presentation'

function fixture() {
  const evidence = { sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'paint-clause', quote: 'All automotive motors must be blue.' }
  const product = documentProductInputSchema.parse({ lineNo: '2', name: 'Automotive motor', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'EA', sourceReferences: [evidence] })
  const proposal = featureGapSchema.parse({ category: 'new_feature', label: 'Motor color', value: 'Blue', explanation: 'The source requires a color that has no model field.', suggestion: 'Add an optional motor color field.', evidence: [evidence] })
  const request = Object.assign(new FeatureChangeRequestEntity(), { proposal, candidate: null, evidence: [evidence], engineeringInputs: { product, intents: [] } })
  return { request, baseline: emptySuperBomModel(), familyName: 'Automotive motors', caseNo: 'CASE-001', product, sources: [Object.assign(new LifecycleSourceDocumentEntity(), { id: evidence.sourceId, name: 'Automotive requirements.pdf', knowledgebaseId: 'knowledge', knowledgeDocumentId: 'document' })], adopted: 0, related: 1 }
}

it('describes a failed proposal with frozen evidence even before a candidate exists, without fabricating a page', () => {
  const input = fixture(), before = JSON.stringify(input)
  const view = featureChangeBusinessDetails(input)
  expect(resolveI18nText(view.title)).toBe('Add feature: Motor color')
  expect(view.proposal).toBe(input.request.proposal?.suggestion)
  expect(view.evidence[0]).toMatchObject({ documentName: 'Automotive requirements.pdf', quote: input.request.evidence[0].quote, document: { knowledgebaseId: 'knowledge', documentId: 'document' } })
  expect(view.evidence[0].page).toBeUndefined()
  expect(view.changes).toEqual([])
  expect(view.context.map(field => field.value)).toEqual(['Automotive motors', 'CASE-001', '2', 'AUTO-MOTOR-001'])
  expect(JSON.stringify(input)).toBe(before)
})

it('compares enum options using the typed candidate and the exact baseline field', () => {
  const input = fixture()
  upsertSuperBomFeature(input.baseline, superBomFeatureSchema.parse({ key: 'paint_color', revision: 1, definitionRef: 'paint_color', definitionRevision: 1,
    name: 'Motor color', categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'enum', ownerKind: 'root', ownerRef: 'root', options: [{ value: 'White' }] }))
  input.request.candidate = featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'paint_color', options: [{ value: 'Blue', label: 'Blue' }], bindings: [] })
  const view = featureChangeBusinessDetails(input)
  expect(resolveI18nText(view.title)).toBe('Add options to Motor color: Blue')
  expect(view.changes[0].before).toBe('White')
  expect(resolveI18nText(view.changes[0].after)).toBe('Add options: Blue')
})

it('uses a neutral title for a missing structured change kind and keeps unavailable source metadata absent', () => {
  const input = fixture(); input.request.proposal = null; input.sources = []
  const view = featureChangeBusinessDetails(input)
  expect(resolveI18nText(view.title)).toBe('Feature change request')
  expect(view.evidence[0].documentName).toBeUndefined()
  expect(view.evidence[0].document).toBeUndefined()
  expect(view.evidence[0].quote).toBe(input.request.evidence[0].quote)
  expect(view.proposal).toBeUndefined()
})

it('describes adding a field without presenting the source value as a global default', () => {
  const input = fixture()
  input.request.candidate = featureChangeCandidateSchema.parse({ kind: 'new_feature', feature: { key: 'paint_color', revision: 1, definitionRef: 'paint_color', definitionRevision: 1,
    name: 'Motor color', categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'string', ownerKind: 'root', ownerRef: 'root' },
    bindings: [{ featureKey: 'paint_color', sourceKind: 'document_attribute', sourceAttributeCode: 'Motor color' }] })
  const view = featureChangeBusinessDetails(input)
  expect(resolveI18nText(view.changes[0].before)).toBe('Feature is not defined')
  expect(resolveI18nText(view.changes[0].after)).toBe('Add field: Motor color')
})

it.each([0, false, { nested: ['Blue'] }])('keeps structured proposal values out of the business summary: %p', value => {
  const input = fixture()
  input.request.proposal = featureGapSchema.parse({ ...input.request.proposal, suggestion: undefined, value })
  const view = featureChangeBusinessDetails(input)
  expect(view.proposal).toBe(typeof value === 'object' ? 'Motor color' : `Motor color: ${value}`)
})

it('shows the generated Chinese business name for approval while retaining the technical key', () => {
  const input = fixture()
  input.request.candidate = featureChangeCandidateSchema.parse({ kind: 'new_feature', feature: {
    key: 'paint_color', revision: 1, definitionRef: 'paint_color', definitionRevision: 1,
    name: '汽车电机涂装颜色', categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'],
    valueType: 'string', ownerKind: 'root', ownerRef: 'root'
  }, bindings: [{ featureKey: 'paint_color', sourceKind: 'document_attribute', sourceAttributeCode: '汽车电机涂装颜色' }] })
  const view = featureChangeBusinessDetails(input)
  expect(resolveI18nText(view.title, 'zh-Hans')).toBe('新增特征：汽车电机涂装颜色')
  expect(view.changes[0]).toMatchObject({ key: 'paint_color', label: '汽车电机涂装颜色' })
})
