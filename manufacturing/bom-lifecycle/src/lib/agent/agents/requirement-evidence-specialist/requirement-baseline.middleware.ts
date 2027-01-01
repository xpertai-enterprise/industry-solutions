import { withManagedKnowledgeToolGuard } from '../../core/managed-knowledge-tools'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import { documentMiddlewarePolicy } from '../../../document-bom/runtime/middleware-policy'
import { Injectable } from '@nestjs/common'
import { getToolCallIdFromConfig, type TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import type { RunnableConfig } from '@langchain/core/runnables'
import {
  AgentMiddlewareStrategy,
  KnowledgebaseRuntimeCapability,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { InquiryLifecycleService } from '../../../application/nodes/requirement-baseline/inquiry-lifecycle.service'
import { InquiryWorkbenchService } from '../../../application/nodes/requirement-baseline/inquiry-workbench.service'
import { LifecycleQueryService } from '../../../application/core/lifecycle-query.service'
import {
  MAX_REQUIREMENT_KEYS_PER_SEARCH,
  RECOMMENDED_REQUIREMENT_KEYS_PER_SEARCH,
  RequirementEvidenceRetrievalService
} from '../../../application/nodes/requirement-baseline/requirement-evidence-retrieval.service'
import { RequirementExtractionService } from '../../../application/nodes/requirement-baseline/requirement-extraction.service'
import { RequirementExtractionSupplementService } from '../../../application/nodes/requirement-baseline/requirement-extraction-supplement.service'
import {
  BOM_REQUIREMENT_BASELINE_COORDINATOR_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_SOURCE_INTAKE_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
  BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_TOOL_NAMES,
  BOM_REQUIREMENT_EVIDENCE_RETRIEVAL_TOOL_NAMES,
  lifecycleArtifactName
} from '../../../constants'
import { DomainRuleViolation } from '../../../domain/errors'
import type { EvidenceAgentContext, JsonObject, JsonValue } from '../../../domain/types'
import { defineContextualCaseAgentTool } from '../../core/define-agent-tool'
import { bomLifecycleRequestContextSchema } from '../../core/bom-lifecycle-runtime-context'
import { scopeFromMiddlewareContext, withMasterDataProgress } from '../../core/master-data-middleware.helpers'
import { REQUIREMENT_BASELINE_ICON } from '../../core/middleware-icons'
import { KnowledgeDocumentVisualAssetsRuntimeCapability } from '../../core/knowledge-document-visual-assets.runtime'
import { toolDisplayMetadata } from '../../core/tool-display-metadata'

export type RequirementBaselineMiddlewareMode = 'coordinator' | 'deep_retrieval' | 'source_intake' | 'full'

export interface RequirementBaselineMiddlewareOptions {
  mode?: RequirementBaselineMiddlewareMode
}

export type ViewedVisualAsset = {
  visualAssetId: string
  sourceDocumentId: string
  knowledgeDocumentId: string
  page?: number
  chunkId?: string
  sourceBlockIds: string[]
  sha256?: string
  width?: number
  height?: number
}

const TOOL_NAMES_BY_MODE: Record<RequirementBaselineMiddlewareMode, readonly string[]> = {
  coordinator: BOM_REQUIREMENT_BASELINE_COORDINATOR_TOOL_NAMES,
  deep_retrieval: BOM_REQUIREMENT_EVIDENCE_RETRIEVAL_TOOL_NAMES,
  source_intake: BOM_REQUIREMENT_BASELINE_SOURCE_INTAKE_TOOL_NAMES,
  full: BOM_REQUIREMENT_BASELINE_TOOL_NAMES
}

const idempotencyKey = z.string().trim().min(8).max(128)
const caseId = z.string().uuid().describe(
  'Case UUID. When the BOM Lifecycle extension view provides a current Case, copy its exact caseId into every Case-scoped tool call.'
)
const changeSummary = z.string().trim().min(3).max(1000)
const expectedRevision = z.number().int().positive()
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string().max(20_000), z.number().finite(), z.boolean(), z.null(),
  z.array(jsonValueSchema).max(200), z.record(z.string().max(80), jsonValueSchema)
]))
const jsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string().max(80), jsonValueSchema)
const optionalNullable = <TSchema extends z.ZodTypeAny>(schema: TSchema) =>
  schema.nullish().transform((value) => value ?? undefined)
