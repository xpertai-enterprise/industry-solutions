import { isProjectFile } from './project-file-reference'
import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { Injectable } from '@nestjs/common'
import {
  ChatMessageEventTypeEnum,
  ChatMessageStepCategory,
  type TAgentMiddlewareMeta
} from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  RequestContext,
  WorkspaceFilesRuntimeCapability,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  SALES_RECONCILIATION_AUTOMATION_FEATURE,
  SALES_RECONCILIATION_FEATURE,
  SALES_RECONCILIATION_ICON,
  SALES_RECONCILIATION_MIDDLEWARE_NAME,
  SALES_RECONCILIATION_TOOL_NAMES,
  XLSX_MIME_TYPE,
  reconciliationArtifactName
} from './constants'
import { defineAgentTool } from './define-agent-tool'
import { SalesReconciliationQueueService } from './reconciliation-queue.service'
import { ReconciliationProjectService } from './reconciliation-project.service'
import { SalesReconciliationService } from './reconciliation.service'
import type { ReconciliationScope, SourceRole } from './types'

const fileLocatorObject = z.object({
  path: z.string().min(1).max(1024).optional(),
  filePath: z.string().min(1).max(1024).optional(),
  workspacePath: z.string().min(1).max(1024).optional(),
  originalName: z.string().min(1).max(255).optional(),
  name: z.string().min(1).max(255).optional(),
  mimeType: z.string().max(255).optional(),
  mimetype: z.string().max(255).optional(),
  size: z.number().int().nonnegative().max(15 * 1024 * 1024).optional()
}).strict()

const attachSourceSchema = z.object({
  role: z.enum(['golden_tax', 'sap_invoice', 'customer_master', 'material_master']),
  file: z.union([z.string().min(1).max(1024), fileLocatorObject])
}).strict()

const batchIdSchema = z.object({}).strict()

const runStatusSchema = z.object({ runId: z.string().uuid() }).strict()

const listSchema = z.object({
  page: z.number().int().min(1).max(10_000).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
  status: z.string().max(40).optional(),
  severity: z.enum(['high', 'medium', 'low']).optional(),
  customerCode: z.string().max(80).optional()
}).strict()

const draftChangeSchema = z.object({
  id: z.string().uuid(),
  baseRevision: z.number().int().positive(),
  materialGroup: z.string().max(120).optional(),
  invoiceUser: z.string().max(120).optional(),
  incomeType: z.string().max(120).optional()
}).strict()

const saveDraftsSchema = z.object({
  changes: z.array(draftChangeSchema).min(1).max(200),
  changeSummary: z.string().min(3).max(500)
}).strict()

const reviewSchema = z.object({
  exceptionId: z.string().uuid(),
  decision: z.enum(['supplement', 'carryover', 'adjustment']),
  ownerId: z.string().max(100).optional(),
  reviewNote: z.string().min(3).max(2_000),
  changeSummary: z.string().min(3).max(500)
}).strict()

const ruleSchema = z.object({
  ruleCode: z.string().min(1).max(100).regex(/^[A-Z0-9_]+$/),
  name: z.string().min(1).max(200),
  ruleType: z.enum(['matching', 'enrichment', 'exception']),
  status: z.enum(['active', 'paused', 'draft']),
  priority: z.number().int().min(1).max(10_000),
  effectiveFrom: z.string().max(20).optional(),
  effectiveTo: z.string().max(20).optional(),
  conditionJson: z.string().min(2).max(8_000),
  actionJson: z.string().min(2).max(8_000),
  description: z.string().max(2_000).optional(),
  changeSummary: z.string().min(3).max(500)
}).strict()

const sealSchema = z.object({
  changeSummary: z.string().min(3).max(500)
}).strict()

const selectedSheetsSchema = z.object({
  details: z.boolean().optional(),
  customers: z.boolean().optional(),
  exceptions: z.boolean().optional(),
  audit: z.boolean().optional()
}).strict()

const exportSchema = z.object({
  selectedSheets: selectedSheetsSchema.optional()
}).strict()

const TOOL_NAME_SET = new Set<string>(SALES_RECONCILIATION_TOOL_NAMES)

