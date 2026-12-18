import { evaluateFeatureDerivations, featureDerivationInputKeys, derivationTargets, isBidirectional } from '../../domain/feature-derivation'
import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import type { DocumentFeatureObservation } from './contracts'
import { DocumentBomArtifactEntity } from './document-bom.entities'
import { documentHash, requireDocumentProduct, type DocumentTransaction } from './document-bom.store'
import { featureReviewRecordSchema } from './feature-review-contracts'
import { createTerminologyValueNormalizer } from '../../domain/super-bom-terminology'
import { conflictResolutionSchema } from '../conflicts/contracts'

export type DerivationDecision = { featureKey: string; inputHash: string } & (
  { artifactId: string; absent: boolean } | { selected: DocumentFeatureObservation }
)

/** Includes the frozen rule and all independent inputs, including conditional inputs and their evidence. */
export function derivationInputHash(model: SuperBomModel, observations: DocumentFeatureObservation[], contextId: string, target: string) {
  const rules = (model.featureDerivations ?? []).filter(r => r.active && derivationTargets(r).includes(target))
  if (!rules.length) return undefined
  const features = getSuperBomFeatures(model)
  const keys = new Set(rules.flatMap(r => featureDerivationInputKeys(r, features, target)))
  const inputs = observations.filter(o => !o.derivation && keys.has(o.featureKey)).map(o => documentHash(o)).sort()
  return documentHash({ contextId, rules, inputs })
}

/** Rebuild server-derived candidates without overwriting direct evidence or human values. */
export function reconcileFeatureDerivations(model: SuperBomModel, observations: DocumentFeatureObservation[], contextId: string, decisions: DerivationDecision[] = []): DocumentFeatureObservation[] {
  const direct = observations.filter(o => !o.derivation)
  const results = evaluateFeatureDerivations(model.featureDerivations ?? [], getSuperBomFeatures(model), direct, model.terminology)
  const normalizeTerm = createTerminologyValueNormalizer(model.terminology)
  const output = [...direct]
  const suppressed = new Set<string>()
  for (const decision of decisions) {
    if (decision.inputHash !== derivationInputHash(model, direct, contextId, decision.featureKey)) continue
    const values = observations.filter(o => o.featureKey === decision.featureKey)
    let selected: DocumentFeatureObservation | undefined
    if ('selected' in decision) {
      if (values.length === 1 && documentHash(values[0]) === documentHash(decision.selected)) selected = values[0]
    } else selected = values.find(o => o.humanReview?.artifactId === decision.artifactId)
    if (selected || 'absent' in decision && decision.absent && !values.length) {
      suppressed.add(decision.featureKey)
      if (selected?.derivation) output.push(selected)
    }
  }
  for (const result of results) {
    if (suppressed.has(result.targetFeatureKey) || result.status === 'source_missing' || result.status === 'inapplicable' || result.status === 'consistent') continue
    const pendingReason = result.status === 'derived' ? undefined : result.status
    if (pendingReason && (!isBidirectional(result.rule) || direct.some(o => o.featureKey === result.targetFeatureKey && o.value !== null && o.value !== ''))) continue
    const value = result.status === 'derived' ? result.value : null
    const unit = result.status === 'derived' ? result.unit : undefined
    const rule = result.rule, source = direct.find(o => o.featureKey === result.sourceFeatureKey && o.value !== null && o.value !== '')!
    if (!source || !['string', 'number', 'boolean'].includes(typeof source.value)) continue
    // An equal direct value retains its direct source. A different value remains a conflict.
    const normalize = rule.kind === 'value_mapping' || rule.kind === 'rotation_plate' ? normalizeTerm : (v: DocumentFeatureObservation['value']) => v
    if (!pendingReason && output.some(o => o.featureKey === result.targetFeatureKey && documentHash([normalize(o.value), o.unit ?? '']) === documentHash([normalize(value), unit ?? '']))) continue
    const keys = new Set(featureDerivationInputKeys(rule, getSuperBomFeatures(model), result.targetFeatureKey))
    const inputs = direct.filter(o => keys.has(o.featureKey))
    const evidence = [...new Map(inputs.flatMap(o => o.evidence).map(e => [documentHash(e), e])).values()]
    const sourceUnit = result.sourceUnit ?? source.unit
    const derivation = { ...(pendingReason ? { pendingReason } : {}), ruleId: rule.id, ruleName: rule.name, contextId, inputHash: derivationInputHash(model, direct, contextId, result.targetFeatureKey)!,
      sourceFeatureKey: source.featureKey, sourceValue: source.value as string | number | boolean, ...(sourceUnit ? { sourceUnit } : {}) }
    output.push({ featureKey: result.targetFeatureKey, value, ...(unit ? { unit } : {}), confidence: Math.min(...inputs.map(o => o.confidence)), evidence: evidence.slice(0, 100), derivation })
  }
  const generated = new Set(output.filter(o => o.derivation).map(o => o.featureKey))
  return output.filter(o => o.value !== null || !generated.has(o.featureKey) || o.derivation?.pendingReason)
}

/** Persist in the caller's feature mutation transaction; old frozen products are never backfilled. */
export async function refreshFeatureDerivations(tx: DocumentTransaction, model: SuperBomModel, contextId: string) {
  const product = requireDocumentProduct(tx)
  if (!model.featureDerivations?.length && !product.observations.some(o => o.derivation)) return
  const repository = tx.manager.getRepository(DocumentBomArtifactEntity)
  const where = scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id })
  const reviews = await repository.find({ where: { ...where, kind: 'feature_review' }, order: { revision: 'DESC' } })
  const resolutions = await repository.find({ where: { ...where, kind: 'conflict_resolution' }, order: { revision: 'DESC' } })
  const resets = await repository.find({ where: { ...where, kind: 'feature_reset' } })
  const resetTime = Math.max(0, ...resets.map(r => r.createdAt.getTime()))
  const seen = new Set<string>(), decisions: DerivationDecision[] = []
  for (const review of [...reviews, ...resolutions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.revision - a.revision)) {
    if (review.createdAt.getTime() <= resetTime) continue
    if (review.kind === 'conflict_resolution') {
      const parsed = conflictResolutionSchema.safeParse(review.payload)
      if (!parsed.success || seen.has(parsed.data.featureKey)) continue
      const record = parsed.data; seen.add(record.featureKey)
      if (record.basis?.contextId === contextId && record.basis.sourceHash === documentHash(product.input.sourceReferences) && record.basis.derivationInputHash) {
        decisions.push({ featureKey: record.featureKey, inputHash: record.basis.derivationInputHash, selected: record.selected })
      }
      continue
    }
    const parsed = featureReviewRecordSchema.safeParse(review.payload)
    if (!parsed.success || seen.has(parsed.data.featureKey)) continue
    const record = parsed.data; seen.add(record.featureKey)
    if (record.contextId === contextId && record.sourceHash === documentHash(product.input.sourceReferences) && record.derivationInputHash) {
      decisions.push({ featureKey: record.featureKey, inputHash: record.derivationInputHash, artifactId: review.id, absent: record.mode === 'not_applicable' })
    }
  }
  product.observations = reconcileFeatureDerivations(model, product.observations, contextId, decisions)
  if (product.observations.length > 500) throw new DomainRuleViolation('feature_limit_exceeded', 'Resolve existing feature conflicts before adding more observations')
}
