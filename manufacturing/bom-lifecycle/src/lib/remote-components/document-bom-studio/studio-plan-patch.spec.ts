import { applyDismissalPatch, applyPlanPatch, planReviewSaveFeedback } from './studio-plan-patch'
import type { LiveStudioData } from './LiveDocumentBomStudio'
import { projectPlanStudioPatch } from '../../document-bom/runtime/plan-view'
import { referenceReuse } from './plan-review-state'

const data = {
  snapshot: { case: { id: 'case', revision: 3 }, products: [{ id: 'product', revision: 4, outcome: 'blocked', bomChangePlanId: 'old-plan', operations: [{ id: 'old' }], blockers: [{ en_US: 'old', zh_Hans: 'old' }], proposedTree: [], previewOmitted: [] }] },
  response: { runtime: { caseRevision: 3, products: [{ id: 'product', revision: 4, phase: 'matched', artifacts: { plan: 'old-plan' }, planReviews: [] }] } }
} as unknown as LiveStudioData

it('applies a saved change plan without requiring another studio load', () => {
  const response = { data: { receipt: { revision: 5, caseRevision: 4, productLineId: 'product', planPatch: { planId: 'new-plan', phase: 'plan_draft', blockers: ['feature_change_unresolved:power'], operations: [{ id: 'power' }], proposedTree: [{ key: 'root' }], previewOmitted: [], review: { featureKey: 'power', id: 'review' } } } } }
  const patched = applyPlanPatch(data, response)
  expect(patched?.snapshot?.products[0]).toMatchObject({ revision: 5, bomChangePlanId: 'new-plan', outcome: 'blocked', operations: [{ id: 'power' }] })
  expect(patched?.snapshot?.case.revision).toBe(4)
  expect(patched?.response.runtime?.products[0]).toMatchObject({ revision: 5, phase: 'plan_draft', artifacts: { plan: 'new-plan' }, planReviews: [{ featureKey: 'power' }] })
})

it('applies every reference decision from one batched save', () => {
  const patched = applyPlanPatch(data, { data: { receipt: { revision: 6, caseRevision: 5, productLineId: 'product', planPatch: { planId: 'batch-plan', phase: 'plan_draft', blockers: [], operations: [], proposedTree: [], previewOmitted: [], reviews: [{ featureKey: 'cool_method' }, { featureKey: 'freq' }] } } } })
  expect(patched?.response.runtime?.products[0].planReviews).toEqual([{ featureKey: 'cool_method' }, { featureKey: 'freq' }])
  expect(patched?.snapshot?.products[0]).toMatchObject({ revision: 6, outcome: 'pending', blockers: [] })
})

it('replaces the reuse decision together with the reviewed plan without a full reload', () => {
  const initial = structuredClone(data)
  initial.snapshot!.products[0].pbomSelectionId = 'match'
  initial.response.runtime!.products[0].artifacts.match = 'match'
  const save = (previous: LiveStudioData, planId: string, evaluationComplete: boolean) => {
    const planPatch = projectPlanStudioPatch({ planId, plan: { evaluationComplete, blockers: [], operations: [] }, lines: [], omitted: [] })
    return applyPlanPatch(previous, { data: { receipt: { revision: 5, caseRevision: 4, productLineId: 'product', planPatch: { ...planPatch } } } })!
  }
  const equal = save(initial, 'equal-plan', true)
  expect(referenceReuse(equal.snapshot!.products[0], equal.response.runtime!.products[0])).toEqual({ planId: 'equal-plan', matchId: 'match' })
  const incomplete = save(equal, 'new-plan', false)
  expect(incomplete.response.runtime!.products[0].reusablePlanId).toBeUndefined()
  expect(referenceReuse(incomplete.snapshot!.products[0], incomplete.response.runtime!.products[0])).toBeUndefined()
})

it('keeps the full reload path when the receipt has no plan patch', () => {
  expect(applyPlanPatch(data, { data: { receipt: { revision: 5, caseRevision: 4, productLineId: 'product' } } })).toBeUndefined()
})

it('reports a saved decision independently from remaining unit checks and effective changes', () => {
  const response = (blockers: string[], operations: { id: string; featureKey?: string }[] = []) => ({ data: { receipt: { revision: 5, caseRevision: 4, productLineId: 'product', planPatch: { planId: 'plan', phase: 'plan_draft', blockers, operations, proposedTree: [], previewOmitted: [] } } } })
  expect(planReviewSaveFeedback(response(['reference_unit_mismatch:power']), 'power')).toEqual({ level: 'warning', message: 'planSavedUnitReview' })
  expect(planReviewSaveFeedback(response(['reference_feature_unknown:power']), 'power')?.message).toBe('planSavedReview')
  expect(planReviewSaveFeedback(response(['reference_unit_mismatch:other']), 'power')?.message).toBe('planSavedNoChange')
  expect(planReviewSaveFeedback(response([], [{ id: 'review:power:structure' }]), 'power')?.message).toBe('planSaved')
})

it('updates a group of reviewed requirements and both revision counters without updating a different product', () => {
  const gap = { id: 'a', mergedGapIds: ['a', 'b'], productLineId: 'product', status: 'open', input: { category: 'business_info', engineeringImpact: true } }
  const original = { ...data, response: { runtime: { ...data.response.runtime, caseRevision: 9,
    evolution: { gaps: [gap, { ...gap, id: 'other' }, { ...gap, id: 'b', productLineId: 'second' }] } } } } as unknown as LiveStudioData
  const receipt = { caseId: 'case', productLineId: 'product', revision: 5, caseRevision: 10, documentRevision: 4, dismissedGapIds: ['a', 'b'] }
  const save = (overrides = {}) => applyDismissalPatch(original, { data: { receipt: { ...receipt, ...overrides } } }, 'product', { gapId: 'a', reason: 'checked' })
  const result = save()
  expect(result?.response.runtime?.evolution.gaps.map(g => g.status)).toEqual(['dismissed', 'open', 'open'])
  expect(result?.response.runtime?.evolution.gaps[0]).toMatchObject({ resolutionReason: 'checked', input: { engineeringImpact: false } })
  expect(result?.response.runtime?.caseRevision).toBe(10)
  expect(result?.snapshot?.case.revision).toBe(4)
  expect(result?.snapshot?.products[0].revision).toBe(5)
  expect(result?.response.runtime?.products[0].revision).toBe(5)
  expect(gap.status).toBe('open')
  for (const stale of [{ caseId: 'elsewhere' }, { productLineId: 'second' }, { revision: 6 }, { documentRevision: 7 }, { caseRevision: 11 }, { dismissedGapIds: ['a'] }]) {
    expect(save(stale)).toBeUndefined()
  }
})
