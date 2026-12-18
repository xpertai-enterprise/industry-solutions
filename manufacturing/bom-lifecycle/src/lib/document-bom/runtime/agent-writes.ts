import { DomainRuleViolation } from '../../domain/errors'
import { documentHash } from './document-bom.store'
import type { DocumentActor, DocumentMutation, DocumentMutationReceipt } from './contracts'

type AgentMutation = Omit<DocumentMutation, 'expectedRevision' | 'operationId'> & { product?: { lineNo: string; rowIds?: string[]; rawExtraction?: { rows: { rowId: string }[] } } }
interface ProductBaseline { id: string; revision: number; lineNo: string; rowIds?: string[]; sourceAssociationUnresolved?: boolean }
interface CaseBaseline { revision: number; complete: boolean; products: Map<string, ProductBaseline> }

/** The model edits business data. Only an explicitly read snapshot authorizes a revision. */
export class DocumentAgentWrites {
  private readonly cases = new Map<string, CaseBaseline>()
  private readonly rowRevisions = new Map<string, Record<string, number>>()
  private queue: Promise<void> = Promise.resolve()

  // LangGraph can request several writes at once; serialize this execution's reads and writes.
  run<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  observe(caseId: string, revision: number, products: ProductBaseline[], complete: boolean) {
    this.cases.set(caseId, { revision, complete, products: new Map(products.map((product) => [product.id, { ...product }])) })
  }

  observeRows(caseId: string, revisions: Record<string, number>) { this.rowRevisions.set(caseId, { ...revisions }) }

  async write<T extends AgentMutation>(actor: DocumentActor, action: string, input: T, toolCallId: string,
    execute: (actor: DocumentActor, input: T & DocumentMutation) => Promise<DocumentMutationReceipt>
  ): Promise<DocumentMutationReceipt> {
    if (!actor.execution || actor.execution.caseId !== input.caseId) throw new DomainRuleViolation('document_execution_scope_mismatch', 'Run this tool through the matching Studio node.')
    if (!toolCallId.trim()) throw new DomainRuleViolation('document_tool_call_required', 'The runtime must provide a tool call identity. Start a new Studio execution; do not supply operationId in tool arguments.')
    const baseline = this.cases.get(input.caseId)
    if (!baseline || (action === 'upsert_product' && !baseline.complete)) throw new DomainRuleViolation('document_context_required', 'Read document_context for this Case before writing. Product identification requires the full Case manifest.')
    const rowIds = input.product?.rowIds ?? input.product?.rawExtraction?.rows.map(r => r.rowId) ?? []
    const siblings = [...baseline.products.values()].filter(item => item.lineNo === input.product?.lineNo)
    const linked = siblings.filter(item => item.rowIds?.some(id => rowIds.includes(id)))
    if (action === 'upsert_product' && !linked.length && siblings.some(item => item.sourceAssociationUnresolved)) {
      throw new DomainRuleViolation('product_source_association_required', 'An existing product has stale or ambiguous source rows. Review its source association before adding another product with this line number.')
    }
    const candidates = rowIds.length ? linked.length ? linked : siblings.filter(item => !item.rowIds?.length) : siblings
    if (action === 'upsert_product' && candidates.length > 1) throw new DomainRuleViolation('product_line_ambiguous', 'Read the exact source row; multiple tables use this line number')
    const product = action === 'upsert_product'
      ? candidates[0]
      : input.productLineId ? baseline.products.get(input.productLineId) : undefined
    if (action !== 'upsert_product' && !product) throw new DomainRuleViolation('product_line_not_found', 'Read document_context for the exact product in this Case before writing.')
    const canonical = { ...input, ...(product ? { productLineId: product.id } : {}),
      ...(action === 'upsert_product' && rowIds.length === 1 && this.rowRevisions.get(input.caseId)?.[rowIds[0]] !== undefined
        ? { expectedRowRevision: this.rowRevisions.get(input.caseId)![rowIds[0]] } : {}),
      expectedRevision: product?.revision ?? baseline.revision,
      // Runtime transport retries keep the call ID, including after a process restart.
      // New calls represent new edits: A -> B -> A must not replay the first A receipt.
      operationId: documentHash({ execution: actor.execution.operationId, action, toolCallId }) }
    const receipt = await execute({ ...actor, agentRequestHash: documentHash({ action, input }) }, canonical).catch((error: Error) => {
      if (error instanceof DomainRuleViolation && error.code === 'document_revision_conflict') this.cases.delete(input.caseId)
      throw error
    })
    if (receipt.featureBatch?.items?.some(item => item.code === 'document_revision_conflict')) {
      this.cases.delete(input.caseId)
      return receipt
    }
    // A replay returns its original receipt, even after later edits. Never move a snapshot backwards.
    if (receipt.productLineId && (!product || receipt.revision > product.revision)) {
      baseline.products.set(receipt.productLineId, { id: receipt.productLineId, revision: receipt.revision, lineNo: product?.lineNo ?? input.product?.lineNo ?? '', rowIds: rowIds.length ? rowIds : product?.rowIds })
      // Advance only our own write. A concurrent change elsewhere still forces a manifest refresh.
      baseline.revision += receipt.revision - (product?.revision ?? 0)
    }
    return receipt
  }
}
