import { In, type EntityManager } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { getSuperBomFeatures, parseSuperBomModel, type SuperBomFeature } from '../../domain/super-bom-model'
import { DocumentBomArtifactEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleSourceDocumentEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import { featureReviewRecordSchema } from '../runtime/feature-review-contracts'
import { currentFeatureReview } from '../runtime/feature-review'
import { documentJsonSchema } from '../runtime/contracts'
import type { FeatureChangeRequestEntity } from './entities'
import type { RawExtractionExample, RawExtractionInput } from './raw-extraction-evaluation'

export function rawExtractionFeature(feature: SuperBomFeature): RawExtractionInput['feature'] {
  return { key: feature.key, name: feature.name, ...(feature.description ? { description: feature.description } : {}), aliases: feature.aliases, valueType: feature.valueType, unit: feature.unit, options: feature.options.map(option => documentJsonSchema.parse(option)) }
}

/** Up to five current human-reviewed examples from separate sources, among the latest 200 reviews. */
export async function reviewedExtractionExamples(manager: EntityManager, scope: LifecycleScope, request: FeatureChangeRequestEntity): Promise<RawExtractionExample[]> {
  const reviews = await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(scope, { kind: 'feature_review' }), order: { createdAt: 'DESC', id: 'DESC' }, take: 200 })
  if (!reviews.length) return []
  const ids = [...new Set(reviews.flatMap(r => r.productLineId ? [r.productLineId] : []))]
  const products = await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(scope, { id: In(ids) }) })
  const contexts = await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(scope, { kind: 'context', id: In(products.flatMap(p => p.artifacts.context ? [p.artifacts.context] : [])) }) })
  const draft = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: request.draftVersionId }))
  const features = getSuperBomFeatures(parseSuperBomModel(draft.model))
  const excludedSources = new Set(request.engineeringInputs?.product.sourceReferences.map(r => r.sourceId))
  const examples: RawExtractionExample[] = []
  const selected = new Set<string>()
  for (const review of reviews) {
    const product = products.find(p => p.id === review.productLineId && p.caseId === review.caseId)
    const context = contexts.find(c => c.id === product?.artifacts.context && c.payload['familyId'] === request.familyId)
    const parsed = featureReviewRecordSchema.safeParse(review.payload)
    if (!product || product.id === request.productLineId || !context || !parsed.success || parsed.data.selected?.derivation || !parsed.data.selected?.evidence.length || !currentFeatureReview(parsed.data, review.id, product)) continue
    const record = parsed.data
    const feature = features.find(f => f.key === record.featureKey)
    const identity = `${product.id}:${record.featureKey}`
    if (!feature || selected.has(identity) || product.input.sourceReferences.some(r => excludedSources.has(r.sourceId))) continue
    const chunks: RawExtractionInput['chunks'] = []
    let stale = false
    for (const ref of [...new Map(product.input.sourceReferences.map(r => [r.sourceId, r])).values()]) {
      const source = await manager.getRepository(LifecycleSourceDocumentEntity).findOneBy(scopedWhere<LifecycleSourceDocumentEntity>(scope, { id: ref.sourceId, caseId: product.caseId }))
      const snapshot = await manager.getRepository(DocumentBomSourceSnapshotEntity).findOneBy(scopedWhere<DocumentBomSourceSnapshotEntity>(scope, { caseId: product.caseId, sourceId: ref.sourceId, sourceRevision: ref.sourceRevision }))
      if (!snapshot || source?.snapshotRevision !== ref.sourceRevision || !['recognized', 'reviewed'].includes(source.status)) { stale = true; break }
      chunks.push(...snapshot.snapshot.chunks.map(c => ({ sourceId: ref.sourceId, chunkId: c.id, text: c.text })))
    }
    if (stale || !chunks.length || chunks.reduce((n, c) => n + c.text.length, 0) > 100000) continue
    selected.add(identity)
    examples.push({ id: `feedback_${review.id}`, input: { product: { name: product.input.name, model: product.input.model, equipmentTag: product.input.equipmentTag }, feature: rawExtractionFeature(feature), chunks }, expected: { status: 'identified', value: record.selected!.value, unit: record.selected!.unit } })
    if (examples.length === 5) break
  }
  return examples
}