const confidenceStringSchema = z.string().trim().min(1).max(16).transform((value, context) => {
  const decimal = value.match(/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/)
  if (decimal) return Number(value)

  const percentage = value.match(/^(?:100(?:\.0+)?|(?:\d|[1-9]\d)(?:\.\d+)?)\s*%$/)
  if (percentage) return Number(value.replace(/\s*%$/, '')) / 100

  context.addIssue({
    code: z.ZodIssueCode.custom,
    message: 'Use a confidence number from 0 to 1, a numeric string such as "0.92", or an explicit percentage such as "92%"'
  })
  return z.NEVER
})
const confidenceSchema = z.union([
  z.number().finite().min(0).max(1),
  confidenceStringSchema
]).describe('Confidence normalized to a number from 0 to 1. Prefer an unquoted JSON number; numeric strings and explicit percentages are accepted for compatibility. Omit when unknown.')
const requirementKeysSchema = z.array(z.string().trim().min(1).max(160))
  .min(1)
  .max(MAX_REQUIREMENT_KEYS_PER_SEARCH)
const mutationShape = { caseId, expectedRevision, changeSummary, idempotencyKey }
const pageSchema = {
  page: z.number().int().min(1).max(10_000).default(1),
  pageSize: z.number().int().min(1).max(50).default(20)
}
const listCaseDataSchema = z.object({ caseId, ...pageSchema }).strict()
const getRequirementSchema = z.object({ caseId, requirementId: z.string().uuid() }).strict()
const registerSourceSchema = z.object({
  ...mutationShape,
  sourceType: z.enum(['inquiry_form', 'technical_agreement', 'quotation', 'contract', 'technical_notice', 'bom', 'drawing', 'datasheet', 'plm', 'sap', 'human', 'other']),
  knowledgebaseId: z.string().uuid().optional(),
  knowledgeDocumentId: z.string().trim().min(1).max(200)
}).strict()
const syncSourceSchema = z.object({ ...mutationShape, sourceDocumentId: z.string().uuid() }).strict()
const ensureDraftBaselineSchema = z.object(mutationShape).strict()
const startRequirementExtractionSchema = z.object({
  caseId,
  baselineId: z.string().uuid(),
  mode: z.enum(['production', 'test']).default('production'),
  changeSummary,
  idempotencyKey
}).strict()
const extractionSelectorSchema = z.object({
  caseId,
  baselineId: z.string().uuid(),
  runId: z.string().uuid().optional().describe(
    'Extraction Run UUID. Omit it to discover the active run and any pendingSupplement; never copy caseId or baselineId into this field.'
  )
}).strict()
const extractionContractSchema = z.object({
  caseId, baselineId: z.string().uuid(), runId: z.string().uuid(), ...pageSchema
}).strict()
const extractionMutationShape = {
  caseId, baselineId: z.string().uuid(), runId: z.string().uuid(), changeSummary, idempotencyKey
}
const extractionSourceSchema = z.object({
  ...extractionMutationShape, sourceDocumentId: z.string().uuid()
}).strict()
const extractionEvidenceSearchSchema = z.object({
  ...extractionMutationShape,
  sourceDocumentId: z.string().uuid(),
  query: z.string().trim().min(3).max(1000),
  requirementKeys: requirementKeysSchema,
  k: z.number().int().min(1).max(12).default(8),
  includeVisualAssets: z.enum(['auto', 'never']).default('auto'),
  maxVisualAssets: z.number().int().min(1).max(6).default(3)
}).strict()
const extractionScopeEvidenceSearchSchema = z.object({
  ...extractionMutationShape,
  query: z.string().trim().min(3).max(1000),
  requirementKeys: requirementKeysSchema,
  k: z.number().int().min(1).max(30).default(20)
}).strict()
const evidenceSchema = z.object({
  sourceDocumentId: optionalNullable(z.string().uuid()),
  knowledgebaseId: optionalNullable(z.string().uuid()),
  knowledgeDocumentId: optionalNullable(z.string().trim().max(200)),
  chunkId: optionalNullable(z.string().trim().max(200)),
  sourceBlockIds: optionalNullable(z.array(z.string().trim().max(200)).max(100)),
  snapshotRevision: optionalNullable(z.string().trim().max(200)),
  textHash: optionalNullable(z.string().trim().max(200)),
  sourceType: z.enum(['inquiry_form', 'technical_agreement', 'quotation', 'contract', 'technical_notice', 'bom', 'drawing', 'datasheet', 'plm', 'sap', 'human', 'other']),
  page: optionalNullable(z.number().int().positive().max(20_000)),
  evidenceText: z.string().trim().min(1).max(8000),
  locator: optionalNullable(jsonObjectSchema),
  recognitionConfidence: optionalNullable(confidenceSchema)
}).strict()
const extractionObservationSchema = z.object({
  ...extractionMutationShape,
  sourceDocumentId: z.string().uuid(),
  rawAttribute: z.string().trim().min(1).max(240),
  suggestedRequirementKey: optionalNullable(z.string().trim().max(160)),
  rawValue: jsonValueSchema.refine((value) => value !== null, {
    message: 'no_result is represented by exact-search coverage and missing diagnostics; do not create a null Observation'
  }),
  rawUnit: optionalNullable(z.string().trim().max(40)),
  scopeId: optionalNullable(z.string().trim().max(180)),
  productLineKey: optionalNullable(z.string().trim().max(120)),
  equipmentTag: optionalNullable(z.string().trim().max(120)),
  polarity: z.enum(['asserted', 'negated', 'exception']).default('asserted'),
  recognitionConfidence: optionalNullable(confidenceSchema),
  agentMappingConfidence: optionalNullable(confidenceSchema),
  visualExtractionRuleId: optionalNullable(z.string().trim().min(1).max(96)).describe(
    'Exact visual rule ID returned by the frozen extraction contract or exact-source search. Supply it only when that rule guided visual extraction from the governed source.'
  ),
  evidence: evidenceSchema,
  finalizeSource: z.boolean().default(false)
}).strict()
const extractionFailureSchema = z.object({
  ...extractionMutationShape,
  sourceDocumentId: z.string().uuid(),
  errorCode: z.string().trim().min(1).max(80),
  message: z.string().trim().min(1).max(2000)
}).strict()
const extractionFinalizeSchema = z.object(extractionMutationShape).strict()
const startSupplementSchema = z.object({
  caseId,
  baselineId: z.string().uuid(),
  baseRunId: z.string().uuid().optional(),
  targetRequirementKeys: z.array(z.string().trim().min(1).max(160)).min(1).max(200),
  sourceDocumentIds: z.array(z.string().uuid()).min(1).max(200).optional(),
  reason: z.enum(['missing', 'low_confidence', 'invalid', 'user_requested']),
  changeSummary,
  idempotencyKey
}).strict()
const supplementDiffSchema = z.object({
  caseId, baselineId: z.string().uuid(), runId: z.string().uuid()
}).strict()
const baselineMutationSchema = z.object({ ...mutationShape, baselineId: z.string().uuid() }).strict()

