import { preserveFeatureCoverage } from './source-coverage'
import { featureInvestigationRecordSchema } from '../investigations/contracts'
import { derivationInputHash, refreshFeatureDerivations } from './feature-derivation'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import type { SuperBomModel } from '../../domain/super-bom-model'
import { ProductRequirementGapEntity } from '../evolution/entities'
import type { DocumentFeatureObservation } from './contracts'
import { DocumentBomArtifactEntity, type LifecycleCaseProductEntity } from './document-bom.entities'
import { documentHash, documentPayload, type DocumentBomStore, type DocumentTransaction } from './document-bom.store'
import { assertDocumentEvidence, invalidateDocumentEngineering, requireConfirmedProduct } from './document-product.service'
import { featureDiagnostics, modelFromContext } from './engineering'
import { featureReviewRecordSchema, type FeatureReviewInput, type FeatureReviewRecord } from './feature-review-contracts'

/** A single-product human decision. It does not publish a model or a reusable Agent experience. */
export function prepareFeatureReview(model: SuperBomModel, observations: DocumentFeatureObservation[], input: FeatureReviewInput) {
  const definition = getSuperBomFeatures(model).find(f => f.key === input.featureKey)
  if (!definition) throw new DomainRuleViolation('feature_not_in_contract', '请选择当前超级 BOM 中的特征')
  const decision = input.decision
  if (decision.mode === 'not_applicable') {
    if (definition.required || definition.matchPolicy.requiredForMatch) throw new DomainRuleViolation('required_feature_not_applicable', '必填或匹配必需特征需要填写有效值')
    return null
  }
  let candidate: Omit<DocumentFeatureObservation, 'confidence'> | undefined = decision.mode === 'select' ? observations.find(o => o.featureKey === input.featureKey && documentHash({ value: o.value, unit: o.unit ?? '' }) === documentHash({ value: decision.value, unit: decision.unit ?? '' })) : { featureKey: input.featureKey, value: decision.value, unit: definition.unit || undefined, evidence: decision.evidence }
  if (decision.mode === 'select' && definition.valueType === 'multi_enum') {
    const values = Array.isArray(decision.value) ? decision.value : [decision.value]
    const matches = observations.filter(o => o.featureKey === input.featureKey && (o.unit ?? '') === (decision.unit ?? '') && values.some(v => (Array.isArray(o.value) ? o.value : [o.value]).includes(v)))
    if (values.length && values.every(v => matches.some(o => (Array.isArray(o.value) ? o.value : [o.value]).includes(v)))) {
      candidate = { featureKey: input.featureKey, value: [...new Set(values)], unit: definition.unit || undefined, evidence: matches.flatMap(o => o.evidence) }
    } else candidate = undefined
  }
  if (!candidate || candidate.featureKey !== input.featureKey) throw new DomainRuleViolation('feature_choice_stale', '所选值不属于当前特征，请刷新后重新选择')
  const selected = { featureKey: input.featureKey, value: candidate.value, ...(candidate.unit ? { unit: candidate.unit } : {}), confidence: 1, evidence: candidate.evidence, ...(candidate.derivation ? { derivation: candidate.derivation } : {}) }
  if (decision.mode === 'custom' && decision.unit && decision.unit !== definition.unit) throw new DomainRuleViolation('feature_unit_mismatch', '请使用当前特征定义中的单位')
  const blockers = featureDiagnostics(model, [selected]).filter(issue => issue.split(':')[1] === input.featureKey)
  if (blockers.length) throw new DomainRuleViolation('feature_validation_failed', blockers.join('; '))
  return selected
}

export function currentFeatureReview(record: FeatureReviewRecord, artifactId: string, product: Pick<LifecycleCaseProductEntity, 'artifacts' | 'observations' | 'input'>) {
  if (record.contextId !== product.artifacts.context || record.sourceHash !== documentHash(product.input.sourceReferences)) return false
  const values = product.observations.filter(o => o.featureKey === record.featureKey)
  if (record.mode === 'not_applicable') return values.length === 0
  return values.length === 1 && values[0].humanReview?.artifactId === artifactId && record.selected !== null && documentHash({ value: values[0].value, unit: values[0].unit ?? '' }) === documentHash({ value: record.selected.value, unit: record.selected.unit ?? '' })
}

