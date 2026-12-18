import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import { requirementRoute } from '../../document-bom/evolution/requirement-route'
import type { StudioI18n } from './i18n'
import { featureGapPresentation } from './feature-evolution-state'
export type Gap = StudioEvolution['gaps'][number]
export type Request = StudioEvolution['requests'][number]
export type GuidanceAction = 'reextract' | 'submit' | 'progress' | 'failure' | 'review' | 'adopt' | 'details' | 'inspectFeature' | 'feedback' | 'clarify' | 'business' | 'engineering' | 'ruleProgress'
type Key = Parameters<StudioI18n['t']>[0]
export function requirementGuidance(gap: Gap, request: Request | undefined, adopted: boolean, canReview: boolean): { action: GuidanceAction; hint: Key; label: Key } {
  if (!request && !gap.historical && !gap.ruleFeedbackSubmitted && gap.featureMapping) {
    if (gap.featureMapping.state === 'available') return { action: 'reextract', hint: 'guidanceMappingAvailable', label: 'analysisReextract' }
    return { action: 'inspectFeature', hint: gap.featureMapping.state === 'confirmed' ? 'guidanceMappingConfirmed' : 'guidanceMappingIdentified', label: 'guidanceMappingEvidence' }
  }
  if (gap.adoptionProgress === 'needs_extraction') return { action: 'reextract', hint: 'analysisAdoptedPending', label: 'analysisReextract' }
  if (gap.adoptionProgress === 'needs_review') return { action: 'details', hint: 'analysisAdoptedReview', label: 'guidanceDetailsButton' }
  if (gap.adoptionProgress === 'confirmed') return { action: 'details', hint: 'analysisAdoptedConfirmed', label: 'guidanceDetailsButton' }
  if (adopted || gap.status === 'adopted') return { action: 'details', hint: 'guidanceAdopted', label: 'guidanceDetailsButton' }
  if (gap.historical || ['dismissed', 'resolved'].includes(gap.status)) return { action: 'details', hint: 'guidanceClosed', label: 'guidanceDetailsButton' }
  if (request?.statusError) return { action: 'progress', hint: 'analysisStatusUnavailable', label: 'guidanceProgressButton' }
  const status = featureGapPresentation(gap, request ? [request] : []).status
  if (['failed', 'test_failed', 'stale', 'rejected'].includes(status) || request?.evaluation?.passed === false)
    return { action: 'failure', hint: 'guidanceFailed', label: 'guidanceFailureButton' }
  if (request?.receipt) return { action: 'adopt', hint: 'guidancePublished', label: 'guidanceAdoptButton' }
  if (status === 'approved') return { action: canReview ? 'review' : 'details', hint: 'guidanceApproved', label: canReview ? 'guidancePublishButton' : 'guidanceDetailsButton' }
  if (status === 'pending_approval') return { action: canReview ? 'review' : 'details', hint: 'guidanceReview', label: canReview ? 'guidanceReviewButton' : 'guidanceDetailsButton' }
  if (status === 'pending' || (!request && gap.taskStatus === 'queued')) return { action: 'progress', hint: 'analysisQueue', label: 'guidanceProgressButton' }
  if (status === 'preparing') return { action: 'progress', hint: 'analysisDraft', label: 'guidanceProgressButton' }
  if (status === 'testing') return { action: 'progress', hint: 'analysisChecking', label: 'guidanceProgressButton' }
  if (['pending', 'preparing', 'drafted', 'testing', 'approved', 'publishing'].includes(status) || ['queued', 'running', 'unknown'].includes(gap.taskStatus ?? ''))
    return { action: 'progress', hint: 'guidanceRunning', label: 'guidanceProgressButton' }
  if (request) return { action: 'details', hint: 'guidanceNeutral', label: 'guidanceDetailsButton' }
  switch (requirementRoute(gap.input.category).channel) {
    case 'model': return { action: 'submit', hint: 'guidanceSubmit', label: 'guidanceSubmitButton' }
    case 'feedback': return gap.ruleFeedbackSubmitted ? { action: 'ruleProgress', hint: 'guidanceFeedbackSubmitted', label: 'guidanceRule' } : { action: 'feedback', hint: 'guidanceFeedbackProposal', label: 'guidanceSubmitButton' }
    case 'business': return { action: 'business', hint: 'guidanceBusiness', label: 'guidanceBusinessButton' }
    case 'engineering': return { action: 'engineering', hint: 'guidanceEngineering', label: 'guidanceEngineeringButton' }
    default: return { action: 'clarify', hint: 'guidanceClarify', label: 'guidanceClarifyButton' }
  }
}
export function suggestionKey(category: Gap['input']['category']): Key {
  switch (category) {
    case 'new_feature': return 'guidanceNew'
    case 'enum_extension': return 'guidanceEnum'
    case 'alias': return 'guidanceAlias'
    case 'normalization': return 'guidanceNormalization'
    case 'business_info': return 'guidanceBusiness'
    case 'clarification': case 'source_conflict': return 'guidanceClarify'
    case 'structure_change': return 'guidanceEngineering'
    case 'feature_definition_update': case 'feature_assignment_update': case 'enum_option_retire': return 'guidanceRevision'
    default: return 'guidanceNeutral'
  }
}
export function failureAdvice(request?: Request, gap?: Pick<Gap, 'taskError' | 'taskStatus'>): Key {
  const failures = request ? request.failureReasons : gap?.taskError ? [gap.taskError] : []
  if (failures.some(reason => ['identity_mismatch', 'Evolution cannot proceed: identity_mismatch', 'Feature dispatch worker identity does not match the persisted event'].includes(reason))) return 'guidanceIdentityFailure'
  if (!request && gap?.taskStatus === 'failed') return 'guidanceStartupHelp'
  const codes = [...(request?.failureReasons ?? []), ...(request?.evaluation?.checks.filter(c => !c.passed).map(c => c.details) ?? [])]
  if (codes.some(code => ['feature_evaluation_model_not_configured', 'raw_evaluation_feature_missing', 'model_output_invalid', 'model_output_not_json', 'model_invocation_or_output_failed', 'model_invocation_timeout'].includes(code))) return 'guidanceMaintainer'
  if (codes.some(code => ['raw_evaluation_dataset_changed', 'feature_retry_scope_stale'].includes(code))) return 'guidanceSource'
  return 'guidanceVerify'
}
export function failedPublicationChecks(request: Request) { return request.evaluation?.checks.filter(check => check.blocking && !check.passed) ?? [] }
export function requirementStages(request: Request, adopted: boolean): { label: Key; state: Key }[] {
  const failed = ['failed', 'test_failed', 'stale', 'rejected'].includes(request.status)
  const draft = request.candidate ? 'guidancePassed' : failed ? 'guidanceFailure' : request.status === 'preparing' ? 'guidanceWorking' : 'guidanceWaiting'
  const check = request.evaluation ? (request.evaluation.passed ? 'guidancePassed' : 'guidanceFailure') : !request.candidate ? 'guidanceNotStarted' : failed ? 'guidanceFailure' : request.status === 'testing' ? 'guidanceWorking' : 'guidanceWaiting'
  const review = request.approval ? (request.approval.decision === 'approved' ? 'guidancePassed' : 'guidanceFailure') : request.evaluation?.passed && !failed ? 'guidanceWaiting' : 'guidanceNotStarted'
  return [
    { label: 'guidanceStageDraft', state: draft }, { label: 'guidanceStageCheck', state: check }, { label: 'guidanceStageReview', state: review },
    { label: 'guidanceStagePublish', state: request.receipt ? 'guidancePassed' : request.status === 'publishing' ? 'guidanceWorking' : request.approval?.decision === 'approved' ? 'guidanceWaiting' : 'guidanceNotStarted' },
    { label: 'guidanceStageAdopt', state: adopted ? 'guidancePassed' : request.receipt ? 'guidanceWaiting' : 'guidanceNotStarted' }
  ]
}
export function initialRevisionFeature(gap: Gap, keys: readonly string[]) { return gap.input.featureKey && keys.includes(gap.input.featureKey) ? gap.input.featureKey : '' }
