import type { StudioI18n } from './i18n'
import { planReviewStatus, requirementReviewStatus, showPlanValue, showReferenceUnit } from './plan-review-presentation'
import type { PlanReviewRecord } from '../../document-bom/runtime/plan-review-contracts'
import type { RequirementRow } from './change-review-rows'

function requirement(comparisonState: RequirementRow['comparisonState'], reviewed = false, issues: string[] = []): RequirementRow {
  return { key: 'motor_paint', comparisonState, review: reviewed ? { reference: { mode: 'unknown' }, change: { mode: 'root_attribute' } } as PlanReviewRecord : undefined, issues } as RequirementRow
}

it('shows a saved unknown-reference decision as reviewed while preserving the unknown original value', () => {
  const row = requirement('unknown', true)
  expect(requirementReviewStatus(row)).toBe('planReviewed')
  expect(requirementReviewStatus(row, true)).toBe('planReviewed')
  expect(showPlanValue(null, { t: (key: string) => key } as StudioI18n)).toBe('planUnknown')
})

it('keeps unreviewed unknown references and outstanding checks visibly actionable', () => {
  expect(requirementReviewStatus(requirement('unknown'))).toBe('planUnknown')
  for (const reviewed of [false, true]) {
    const row = requirement('unknown', reviewed, ['reference_feature_unknown:motor_paint'])
    expect(requirementReviewStatus(row)).toBe('review')
    expect(requirementReviewStatus(row, true)).toBe('inlinePending')
  }
  expect(requirementReviewStatus(requirement('pending', true))).toBe('planPending')
})

it('preserves unchanged, automatic-change and saved-change statuses', () => {
  expect(requirementReviewStatus(requirement('unchanged'))).toBe('planUnchanged')
  expect(requirementReviewStatus(requirement('unchanged', true))).toBe('planReviewed')
  expect(requirementReviewStatus(requirement('changed'))).toBe('planAutomaticChange')
  expect(requirementReviewStatus(requirement('changed', true))).toBe('planReviewed')
})

it('does not label automatic decisions as human-reviewed merely because checks passed', () => {
  expect(planReviewStatus({ issues: [], review: undefined })).toBe('planAutomaticChange')
  expect(planReviewStatus({ issues: [], review: {} as PlanReviewRecord })).toBe('planReviewed')
  expect(planReviewStatus({ issues: ['reference_unit_mismatch:quantity'], review: {} as PlanReviewRecord })).toBe('planPending')
})

it('shows missing reference units without borrowing the target unit or flagging dimensionless values', () => {
  const i18n = { t: (key: string) => key } as StudioI18n
  expect(showReferenceUnit(undefined, '台份', i18n)).toBe('planUnitUnrecorded')
  expect(showReferenceUnit('', 'kW', i18n)).toBe('planUnitUnrecorded')
  expect(showReferenceUnit('V', 'kV', i18n)).toBe('V')
  expect(showReferenceUnit(undefined, undefined, i18n)).toBe('')
})
