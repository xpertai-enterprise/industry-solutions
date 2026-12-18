import { createChangeTreePreview } from '../../document-bom/change-tree-preview'
import { text } from '../../document-bom/contracts'
import { studioRuntimeSchema } from '../../document-bom/runtime/ui-contracts'
import { projectPlanOperation } from '../../document-bom/runtime/plan-view'
import { buildChangeTree, filteredChangeRows } from './change-tree-model'
import { changeReviewRows, requirementMatches, requirementReference } from './change-review-rows'
import { objectComparisonSchema } from '../../domain/pbom-object-comparison'
import { applyPlanPatch } from './studio-plan-patch'
import type { LiveStudioData } from './LiveDocumentBomStudio'

function fixture() {
  const product = createChangeTreePreview().products[0]
  const evidence = [{ sourceId: '00000000-0000-4000-8000-000000000001', sourceRevision: '1', chunkId: 'auto-insulation', quote: '汽车定子绕组绝缘等级 F' }]
  const runtime = studioRuntimeSchema.shape.products.element.parse({ id: product.id, revision: 1, phase: 'plan_draft', input: { lineNo: '1', name: '汽车电机', model: 'AUTO-MOTOR', orderQuantity: 1, unit: 'SET', sourceReferences: evidence }, artifacts: {}, observations: [{ featureKey: 'insulation', value: 'F', confidence: 1, evidence }], featureContract: [{ ownerKind: 'component_role', ownerRef: 'stator', revision: 1, definitionRef: 'insulation', definitionRevision: 1, categoryKey: 'electrical', requirementCategoryCode: 'electrical', purposes: ['display'], key: 'insulation', name: '绕组绝缘要求', unit: '', valueType: 'string', required: false }], changeIntents: [], extractionComplete: true, materialRequests: [] })
  const op = (id: string, type: 'update_root_attribute' | 'update_component_attribute', targetNodeKey: string) => projectPlanOperation({ id, type, targetNodeKey, featureKey: 'insulation', oldValue: null, newValue: 'F', evidence, origin: 'feature_delta', status: 'pending' })
  product.operations = [op('insulation-root', 'update_root_attribute', 'motor')]
  return { product, runtime, op }
}

it('deduplicates blockers into a virtual requirement, without accepting a fallback root operation as a located component', () => {
  const f = fixture()
  f.product.blockers = ['reference_feature_unknown:insulation', 'feature_change_unresolved:insulation', 'component_feature_target_required:insulation'].map(code => text(code, code))
  const state = changeReviewRows(f.product, f.runtime, buildChangeTree(f.product))
  expect(state.pending.map(r => r.key)).toEqual(['insulation'])
  expect(state.pending[0].issues).toHaveLength(3)
  expect(state.byNode.size).toBe(0)
  expect(state.otherBlockers).toHaveLength(0)
  expect(state.unlocated).toHaveLength(0)
})

it('moves an evaluated manual requirement to the selected component and retains unknown reference checks', () => {
  const f = fixture()
  f.product.operations.push(f.op('review:insulation:structure', 'update_component_attribute', 'winding'))
  f.product.blockers = [text('reference_feature_unknown:insulation', 'reference_feature_unknown:insulation')]
  const state = changeReviewRows(f.product, f.runtime, buildChangeTree(f.product))
  expect(state.pending).toHaveLength(0)
  expect([...state.byNode.keys()]).toEqual(['winding'])
  expect(state.byNode.get('winding')![0].issues).toHaveLength(1)
  expect(requirementMatches(state.rows[0], '绕组绝缘')).toBe(true)
  const model = buildChangeTree(f.product)
  expect(filteredChangeRows(model, new Set(), '绕组绝缘', true, new Set(['winding'])).map(r => r.node.key)).toEqual(['motor', 'stator', 'winding'])
})

it('places a manually added component requirement on its new draft row, without duplicating the root attribute', () => {
  const f = fixture()
  f.product.blockers = []
  f.product.operations.push(projectPlanOperation({ id: 'review:insulation:structure', type: 'add_component', targetNodeKey: 'stator', parentNodeKey: 'stator', materialName: '汽车绕组绝缘组件', quantity: 1, unit: 'EA', evidence: [], origin: 'feature_delta', status: 'pending' }))
  const state = changeReviewRows(f.product, f.runtime, buildChangeTree(f.product))
  expect([...state.byNode.keys()]).toEqual(['change:review:insulation:structure'])
  expect(state.rows).toHaveLength(1)
})

it('keeps generic and unrepresented component blockers visible, even with runtime data', () => {
  const f = fixture()
  f.product.blockers = ['component_unit_unresolved:missing-component', 'component_task_overlap:missing-component', 'reference_bom_required'].map(code => text(code, code))
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).otherBlockers).toHaveLength(3)
})

