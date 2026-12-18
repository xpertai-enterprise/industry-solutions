import { createHash } from 'node:crypto'
import { AIMessage, ToolMessage } from '@langchain/core/messages'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleAgentTool } from '../../agent/core/define-agent-tool'

type ToolRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]
type ToolHandler = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[1]
const repairHints: Record<string, string> = {
  product_row_identity_mismatch: 'Verify lineNo and rowIds against document_read_source view=rows rows[]. Copy model from the selected row model column and equipmentTag from its tag column. Do not combine model and frame size. Correct only the mismatched fields and resubmit; do not change to another product row to fit the rejected value.',
  product_row_quantity_mismatch: 'Copy the order quantity from the selected product row; never use another row or a component quantity. Correct this product and resubmit.',
  product_clause_scope_unclear: 'Check the current product line and tableId: the citation explicitly points to another product or table. Correct its ownership, not its text formatting. Clause text matching is recorded only.',
  product_scope_quote_invalid: 'Read an existing scopeChunkId from the same current source. Preserve scope text or separated source keywords; text mismatch is recorded and does not block submission.',
  product_evidence_scope_required: 'Read current refs (rows view cellRefIds or view=refs) and submit refId; use applicability only for clause references. Missing row association is a review warning. Do not construct rawExtraction or copy source text into tool arguments.',
  conflict_research_unread_evidence: 'The message lists EACH unread reference and its exact document_conflict_read(groupId, sourceId, chunkId) call. Read those specific chunks, not unrelated chunks. Context summaries and search hits do not count as original reads. Also fix any listed quote mismatch: copy a short literal sentence from the referenced chunk, with no ellipses, reconstructed headings or summaries. Then save corrected findings. Never repeat unchanged input; do not use document_read_source or product.evidenceIds for this research.',
  conflict_research_evidence_mismatch: 'Correct only the listed findings[index].valueEvidence/scopeEvidence[index]. The error lists already-read references containing your exact quote, if any. Verify that reference and copy it, or use document_conflict_read and copy a literal substring from the SAME chunk. Do not join adjacent chunks, restore missing clause numbers, repeat unchanged input, or use product.evidenceIds. Save the corrected findings before submitting analysis.',
  optional_feature_omit_missing: 'Remove the absent optional field from the batch. Only required/requiredForMatch fields use not_found; absence does not mean false or zero.',
  feature_result_missing: 'Search assigned sources for the target features. For a required field without evidence use not_found with a reason; omit absent optional fields.',
  source_read_incomplete: 'Read all assigned source chunks in this execution before reporting missing required values or completing extraction.',
  coverage_empty: 'Save the engineering requirements found in this chunk first. If it contains only reference material, review it as reference_only with a specific explanation.',
  coverage_has_requirements: 'This chunk already has evidence-linked requirements. Review those items and submit requirements; the server builds the complete reference manifest.',
  conflict_analysis_unsupported: 'Inspect the exact field paths. For signals-only errors reuse the SAME researchId and copy the complete submissionGuide.signals returned by document_save_conflict_research; include value and scope conditions for every candidate, including excluded values. Do not resave identical research. For missing or unclear scope, use document_conflict_read/search to retrieve annex scope or exceptions, then save new research; do not retype old summaries or fabricate scope. Classification must agree with applicability. If no supported choice is possible, submit outcome=undecidable with selectedValue=null and signals=[], explaining missing evidence.',
  document_context_required: 'Read document_context first, then retry the write without expectedRevision.',
  source_evidence_mismatch: 'Read document_read_source again. Copy chunk evidenceId values into product.evidenceIds for product lines; use rows view cellRefIds or view=refs refId for features. Never reconstruct table rows or quote strings.',
  source_evidence_reference_invalid: 'Read document_read_source for this Case and copy current chunk evidenceId values into product.evidenceIds. Invalid IDs cannot be repaired by changing quotes; keyword mismatches alone never block product saves.',
  source_revision_stale: 'Refresh document_context and read the current source again.',
  revision_conflict: 'Read document_context again to review concurrent changes. The server will refresh the write snapshot; do not fill expectedRevision.',
  document_revision_conflict: 'Read document_context again to review concurrent changes. The server will refresh the write snapshot; do not fill expectedRevision.',
  operation_id_conflict: 'This runtime tool call identity already has a receipt for different input. Read document_context to check the saved result, then issue a new tool call with the complete intended product. Do not supply operationId or expectedRevision.',
  source_coverage_incomplete: 'Retain the current product\'s assigned sourceIds when completing feature extraction. Unassigned Case documents do not need to be linked for product confirmation.'
}

export type DocumentToolFailure = { code: string; message: string; recovery: string }
type DocumentToolGuard = NonNullable<AgentMiddleware['wrapToolCall']> & { terminalMessage: () => AIMessage | undefined; lastFailure: () => DocumentToolFailure | undefined }
const invalidPayloadCodes = new Set(['invalid_tool_input', 'source_evidence_mismatch', 'source_evidence_reference_invalid', 'conflict_research_evidence_mismatch'])