/** Owns the complete requirement-baseline tool implementation and exposes role-specific profiles. */
@Injectable()
@AgentMiddlewareStrategy(BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME)
export class RequirementBaselineMiddleware implements IAgentMiddlewareStrategy<RequirementBaselineMiddlewareOptions> {
  @InjectDataSource() private readonly policyDataSource!: DataSource
  constructor(
    private readonly inquiry: InquiryLifecycleService,
    private readonly query: LifecycleQueryService,
    private readonly inquiryWorkbench: InquiryWorkbenchService,
    private readonly extraction: RequirementExtractionService,
    private readonly supplement: RequirementExtractionSupplementService,
    private readonly evidenceRetrieval: RequirementEvidenceRetrievalService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
    label: { en_US: 'Requirement Baseline & Evidence Review', zh_Hans: '需求基线与证据复核' },
    description: {
      en_US: 'Govern requirement sources, extraction, bounded evidence retrieval, exception correction and baseline locking with least-privilege profiles.',
      zh_Hans: '以最小权限模式独立提供需求来源、提取、受控证据检索、异常修正和需求基线锁定工具。'
    },
    icon: REQUIREMENT_BASELINE_ICON,
    features: [BOM_REQUIREMENT_BASELINE_FEATURE],
    configSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['coordinator', 'deep_retrieval', 'source_intake', 'full'],
          default: 'full',
          description: {
            en_US: 'Source intake only registers and synchronizes documents; coordinator controls extraction and baseline gates; deep_retrieval only searches governed evidence and appends observations.',
            zh_Hans: '资料入口模式仅登记与同步文档；协调模式控制提取与基线门禁；深度检索模式仅搜索受控证据并追加观察。'
          }
        }
      },
      required: []
    }
  }

  getToolNames(options?: RequirementBaselineMiddlewareOptions): readonly string[] {
    const mode = options?.mode && options.mode in TOOL_NAMES_BY_MODE ? options.mode : 'full'
    return TOOL_NAMES_BY_MODE[mode]
  }

  async createMiddleware(
    options: RequirementBaselineMiddlewareOptions | undefined,
    context: IAgentMiddlewareContext
  ): Promise<AgentMiddleware> {
    if (await documentMiddlewarePolicy(this.policyDataSource, context)) return withManagedKnowledgeToolGuard({ name: this.meta.name, tools: [] }, context)
    const scope = scopeFromMiddlewareContext(context)
    const viewedVisualAssets = new Map<string, ViewedVisualAsset>()
    const tools = this.createTools(context, scope, viewedVisualAssets)
    const available = new Map(tools.map((tool) => [tool.name, tool]))
    const mode = options?.mode ?? 'full'
    const selected = TOOL_NAMES_BY_MODE[mode].map((name) => {
      const tool = available.get(name)
      if (!tool) throw new Error(`Requirement baseline tool is unavailable: ${name}`)
      return tool
    })

    const middleware = withMasterDataProgress(
      BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
      new Set(BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES),
      selected,
      context,
      ['inquiry_engineer', 'bom_engineer']
    )
    return {
      ...middleware,
      contextSchema: bomLifecycleRequestContextSchema,
      stateSchema: bomLifecycleRequestContextSchema,
      wrapModelCall: async (request, handler) => {
        collectViewedVisualAssets(request.messages, viewedVisualAssets)
        return middleware.wrapModelCall!(request, handler)
      }
    }
  }

  private createTools(
    context: IAgentMiddlewareContext,
    scope: ReturnType<typeof scopeFromMiddlewareContext>,
    viewedVisualAssets: Map<string, ViewedVisualAsset>
  ) {
    return [
      defineContextualCaseAgentTool(async (input: z.infer<typeof listCaseDataSchema> & { caseId: string }) => JSON.stringify(
        await this.query.listSources(input.caseId, scope, input.page, input.pageSize)
      ), toolFields('list_sources', 'List bounded KnowledgeDocument links and platform processing states for a Case. Raw OCR payloads and file URLs are never returned.', listCaseDataSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof listCaseDataSchema> & { caseId: string }) => JSON.stringify(
        await this.query.listRequirements(input.caseId, scope, input.page, input.pageSize)
      ), toolFields('list_requirements', 'List compact requirement candidates, confidence bands and evidence counts for a Case.', listCaseDataSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof getRequirementSchema> & { caseId: string }) => JSON.stringify({
        requirement: await this.query.getRequirementDetail(input.requirementId, input.caseId, scope) ?? null
      }), toolFields('get_requirement', 'Read one requirement and its platform KnowledgeDocument/chunk evidence references.', getRequirementSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof registerSourceSchema> & { caseId: string }) => {
        const document = await this.inquiryWorkbench.requireDocumentReference({
          caseId: input.caseId,
          scope,
          knowledgebaseId: input.knowledgebaseId,
          knowledgeDocumentId: input.knowledgeDocumentId
        })
        return JSON.stringify(await this.inquiry.registerSource({ ...input, ...document, scope }))
      }, toolFields('register_source', 'Link one existing Xpert KnowledgeDocument to the Case and persist only its bounded processing projection. OCR, splitting, embedding and storage stay in the platform knowledgebase.', registerSourceSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof syncSourceSchema> & { caseId: string }) => {
        const identity = await this.query.getSourceIdentity(input.sourceDocumentId, input.caseId, scope)
        if (!identity) throw new Error('The source is not linked to a platform KnowledgeDocument in this Case')
        const document = await this.inquiryWorkbench.requireDocumentReference({
          caseId: input.caseId,
          scope,
          knowledgebaseId: identity.knowledgebaseId,
          knowledgeDocumentId: identity.knowledgeDocumentId
        })
        return JSON.stringify(await this.inquiry.syncSource({ ...input, ...document, scope }))
      }, toolFields('sync_source_status', 'Refresh one linked source from the existing Xpert KnowledgeDocument processing state without rerunning or reimplementing OCR.', syncSourceSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof ensureDraftBaselineSchema> & { caseId: string }) => JSON.stringify(
        await this.inquiry.ensureDraftBaseline({ ...input, scope })
      ), toolFields('ensure_draft_baseline', 'Return the current editable draft baseline, creating it only when none exists. Repeated calls return disposition=existing_active and never create another business version or start extraction.', ensureDraftBaselineSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof startRequirementExtractionSchema> & { caseId: string }) => JSON.stringify(
        await this.extraction.beginExtraction({
          caseId: input.caseId,
          baselineId: input.baselineId,
          requestId: input.idempotencyKey,
          mode: input.mode,
          changeSummary: input.changeSummary,
          scope
        })
      ), toolFields('start_requirement_extraction', 'Idempotently start one computation against an existing draft baseline. The response includes disposition=created/replayed/existing_active and the authoritative run object. A test run remains isolated and cannot change active requirements or advance the Case.', startRequirementExtractionSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof startSupplementSchema> & { caseId: string }) => JSON.stringify(
        await this.supplement.startSupplement({
          ...input,
          requestId: input.idempotencyKey,
          scope
        })
      ), toolFields('start_requirement_supplement', 'Create an immutable supplemental child run from the active completed extraction, or return disposition=existing_pending with its authoritative runId. Always continue with the returned runId; never use caseId as runId. Existing results stay active until the child is resolved and finalized, and immutable pending targets are not silently expanded.', startSupplementSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionContractSchema> & { caseId: string }) => JSON.stringify(
        await this.extraction.getContract({ ...input, scope })
      ), toolFields('get_requirement_extraction_contract', 'Read one page of the immutable extraction contract pinned to this run, including source-independent visual extraction rules for fields on that page. Contract definitions constrain output but are never customer evidence.', extractionContractSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionScopeEvidenceSearchSchema> & { caseId: string }) => {
        const knowledgebase = requireKnowledgebaseRuntime(context)
        return JSON.stringify(await this.evidenceRetrieval.searchScope({ ...input, scope }, knowledgebase))
      }, toolFields('search_requirement_scope_evidence', `Route candidate sources across the governed Case and customer-shared folders. Prefer at most ${RECOMMENDED_REQUIREMENT_KEYS_PER_SEARCH} focused requirementKeys; larger valid sets execute with a non-blocking warning. Folder hits are routing candidates only and cannot be persisted as final evidence.`, extractionScopeEvidenceSearchSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionEvidenceSearchSchema> & { caseId: string }) => {
        const runtime = requireSourceEvidenceRuntime(context)
        return JSON.stringify(await this.evidenceRetrieval.searchSource({ ...input, scope }, runtime))
      }, toolFields('search_requirement_source_evidence', `Search vectorized chunks inside exactly one governed KnowledgeDocument and, by default, return up to 3 execution-scoped visualCandidates plus applicable frozen visualExtractionRules. Rule semantics extend the retrieval query but never replace Case evidence. Prefer at most ${RECOMMENDED_REQUIREMENT_KEYS_PER_SEARCH} focused requirementKeys; larger valid sets execute with a non-blocking warning. The first exact-source retrieval starts source extraction idempotently. Use knowledge_document_view_images only with returned governed relative filePaths; absolute, URL and invented paths are rejected. Only explicit text or visible image facts with stable anchors qualify as Observation evidence.`, extractionEvidenceSearchSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionObservationSchema> & { caseId: string }, config) => {
        const confirmed = attachViewedVisualConfirmation(input, viewedVisualAssets)
        return JSON.stringify(await this.extraction.upsertObservation({
          ...confirmed,
          evidence: {
            ...confirmed.evidence,
            agentContext: evidenceAgentContext(context, config)
          },
          observationKey: input.idempotencyKey,
          scope
        }))
      }, toolFields('upsert_requirement_observation', 'Save exactly one evidence-bounded Observation with a non-null rawValue. A no_result is represented by successful exact-search coverage plus missing diagnostics and must not create an Observation. A contract field with an applicable visualExtractionRule cannot be saved from OCR/text alone: first call knowledge_document_view_images, then pass the exact visualExtractionRuleId and viewed visualAssetId in evidence.locator. The middleware verifies that this asset was actually viewed in the current Agent execution and freezes the verified image digest plus Super BOM identity into the locator. The middleware also records the exact Agent conversation, execution and tool-call context for audit navigation; never supply or invent that context in tool input. Confidence values are canonically stored as 0..1 numbers; prefer JSON numbers, while numeric strings and explicit percentages are normalized at the tool boundary. Omit confidence when unknown. A bounded specialist group must keep finalizeSource=false; the server terminalizes the source only after exact coverage of all target fields.', extractionObservationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionSourceSchema> & { caseId: string }) => JSON.stringify(
        await this.extraction.finalizeSource({ ...input, scope })
      ), toolFields('finalize_requirement_source', 'Compatibility fallback only. The server defers source finalization until exact coverage of every target requirement field; bounded specialist groups should normally not call this tool.', extractionSourceSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionFailureSchema> & { caseId: string }) => JSON.stringify(
        await this.extraction.reportSourceFailure({ ...input, scope })
      ), toolFields('report_requirement_source_failure', 'Record a document-wide processing or readability failure only when no exact-source retrieval has succeeded. Empty hits or missing fields are no_result coverage outcomes and must never fail the whole source.', extractionFailureSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionFinalizeSchema> & { caseId: string }) => JSON.stringify(
        await this.extraction.resolveCandidates({ ...input, scope })
      ), toolFields('resolve_requirement_candidates', 'Return deterministic evidence-specialist delegation groups until every governed field-by-source pair has an exact-source search. Only after coverage is complete does the service normalize and reconcile Observations into candidates. This coordinator tool never performs knowledge retrieval or returns raw search hits.', extractionFinalizeSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionSelectorSchema> & { caseId: string }) => {
        if (!input.runId) {
          const latest = await this.extraction.getLatestDiagnostics({ caseId: input.caseId, scope })
          if (!latest) {
            return JSON.stringify({
              run: null,
              diagnostics: null,
              pendingSupplement: null,
              errorCode: 'no_extraction_run',
              retryable: false,
              nextAction: 'start_requirement_extraction',
              message: 'No effective production extraction run exists for the current Case. Stop polling; start extraction only after an explicit user request.'
            })
          }
          if (latest.run.baselineId !== input.baselineId) {
            throw new DomainRuleViolation(
              'extraction_baseline_not_current',
              'The supplied baselineId is not the current requirement baseline for this Case',
              [latest.run.baselineId]
            )
          }
          return JSON.stringify(latest)
        }
        if (input.runId === input.caseId || input.runId === input.baselineId) {
          throw new DomainRuleViolation(
            'extraction_run_identifier_misused',
            'runId must be the extraction Run UUID returned by start_requirement_supplement or pendingSupplement.id; it cannot be caseId or baselineId'
          )
        }
        return JSON.stringify(await this.extraction.getDiagnostics({ ...input, runId: input.runId, scope }))
      }, toolFields('get_requirement_extraction_diagnostics', 'Read compact field coverage, missing reasons, conflicts, invalid/unmapped observations and source completion diagnostics. Omit runId to discover the active run and pendingSupplement; when pendingSupplement exists, use pendingSupplement.id for subsequent exact-run calls.', extractionSelectorSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof supplementDiffSchema> & { caseId: string }) => JSON.stringify(
        await this.supplement.getDiff({ ...input, scope })
      ), toolFields('get_requirement_supplement_diff', 'Compare a supplemental run with its immutable base run by requirement field, normalized value and confidence.', supplementDiffSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof extractionFinalizeSchema> & { caseId: string }) => JSON.stringify(
        await this.extraction.finalizeExtraction({ ...input, scope })
      ), toolFields('finalize_requirement_extraction', 'Finalize the governed extraction run after candidate resolution and diagnostics. This does not confirm requirements or lock the baseline.', extractionFinalizeSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof baselineMutationSchema> & { caseId: string }) => JSON.stringify(
        await this.inquiry.lockBaseline({ ...input, scope })
      ), toolFields('lock_baseline', 'Lock the requirement baseline after required gaps, conflicts, invalid or unmapped observations and source failures are resolved. An unfinished supplemental run does not block locking: locking atomically fails that run and accepts only the current completed extraction snapshot plus manual corrections.', baselineMutationSchema))
    ]
  }
}

