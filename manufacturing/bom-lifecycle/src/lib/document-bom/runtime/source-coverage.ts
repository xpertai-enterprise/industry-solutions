import { z } from 'zod/v3'
import { In } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { DocumentBomArtifactEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, type LifecycleCaseProductEntity } from './document-bom.entities'
import { DocumentBomStore, documentHash, documentPayload, requireDocumentProduct, type DocumentTransaction } from './document-bom.store'

export const sourceCoverageInputSchema = z.object({
  sourceId: z.string().uuid(), sourceRevision: z.string().min(1).max(240), chunkId: z.string().min(1).max(240),
  disposition: z.enum(['requirements', 'reference_only']),
  explanation: z.string().trim().min(10).max(2000)
}).strict()
// References are resolved by the server from persisted, attributable outputs.
export const sourceCoverageSchema = sourceCoverageInputSchema.extend({
  featureKeys: z.array(z.string()), intentIds: z.array(z.string()), gapIds: z.array(z.string().uuid())
}).strict()
export type SourceCoverageInput = z.infer<typeof sourceCoverageInputSchema>
export type SourceCoverage = z.infer<typeof sourceCoverageSchema>
type Product = Pick<LifecycleCaseProductEntity, 'id' | 'caseId' | 'input' | 'artifacts' | 'observations' | 'changeIntents'>
type Gap = Pick<ProductRequirementGapEntity, 'id' | 'productLineId' | 'input'>
type Snapshot = Pick<DocumentBomSourceSnapshotEntity, 'sourceId' | 'sourceRevision' | 'snapshot'>
type Artifact = Pick<DocumentBomArtifactEntity, 'productLineId' | 'kind' | 'revision' | 'payload'>
type Source = Pick<LifecycleSourceDocumentEntity, 'id' | 'snapshotRevision' | 'status'>
export interface SourceCoverageState {
  productLineId: string; total: number; reviewed: number; missingChunkIds: string[]
  unavailableSourceIds: string[]
  pending: Array<{ sourceId: string; sourceRevision: string; chunkId: string; offset: number }>
}

function associatedRequirements(product: Product, gaps: Gap[], review: SourceCoverageInput) {
  const hasEvidence = (e: { sourceId: string; sourceRevision: string; chunkId: string }) => e.sourceId === review.sourceId && e.sourceRevision === review.sourceRevision && e.chunkId === review.chunkId
  return {
    features: product.observations.filter(o => o.evidence.some(hasEvidence)),
    intents: product.changeIntents.filter(i => i.evidence.some(hasEvidence)),
    gaps: gaps.filter(g => g.productLineId === product.id && g.input.evidence.some(hasEvidence))
  }
}
function coverageOutputs(product: Product, gaps: Gap[], review: SourceCoverage, version = 1) {
  const associated = associatedRequirements(product, gaps, review)
  const { features, intents } = associated
  if (review.featureKeys.some(k => !features.some(f => f.featureKey === k)) || review.intentIds.some(id => !intents.some(i => i.id === id)) || review.gapIds.some(id => !associated.gaps.some(g => g.id === id))) throw new DomainRuleViolation('coverage_reference_missing', 'Coverage must reference saved items with evidence from this exact source chunk')
  if (features.some(f => !review.featureKeys.includes(f.featureKey)) || intents.some(i => !review.intentIds.includes(i.id)) || associated.gaps.some(g => !review.gapIds.includes(g.id))) throw new DomainRuleViolation('coverage_reference_incomplete', 'Include every saved requirement associated with this source chunk')
  if (review.disposition === 'requirements' && !features.length && !intents.length && !associated.gaps.length) throw new DomainRuleViolation('coverage_empty', 'Save the requirements before marking this chunk covered')
  if (review.disposition === 'reference_only' && (features.length || intents.length || associated.gaps.length)) throw new DomainRuleViolation('coverage_has_requirements', 'This chunk contains saved requirements and cannot be marked reference-only')
  // Human attribution and confidence alone do not change a clause's semantic output.
  const sorted = <T extends object>(values: T[]) => values.slice().sort((a, b) => documentHash(a).localeCompare(documentHash(b)))
  return documentHash({ features: sorted(features.map(f => ({ featureKey: f.featureKey, value: f.value, unit: f.unit, evidence: sorted(f.evidence) }))),
    intents: sorted(intents), gaps: sorted(associated.gaps.map(g => ({ id: g.id, input: version === 1 ? g.input : { ...g.input, evidence: sorted(g.input.evidence.filter(e => e.sourceId === review.sourceId && e.sourceRevision === review.sourceRevision && e.chunkId === review.chunkId)) } }))) })
}

