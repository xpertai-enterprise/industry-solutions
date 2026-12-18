import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import { documentHash } from '../runtime/document-bom.store'

export type ExtractionReleaseScope = { baseline: SuperBomModel; candidate: SuperBomModel }
export type ExtractionCheckPurpose = 'requested_change' | 'model_regression' | 'extractor_diagnostic'

/** Unchanged fields are diagnostics, not evidence that this model edit caused a regression. */
export function extractionCheckImpact(purpose: ExtractionCheckPurpose, featureKey: string, scope?: ExtractionReleaseScope) {
  if (!scope || purpose === 'requested_change') return { blocking: true, reason: 'requested_or_unverified_scope' }
  // These fixtures use their own fixed definitions, never the candidate model.
  if (purpose === 'extractor_diagnostic') return { blocking: false, reason: 'independent_extractor_fixture' }
  const snapshot = (model: SuperBomModel) => {
    const feature = getSuperBomFeatures(model).find(item => item.key === featureKey)
    return feature ? documentHash({ feature, bindings: model.featureBindings.filter(item => item.featureKey === featureKey) }) : undefined
  }
  const baselineHash = snapshot(scope.baseline)
  const candidateHash = snapshot(scope.candidate)
  const unchanged = Boolean(baselineHash && candidateHash && baselineHash === candidateHash)
  return { blocking: !unchanged, reason: unchanged ? 'unchanged_feature_definition_and_bindings' : 'affected_or_unverified_feature', baselineHash, candidateHash }
}