/** Cache only invalid input, never operation identity, concurrency or service failures. */
export function documentToolFailureGuard(tools: LifecycleAgentTool[], mutationTools: ReadonlySet<string> = new Set(tools.map((tool) => tool.name))): DocumentToolGuard {
  const failures = new Map<string, { code: string; message: string; recovery: string }>()
  let consecutiveFailures = 0
  let terminal: DocumentToolFailure | undefined
  let lastFailure: DocumentToolFailure | undefined
  const reject = (request: ToolRequest, failure: DocumentToolFailure & { cause?: string }) => {
    lastFailure = failure
    if (mutationTools.has(request.toolCall.name) && ++consecutiveFailures >= 3) terminal = failure
    return failureMessage(request, failure)
  }
  const invoke: NonNullable<AgentMiddleware['wrapToolCall']> = async (request: ToolRequest, handler: ToolHandler) => {
    const ownedTool = tools.find((tool) => tool.name === request.toolCall.name)
    if (!ownedTool) return handler(request)
    if (terminal) return failureMessage(request, { ...terminal, code: 'document_tool_retry_limit', recovery: 'This execution has stopped after three unsuccessful writes. Review the saved result and blocker in Studio before starting another execution.' })
    const payload = request.toolCall.args
    const fingerprint = createHash('sha256').update(JSON.stringify(payload, (key, value) =>
      key === 'changeSummary' ? undefined : value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))) : value
    )).digest('hex')
    const key = `${request.toolCall.name}:${fingerprint}`
    const prior = failures.get(key)
    if (prior) return reject(request, { ...prior, code: 'repeated_invalid_tool_input', cause: prior.code,
      recovery: `${prior.recovery} Do not repeat the same payload. Stop and report this blocker if it cannot be corrected.` })
    try {
      // Validate here so field paths survive LangChain's parsing-error string wrapper.
      if (ownedTool.schema instanceof z.ZodType) {
        const validation = ownedTool.schema.safeParse(request.toolCall.args)
        if (!validation.success) throw validation.error
      }
      const result = await handler(request)
      if (result instanceof ToolMessage && result.status === 'error') return reject(request, { code: 'document_tool_failed', message: 'The tool returned an error without a persisted success receipt.', recovery: 'Read the current context and report the blocker if it persists.' })
      if (request.toolCall.name === 'bom_lifecycle_document_put_features') {
        const content = result instanceof ToolMessage ? result.content : result
        let receipt: { status?: string; featureBatch?: { items?: unknown[] } } | undefined
        try { if (typeof content === 'string') receipt = JSON.parse(content) } catch { /* Non-JSON output is handled by the runtime. */ }
        if (receipt?.status === 'feature_batch_failed') return reject(request, { code: 'feature_batch_failed', message: JSON.stringify(receipt.featureBatch?.items ?? []), recovery: 'No member was saved. Correct the reported fields and retry only failed members. For a revision conflict read document_context first. Do not repeat unchanged input.' })
      }
      // Reading may refresh source evidence, but it cannot reset the failed-write budget.
      if (mutationTools.has(request.toolCall.name)) { consecutiveFailures = 0; failures.clear() }
      else if (['bom_lifecycle_document_context', 'bom_lifecycle_document_read_source'].includes(request.toolCall.name)) failures.clear()
      return result
    } catch (error) {
      const code = error instanceof DomainRuleViolation ? error.code : error instanceof z.ZodError ? 'invalid_tool_input' : 'document_tool_failed'
      const message = error instanceof z.ZodError ? error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
        : error instanceof DomainRuleViolation ? error.message : 'The document tool failed. Read the current context before continuing; report the blocker if it persists.'
      const recovery = repairHints[code] ?? (code === 'invalid_tool_input'
        ? 'Correct the listed schema fields. Case-level calls omit productLineId; never supply placeholder identifiers.'
        : 'Do not guess or bypass this constraint. Read the current context and report unresolved blockers.')
      if (invalidPayloadCodes.has(code)) failures.set(key, { code, message, recovery })
      return reject(request, { code, message, recovery })
    }
  }
  return Object.assign(invoke, { lastFailure: () => lastFailure, terminalMessage: () => terminal ? new AIMessage({ content: JSON.stringify({
    status: 'needs_attention', code: 'document_tool_retry_limit',
    message: '连续三次写入未成功，已停止自动重试。已有保存结果保留，本节点未完成，请在工作台核对阻断原因。',
    blockers: [terminal], nextAction: 'Review the saved product and source evidence in Studio before starting a new execution.'
  }) }) : undefined })
}
function failureMessage(request: ToolRequest, failure: { code: string; message: string; recovery: string; cause?: string }) {
  return new ToolMessage({ name: request.toolCall.name, tool_call_id: request.toolCall.id ?? request.toolCall.name,
    status: 'error', content: JSON.stringify({ status: 'blocked', ...failure }) })
}