const UPSERT_REQUIREMENT_OBSERVATION_TOOL = lifecycleArtifactName('upsert_requirement_observation')

export function evidenceAgentContext(
  context: IAgentMiddlewareContext,
  config: RunnableConfig
): EvidenceAgentContext {
  const configurable = config.configurable ?? {}
  const xpertId = runtimeString(context.xpertId)
  const agentKey = runtimeString(context.agentKey)
  const conversationId = runtimeString(context.conversationId)
  const threadId = runtimeString(configurable['thread_id'])
  const executionId = runtimeString(configurable['executionId'])
  const rootExecutionId = runtimeString(configurable['rootExecutionId'])
  const taskId = runtimeString(configurable['taskId'])
  const toolCallId = runtimeString(getToolCallIdFromConfig(config))
  return {
    toolName: UPSERT_REQUIREMENT_OBSERVATION_TOOL,
    ...(xpertId ? { xpertId } : {}),
    ...(agentKey ? { agentKey } : {}),
    ...(conversationId ? { conversationId } : {}),
    ...(threadId ? { threadId } : {}),
    ...(executionId ? { executionId } : {}),
    ...(rootExecutionId ? { rootExecutionId } : {}),
    ...(taskId ? { taskId } : {}),
    ...(toolCallId ? { toolCallId } : {})
  }
}

