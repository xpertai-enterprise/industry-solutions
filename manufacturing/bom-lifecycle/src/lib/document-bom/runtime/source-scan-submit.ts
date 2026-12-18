import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../domain/errors'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleCaseProductEntity } from './document-bom.entities'
import { sourceCoverageInputSchema, requireSourceChunkRead } from './source-coverage'
import { agentRequirementGapSchema, expandExtractionInput } from './agent-extraction-inputs'
import { DOCUMENT_ACTION_SCHEMAS, type DocumentActionKey } from './actions'
import type { DocumentActor, DocumentMutationReceipt } from './contracts'
import type { DocumentBomStore } from './document-bom.store'
import type { DocumentAgentWrites } from './agent-writes'
import type { DocumentQueryService } from './document-query.service'

export const scanResultSchema = z.object({ coverage: sourceCoverageInputSchema, gaps: z.array(agentRequirementGapSchema).max(20).default([]) }).strict()
export const scanSubmitSchema = z.object({ caseId: z.string().uuid(), productLineId: z.string().uuid(), results: z.array(z.unknown()).min(1).max(6) }).strict()

/** Partial receipts preserve successful chunks; a failed requirement never marks its chunk reviewed. */
export async function submitSourceScan(input: z.infer<typeof scanSubmitSchema>, actor: DocumentActor, callId: string, dependencies: {
  store: DocumentBomStore; writes: DocumentAgentWrites;
  get: () => ReturnType<DocumentQueryService['get']>;
  execute: (actor: DocumentActor, key: DocumentActionKey, input: unknown) => Promise<DocumentMutationReceipt>
}) {
  const { store, writes, execute } = dependencies
  const current = await dependencies.get()
  const product = current.runtime.products.find(p => p.id === input.productLineId)
  if (!product) throw new DomainRuleViolation('product_line_not_found', 'Use the current product')
  const sources = current.runtime.sources.filter(s => product.input.sourceReferences.some(r => r.sourceId === s.id && r.sourceRevision === s.revision))
  const items = []
  for (const [index, raw] of input.results.entries()) {
    let chunkId: string | undefined
    try {
      const result = scanResultSchema.parse(raw)
      chunkId = result.coverage.chunkId
      await store.dataSource.transaction(async manager => {
        const { caseEntity, documentCase } = await store.requireCase(manager, input.caseId, actor.scope)
        const product = await manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId, id: input.productLineId }))
        await requireSourceChunkRead({ manager, caseEntity, documentCase, product, actor }, result.coverage)
      })
      const gaps = result.gaps.map(gap => {
        const expanded = expandExtractionInput('put_requirement_gap', { gap }, sources, product.input.rawExtraction?.rows)
        const parsed = DOCUMENT_ACTION_SCHEMAS.put_requirement_gap.shape.gap.parse(expanded['gap'])
        if (parsed.evidence.some(e => e.sourceId !== result.coverage.sourceId || e.sourceRevision !== result.coverage.sourceRevision || e.chunkId !== chunkId)) throw new DomainRuleViolation('scan_evidence_chunk_mismatch', 'Use evidenceRefs from this result chunk. Cross-chunk scopeRefId is allowed, but the requirement citation must belong to the reviewed chunk.')
        return parsed
      })
      if (gaps.length && result.coverage.disposition !== 'requirements') throw new DomainRuleViolation('coverage_has_requirements', 'A result with requirements cannot be reference-only')
      for (const [gapIndex, gap] of gaps.entries()) {
        await writes.write(actor, 'put_requirement_gap', { caseId: input.caseId, productLineId: input.productLineId, gap }, `${callId}:${index}:gap:${gapIndex}`, (a, canonical) => execute(a, 'put_requirement_gap', canonical))
      }
      const receipt = await writes.write(actor, 'review_source_chunk', { caseId: input.caseId, productLineId: input.productLineId, coverage: result.coverage }, `${callId}:${index}:coverage`, (a, canonical) => execute(a, 'review_source_chunk', canonical))
      items.push({ index, chunkId, status: 'reviewed', revision: receipt.revision, artifactId: receipt.artifactId })
    } catch (error) {
      items.push({ index, chunkId, status: 'failed', code: error instanceof DomainRuleViolation ? error.code : 'scan_result_invalid', message: error instanceof Error ? error.message.slice(0, 1600) : 'Scan result failed' })
    }
  }
  return { items, nextAction: items.some(i => i.status === 'failed') ? 'Correct only failed results. Successful requirements and coverage are retained.' : 'Request document_requirement_scan for the next bounded batch; stop on run_budget_reached or source/size limitations.' }
}
