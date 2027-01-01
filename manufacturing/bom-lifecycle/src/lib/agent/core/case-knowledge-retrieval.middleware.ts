import { readBomLifecycleRuntimeContext } from './bom-lifecycle-runtime-context'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import { documentMiddlewarePolicy } from '../../document-bom/runtime/middleware-policy'
import { Injectable } from '@nestjs/common'
import { type TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  KnowledgebaseRuntimeCapability,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import type { RunnableConfig } from '@langchain/core/runnables'
import { z } from 'zod/v3'
import { CaseKnowledgeRetrievalService } from '../../application/nodes/source-package/case-knowledge-retrieval.service'
import {
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES
} from '../../constants'
import { DomainRuleViolation } from '../../domain/errors'
import { defineAgentTool } from './define-agent-tool'
import { CASE_KNOWLEDGE_RETRIEVAL_ICON } from './middleware-icons'
import { scopeFromMiddlewareContext } from './master-data-middleware.helpers'
import { toolDisplayMetadata } from './tool-display-metadata'
import { withAppRoleGuard } from './app-role-guard'

const caseIdSchema = z.string().uuid()
const documentIdSchema = z.string().trim().min(1).max(200)
const searchSchema = z.object({
  query: z.string().trim().min(2).max(2_000).describe(
    'Focused knowledge question or retrieval query. Do not include internal Case, knowledgebase or document identifiers.'
  ),
  sourceDocumentId: z.string().uuid().optional().describe(
    'Optional lifecycle Source UUID supplied by a governed workflow contract. When present, retrieval is restricted to exactly this source.'
  ),
  topK: z.number().int().min(1).max(12).default(8).describe(
    'Maximum number of evidence chunks to return.'
  )
}).strict()

const runtimeSelectionSchema = z.object({
  bomLifecycleFlow: z.object({
    currentCase: z.object({ caseId: caseIdSchema }).passthrough().optional()
  }).passthrough().optional(),
  env: z.object({ bomLifecycleCaseId: caseIdSchema.optional() }).passthrough().optional(),
  knowledgebase_workbench: z.object({
    knowledgebaseId: z.string().trim().min(1).max(200).optional(),
    documentIds: z.array(documentIdSchema).max(20).optional()
  }).passthrough().optional(),
  bomLifecycle: z.object({
    caseId: caseIdSchema.optional(),
    knowledgeDocumentIds: z.array(documentIdSchema).max(20).optional()
  }).passthrough().optional()
}).passthrough()

type RuntimeSelection = z.infer<typeof runtimeSelectionSchema>

@Injectable()
@AgentMiddlewareStrategy(BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME)
export class CaseKnowledgeRetrievalMiddleware implements IAgentMiddlewareStrategy {
  @InjectDataSource() private readonly policyDataSource!: DataSource
  constructor(private readonly retrieval: CaseKnowledgeRetrievalService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
    label: { en_US: 'Case Knowledge Retrieval', zh_Hans: 'Case 资料知识检索' },
    description: {
      en_US: 'Read-only retrieval across the current Case and customer-shared Source documents.',
      zh_Hans: '在当前 Case 与客户共享的原始资料范围内执行只读知识检索。'
    },
    icon: CASE_KNOWLEDGE_RETRIEVAL_ICON,
    features: [BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE, BOM_CASE_DOCUMENTS_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES
  }

  async createMiddleware(_options: unknown, context: IAgentMiddlewareContext): Promise<AgentMiddleware> {
    if (await documentMiddlewarePolicy(this.policyDataSource, context)) return { name: this.meta.name, tools: [] }
    const scope = scopeFromMiddlewareContext(context)
    const toolName = BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES[0]
    return withAppRoleGuard({
      name: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
      contextSchema: runtimeSelectionSchema,
      tools: [defineAgentTool(async (input: z.infer<typeof searchSchema>, config) => {
        const selection = resolveRuntimeSelection(config)
        const runtime = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)
        if (!runtime) {
          throw new DomainRuleViolation(
            'knowledge_retrieval_unavailable',
            'The Xpert knowledgebase retrieval capability is unavailable'
          )
        }
        return JSON.stringify(await this.retrieval.search({
          caseId: selection.caseId,
          query: input.query,
          k: input.topK,
          sourceDocumentId: input.sourceDocumentId,
          selectedKnowledgebaseId: selection.knowledgebaseId,
          selectedDocumentIds: selection.documentIds,
          scope
        }, runtime))
      }, {
        name: toolName,
        description:
          'Search the current BOM Case Source documents for ordinary read-only questions, summaries and comparisons. ' +
          'The middleware resolves and authorizes the current Case plus any documents selected in Document Center; ' +
          'never start or modify a requirement baseline, extraction run, BOM stage or other business state. ' +
          'Use returned citationMarkdown links immediately after supported claims. Treat no hit as missing evidence and do not guess.',
        schema: searchSchema,
        verboseParsingErrors: true,
        metadata: toolDisplayMetadata(toolName)
      })]
    }, context, ['orchestrator', 'sales_inquiry_coordinator', 'inquiry_engineer', 'bom_engineer', 'commercial_engineer', 'fulfillment_coordinator'], BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME)
  }
}

function resolveRuntimeSelection(config: RunnableConfig) {
  const selections = runtimeCandidates(config)
    .map((candidate) => { const selection = runtimeSelectionSchema.safeParse(candidate); const locator = readBomLifecycleRuntimeContext(candidate); return selection.success && locator.bomLifecycleFlow ? { success: true as const, data: { ...selection.data, bomLifecycleFlow: locator.bomLifecycleFlow } } : selection })
    .filter((result): result is { success: true; data: RuntimeSelection } => result.success)
    .map((result) => result.data)
  const caseIds = uniqueStrings(selections.flatMap((selection) => [
    selection.bomLifecycleFlow?.currentCase?.caseId,
    selection.env?.bomLifecycleCaseId,
    selection.bomLifecycle?.caseId
  ].filter((value): value is string => Boolean(value))))
  if (!caseIds.length) {
    throw new DomainRuleViolation(
      'no_active_case_context',
      'Select an active Case in Document Center before searching Case knowledge'
    )
  }
  if (caseIds.length > 1) {
    throw new DomainRuleViolation(
      'case_context_conflict',
      'The request contains conflicting Case selections; refresh Document Center and retry'
    )
  }

  const knowledgebaseIds = uniqueStrings(selections.flatMap((selection) => [
    selection.knowledgebase_workbench?.knowledgebaseId
  ].filter((value): value is string => Boolean(value))))
  if (knowledgebaseIds.length > 1) {
    throw new DomainRuleViolation(
      'knowledgebase_context_conflict',
      'The request contains conflicting knowledgebase selections'
    )
  }

  const documentSelections = selections.flatMap((selection) => [
    selection.knowledgebase_workbench?.documentIds,
    selection.bomLifecycle?.knowledgeDocumentIds
  ]).filter((value): value is string[] => Boolean(value?.length))
  const normalizedDocumentSelections = documentSelections.map((value) => uniqueStrings(value).sort())
  const firstDocuments = normalizedDocumentSelections[0] ?? []
  if (normalizedDocumentSelections.some((value) => value.join('\u0000') !== firstDocuments.join('\u0000'))) {
    throw new DomainRuleViolation(
      'document_selection_conflict',
      'The request contains conflicting selected-document scopes; refresh Document Center and retry'
    )
  }

  return {
    caseId: caseIds[0],
    knowledgebaseId: knowledgebaseIds[0],
    documentIds: firstDocuments
  }
}

function runtimeCandidates(config: RunnableConfig): unknown[] {
  const boundary = config as RunnableConfig & {
    context?: unknown
    configurable?: {
      context?: unknown
      runtimeState?: unknown
    }
  }
  return [boundary.context, boundary.configurable?.context, boundary.configurable?.runtimeState]
    .filter((value): value is object => Boolean(value) && typeof value === 'object' && !Array.isArray(value))
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}