@Injectable()
@AgentMiddlewareStrategy(SALES_RECONCILIATION_MIDDLEWARE_NAME)
export class SalesReconciliationMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly reconciliation: SalesReconciliationService,
    private readonly projects: ReconciliationProjectService,
    private readonly queue: SalesReconciliationQueueService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: SALES_RECONCILIATION_MIDDLEWARE_NAME,
    label: {
      en_US: 'Sales Reconciliation Agent',
      zh_Hans: '销售对账 Agent'
    },
    description: {
      en_US: 'Imports scoped finance workbooks, runs auditable reconciliation, supports governed review and exports results.',
      zh_Hans: '导入有作用域的财务工作簿，执行可审计销售对账，并支持受控复核与结果导出。'
    },
    icon: {
      type: 'svg',
      value: SALES_RECONCILIATION_ICON,
      color: '#0f766e'
    },
    features: [SALES_RECONCILIATION_FEATURE, SALES_RECONCILIATION_AUTOMATION_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  /** Expose the stable tool allow-list for App Role eligibility checks. */
  getToolNames(): readonly string[] {
    return SALES_RECONCILIATION_TOOL_NAMES
  }

  createMiddleware(
    _options: Record<string, never>,
    context: IAgentMiddlewareContext
  ): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const currentBatchId = async () => (await this.reconciliation.currentBatch(scope)).id
    const workspaceFiles = context.runtime?.capabilities?.get(WorkspaceFilesRuntimeCapability)
    const tools: NonNullable<AgentMiddleware['tools']> = [
      defineAgentTool(
        async () => compact(await this.reconciliation.currentBatch(scope)),
        fields(
          reconciliationArtifactName('get_current_project'),
          'Read the selected Sales Reconciliation Project and its latest batch. The Project is supplied by ChatKit, never by the model.',
          batchIdSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof attachSourceSchema>) => {
          if (!workspaceFiles) throw new Error('Workspace Files capability is not available')
          const project = await this.projects.current(scope, 'edit')
          const reference = await workspaceFiles.resolveRuntimeReference(input.file)
          if (!isProjectFile(reference, project.workspaceProjectId)) throw new Error('源文件不属于当前销售对账项目。')
          const loaded = await workspaceFiles.readRuntimeBuffer(reference)
          const understood = await workspaceFiles.understandFile({ ...loaded.reference, purpose: 'workspace', parseMode: 'auto', runInline: false })
          const data = await this.reconciliation.importSource(scope, {
            batchId: await currentBatchId(),
            role: input.role,
            buffer: loaded.buffer,
            originalName: loaded.name || loaded.reference.originalName || `${input.role}.xlsx`,
            mimeType: loaded.mimeType || XLSX_MIME_TYPE,
            fileReference: loaded.reference,
            fileAssetId: understood.fileAssetId,
            actorId: scope.userId
          })
          return compact(data)
        },
        fields(
          reconciliationArtifactName('attach_source'),
          'Attach one Workspace file as Golden Tax invoices, SAP invoices, customer master or material/invoice-user master data.',
          attachSourceSchema
        )
      ),
      defineAgentTool(
        async () => compact(
          await this.reconciliation.validateSources(scope, await currentBatchId())
        ),
        fields(
          reconciliationArtifactName('validate_sources'),
          'Validate that all four required source workbooks exist and contain usable SAP and Golden Tax invoice rows.',
          batchIdSchema
        )
      ),
      defineAgentTool(
        async () => compact(await this.queue.start(scope, await currentBatchId())),
        fields(
          reconciliationArtifactName('start_run'),
          'Queue a managed, retryable reconciliation run for a validated batch.',
          batchIdSchema
        )
      ),
      defineAgentTool(
        async ({ runId }: z.infer<typeof runStatusSchema>) => compact(
          await this.reconciliation.getRunStatus(scope, runId)
        ),
        fields(
          reconciliationArtifactName('get_run_status'),
          'Read compact progress, phase, metrics and terminal state for a reconciliation run.',
          runStatusSchema
        )
      ),
      defineAgentTool(
        async () => compact(
          await this.reconciliation.getOverview(scope, await currentBatchId())
        ),
        fields(
          reconciliationArtifactName('get_summary'),
          'Read batch KPIs, source readiness, priority exceptions, recent runs and audit activity.',
          batchIdSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof listSchema>) => compact(
          await this.reconciliation.listInvoices(scope, await currentBatchId(), input)
        ),
        fields(
          reconciliationArtifactName('list_invoices'),
          'Page through governed SAP invoice detail rows with match and enrichment status.',
          listSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof listSchema>) => compact(
          await this.reconciliation.listExceptions(scope, await currentBatchId(), input)
        ),
        fields(
          reconciliationArtifactName('list_exceptions'),
          'Page through reconciliation exception cases, evidence and AI handling suggestions.',
          listSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof saveDraftsSchema>) => compact(
          await this.reconciliation.saveInvoiceDrafts(
            scope,
            await currentBatchId(),
            input.changes,
            input.changeSummary
          )
        ),
        fields(
          reconciliationArtifactName('save_invoice_drafts'),
          'Save bounded, optimistic-lock invoice enrichment drafts with a visible change summary.',
          saveDraftsSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof reviewSchema>) => compact(
          await this.reconciliation.submitExceptionReview(scope, await currentBatchId(), input.exceptionId, input)
        ),
        fields(
          reconciliationArtifactName('submit_exception_review'),
          'Resolve one exception using supplement, carryover or adjustment, preserving owner, note and audit summary.',
          reviewSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof ruleSchema>) => compact(
          await this.reconciliation.upsertRule(scope, {
            ...input,
            conditionJson: parseJsonObject(input.conditionJson, 'conditionJson'),
            actionJson: parseJsonObject(input.actionJson, 'actionJson')
          })
        ),
        fields(
          reconciliationArtifactName('upsert_rule'),
          'Create a versioned matching, enrichment or exception rule; active predecessors are paused, never overwritten.',
          ruleSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof sealSchema>) => compact(
          await this.reconciliation.sealBatch(scope, await currentBatchId(), input.changeSummary)
        ),
        fields(
          reconciliationArtifactName('seal_batch'),
          'Seal an immutable reviewed batch after all open high-severity exceptions are resolved.',
          sealSchema
        )
      ),
      defineAgentTool(
        async (input: z.infer<typeof exportSchema>) => {
          if (!workspaceFiles) throw new Error('Workspace Files capability is not available')
          const created = await this.reconciliation.buildExport(scope, await currentBatchId(), input.selectedSheets)
          const written = await workspaceFiles.writeRuntimeBuffer({
            buffer: created.buffer,
            originalName: created.fileName,
            fileName: created.fileName,
            mimeType: XLSX_MIME_TYPE,
            folder: 'files/sales-reconciliation/exports'
          })
          const artifact = await this.reconciliation.saveExportReference(scope, await currentBatchId(), {
            fileName: created.fileName,
            mimeType: XLSX_MIME_TYPE,
            size: created.buffer.length,
            reference: written.reference
          })
          return compact({
            exportId: artifact.id,
            file: written.reference,
            fileName: created.fileName,
            size: created.buffer.length
          })
        },
        fields(
          reconciliationArtifactName('export_batch'),
          'Export selected reconciliation sheets to the current Agent Workspace and return a portable file reference.',
          exportSchema
        )
      )
    ]

    return {
      name: SALES_RECONCILIATION_MIDDLEWARE_NAME,
      tools,
      wrapToolCall: async (request, handler) => {
        if (!TOOL_NAME_SET.has(request.toolCall.name)) return handler(request)
        await this.projects.current(scope, request.toolCall.name.includes('get_') || request.toolCall.name.includes('list_') ? 'read' : 'edit')
        const createdAt = new Date()
        const title = `Sales Reconciliation: ${request.toolCall.name.replace('sales_reconciliation_', '').replace(/_/g, ' ')}`
        await dispatchStep(request, title, 'running', createdAt)
        try {
          const result = await handler(request)
          await dispatchStep(request, title, 'success', createdAt)
          return result
        } catch (error) {
          await dispatchStep(request, title, 'fail', createdAt, error instanceof Error ? error.message : String(error))
          throw error
        }
      }
    }
  }
}

