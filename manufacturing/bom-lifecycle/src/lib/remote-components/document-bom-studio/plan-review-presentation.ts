import type { JsonValue } from '../../domain/types'
import type { StudioI18n } from './i18n'
import type { planReviewRows } from './plan-review-state'
import type { RequirementRow } from './change-review-rows'

export function planReviewStatus(row: Pick<ReturnType<typeof planReviewRows>[number], 'issues' | 'review'>) {
  return row.issues.length ? 'planPending' : row.review ? 'planReviewed' : 'planAutomaticChange'
}
export function requirementReviewStatus(row: RequirementRow, pending = false) {
  if (row.issues.length) return pending ? 'inlinePending' : 'review'
  if (row.comparisonState === 'pending') return 'planPending'
  if (row.review) return 'planReviewed'
  if (row.comparisonState === 'unchanged') return 'planUnchanged'
  return row.comparisonState === 'unknown' ? 'planUnknown' : planReviewStatus(row)
}
export function showReferenceUnit(unit: string | undefined, targetUnit: string | undefined, i18n: StudioI18n) {
  return unit?.trim() || (targetUnit?.trim() ? i18n.t('planUnitUnrecorded') : '')
}

export const showPlanValue = (value: JsonValue | undefined, i18n: StudioI18n): string => value === undefined || value === null ? i18n.t('planUnknown') : Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? i18n.t(value ? 'manualYes' : 'manualNo') : typeof value === 'object' ? JSON.stringify(value) : String(value)
export const changeLabels = { automatic: 'planAutomatic', root_attribute: 'planRootAttribute', add_component: 'planAdd', replace_component: 'planReplace', remove_component: 'planRemove', update_component_attribute: 'planUpdateComponent' } as const
const issueLabels = { reference_mapping_review_required: 'planMappingReview', reference_key_feature_review_required: 'planKeyFeatureReview', component_feature_target_required: 'planComponentTarget', reference_object_unresolved: 'planObjectMapping', reference_feature_unknown: 'planReferenceMissing', reference_unit_mismatch: 'planUnitMismatch', feature_change_unresolved: 'planTargetMissing', manual_change_clause_conflict: 'planClauseConflict' } as const
export function issueText(code: string, i18n: StudioI18n) { const key = code.split(':')[0] as keyof typeof issueLabels; return key in issueLabels ? i18n.t(issueLabels[key]) : code }
