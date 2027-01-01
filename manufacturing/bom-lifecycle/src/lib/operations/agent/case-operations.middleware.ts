import { CASE_OPERATIONS_ICON as ICON } from '../../ui/module-icons'
import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { AgentMiddlewareStrategy, type AgentMiddleware, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy, type PromiseOrValue } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import { defineAgentTool } from '../../agent/core/define-agent-tool'
import { withAppRoleGuard } from '../../agent/core/app-role-guard'
import { changeSummarySchema, lifecycleToolFields, scopeFromContext } from '../../agent/core/lifecycle-middleware.shared'
import { BOM_CASE_OPERATIONS_FEATURE, BOM_CASE_OPERATIONS_MIDDLEWARE_NAME, lifecycleArtifactName } from '../../constants'
import { CaseOperationsService } from '../application/case-operations.service'
import { OperationsProjectionService } from '../application/operations-projection.service'

const idempotencyKey = z.string().trim().min(8).max(128)
const mutation = {
  caseId: z.string().uuid(), expectedRevision: z.number().int().positive(), idempotencyKey,
  changeSummary: changeSummarySchema, reason: z.string().trim().min(3).max(2000).optional()
}
const filters = {
  page: z.number().int().min(1).max(10_000).default(1), pageSize: z.number().int().min(1).max(200).default(50),
  search: z.string().trim().max(240).optional(), caseType: z.enum(['sales_inquiry', 'bom']).optional(),
  templateKey: z.string().trim().max(120).optional(), operationalStatus: z.enum(['active', 'paused', 'cancelled', 'completed', 'archived']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional(), laneKey: z.string().trim().max(160).optional(), queue: z.string().trim().max(160).optional(),
  sla: z.enum(['due_soon', 'overdue']).optional(), blocked: z.boolean().optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional(),
  sortBy: z.enum(['caseNo', 'title', 'operationalStatus', 'priority', 'ageMinutes', 'lastActivityAt', 'dueSoonCount', 'overdueCount']).optional(), sortDirection: z.enum(['asc', 'desc']).optional()
}
const listSchema = z.object(filters).strict()
const detailSchema = z.object({ caseId: z.string().uuid() }).strict()
const updateSchema = z.object({ ...mutation, priority: z.enum(['low', 'normal', 'high', 'critical']).optional(), tags: z.array(z.string().trim().min(1).max(80)).max(30).optional(), operationsSummary: z.string().trim().max(4000).optional(), promisedCompletionAt: z.string().datetime().optional(), responsibleAssistantQueue: z.string().trim().max(160).optional() }).strict()
const stateSchema = z.object(mutation).strict()
const laneSchema = z.object({ ...mutation, laneKey: z.string().trim().min(1).max(160) }).strict()
const takeoverSchema = z.object({ ...mutation, laneKey: z.string().trim().min(1).max(160), assistantQueue: z.string().trim().min(1).max(160) }).strict()
const externalSchema = z.object({ ...mutation, nodeKey: z.string().trim().min(1).max(160), evidence: z.record(z.string().max(80), z.union([z.string().max(20_000), z.number(), z.boolean(), z.null()])).refine((value) => Object.keys(value).length > 0) }).strict()
const CASE_OPERATIONS_TOOL_NAMES = [
  'operations_list_cases',
  'operations_get_case_detail',
  'operations_list_alerts',
  'operations_update_case',
  'operations_pause_case',
  'operations_resume_case',
  'operations_cancel_case',
  'operations_archive_case',
  'operations_take_over_lane',
  'operations_return_lane',
  'operations_record_external_completion',
  'operations_retry_agent_execution',
  'operations_refresh_projection'
].map(lifecycleArtifactName)
const retrySchema = z.object({ ...mutation, executionId: z.string().uuid() }).strict()
const refreshSchema = z.object({ changeSummary: changeSummarySchema }).strict()


@Injectable()
@AgentMiddlewareStrategy(BOM_CASE_OPERATIONS_MIDDLEWARE_NAME)
export class CaseOperationsMiddleware implements IAgentMiddlewareStrategy {
  constructor(private readonly operations: CaseOperationsService, private readonly projection: OperationsProjectionService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_CASE_OPERATIONS_MIDDLEWARE_NAME,
    label: { en_US: 'Case Operations Management', zh_Hans: 'Case 运营管理' },
    description: { en_US: 'Organization-scoped operational governance without domain artifact mutation.', zh_Hans: '组织范围内的 Case 运营治理，不修改领域制品。' },
    icon: ICON,
    features: [BOM_CASE_OPERATIONS_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return CASE_OPERATIONS_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    if (context.agentKey !== BOM_LIFECYCLE_AGENT_KEYS.caseOperationsManager) return { name: BOM_CASE_OPERATIONS_MIDDLEWARE_NAME, tools: [] }
    const scope = scopeFromContext(context)
    const tools: NonNullable<AgentMiddleware['tools']> = [
      defineAgentTool(async (input: z.infer<typeof listSchema>) => JSON.stringify(await this.operations.list(scope, input)), lifecycleToolFields('operations_list_cases', 'List organization-scoped Case operations rows with server-side filters, sorting and pagination.', listSchema)),
      defineAgentTool(async (input: z.infer<typeof detailSchema>) => JSON.stringify(await this.operations.detail(scope, input.caseId)), lifecycleToolFields('operations_get_case_detail', 'Get one Case operational timeline, lane/node SLA, blockers, executions and audit events.', detailSchema)),
      defineAgentTool(async () => JSON.stringify(await this.operations.alerts(scope)), lifecycleToolFields('operations_list_alerts', 'List governed in-app operational alerts for the current organization.', z.object({}).strict())),
      defineAgentTool(async (input: z.infer<typeof updateSchema>) => JSON.stringify(await this.operations.update({ ...input, scope })), lifecycleToolFields('operations_update_case', 'Update low-risk operational metadata with optimistic locking and audit.', updateSchema)),
      defineAgentTool(async (input: z.infer<typeof stateSchema>) => JSON.stringify(await this.operations.pause({ ...input, scope })), lifecycleToolFields('operations_pause_case', 'Pause operational SLA clocks without modifying domain artifacts.', stateSchema)),
      defineAgentTool(async (input: z.infer<typeof stateSchema>) => JSON.stringify(await this.operations.resume({ ...input, scope })), lifecycleToolFields('operations_resume_case', 'Resume a paused Case operationally.', stateSchema)),
      defineAgentTool(async (input: z.infer<typeof stateSchema>) => JSON.stringify(await this.operations.cancel({ ...input, scope })), lifecycleToolFields('operations_cancel_case', 'Cancel a Case operationally while retaining all domain artifacts.', stateSchema)),
      defineAgentTool(async (input: z.infer<typeof stateSchema>) => JSON.stringify(await this.operations.archive({ ...input, scope })), lifecycleToolFields('operations_archive_case', 'Archive only a completed or cancelled Case.', stateSchema)),
      defineAgentTool(async (input: z.infer<typeof takeoverSchema>) => JSON.stringify(await this.operations.takeOverLane({ ...input, scope })), lifecycleToolFields('operations_take_over_lane', 'Take over one lane by an explicit Assistant queue with audit.', takeoverSchema)),
      defineAgentTool(async (input: z.infer<typeof laneSchema>) => JSON.stringify(await this.operations.returnLane({ ...input, scope })), lifecycleToolFields('operations_return_lane', 'Return a taken-over lane to its template-defined Assistant queue.', laneSchema)),
      defineAgentTool(async (input: z.infer<typeof externalSchema>) => JSON.stringify(await this.operations.recordExternalCompletion({ ...input, scope })), lifecycleToolFields('operations_record_external_completion', 'Record an external-completion claim for business verification. This never bypasses domain validation.', externalSchema)),
      defineAgentTool(async (input: z.infer<typeof retrySchema>) => JSON.stringify(await this.operations.retryAgentExecution({ ...input, scope })), lifecycleToolFields('operations_retry_agent_execution', 'Retry one failed Agent execution with its original Xpert and Agent binding.', retrySchema)),
      defineAgentTool(async (input: z.infer<typeof refreshSchema>) => JSON.stringify(await this.projection.refresh(scope)), lifecycleToolFields('operations_refresh_projection', 'Incrementally catch up the current organization operations projection.', refreshSchema))
    ]
    return withAppRoleGuard({ name: BOM_CASE_OPERATIONS_MIDDLEWARE_NAME, tools }, context, ['case_operations_manager'], BOM_CASE_OPERATIONS_MIDDLEWARE_NAME)
  }
}