/** Upgrade valid old reviews before appending provenance; old artifacts remain immutable. */
export async function preserveRequirementCoverage(tx: DocumentTransaction, gaps: ProductRequirementGapEntity[], gapId: string, input: ProductRequirementGapEntity['input']) {
  const product = requireDocumentProduct(tx)
  const before = gaps.find(g => g.id === gapId)
  if (!before) return
  const artifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'source_coverage' }), order: { revision: 'DESC' } })
  const seen = new Set<string>()
  const store = new DocumentBomStore(tx.manager.connection)
  const after = gaps.map(g => g.id === gapId ? { ...g, input } : g)
  for (const artifact of artifacts) {
    if (artifact.payload['scopeHash'] !== sourceCoverageScopeHash(product) || artifact.payload['contextId'] !== product.artifacts.context) continue
    const parsed = sourceCoverageSchema.safeParse(artifact.payload['review'])
    if (!parsed.success) continue
    const review = parsed.data, key = JSON.stringify([review.sourceId, review.chunkId])
    if (seen.has(key)) continue
    seen.add(key)
    if (artifact.payload['scanVersion'] !== 1 || !review.gapIds.includes(gapId)) continue
    try {
      if (artifact.payload['outputHash'] !== coverageOutputs(product, gaps, review)) continue
      await store.artifact(tx, 'source_coverage', documentPayload({ ...artifact.payload, scanVersion: 2, outputHash: coverageOutputs(product, after, review, 2) }))
    } catch (error) {
      if (!(error instanceof DomainRuleViolation)) throw error
      // Already stale or incomplete evidence must still be reviewed by the scanning task.
    }
  }
}

function savedSourceReviews(product: Product, artifacts: Artifact[]) {
  const scopeHash = sourceCoverageScopeHash(product)
  const reviews = new Map<string, { review: SourceCoverage; outputHash: string; version: number; revision: number }>()
  for (const artifact of artifacts.filter(a => a.productLineId === product.id && a.kind === 'source_coverage').slice().sort((a, b) => b.revision - a.revision)) {
    if (![1, 2].includes(Number(artifact.payload['scanVersion'])) || artifact.payload['scopeHash'] !== scopeHash || artifact.payload['contextId'] !== product.artifacts.context) continue
    const parsed = sourceCoverageSchema.safeParse(artifact.payload['review'])
    const outputHash = artifact.payload['outputHash']
    if (!parsed.success || typeof outputHash !== 'string') continue
    const identity = JSON.stringify([parsed.data.sourceId, parsed.data.chunkId])
    if (!reviews.has(identity)) reviews.set(identity, { review: parsed.data, outputHash, revision: artifact.revision, version: Number(artifact.payload['scanVersion']) })
  }
  return reviews
}

/** Carry forward an existing scan only for the field just decided by the user.
 * Original scans and human decisions remain separate, immutable evidence. */