export async function applyFeatureReview(store: DocumentBomStore, tx: DocumentTransaction, input: FeatureReviewInput) {
  const product = requireConfirmedProduct(tx)
  const context = await store.requireArtifact(tx, 'context', product.artifacts.context)
  const model = modelFromContext(context.payload)
  await refreshFeatureDerivations(tx, model, context.id)
  await assertDocumentEvidence(tx, product.input.sourceReferences)
  if (input.investigationId) {
    const report = await store.requireArtifact(tx, 'feature_investigation', input.investigationId)
    const record = featureInvestigationRecordSchema.parse(report.payload)
    if (record.featureKey !== input.featureKey || record.productRevision !== product.revision || record.contextId !== context.id || record.sourceHash !== documentHash(product.input.sourceReferences)) throw new DomainRuleViolation('feature_investigation_stale', '调查后产品或来源已变化，请重新调查后再采纳')
    const decision = input.decision
    if (decision.mode !== 'custom' || !record.result.candidates.some(c => documentHash({ value: c.value, unit: c.unit ?? '', evidence: c.valueEvidence }) === documentHash({ value: decision.value, unit: decision.unit ?? '', evidence: decision.evidence }))) throw new DomainRuleViolation('feature_investigation_choice_invalid', '只能采纳此报告中的候选值；其他取值请使用人工填写并说明依据')
  }
  const selected = prepareFeatureReview(model, product.observations, input)
  if (selected) {
    if (selected.evidence.some(e => !product.input.sourceReferences.some(ref => ref.sourceId === e.sourceId))) throw new DomainRuleViolation('product_source_mismatch', '引用资料不属于当前产品')
    await assertDocumentEvidence(tx, selected.evidence)
  }
  const record = featureReviewRecordSchema.parse({ ...(input.investigationId ? { investigationId: input.investigationId } : {}), featureKey: input.featureKey, mode: input.decision.mode,
    contextId: context.id, sourceHash: documentHash(product.input.sourceReferences), previous: product.observations.filter(o => o.featureKey === input.featureKey),
    derivationInputHash: derivationInputHash(model, product.observations, context.id, input.featureKey),
    selected, reason: input.reason, reviewedById: tx.actor.scope.userId, reviewedAt: new Date().toISOString() })
  const artifact = await store.artifact(tx, 'feature_review', documentPayload(record))
  const next: DocumentFeatureObservation[] = selected ? [{ ...selected, humanReview: { artifactId: artifact.id, reviewedById: record.reviewedById, reviewedAt: record.reviewedAt, reason: record.reason } }] : []
  const before = product.observations
  product.observations = [...before.filter(o => o.featureKey !== input.featureKey), ...next]
  await refreshFeatureDerivations(tx, model, context.id)
  await preserveFeatureCoverage(store, tx, before, input.featureKey, artifact.id)
  const repository = tx.manager.getRepository(ProductRequirementGapEntity)
  const gaps = await repository.find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, contextArtifactId: context.id }) })
  for (const gap of gaps.filter(g => g.input.category === 'source_conflict' && g.input.featureKey === input.featureKey)) {
    gap.status = 'adopted'; gap.resolutionReason = input.reason; gap.resolvedById = tx.actor.scope.userId; gap.resolutionArtifactId = artifact.id
    await repository.save(gap)
  }
  invalidateDocumentEngineering(product)
  product.blockers = [...featureDiagnostics(model, product.observations)]
  product.extractionComplete = product.blockers.length === 0
  return { artifactId: artifact.id, status: product.extractionComplete ? 'extraction_ready_for_review' : 'feature_manually_reviewed' }
}

/** A stale human decision must not close a conflict after another edit or model adoption. */
export async function validManualConflictResolution(tx: DocumentTransaction, id: string) {
  const product = requireConfirmedProduct(tx)
  const artifact = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id, caseId: product.caseId, productLineId: product.id, kind: 'feature_review' }))
  const record = featureReviewRecordSchema.safeParse(artifact?.payload)
  return record.success && currentFeatureReview(record.data, id, product)
}