function runtimeString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function collectViewedVisualAssets(
  messages: readonly unknown[],
  target: Map<string, ViewedVisualAsset>
) {
  for (const message of messages) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) continue
    const record = message as Record<string, unknown>
    if (record['name'] !== 'knowledge_document_view_images') continue
    for (const content of messageTextContents(record['content'])) {
      try {
        const parsed = JSON.parse(content) as { images?: unknown[] }
        for (const value of parsed.images ?? []) {
          const image = viewedVisualAsset(value)
          if (image) target.set(image.visualAssetId, image)
        }
      } catch {
        // Non-JSON tool content cannot establish a governed visual confirmation receipt.
      }
    }
  }
}

function attachViewedVisualConfirmation<T extends z.infer<typeof extractionObservationSchema> & { caseId: string }>(
  input: T,
  viewedVisualAssets: ReadonlyMap<string, ViewedVisualAsset>
): T {
  if (!input.visualExtractionRuleId) return input
  const locator = input.evidence.locator
  const visualAssetId = typeof locator?.['visualAssetId'] === 'string' ? locator['visualAssetId'].trim() : ''
  const viewed = visualAssetId ? viewedVisualAssets.get(visualAssetId) : undefined
  if (!viewed) {
    throw new DomainRuleViolation(
      'visual_confirmation_required',
      'This drawing-rule Observation requires an actual knowledge_document_view_images call in the current Agent execution; pass the viewed visualAssetId in evidence.locator'
    )
  }
  if (viewed.sourceDocumentId !== input.sourceDocumentId) {
    throw new DomainRuleViolation(
      'visual_confirmation_source_mismatch',
      'The viewed image does not belong to the governed sourceDocumentId used by this Observation'
    )
  }
  if (input.evidence.knowledgeDocumentId && input.evidence.knowledgeDocumentId !== viewed.knowledgeDocumentId) {
    throw new DomainRuleViolation(
      'visual_confirmation_document_mismatch',
      'The viewed image does not belong to the KnowledgeDocument used by this Observation'
    )
  }
  return {
    ...input,
    evidence: {
      ...input.evidence,
      knowledgeDocumentId: input.evidence.knowledgeDocumentId ?? viewed.knowledgeDocumentId,
      page: input.evidence.page ?? viewed.page,
      chunkId: input.evidence.chunkId ?? viewed.chunkId,
      sourceBlockIds: input.evidence.sourceBlockIds?.length ? input.evidence.sourceBlockIds : viewed.sourceBlockIds,
      locator: {
        ...(locator ?? {}),
        visualAssetId: viewed.visualAssetId,
        visualConfirmation: {
          tool: 'knowledge_document_view_images',
          modelDetail: 'high',
          ...(viewed.sha256 ? { sha256: viewed.sha256 } : {}),
          ...(viewed.width ? { width: viewed.width } : {}),
          ...(viewed.height ? { height: viewed.height } : {})
        }
      }
    }
  }
}