function fields(name: string, description: string, schema: z.ZodTypeAny) {
  return { name, description, schema, verboseParsingErrors: true }
}

function scopeFromContext(context: IAgentMiddlewareContext): ReconciliationScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    organizationId: context.organizationId ?? RequestContext.getOrganizationId(),
    userId: context.userId,
    xpertId: context.xpertId,
    projectId: context.projectId,
    conversationId: context.conversationId,
    threadId: context.threadId
  }
}

function parseJsonObject(value: string, field: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error(`${field} must be valid JSON`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${field} must be a JSON object`)
  return parsed as Record<string, unknown>
}

function compact(value: unknown) {
  return JSON.stringify(value)
}

type ToolCallRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]
type StepStatus = 'running' | 'success' | 'fail'

async function dispatchStep(
  request: ToolCallRequest,
  title: string,
  status: StepStatus,
  createdAt: Date,
  error?: string
) {
  const toolCall = request.toolCall
  const input = toolInputSummary(toolCall.args)
  try {
    await dispatchCustomEvent(ChatMessageEventTypeEnum.ON_TOOL_MESSAGE, {
      id: typeof toolCall.id === 'string' && toolCall.id.trim()
        ? toolCall.id.trim()
        : `${toolCall.name}:${createdAt.getTime()}`,
      tool_call_id: toolCall.id,
      category: 'Tool',
      type: ChatMessageStepCategory.Program,
      toolset: SALES_RECONCILIATION_MIDDLEWARE_NAME,
      tool: toolCall.name,
      title,
      message: title,
      status,
      created_date: createdAt,
      input,
      ...(status === 'running' ? { end_date: null } : { end_date: new Date() }),
      ...(error ? { error } : {})
    })
  } catch {
    // Observability must not change the business result.
  }
}

function toolInputSummary(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  return Object.fromEntries(
    ['batchId', 'runId', 'exceptionId', 'ruleCode', 'role']
      .filter((key) => typeof record[key] === 'string')
      .map((key) => [key, record[key]])
  )
}

export function isSourceRole(value: string): value is SourceRole {
  return value === 'golden_tax' || value === 'sap_invoice' || value === 'customer_master' || value === 'material_master'
}