function comparedFixture(ownerKind: 'root' | 'component_role' = 'root') {
  const f = fixture()
  f.product.operations = []; f.product.blockers = []
  f.runtime.featureContract[0].ownerKind = ownerKind
  f.runtime.featureContract[0].ownerRef = ownerKind === 'root' ? 'root' : 'stator'
  f.runtime.planReferenceFeatures = [{ featureKey: 'insulation', normalizedValue: 'F' }]
  f.runtime.planObjectComparisons = [objectComparisonSchema.parse({
    featureKey: 'insulation', featureName: '绕组绝缘要求', definitionRef: 'insulation',
    ownerKind, ownerRef: ownerKind === 'root' ? 'root' : 'stator', objectKey: ownerKind === 'root' ? 'root' : 'node:winding', objectName: '汽车绕组',
    nodeKey: ownerKind === 'root' ? null : 'winding', parentNodeKey: null, mappingCandidates: [],
    status: 'matched', caseValue: 'F', referenceValue: 'F', caseUnit: null, referenceUnit: null,
    required: false, weight: 1, mode: 'exact', impacts: [], evidence: [], referenceEvidence: null
  })]
  return f
}

it.each(['root', 'component_role'] as const)('shows unchanged %s requirements at their compared node only when the filter is off', ownerKind => {
  const f = comparedFixture(ownerKind), model = buildChangeTree(f.product)
  expect(changeReviewRows(f.product, f.runtime, model).rows).toEqual([])
  const state = changeReviewRows(f.product, f.runtime, model, false)
  expect(state.rows).toEqual([expect.objectContaining({ key: 'insulation', comparisonState: 'unchanged' })])
  expect([...state.byNode.keys()]).toEqual([ownerKind === 'root' ? 'motor' : 'winding'])
  expect(state.pending).toEqual([])
  expect(f.product.operations).toEqual([])
  expect(requirementMatches(state.rows[0], '绕组绝缘')).toBe(true)
  expect(filteredChangeRows(model, new Set(), '绕组绝缘', false, new Set(state.byNode.keys())).map(r => r.node.key))
    .toEqual(ownerKind === 'root' ? ['motor'] : ['motor', 'stator', 'winding'])
})

it.each([null, '', []])('keeps an unknown reference visible with either filter setting (%j)', value => {
  const f = comparedFixture()
  f.runtime.planReferenceFeatures[0].normalizedValue = value
  f.runtime.planObjectComparisons[0].referenceValue = null
  f.runtime.planObjectComparisons[0].status = 'reference_missing'
  for (const onlyChanges of [true, false]) {
    const row = changeReviewRows(f.product, f.runtime, buildChangeTree(f.product), onlyChanges).rows[0]
    expect(row)
      .toMatchObject({ key: 'insulation', comparisonState: 'unknown' })
    expect(requirementReference(row).value).toBeNull()
  }
})

it('keeps unit mismatches, unresolved checks and effective operations visible even if values are equal', () => {
  const f = comparedFixture()
  f.runtime.observations[0].unit = 'kV'
  f.runtime.planReferenceFeatures[0].unit = 'V'
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0].comparisonState).toBe('pending')
  f.runtime.observations[0].unit = 'V'
  f.product.blockers = [text('reference_mapping_review_required:insulation', 'reference_mapping_review_required:insulation')]
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0].comparisonState).toBe('pending')
  f.product.blockers = []
  f.product.operations = [f.op('insulation-root', 'update_root_attribute', 'motor')]
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0].comparisonState).toBe('changed')
})

it('uses exact values rather than the candidate match status to decide whether a requirement changed', () => {
  const f = comparedFixture()
  f.runtime.observations[0].value = 'H'
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0].comparisonState).toBe('changed')
})

it('uses a reviewed original value after re-evaluation instead of the old candidate mismatch', () => {
  const f = comparedFixture()
  f.runtime.planReferenceFeatures[0].normalizedValue = 'H'
  f.runtime.planObjectComparisons[0].status = 'value_mismatch'
  f.runtime.planReviews = [{ featureKey: 'insulation', reference: { mode: 'known', value: 'F' }, change: { mode: 'automatic' } } as typeof f.runtime.planReviews[number]]
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0])
    .toMatchObject({ key: 'insulation', comparisonState: 'unchanged', review: { reference: { mode: 'known', value: 'F' } } })
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product), false).rows[0].comparisonState).toBe('unchanged')
})