export async function preserveFeatureCoverage(store: DocumentBomStore, tx: DocumentTransaction, before: Product['observations'], featureKey: string, featureReviewArtifactId: string) {
  const product = requireDocumentProduct(tx)
  if (!before.some(o => o.featureKey === featureKey && o.evidence.length)) return
  const scope = { caseId: product.caseId, productLineId: product.id }
  const artifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { ...scope, kind: 'source_coverage' }) })
  const entries = [...savedSourceReviews(product, artifacts).values()].filter(entry => entry.review.featureKeys.includes(featureKey))
  if (!entries.length) return
  const gaps = await tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, scope) })
  const previous = { ...product, observations: before }
  const corrected = { ...product, observations: [...before.filter(o => o.featureKey !== featureKey), ...product.observations.filter(o => o.featureKey === featureKey)] }
  for (const { review, outputHash, version, revision } of entries) {
    let updated: string
    try {
      if (coverageOutputs(previous, gaps, review, version) !== outputHash) continue
      updated = coverageOutputs(product, gaps, review, version)
      if (updated === outputHash || coverageOutputs(corrected, gaps, review, version) !== updated) continue
    } catch (error) {
      // Removed evidence, new requirements and stale references require another real scan.
      if (error instanceof DomainRuleViolation) continue
      throw error
    }
    await store.artifact(tx, 'source_coverage', documentPayload({ scanVersion: version, review, contextId: product.artifacts.context,
      scopeHash: sourceCoverageScopeHash(product), outputHash: updated, previousCoverageRevision: revision, featureReviewArtifactId }))
  }
}

/** Bind scope and content, not execution: completed chunks survive an interrupted task. */
export const sourceCoverageScopeHash = (product: Pick<Product, 'id' | 'artifacts' | 'input'>) => documentHash({ productLineId: product.id, contextId: product.artifacts.context, input: product.input })

export function projectSourceCoverage(product: Product, snapshots: Snapshot[], artifacts: Artifact[], gaps: Gap[], sources: Source[]): SourceCoverageState {
  const result: SourceCoverageState = { productLineId: product.id, total: 0, reviewed: 0, missingChunkIds: [], unavailableSourceIds: [], pending: [] }
  const reviews = savedSourceReviews(product, artifacts)
  for (const ref of new Map(product.input.sourceReferences.map(e => [e.sourceId, e])).values()) {
    const source = sources.find(s => s.id === ref.sourceId)
    const snapshot = snapshots.find(s => s.sourceId === ref.sourceId && s.sourceRevision === ref.sourceRevision)
    if (!source || source.snapshotRevision !== ref.sourceRevision || !['recognized', 'reviewed'].includes(source.status) || !snapshot?.snapshot.chunks.some(c => c.text.trim()) || new Set(snapshot.snapshot.chunks.map(c => c.id)).size !== snapshot.snapshot.chunks.length || product.input.sourceReferences.some(e => e.sourceId === ref.sourceId && e.sourceRevision !== ref.sourceRevision)) {
      result.unavailableSourceIds.push(ref.sourceId)
      continue
    }
    for (const [offset, chunk] of snapshot.snapshot.chunks.entries()) {
      // Parser whitespace carries no requirements. Keep original offsets and the immutable snapshot.
      if (!chunk.text.trim()) continue
      result.total++
      const entry = reviews.get(JSON.stringify([ref.sourceId, chunk.id]))
      let current = false
      try {
        current = Boolean(entry && chunk.text.trim() && entry.review.sourceRevision === ref.sourceRevision && entry.outputHash === coverageOutputs(product, gaps, entry.review, entry.version))
      } catch (error) {
        if (!(error instanceof DomainRuleViolation)) throw error
        // Missing or stale review references remain pending.
      }
      if (current) result.reviewed++
      else { result.missingChunkIds.push(chunk.id); result.pending.push({ sourceId: ref.sourceId, sourceRevision: ref.sourceRevision, chunkId: chunk.id, offset }) }
    }
  }
  if (!product.input.sourceReferences.length) result.unavailableSourceIds.push('unassigned')
  return result
}

export async function readSourceCoverage(tx: DocumentTransaction) {
  const product = requireDocumentProduct(tx)
  const sourceIds = [...new Set(product.input.sourceReferences.map(e => e.sourceId))]
  const [snapshots, artifacts, gaps, sources] = await Promise.all([
    tx.manager.getRepository(DocumentBomSourceSnapshotEntity).find({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(tx.actor.scope, { caseId: product.caseId, sourceId: In(sourceIds) }) }),
    tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'source_coverage' }), order: { revision: 'DESC' } }),
    tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id }) }),
    tx.manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(tx.actor.scope, { caseId: product.caseId, id: In(sourceIds) }) })
  ])
  return projectSourceCoverage(product, snapshots, artifacts, gaps, sources)
}

