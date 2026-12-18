import { BOM_PIPELINE_PROVIDER, BOM_PIPELINE_SUBJECT } from '../../integration/project-pipeline/constants'
import { z } from 'zod/v3'

const caseIdSchema = z.string().uuid()

const currentCaseSchema = z.object({
  caseId: caseIdSchema,
  caseNo: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(1).max(240).optional(),
  customerCode: z.string().trim().min(1).max(80).optional(),
  productFamily: z.string().trim().min(1).max(120).optional(),
  stage: z.string().trim().min(1).max(80).optional(),
  status: z.string().trim().min(1).max(80).optional(),
  revision: z.number().int().positive().optional()
}).passthrough()

const currentViewSchema = z.object({
  viewKey: z.string().trim().min(1).max(160).optional(),
  selectedNodeId: z.string().trim().min(1).max(160).optional(),
  activeWorkspaceId: z.string().trim().min(1).max(160).optional()
}).passthrough()

const pipelineContextSchema = z.object({
  ownerRef: z.literal(BOM_PIPELINE_PROVIDER), projectId: z.string().uuid(), instanceId: z.string().uuid(), roundId: z.string().uuid(), historical: z.boolean(),
  subject: z.object({ resolverRef: z.literal(BOM_PIPELINE_SUBJECT), objectKey: caseIdSchema }),
  node: z.object({ key: z.string(), expansionKey: z.string() }).passthrough().optional()
}).passthrough()

export const bomLifecycleRequestContextSchema = z.object({
  projectPipeline: z.unknown().optional(),
  caseId: caseIdSchema.optional(),
  operationId: z.string().trim().min(1).max(128).optional(),
  nodeKey: z.string().trim().min(1).max(160).optional(),
  allowedAgentToolNames: z.array(z.string().trim().min(1).max(160)).max(128).optional(),
  bomLifecycleFlow: z.object({
    currentCase: currentCaseSchema.optional(),
    currentView: currentViewSchema.optional()
  }).passthrough().optional(),
  env: z.object({
    bomLifecycleCaseId: caseIdSchema.optional(),
    bomLifecycleCaseNo: z.string().trim().min(1).max(80).optional()
  }).passthrough().optional(),
  bomLifecycle: z.object({
    caseId: caseIdSchema.optional()
  }).passthrough().optional()
}).passthrough()

export type BomLifecycleRequestContext = z.infer<typeof bomLifecycleRequestContextSchema>

type RuntimeConfigLike = {
  context?: unknown
  configurable?: {
    context?: unknown
    runtimeState?: unknown
  }
}

export function readBomLifecycleRuntimeContext(source: unknown): BomLifecycleRequestContext {
  const candidate = runtimeContextCandidate(source)
  const parsed = bomLifecycleRequestContextSchema.safeParse(candidate)
  if (!parsed.success) return {}
  const pipeline = pipelineContextSchema.safeParse(parsed.data.projectPipeline)
  if (!pipeline.success) return parsed.data
  // Locator only: domain services still verify the tenant, project link and permissions.
  return { ...parsed.data, bomLifecycleFlow: { currentCase: { caseId: pipeline.data.subject.objectKey },
    currentView: { viewKey: 'platform.project-tasks__timeline', ...(pipeline.data.node ? { selectedNodeId: pipeline.data.node.key } : {}) } } }
}

export function resolveBomLifecycleCaseId(explicitCaseId: string | undefined, runtimeConfig: unknown): string {
  if (explicitCaseId) return explicitCaseId

  const context = readBomLifecycleRuntimeContext(runtimeConfig)
  const selectedCaseId = context.bomLifecycleFlow?.currentCase?.caseId
    ?? context.env?.bomLifecycleCaseId
    ?? context.bomLifecycle?.caseId
    ?? context.caseId
  if (selectedCaseId) return selectedCaseId

  throw new Error(
    'No Case was supplied and no active BOM Lifecycle Flow Case context is available. Select a Case in the BOM Lifecycle Flow view or provide caseId explicitly.'
  )
}

export function buildBomLifecycleViewContextPrompt(runtimeContext: unknown): string | undefined {
  const context = readBomLifecycleRuntimeContext(runtimeContext)
  const currentCase = context.bomLifecycleFlow?.currentCase
  const fallbackCaseId = context.env?.bomLifecycleCaseId ?? context.bomLifecycle?.caseId ?? context.caseId
  const caseId = currentCase?.caseId ?? fallbackCaseId
  if (!caseId) return undefined

  const currentView = context.bomLifecycleFlow?.currentView
  const snapshot = compactObject({
    caseId,
    caseNo: currentCase?.caseNo ?? context.env?.bomLifecycleCaseNo,
    stage: currentCase?.stage,
    status: currentCase?.status,
    revision: currentCase?.revision,
    selectedNodeId: currentView?.selectedNodeId,
    activeWorkspaceId: currentView?.activeWorkspaceId
  })

  return [
    '<bom_lifecycle_view_context>',
    'The BOM Lifecycle Flow extension view selected the following Case. Treat this snapshot only as a locator, never as business evidence or as authority for stage, status, revision, or permissions.',
    JSON.stringify(snapshot),
    'When the user says "current Case" or "this Case", use this caseId without asking them to repeat it. Always pass this exact caseId in every Case-scoped tool call. Read get_case_summary before making a domain decision; the service response is authoritative.',
    '</bom_lifecycle_view_context>'
  ].join('\n')
}

function runtimeContextCandidate(source: unknown): unknown {
  if (!isRecord(source)) return {}
  if (
    'projectPipeline' in source
    || 'bomLifecycleFlow' in source
    || 'env' in source
    || 'bomLifecycle' in source
    || 'caseId' in source
    || 'nodeKey' in source
    || 'operationId' in source
    || 'allowedAgentToolNames' in source
  ) return source

  const runtimeConfig = source as RuntimeConfigLike
  // The host keeps native sandbox references in context and business task data
  // in configurable.context. An explicit business context also masks stale state.
  if (isRecord(runtimeConfig.configurable?.context)) return runtimeConfig.configurable?.context
  if (isRecord(runtimeConfig.context)) return runtimeConfig.context
  if (isRecord(runtimeConfig.configurable?.runtimeState)) return runtimeConfig.configurable.runtimeState
  return {}
}

function compactObject(values: Record<string, string | number | undefined>) {
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string | number] => entry[1] !== undefined))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