function messageTextContents(content: unknown): string[] {
  if (typeof content === 'string') return [content]
  if (!Array.isArray(content)) return []
  return content.flatMap((item) => {
    if (typeof item === 'string') return [item]
    if (!item || typeof item !== 'object' || Array.isArray(item)) return []
    const text = (item as Record<string, unknown>)['text']
    return typeof text === 'string' ? [text] : []
  })
}

function viewedVisualAsset(value: unknown): ViewedVisualAsset | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const visualAssetId = typeof record['visualAssetId'] === 'string' ? record['visualAssetId'] : ''
  const sourceDocumentId = typeof record['sourceDocumentId'] === 'string' ? record['sourceDocumentId'] : ''
  const knowledgeDocumentId = typeof record['knowledgeDocumentId'] === 'string' ? record['knowledgeDocumentId'] : ''
  if (!visualAssetId || !sourceDocumentId || !knowledgeDocumentId) return undefined
  return {
    visualAssetId,
    sourceDocumentId,
    knowledgeDocumentId,
    sourceBlockIds: Array.isArray(record['sourceBlockIds'])
      ? record['sourceBlockIds'].filter((item): item is string => typeof item === 'string')
      : [],
    ...(typeof record['page'] === 'number' ? { page: record['page'] } : {}),
    ...(typeof record['chunkId'] === 'string' ? { chunkId: record['chunkId'] } : {}),
    ...(typeof record['sha256'] === 'string' ? { sha256: record['sha256'] } : {}),
    ...(typeof record['width'] === 'number' ? { width: record['width'] } : {}),
    ...(typeof record['height'] === 'number' ? { height: record['height'] } : {})
  }
}

function requireKnowledgebaseRuntime(context: IAgentMiddlewareContext) {
  const knowledgebase = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)
  if (!knowledgebase) throw new Error('Xpert knowledgebase retrieval capability is unavailable')
  return knowledgebase
}

function requireSourceEvidenceRuntime(context: IAgentMiddlewareContext) {
  return {
    knowledgebase: requireKnowledgebaseRuntime(context),
    visualAssets: context.runtime?.capabilities?.get(KnowledgeDocumentVisualAssetsRuntimeCapability)
  }
}

function toolFields(key: string, description: string, schema: z.ZodTypeAny) {
  const name = lifecycleArtifactName(key)
  return { name, description, schema, verboseParsingErrors: true as const, metadata: toolDisplayMetadata(name) }
}