it('keeps a saved unit correction visible immediately after saving and when loading the saved runtime', () => {
  const f = comparedFixture()
  const key = 'quantity_per_set'
  f.runtime.featureContract[0] = { ...f.runtime.featureContract[0], key, definitionRef: key, name: '汽车电机台份', valueType: 'number', unit: '台份' }
  f.runtime.observations[0] = { ...f.runtime.observations[0], featureKey: key, value: '2', unit: '台份', evidence: [] }
  f.runtime.planReferenceFeatures[0].featureKey = key
  f.runtime.planReferenceFeatures[0].normalizedValue = '2'
  f.runtime.planObjectComparisons[0] = { ...f.runtime.planObjectComparisons[0], featureKey: key, definitionRef: key, featureName: '汽车电机台份', status: 'unit_mismatch', caseValue: '2', referenceValue: '2', caseUnit: '台份', referenceUnit: null }
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0].comparisonState).toBe('pending')
  const review = { featureKey: key, reference: { mode: 'known', value: '2', unit: '台份' }, change: { mode: 'root_attribute' } }
  const data = { snapshot: { case: { revision: 1 }, products: [f.product] }, response: { runtime: { caseRevision: 1, products: [f.runtime] } } } as unknown as LiveStudioData
  const saved = applyPlanPatch(data, { data: { receipt: { revision: 2, caseRevision: 2, productLineId: f.product.id, planPatch: { planId: 'saved-plan', phase: 'plan_draft', blockers: [], operations: [], proposedTree: [], previewOmitted: [], review } } } })!
  const product = saved.snapshot!.products[0], runtime = saved.response.runtime!.products[0]
  for (const onlyChanges of [true, false]) {
    const state = changeReviewRows(product, runtime, buildChangeTree(product), onlyChanges)
    expect(state.rows).toEqual([expect.objectContaining({ key, comparisonState: 'unchanged', review })])
    expect(requirementReference(state.rows[0])).toEqual({ value: '2', unit: '台份' })
    expect([...state.byNode.keys()]).toEqual(['motor'])
    expect(state.pending).toEqual([])
  }
  expect(runtime.planReferenceFeatures[0].unit).toBeUndefined()
  expect(product.operations).toEqual([])
})

it.each(['root', 'component_role'] as const)('keeps manually reviewed %s requirements at their compared node under the changes-only filter', ownerKind => {
  const f = comparedFixture(ownerKind)
  f.runtime.planReviews = [{ featureKey: 'insulation', reference: { mode: 'original' }, change: { mode: 'automatic' } } as typeof f.runtime.planReviews[number]]
  const model = buildChangeTree(f.product), state = changeReviewRows(f.product, f.runtime, model)
  expect(state.rows).toEqual([expect.objectContaining({ key: 'insulation', comparisonState: 'unchanged', review: f.runtime.planReviews[0] })])
  expect([...state.byNode.keys()]).toEqual([ownerKind === 'root' ? 'motor' : 'winding'])
  expect(filteredChangeRows(model, new Set(), '', true, new Set(state.byNode.keys())).map(row => row.node.key))
    .toEqual(ownerKind === 'root' ? ['motor'] : ['motor', 'stator', 'winding'])
})

it('keeps a saved root decision visible when candidate comparison details are absent', () => {
  const f = comparedFixture()
  f.runtime.planObjectComparisons = []
  f.runtime.planReviews = [{ featureKey: 'insulation', reference: { mode: 'known', value: 'F' }, change: { mode: 'root_attribute' } } as typeof f.runtime.planReviews[number]]
  const state = changeReviewRows(f.product, f.runtime, buildChangeTree(f.product))
  expect(state.byNode.get('motor')).toEqual([expect.objectContaining({ key: 'insulation', comparisonState: 'unchanged' })])
  expect(state.pending).toEqual([])
})

it('does not turn an unresolved component or a missing target into an unchanged requirement', () => {
  const f = comparedFixture('component_role')
  f.runtime.planObjectComparisons[0].status = 'object_ambiguous'
  f.runtime.planObjectComparisons[0].nodeKey = null
  const state = changeReviewRows(f.product, f.runtime, buildChangeTree(f.product))
  expect(state.pending[0].comparisonState).toBe('pending')
  expect(state.byNode.size).toBe(0)
  f.runtime.planObjectComparisons[0].status = 'case_missing'
  f.runtime.observations = []
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0].comparisonState).toBe('pending')
})

it('compares equivalent glossary terms and typed numbers without inventing a change', () => {
  const f = comparedFixture()
  f.runtime.observations[0].value = 'F级'
  f.runtime.terminology = [{ canonicalTerm: 'F级', aliases: ['F'] }]
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows).toEqual([])
  f.runtime.featureContract[0].valueType = 'number'
  f.runtime.observations[0].value = 0
  f.runtime.planReferenceFeatures[0].normalizedValue = '0.00'
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product), false).rows[0].comparisonState).toBe('unchanged')
})

it('keeps accepted unknown references visible and does not show an invalid operation at a fallback node', () => {
  const f = comparedFixture()
  f.runtime.planReferenceFeatures = []
  f.runtime.planReviews = [{ featureKey: 'insulation', reference: { mode: 'unknown' }, change: { mode: 'automatic' } } as typeof f.runtime.planReviews[number]]
  expect(changeReviewRows(f.product, f.runtime, buildChangeTree(f.product)).rows[0].comparisonState).toBe('unknown')
  f.product.operations = [f.op('insulation-root', 'update_root_attribute', 'missing-node')]
  const state = changeReviewRows(f.product, f.runtime, buildChangeTree(f.product), false)
  expect(state.byNode.size).toBe(0)
  expect(state.pending.map(row => row.key)).toEqual(['insulation'])
})
