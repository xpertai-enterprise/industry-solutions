import { FeatureInvestigationService } from '../investigations/feature-investigation.service'
import { investigationExecutionSchema } from '../investigations/investigation-execution'
import { featureInvestigationInputSchema } from '../investigations/contracts'
import { FEATURE_INVESTIGATION_WORKFLOW_MARKER } from '../../assistant/prompt-workflows/feature-investigation'
import { Injectable } from '@nestjs/common'
import { AgentMiddlewareStrategy, KnowledgebaseRuntimeCapability, KnowledgeDocumentVisualAssetsRuntimeCapability, type AgentMiddleware, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { ToolMessage } from '@langchain/core/messages'
import { collectViewedVisualAssets, type ViewedVisualAsset } from '../../agent/agents/requirement-evidence-specialist/requirement-baseline.middleware'
import { defineAgentTool } from '../../agent/core/define-agent-tool'
import { withAppRoleGuard } from '../../agent/core/app-role-guard'
import { lifecycleToolFields, scopeFromContext } from '../../agent/core/lifecycle-middleware.shared'
import { readBomLifecycleRuntimeContext } from '../../agent/core/bom-lifecycle-runtime-context'
import { FEATURE_CONFLICT_WORKFLOW_MARKER } from '../../assistant/prompt-workflows/feature-conflict'
import { DomainRuleViolation } from '../../domain/errors'
import { DocumentBomStore } from '../runtime/document-bom.store'
import { documentMiddlewarePolicy } from '../runtime/middleware-policy'
import { DOCUMENT_BOM_ENGINEERING_FEATURE, documentStageToolNames } from '../runtime/capability-contracts'
import { DocumentEvidenceService } from '../runtime/document-evidence.service'
import type { DocumentActor } from '../runtime/contracts'
import { documentToolFailureGuard } from '../runtime/document-tool-failures'
import { ConflictInvestigationService, researchFindingsInput } from './conflict-investigation.service'

export const CONFLICT_INVESTIGATION_MIDDLEWARE = 'bom_lifecycle_conflict_investigation_middleware'
const base = z.object({ groupId: z.string().uuid() }).strict()
const search = base.extend({ sourceId: z.string().uuid().optional(), query: z.string().trim().min(1).max(1000), offset: z.number().int().min(0).default(0) })
const read = base.extend({ sourceId: z.string().uuid(), chunkId: z.string().min(1) })
const visual = base.extend({ sourceId: z.string().uuid(), query: z.string().trim().min(1).max(1000), page: z.number().int().positive().optional(), reason: z.string().trim().min(1).max(500) })
const save = base.extend({ findings: researchFindingsInput })

/** Fail before the model if the slash command was not expanded by the published Assistant. */
export function assertConflictWorkflowLoaded(messages: Array<{ content: unknown; getType?: () => string }>, marker = FEATURE_CONFLICT_WORKFLOW_MARKER) {
  if (!messages.some(m => m.getType?.() === 'human' && typeof m.content === 'string' && m.content.startsWith(marker))) {
    throw new DomainRuleViolation('conflict_workflow_not_loaded', '特征冲突专项调查工作流未加载或版本不匹配，请更新并发布 BOM 工程助手模板后重新发起。')
  }
}

@Injectable()
@AgentMiddlewareStrategy(CONFLICT_INVESTIGATION_MIDDLEWARE)
export class ConflictInvestigationMiddleware implements IAgentMiddlewareStrategy {
  constructor(private readonly store: DocumentBomStore, private readonly research: ConflictInvestigationService, private readonly evidence: DocumentEvidenceService, private readonly investigations: FeatureInvestigationService) {}
  readonly meta = { name: CONFLICT_INVESTIGATION_MIDDLEWARE, label: { en_US: 'Conflict investigation', zh_Hans: '特征冲突原文调查' }, description: { en_US: 'Scoped retrieval, original clauses and investigation evidence.', zh_Hans: '围绕当前冲突检索原文、核对范围并保存调查证据。' }, features: [DOCUMENT_BOM_ENGINEERING_FEATURE] }
  getToolNames(_options?: unknown): readonly string[] {
    return [
      'bom_lifecycle_document_conflict_search',
      'bom_lifecycle_document_conflict_read',
      'bom_lifecycle_document_conflict_visual',
      'bom_lifecycle_document_submit_feature_investigation',
      'bom_lifecycle_document_save_conflict_research'
    ]
  }

  async createMiddleware(_options: unknown, context: IAgentMiddlewareContext): Promise<AgentMiddleware> {
    const policy = await documentMiddlewarePolicy(this.store.dataSource, context)
    if (!['product-feature-conflict', 'product-feature-investigation'].includes(policy?.nodeKey ?? '') || context.agentKey !== 'Agent_BomEngineer') return { name: this.meta.name, tools: [] }
    if (!policy) return { name: this.meta.name, tools: [] }
    const single = policy.nodeKey === 'product-feature-investigation'
    const actor = (config: unknown): DocumentActor => {
      const execution = investigationExecutionSchema.parse(readBomLifecycleRuntimeContext(config)['documentBomExecution'])
      if (execution.caseId !== policy.caseId || execution.productLineId !== policy.productLineId || execution.operationId !== policy.operationId || execution.nodeKey !== policy.nodeKey) throw new DomainRuleViolation('conflict_analysis_scope_mismatch', 'Use the persisted task scope')
      return { scope: scopeFromContext(context), surface: 'agent', agentKey: 'Agent_BomEngineer', features: [DOCUMENT_BOM_ENGINEERING_FEATURE], execution }
    }
    const viewed = new Map<string, ViewedVisualAsset>()
    const tools = [
      defineAgentTool(async (input: z.infer<typeof search>, config) => JSON.stringify(await this.research.search(actor(config), input, context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability))), lifecycleToolFields('document_conflict_search', 'Targeted search across assigned product sources. Query candidate terms, product applicability, annex titles, exceptions or explicit priority. Read returned chunks before citing. No remaining-chunk coverage is required.', search)),
      defineAgentTool(async (input: z.infer<typeof read>, config) => JSON.stringify(await this.research.read(actor(config), input)), lifecycleToolFields('document_conflict_read', 'Read full candidate text, adjacent clauses and bounded scopeAnchors from the preceding annex/scope, even when far from the clause. Compare each candidate annex scope with the product before choosing. Anchors are navigation hints; missing or ambiguous scope needs targeted search. Only chunks read in this execution can enter research.', read)),
      defineAgentTool(async (input: z.infer<typeof visual>, config) => {
        const api = context.runtime?.capabilities?.get(KnowledgeDocumentVisualAssetsRuntimeCapability)
        if (!api) throw new DomainRuleViolation('document_visual_unavailable', 'Report image capability unavailable; do not claim visual verification')
        return JSON.stringify(await this.evidence.visual(actor(config), input, api))
      }, lifecycleToolFields('document_conflict_visual', 'Request up to 2 governed PDF images if OCR, table layout or scope is ambiguous. Use returned paths with knowledge_document_view_images. State why the image is needed. Do not invent page numbers.', visual)),
      ...(single ? [defineAgentTool(async (input: z.infer<typeof featureInvestigationInputSchema>, config) => JSON.stringify(await this.investigations.submit(actor(config), input, viewed)), lifecycleToolFields('document_submit_feature_investigation', 'Save ONE selected-feature or selected-gap report. Submit groupId and result: outcome found/conflict/not_found/requires_clarification/limited; summary; limitations; candidates; supportingEvidence. found requires one candidate, conflict at least two, not_found/requires_clarification/limited none. For a selected gap, never submit value candidates. Use requirements:[{detail,evidence}] for qualified clauses and all gap findings; detail records subject, condition, applicability, strength, relation, relatedClause, constraint and unresolved questions. requires_clarification needs at least one requirement. An explicitly inapplicable clause can have does_not_apply and no unresolved questions. Candidate: typed value, optional unit, rationale, valueEvidence and scopeEvidence (both required; a directly applicable clause can be used for both). Every quote must be from this execution’s original reads; never concatenate chunks. supportingEvidence may be empty for no-result. Queries and scope receipts are recorded automatically. Inspect field-path errors, correct only rejected input, retry. Success returns investigationId. Human adoption is separate.', featureInvestigationInputSchema))] : [defineAgentTool(async (input: z.infer<typeof save>, config) => JSON.stringify(await this.research.save(actor(config), input, viewed)), lifecycleToolFields('document_save_conflict_research', 'Persist new evidence separately from product values. Include each candidate exactly once: value, applicability applicable/not_applicable/unclear, scopeReason, valueEvidence, scopeEvidence. Cite sourceId/sourceRevision/chunkId/quote from original reads; visualAssetId only after viewing. Unknown scope may be empty but is NOT ready for recommendation. Returns researchId and submissionGuide: inspect issues BEFORE submitting; copy its complete signals array for recommendations. Every candidate needs its own value AND scope conditions, including excluded candidates. Fix missing scope through retrieval, or submit undecidable. Another candidate value clause alone is not exclusion evidence.', save))])
    ]
    const guard = documentToolFailureGuard(tools, new Set(['bom_lifecycle_document_save_conflict_research', 'bom_lifecycle_document_submit_feature_investigation']))
    let searches = 0; let visuals = 0
    return withAppRoleGuard({ name: this.meta.name, tools,
      wrapModelCall: async (request, handler) => {
        assertConflictWorkflowLoaded(request.messages, single ? FEATURE_INVESTIGATION_WORKFLOW_MARKER : FEATURE_CONFLICT_WORKFLOW_MARKER)
        const terminal = guard.terminalMessage()
        if (terminal) return terminal
        viewed.clear(); collectViewedVisualAssets(request.messages, viewed)
        const allowed = documentStageToolNames(policy.nodeKey)
        return handler({ ...request, tools: request.tools.filter(t => typeof t.name === 'string' && allowed.includes(t.name)) })
      },
      wrapToolCall: async (request, handler) => {
        const exhausted = request.toolCall.name === 'bom_lifecycle_document_conflict_search' && ++searches > 6
          ? 'Targeted search budget exhausted; save available evidence and return undecidable if needed'
          : request.toolCall.name === 'knowledge_document_view_images' && ++visuals > 2 ? 'Image budget exhausted; report visual limitations' : null
        if (exhausted) return new ToolMessage({ name: request.toolCall.name, tool_call_id: request.toolCall.id ?? '', status: 'error', content: JSON.stringify({ status: 'blocked', code: 'conflict_research_budget_exhausted', message: exhausted }) })
        return guard(request, handler)
      }
    }, context, ['bom_engineer'], CONFLICT_INVESTIGATION_MIDDLEWARE)
  }
}
