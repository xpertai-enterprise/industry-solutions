import { Injectable } from '@nestjs/common'
import { hasInvestigationTarget } from '../investigations/investigation-execution'
import type { KnowledgebaseApi } from '@xpert-ai/plugin-sdk'
import type { ViewedVisualAsset } from '../../agent/agents/requirement-evidence-specialist/requirement-baseline.middleware'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { FEATURE_CONFLICT_WORKFLOW_HASH } from '../../assistant/prompt-workflows/feature-conflict'
import { DocumentBomStore, documentPayload } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { DocumentEvidenceService } from '../runtime/document-evidence.service'
import { assertDocumentEvidence } from '../runtime/document-product.service'
import { documentJsonSchema, type DocumentActor } from '../runtime/contracts'
import { distinctFeatureValues } from '../runtime/feature-observations'
import { conflictFingerprint } from './conflict-policy'
import { investigationNavigation } from './investigation-navigation'
import { researchSubmissionGuide } from './research-submission'
import { conflictResearchSchema, investigationFindingSchema } from './investigation-contracts'
import { z } from 'zod/v3'

const inputEvidence = investigationFindingSchema.shape.valueEvidence.element.extend({ visualAssetId: z.string().optional() })
export const researchFindingsInput = z.array(investigationFindingSchema.extend({
  valueEvidence: z.array(inputEvidence).min(1).max(10), scopeEvidence: z.array(inputEvidence).max(10)
})).min(2).max(10)

