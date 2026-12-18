import { Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import type { ViewedVisualAsset } from '../../agent/agents/requirement-evidence-specialist/requirement-baseline.middleware'
import { scopedWhere } from '../../application/core/scope'
import { FEATURE_INVESTIGATION_WORKFLOW_HASH } from '../../assistant/prompt-workflows/feature-investigation'
import { DomainRuleViolation } from '../../domain/errors'
import { DocumentBomStore, assertDocumentAuthority, documentHash, documentPayload } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomSourceReadEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { DocumentEvidenceService } from '../runtime/document-evidence.service'
import { assertDocumentEvidence } from '../runtime/document-product.service'
import { modelFromContext, featureDiagnostics } from '../runtime/engineering'
import type { DocumentActor, DocumentEvidence } from '../runtime/contracts'
import { featureInvestigationInputSchema, featureInvestigationRecordSchema, type FeatureInvestigationRecord } from './contracts'
import { canonicalInvestigationQuote } from './evidence-quote'
import { persistProductGap } from '../evolution/feature-gap.service'

/** Reports retain new qualified clauses as pending gaps. Applying values is a separate human action. */
@Injectable()
export class FeatureInvestigationService {
  constructor(private readonly store: DocumentBomStore, private readonly evidence: DocumentEvidenceService) {}
  async submit(actor: DocumentActor, raw: z.infer<typeof featureInvestigationInputSchema>, viewed: ReadonlyMap<string, ViewedVisualAsset>) {
    assertDocumentAuthority(actor, 'submit_feature_investigation')
    const execution = actor.execution
    if (actor.surface !== 'agent' || execution?.nodeKey !== 'product-feature-investigation' || (!execution.featureKey && !execution.gapId) || !execution.productLineId) throw new DomainRuleViolation('feature_investigation_scope_invalid', 'Run the selected feature investigation from Studio')
    const input = featureInvestigationInputSchema.parse(raw)
    const featureKey = execution.featureKey
    const { group } = await this.evidence.group(actor, input.groupId)
    return this.store.dataSource.transaction(async manager => {
      const { caseEntity, documentCase } = await this.store.requireCase(manager, execution.caseId, actor.scope, true)
      const product = await manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: execution.productLineId, caseId: execution.caseId }))
      if (group.productRevision !== product.revision || group.contextId !== product.artifacts.context || ['locked', 'reused'].includes(product.phase)) throw new DomainRuleViolation('feature_investigation_stale', 'Product changed during investigation; refresh and start a new investigation')
      const tx = { manager, caseEntity, documentCase, product, actor }
      // Recheck source revisions under the Case lock before accepting any report, including no-result.
      await assertDocumentEvidence(tx, product.input.sourceReferences)
      const repository = manager.getRepository(DocumentBomArtifactEntity)
      const searches = await repository.find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: execution.caseId, productLineId: product.id, kind: 'conflict_search' }), order: { createdAt: 'ASC' } })
      const scopedSearches = searches.filter(s => s.payload['groupId'] === input.groupId)
      if (!scopedSearches.length) throw new DomainRuleViolation('feature_investigation_search_required', 'Call document_conflict_search for this group before submitting a conclusion')
      const reads = await manager.getRepository(DocumentBomSourceReadEntity).find({ where: scopedWhere<DocumentBomSourceReadEntity>(actor.scope, { caseId: execution.caseId, productScope: product.id, operationId: execution.operationId }) })
      const requestHash = documentHash(input)
      const previous = await repository.find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: execution.caseId, productLineId: product.id, kind: 'feature_investigation' }) })
      const replay = previous.find(p => p.payload['requestHash'] === requestHash)
      if (replay) return { investigationId: replay.id, outcome: input.result.outcome, replayed: true }
      if (input.result.outcome !== 'limited' && scopedSearches.some(s => Array.isArray(s.payload['hits']) && s.payload['hits'].length > 0) && !reads.length) throw new DomainRuleViolation('feature_investigation_read_required', 'Read relevant search hits before concluding; search summaries alone are not investigation')
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      const model = modelFromContext(context.payload)
      const candidateValues = new Set(input.result.candidates.map(c => documentHash({ value: c.value, unit: c.unit ?? '' })))
      if (candidateValues.size !== input.result.candidates.length) throw new DomainRuleViolation('feature_investigation_duplicate_values', 'Conflict candidates must have distinct values')
      if (execution.gapId && input.result.candidates.length) throw new DomainRuleViolation('requirement_report_only', 'A requirement investigation records qualified clauses; only known feature investigations may suggest values')
      if (input.result.requirements.some(r => r.detail.applicability === 'unknown' || r.detail.unresolved.length || r.detail.condition || r.detail.constraint) && input.result.candidates.length) throw new DomainRuleViolation('conditional_value_requires_review', 'Qualified requirements cannot be flattened into a directly adoptable value')
      for (const [index, candidate] of input.result.candidates.entries()) {
        const issues = featureDiagnostics(model, [{ featureKey: featureKey!, value: candidate.value, unit: candidate.unit, confidence: 1, evidence: candidate.valueEvidence }]).filter(e => e.split(':')[1] === execution.featureKey)
        if (issues.length) throw new DomainRuleViolation('feature_investigation_value_invalid', `result.candidates[${index}]: ${issues.join('; ')}`)
      }
      const evidenceRepairs: NonNullable<FeatureInvestigationRecord['evidenceRepairs']> = []
      const cache: NonNullable<Parameters<typeof assertDocumentEvidence>[2]> = { sources: new Map(), snapshots: new Map() }
      const check = async (citation: z.infer<typeof featureInvestigationInputSchema>['result']['supportingEvidence'][number], path: string): Promise<DocumentEvidence> => {
        if (!group.sources.some(s => s.sourceId === citation.sourceId && s.revision === citation.sourceRevision) || !reads.some(r => r.sourceId === citation.sourceId && r.sourceRevision === citation.sourceRevision && r.chunkId === citation.chunkId)) throw new DomainRuleViolation('feature_investigation_unread_evidence', `${path}: first call document_conflict_read(${JSON.stringify({ groupId: input.groupId, sourceId: citation.sourceId, chunkId: citation.chunkId })}); copy one exact continuous quote from that returned chunk`)
        const { visualAssetId, ...reference } = citation
        let evidence: DocumentEvidence = reference
        if (visualAssetId) {
          const image = viewed.get(visualAssetId)
          if (!image?.sha256 || image.sourceDocumentId !== citation.sourceId || !image.page) throw new DomainRuleViolation('visual_evidence_receipt_invalid', `${path}: use an image actually viewed for this source in this investigation`)
          const receipt = await this.store.artifact(tx, 'visual_receipt', documentPayload({ contextId: group.contextId, operationId: group.operationId, sourceId: citation.sourceId, sourceRevision: citation.sourceRevision, quote: citation.quote, image }))
          evidence = { ...reference, visualReceiptId: receipt.id, page: image.page }
        }
        try { await assertDocumentEvidence(tx, [evidence], cache) }
        catch (error) {
          // Preserve revision, page and visual-receipt failures. Compatibility is
          // restricted to a textual quote in an already-authorized/read chunk.
          if (!(error instanceof DomainRuleViolation) || error.code !== 'source_evidence_mismatch' || evidence.visualReceiptId) throw error
          const source = cache.snapshots.get(`${evidence.sourceId}:${evidence.sourceRevision}`)?.snapshot.chunks.find(c => c.id === evidence.chunkId)
          const quote = source && canonicalInvestigationQuote(source.text, evidence.quote)
          if (quote === undefined) throw new DomainRuleViolation('feature_investigation_evidence_invalid', `${path}: quote does not match this exact chunk after newline-encoding compatibility. Call document_conflict_read(${JSON.stringify({ groupId: input.groupId, sourceId: evidence.sourceId, chunkId: evidence.chunkId })}) and copy one continuous original passage. Do not change words, numbers, spaces or punctuation, combine chunks, or retry unchanged input.`)
          evidenceRepairs.push({ path, reason: 'newline_encoding', submittedQuote: evidence.quote })
          evidence = { ...evidence, quote }
          await assertDocumentEvidence(tx, [evidence], cache)
        }
        return evidence
      }
      const candidates = []
      for (const [i, candidate] of input.result.candidates.entries()) {
        const valueEvidence: DocumentEvidence[] = []; const scopeEvidence: DocumentEvidence[] = []
        for (const [j, e] of candidate.valueEvidence.entries()) valueEvidence.push(await check(e, `result.candidates[${i}].valueEvidence[${j}]`))
        for (const [j, e] of candidate.scopeEvidence.entries()) scopeEvidence.push(await check(e, `result.candidates[${i}].scopeEvidence[${j}]`))
        candidates.push({ ...candidate, valueEvidence, scopeEvidence })
      }
      const supportingEvidence: DocumentEvidence[] = []
      for (const [i, e] of input.result.supportingEvidence.entries()) supportingEvidence.push(await check(e, `result.supportingEvidence[${i}]`))
      const requirements = []
      for (const [i, requirement] of input.result.requirements.entries()) {
        const evidence: DocumentEvidence[] = []
        for (const [j, e] of requirement.evidence.entries()) evidence.push(await check(e, `result.requirements[${i}].evidence[${j}]`))
        requirements.push({ ...requirement, evidence })
      }
      const queries = scopedSearches.map(s => z.object({ query: z.string(), sourceId: z.string().nullable(), warnings: z.array(z.string()) }).parse(s.payload))
      const relatedGapIds: string[] = []
      if (!execution.gapId) for (const requirement of requirements) {
        const gap = await persistProductGap(tx, {
          category: 'clarification', label: requirement.detail.subject.slice(0, 160), featureKey,
          value: null, engineeringImpact: true, explanation: input.result.summary.slice(0, 2000),
          detail: requirement.detail, evidence: requirement.evidence
        })
        relatedGapIds.push(gap.id)
      }
      const record = featureInvestigationRecordSchema.parse({ featureKey, gapId: execution.gapId, contextId: group.contextId, groupId: input.groupId, operationId: execution.operationId,
        relatedGapIds,
        productRevision: product.revision, sourceHash: documentHash(product.input.sourceReferences), workflowHash: FEATURE_INVESTIGATION_WORKFLOW_HASH, requestHash,
        result: { ...input.result, candidates, supportingEvidence, requirements }, ...(evidenceRepairs.length ? { evidenceRepairs } : {}), queries, sources: group.sources,
        readReferences: reads.map(r => ({ sourceId: r.sourceId, sourceRevision: r.sourceRevision, chunkId: r.chunkId })),
        previous: product.observations.filter(o => o.featureKey === execution.featureKey).map(o => ({ value: o.value, unit: o.unit })) })
      const artifact = await this.store.artifact(tx, 'feature_investigation', documentPayload(record))
      return { investigationId: artifact.id, featureKey: record.featureKey, gapId: record.gapId, relatedGapIds, outcome: record.result.outcome, result: record.result, evidenceRepairCount: evidenceRepairs.length, note: 'Report saved. Product values and approvals are unchanged. Qualified clauses remain pending requirements; a human reviews their applicability or applies an explicit candidate in Studio.' }
    })
  }
}