export async function requireSourceChunkRead(tx: DocumentTransaction, input: SourceCoverageInput) {
  const product = requireDocumentProduct(tx), reviewInput = sourceCoverageInputSchema.parse(input)
  if (!product.artifacts.context) throw new DomainRuleViolation('product_artifact_required', 'Bind the current product model before scanning requirements')
  if (product.phase !== 'features_draft') throw new DomainRuleViolation('product_extraction_not_writable', 'Review source requirements while the product feature draft is editable')
  if (!product.input.sourceReferences.some(e => e.sourceId === reviewInput.sourceId)) throw new DomainRuleViolation('product_source_mismatch', 'Source is not assigned to this product')
  if (!product.input.sourceReferences.some(e => e.sourceId === reviewInput.sourceId && e.sourceRevision === reviewInput.sourceRevision)) throw new DomainRuleViolation('source_revision_stale', 'Review the current source revision assigned to this product')
  const source = await tx.manager.getRepository(LifecycleSourceDocumentEntity).findOneBy(scopedWhere<LifecycleSourceDocumentEntity>(tx.actor.scope, { id: reviewInput.sourceId, caseId: product.caseId }))
  if (!source || source.snapshotRevision !== reviewInput.sourceRevision || !['recognized', 'reviewed'].includes(source.status)) throw new DomainRuleViolation('source_revision_stale', 'Refresh the current readable source before reviewing requirements')
  const snapshot = await tx.manager.getRepository(DocumentBomSourceSnapshotEntity).findOneBy(scopedWhere<DocumentBomSourceSnapshotEntity>(tx.actor.scope, { caseId: product.caseId, sourceId: reviewInput.sourceId, sourceRevision: reviewInput.sourceRevision }))
  if (!snapshot?.snapshot.chunks.find(c => c.id === reviewInput.chunkId)?.text.trim()) throw new DomainRuleViolation('coverage_source_missing', 'Read a non-empty current source chunk before reviewing its coverage')
  if (tx.actor.surface !== 'agent' || tx.actor.execution?.nodeKey !== 'product-features' || tx.actor.execution.caseId !== product.caseId || tx.actor.execution.productLineId !== product.id) throw new DomainRuleViolation('coverage_execution_required', 'Scan requirements through the product-scoped extraction task')
  const read = await tx.manager.getRepository(DocumentBomSourceReadEntity).findOneBy(scopedWhere<DocumentBomSourceReadEntity>(tx.actor.scope, { caseId: product.caseId, productScope: product.id, operationId: tx.actor.execution.operationId, sourceId: reviewInput.sourceId, sourceRevision: reviewInput.sourceRevision, chunkId: reviewInput.chunkId }))
  if (!read) throw new DomainRuleViolation('coverage_read_required', 'Read this chunk through document_requirement_scan or document_read_source in the current product task before reviewing it')
  return { product, reviewInput }
}

export async function prepareCoverage(tx: DocumentTransaction, input: SourceCoverageInput) {
  const { product, reviewInput } = await requireSourceChunkRead(tx, input)
  const gaps = await tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id }) })
  const associated = associatedRequirements(product, gaps, reviewInput)
  const review: SourceCoverage = { ...reviewInput, featureKeys: [...new Set(associated.features.map(f => f.featureKey))], intentIds: associated.intents.map(i => i.id), gapIds: associated.gaps.map(g => g.id) }
  return documentPayload({ scanVersion: 2, scopeHash: sourceCoverageScopeHash(product), review, contextId: product.artifacts.context, outputHash: coverageOutputs(product, gaps, review, 2) })
}

export const sourceCoverageIssues = (state: SourceCoverageState) => [...state.pending.map(p => 'source_requirement_coverage_missing:' + p.sourceId + ':' + p.chunkId), ...state.unavailableSourceIds.map(id => 'source_requirement_coverage_missing:' + id + ':source_unavailable')]
export async function assertSourceCoverage(tx: DocumentTransaction) { return sourceCoverageIssues(await readSourceCoverage(tx)) }
