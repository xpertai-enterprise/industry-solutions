import { createDocumentBomPreview } from '../../document-bom/preview'
import { text } from '../../document-bom/contracts'
import { studioRuntimeSchema } from '../../document-bom/runtime/ui-contracts'
import { projectPlanOperation } from '../../document-bom/runtime/plan-view'
import { planComparisonTree, planReviewRows } from './plan-review-state'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'

it('keeps the reference tree and saved operations visible while the proposed tree is blocked', () => {
  const product = createDocumentBomPreview('contract').products[0]
  product.proposedTree = []
  product.operations = [projectPlanOperation({ id: 'review:color:attribute', type: 'update_root_attribute', featureKey: 'color', targetNodeKey: product.referenceTree[0].key, newValue: 'silver', evidence: [], status: 'pending', origin: 'feature_delta' })]
  expect(planComparisonTree(product)).toBe(product.referenceTree)
  expect(product.operations).toEqual([expect.objectContaining({ title: text('更新产品属性', 'update root attribute'), after: 'silver', status: 'pending' })])
  product.proposedTree = [{ ...product.referenceTree[0], materialNo: 'AUTO-MOTOR-UPDATED' }]
  expect(planComparisonTree(product)).toBe(product.proposedTree)
})

it('groups original-value and target blockers for the same feature into one actionable row', () => {
  const product = createDocumentBomPreview('contract').products[0]
  product.blockers = ['reference_feature_unknown:color', 'feature_change_unresolved:color', 'reference_bom_required'].map(code => text(code, code))
  const evidence = [{ sourceId: '00000000-0000-4000-8000-000000000001', sourceRevision: '1', chunkId: 'auto-color', quote: '汽车电机颜色银色' }]
  const runtime = studioRuntimeSchema.shape.products.element.parse({ id: product.id, revision: 1, phase: 'plan_draft', input: { lineNo: '1', name: '汽车电机', model: 'AUTO-MOTOR', orderQuantity: 1, unit: 'SET', sourceReferences: evidence }, artifacts: {}, observations: [{ featureKey: 'color', value: 'silver', confidence: 1, evidence }], changeIntents: [], extractionComplete: true, featureContract: [{ ownerKind: 'root', ownerRef: 'root', revision: 1, definitionRef: 'color', definitionRevision: 1, categoryKey: 'identity', requirementCategoryCode: 'identity', purposes: ['display'], key: 'color', name: '汽车电机颜色', unit: '', valueType: 'string', required: false }], materialRequests: [] })
  expect(planReviewRows(product, runtime)).toEqual([expect.objectContaining({ key: 'color', feature: expect.objectContaining({ name: '汽车电机颜色' }), issues: ['reference_feature_unknown:color', 'feature_change_unresolved:color'] })])
})

it('shows the proposed material name before coding, and the real original component when removing it', () => {
  const base = { id: 'review:color:structure', targetNodeKey: 'AUTO-BODY', oldValue: 'AUTO-BODY-OLD', evidence: [], status: 'pending' as const, origin: 'feature_delta' as const }
  expect(projectPlanOperation({ ...base, type: 'replace_component', materialName: '汽车电机银色外壳' })).toMatchObject({ before: 'AUTO-BODY-OLD', after: '汽车电机银色外壳' })
  expect(projectPlanOperation({ ...base, type: 'remove_component' })).toMatchObject({ before: 'AUTO-BODY-OLD', after: '—' })
})

it('retains saved decisions in the comparison table and only actionable decisions in the pending editor', () => {
  const product = createDocumentBomPreview('contract').products[0]
  product.operations = []; product.blockers = []
  const runtime = { planReviews: [{ featureKey: 'power' }], observations: [{ featureKey: 'power', value: '11' }], featureContract: [], planReferenceFeatures: [], planObjectComparisons: [] } as unknown as StudioRuntime['products'][number]
  expect(planReviewRows(product, runtime)).toEqual([])
  expect(planReviewRows(product, runtime, true).map(row => row.key)).toEqual(['power'])
  product.blockers = [text('reference_unit_mismatch:power', 'reference_unit_mismatch:power')]
  expect(planReviewRows(product, runtime).map(row => row.key)).toEqual(['power'])
  product.blockers = []
  product.operations = [projectPlanOperation({ id: 'review:power:structure', type: 'replace_component', targetNodeKey: 'AUTO-BODY', oldValue: 'AUTO-BODY-OLD', materialName: '汽车电机新部件', evidence: [], status: 'pending', origin: 'feature_delta' })]
  expect(planReviewRows(product, runtime).map(row => row.key)).toEqual(['power'])
})