@Injectable()
export class ConflictInvestigationService {
  constructor(private readonly store: DocumentBomStore, private readonly evidence: DocumentEvidenceService) {}
  private async group(actor: DocumentActor, groupId: string) {
    if (!hasInvestigationTarget(actor.execution) || actor.agentKey !== 'Agent_BomEngineer') throw new DomainRuleViolation('conflict_analysis_scope_mismatch', 'A selected product investigation is required')
    return (await this.evidence.group(actor, groupId)).group
  }
  async search(actor: DocumentActor, input: { groupId: string; sourceId?: string; query: string; offset: number }, api?: Pick<KnowledgebaseApi, 'search'>) {
    await this.group(actor, input.groupId)
    const result = await this.evidence.search(actor, input, api)
    // A search receipt records even no hits; source text must still be read before citation.
    await this.store.dataSource.transaction(async manager => {
      const { caseEntity, documentCase } = await this.store.requireCase(manager, actor.execution!.caseId, actor.scope)
      const product = await manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: actor.execution!.productLineId, caseId: actor.execution!.caseId }))
      await this.store.artifact({ manager, caseEntity, documentCase, product, actor }, 'conflict_search', documentPayload({ groupId: input.groupId, query: input.query, sourceId: input.sourceId ?? null, hits: result.chunks.map(c => c.evidenceReference), warnings: result.warnings }))
    })
    return result
  }
  async read(actor: DocumentActor, input: { groupId: string; sourceId: string; chunkId: string }) {
    const group = await this.group(actor, input.groupId)
    const ref = group.sources.find(s => s.sourceId === input.sourceId)
    if (!ref) throw new DomainRuleViolation('document_evidence_source_forbidden', 'Read only assigned sources')
    const record = await this.store.dataSource.getRepository(DocumentBomSourceSnapshotEntity).findOneByOrFail(scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId: actor.execution!.caseId, sourceId: ref.sourceId, sourceRevision: ref.revision }))
    const chunks = record.snapshot.chunks
    const index = chunks.findIndex(c => c.id === input.chunkId)
    if (index < 0) throw new DomainRuleViolation('source_evidence_reference_invalid', 'Select a returned source chunk')
    // Return adjacent clauses plus a bounded set of preceding heading chunks. These are
    // navigation hints, never an automatically inferred applicability relationship.
    const { indices, scopeAnchors } = investigationNavigation(chunks, index)
    const selected = indices.map(i => ({ ...chunks[i], offset: i, evidenceReference: { sourceId: ref.sourceId, sourceRevision: ref.revision, chunkId: chunks[i].id, ...(chunks[i].page ? { page: chunks[i].page } : {}) } }))
    await this.store.dataSource.getRepository(DocumentBomSourceReadEntity).createQueryBuilder().insert().values(selected.map(c => ({ ...scopedColumns(actor.scope), caseId: actor.execution!.caseId, productScope: actor.execution!.productLineId!, operationId: actor.execution!.operationId, sourceId: ref.sourceId, sourceRevision: ref.revision, chunkId: c.id }))).orIgnore().execute()
    return { chunks: selected, scopeAnchors: selected.filter(c => scopeAnchors.includes(c.offset)).map(c => c.evidenceReference), note: 'Compare scopeAnchors (nearest annex title / scope and its continuation) with the current product BEFORE comparing value clauses. These are navigation hints, not proof. If no scope anchors or their relationship is unclear, search annex titles, product applicability and exceptions, not just candidate values. A later page or repeated section number does not establish priority. Do not read remaining chunks.' }
  }
  async save(actor: DocumentActor, input: { groupId: string; findings: z.infer<typeof researchFindingsInput> }, viewed: ReadonlyMap<string, ViewedVisualAsset>) {
    if (actor.execution?.nodeKey !== 'product-feature-conflict') throw new DomainRuleViolation('conflict_analysis_scope_mismatch', 'Use the single-feature report tool for a general investigation')
    const group = await this.group(actor, input.groupId)
    return this.store.dataSource.transaction(async manager => {
      const { caseEntity, documentCase } = await this.store.requireCase(manager, actor.execution!.caseId, actor.scope, true)
      const product = await manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: caseEntity.id, id: actor.execution!.productLineId }))
      if (product.artifacts.context !== group.contextId || ['locked', 'reused'].includes(product.phase)) throw new DomainRuleViolation('document_evidence_group_stale', 'Product context changed or is no longer editable')
      const searches = await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: caseEntity.id, productLineId: product.id, kind: 'conflict_search' }) })
      if (!searches.some(s => s.payload['groupId'] === input.groupId)) throw new DomainRuleViolation('conflict_research_incomplete', 'Perform targeted supplementary search before saving research')
      const findings = researchFindingsInput.parse(input.findings)
      const values = distinctFeatureValues(product.observations, actor.execution!.featureKey!)
      const key = (value: z.infer<typeof documentJsonSchema>) => JSON.stringify(value)
      if (new Set(findings.map(f => key(f.value))).size !== values.length || findings.length !== values.length || values.some(v => !findings.some(f => key(f.value) === key(v.value)))) throw new DomainRuleViolation('conflict_research_incomplete', 'Research every current candidate value exactly once')
      const reads = await manager.getRepository(DocumentBomSourceReadEntity).find({ where: scopedWhere<DocumentBomSourceReadEntity>(actor.scope, { caseId: caseEntity.id, productScope: product.id, operationId: group.operationId }) })
      const wasRead = (citation: { sourceId: string; sourceRevision: string; chunkId: string }) => reads.some(r => r.sourceId === citation.sourceId && r.sourceRevision === citation.sourceRevision && r.chunkId === citation.chunkId)
      const readCall = (citation: { sourceId: string; chunkId: string }) => `document_conflict_read(${JSON.stringify({ groupId: input.groupId, sourceId: citation.sourceId, chunkId: citation.chunkId })})`
      const unreadIssues = values.flatMap((v, i) => v.evidence.filter(e => !wasRead(e)).map(e => `currentCandidates[${i}] (${key(v.value)}): 原冲突引用尚未读取。调用 ${readCall(e)}。`))
      const tx = { manager, caseEntity, documentCase, product, actor }
      for (const [i, finding] of findings.entries()) {
        for (const field of ['valueEvidence', 'scopeEvidence'] as const) {
          for (const [j, citation] of finding[field].entries()) {
            const path = `findings[${i}].${field}[${j}] (${key(finding.value)})`
            if (!group.sources.some(s => s.sourceId === citation.sourceId && s.revision === citation.sourceRevision)) {
              unreadIssues.push(`${path}: sourceId/sourceRevision 不在本组冻结来源中，请使用 document_plan_evidence 返回的来源和版本。`)
              continue
            }
            if (!wasRead(citation)) {
              unreadIssues.push(`${path}: 尚未在本次调查读取。调用 ${readCall(citation)}，再从返回的同一分块复制连续原文；document_context 中的摘要和历史读取不算本次原文读取。`)
              continue
            }
            if (citation.visualReceiptId) throw new DomainRuleViolation('visual_evidence_receipt_invalid', 'Do not supply an old visual receipt; view the image in this investigation')
            if (citation.visualAssetId) {
              const image = viewed.get(citation.visualAssetId)
              if (!image?.sha256 || image.sourceDocumentId !== citation.sourceId || !image.page) throw new DomainRuleViolation('visual_evidence_receipt_invalid', 'Use an image actually viewed for this source')
              const proof = await this.store.artifact(tx, 'visual_receipt', documentPayload({ contextId: group.contextId, operationId: group.operationId, sourceId: citation.sourceId, sourceRevision: citation.sourceRevision, quote: citation.quote, image }))
              citation.visualReceiptId = proof.id; citation.page = image.page
              delete citation.visualAssetId
            }
          }
        }
      }
      const research = conflictResearchSchema.parse({ groupId: input.groupId, contextId: group.contextId, operationId: group.operationId, featureKey: actor.execution!.featureKey,
        conflictHash: conflictFingerprint(product.observations, actor.execution!.featureKey!), workflowHash: FEATURE_CONFLICT_WORKFLOW_HASH, findings })
      const cache: NonNullable<Parameters<typeof assertDocumentEvidence>[2]> = { sources: new Map(), snapshots: new Map() }
      const citationIssues: string[] = []
      for (const [i, finding] of research.findings.entries()) {
        for (const field of ['valueEvidence', 'scopeEvidence'] as const) {
          for (const [j, citation] of finding[field].entries()) {
            if (!wasRead(citation) || !group.sources.some(s => s.sourceId === citation.sourceId && s.revision === citation.sourceRevision)) continue
            try { await assertDocumentEvidence(tx, [citation], cache) }
            catch (error) {
              if (!(error instanceof DomainRuleViolation) || error.code !== 'source_evidence_mismatch') throw error
              const chunks = cache.snapshots.get(`${citation.sourceId}:${citation.sourceRevision}`)?.snapshot.chunks ?? []
              const matchingReadChunks = chunks.filter(c => c.text.includes(citation.quote) && reads.some(r => r.sourceId === citation.sourceId && r.sourceRevision === citation.sourceRevision && r.chunkId === c.id)).slice(0, 3)
              citationIssues.push(`findings[${i}].${field}[${j}] (${JSON.stringify(finding.value)}): quote 不属于所填 chunkId=${citation.chunkId}。完整包含该引文且本次已读取的引用：${JSON.stringify(matchingReadChunks.map(c => ({ sourceId: citation.sourceId, sourceRevision: citation.sourceRevision, chunkId: c.id, ...(c.page ? { page: c.page } : {}) })))}。若有匹配，核对其上下文后使用对应引用；无匹配时调用 ${readCall(citation)}，复制同一分块内的一句连续原文。不要把标题与远处条款拼接，不要添加省略号、摘要或原文不存在的条款编号。`)
            }
          }
        }
      }
      if (unreadIssues.length || citationIssues.length) throw new DomainRuleViolation(unreadIssues.length ? 'conflict_research_unread_evidence' : 'conflict_research_evidence_mismatch', [...unreadIssues, ...citationIssues].join('\n'))
      const artifact = await this.store.artifact(tx, 'conflict_research', documentPayload(research))
      return { researchId: artifact.id, findings: research.findings, submissionGuide: researchSubmissionGuide(research), note: 'Investigation evidence saved; current feature values and approvals are unchanged.' }
    })
  }
}
