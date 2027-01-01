import { withManagedKnowledgeToolGuard } from './managed-knowledge-tools'
import { CASE_COORDINATION_ICON } from '../../ui/module-icons'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import { documentMiddlewarePolicy } from '../../document-bom/runtime/middleware-policy'
import { Injectable, Optional } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue,
  type AgentMiddleware
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { CaseFeatureSnapshotService } from '../../application/nodes/pbom-selection/case-feature-snapshot.service'
import { CaseKnowledgeScopeService } from '../../application/nodes/source-package/case-knowledge-scope.service'
import { CaseMasterDataContextService } from '../../application/nodes/master-data-context/case-master-data-context.service'
import { FourLayerKnowledgeService } from '../../application/capabilities/knowledge/four-layer-knowledge.service'
import { InquiryLifecycleService } from '../../application/nodes/requirement-baseline/inquiry-lifecycle.service'
import { LifecycleQueryService } from '../../application/core/lifecycle-query.service'
import { BomSopPipelineService } from '../../sop-pipeline/service'
import { createSubmitSopWorkTool } from '../../sop-pipeline/submit-sop-work.tool'
import {
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_CASE_COORDINATION_INQUIRY_TOOL_NAMES,
  BOM_CASE_COORDINATION_BOM_ENGINEERING_TOOL_NAMES,
  BOM_CASE_COORDINATION_SOURCE_INTAKE_TOOL_NAMES,
  BOM_CASE_COORDINATION_SHARED_TOOL_NAMES,
  BOM_CASE_COORDINATION_ORCHESTRATOR_READ_TOOL_NAMES,
  BOM_CASE_COORDINATION_TOOL_NAMES,
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  lifecycleArtifactName
} from '../../constants'
import { defineAgentTool, defineContextualCaseAgentTool } from './define-agent-tool'
import {
  BOM_LIFECYCLE_DRAWING_TRIAL_TOOL_NAME,
  createDrawingRuleTrialCompletionTool
} from './drawing-rule-trial-tool'
import {
  caseIdSchema,
  createLifecycleMiddlewareRuntime,
  getCaseSchema,
  idempotencyKeySchema,
  lifecycleToolFields,
  listCaseDataSchema,
  mutationShape,
  requireAgentKey,
  requireWorkspaceId,
  requireXpertId,
  scopeFromContext,
  uniqueStrings
} from './lifecycle-middleware.shared'

export type CaseCoordinationMiddlewareMode = 'full' | 'inquiry' | 'shared' | 'orchestrator_read' | 'source_intake' | 'bom_engineering'
export interface CaseCoordinationMiddlewareOptions {
  mode?: CaseCoordinationMiddlewareMode
}

const CASE_COORDINATION_TOOLS_BY_MODE: Record<CaseCoordinationMiddlewareMode, readonly string[]> = {
  full: BOM_CASE_COORDINATION_TOOL_NAMES,
  inquiry: BOM_CASE_COORDINATION_INQUIRY_TOOL_NAMES,
  shared: BOM_CASE_COORDINATION_SHARED_TOOL_NAMES,
  orchestrator_read: BOM_CASE_COORDINATION_ORCHESTRATOR_READ_TOOL_NAMES,
  source_intake: BOM_CASE_COORDINATION_SOURCE_INTAKE_TOOL_NAMES,
  bom_engineering: BOM_CASE_COORDINATION_BOM_ENGINEERING_TOOL_NAMES
}

const createCaseSchema = z.object({
  caseNo: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(240),
  customerCode: z.string().trim().min(1).max(80),
  productFamily: z.string().trim().max(120).optional(),
  caseType: z.literal('bom'),
  flowTemplateKey: z.literal('full_lifecycle'),
  idempotencyKey: idempotencyKeySchema
}).strict()
const getKnowledgeSetupSchema = z.object({}).strict()
const caseKnowledgeScopeSchema = z.object({ caseId: caseIdSchema }).strict()
const bindMasterDataContextSchema = z.object({
  ...mutationShape,
  superBomVersionId: z.string().uuid().optional()
}).strict()
const reassignMasterDataContextSchema = z.object({
  ...mutationShape,
  superBomVersionId: z.string().uuid()
}).strict()

const CASE_COORDINATION_PROGRESS_TOOL_NAMES = new Set<string>([
  lifecycleArtifactName('bind_case_master_data_context'),
  lifecycleArtifactName('reassign_case_master_data_context'),
  lifecycleArtifactName('submit_sop_work')
])

@Injectable()
@AgentMiddlewareStrategy(BOM_CASE_COORDINATION_MIDDLEWARE_NAME)
export class CaseCoordinationMiddleware implements IAgentMiddlewareStrategy<CaseCoordinationMiddlewareOptions> {
  @InjectDataSource() private readonly policyDataSource!: DataSource
  constructor(
    private readonly inquiry: InquiryLifecycleService,
    private readonly query: LifecycleQueryService,
    private readonly fourLayerKnowledge: FourLayerKnowledgeService,
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    private readonly masterDataContext: CaseMasterDataContextService,
    private readonly featureSnapshots: CaseFeatureSnapshotService,
    @Optional() private readonly sopPipeline?: BomSopPipelineService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
    label: { en_US: 'Case Coordination', zh_Hans: 'Case 协调' },
    description: {
      en_US: 'Create and inspect lifecycle Cases, governed knowledge scope, frozen master-data context and Case feature snapshots.',
      zh_Hans: '创建与读取业务 Case、受控知识范围、冻结主数据上下文和 Case Feature 快照。'
    },
    icon: CASE_COORDINATION_ICON,
    features: [BOM_LIFECYCLE_FEATURE, BOM_LIFECYCLE_WORKBENCH_FEATURE, 'project.tasks'],
    configSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['full', 'inquiry', 'shared', 'orchestrator_read', 'source_intake', 'bom_engineering'], default: 'shared' }
      },
      required: []
    }
  }

  getToolNames(options?: CaseCoordinationMiddlewareOptions): readonly string[] {
    const mode = options?.mode && options.mode in CASE_COORDINATION_TOOLS_BY_MODE ? options.mode : 'shared'
    return CASE_COORDINATION_TOOLS_BY_MODE[mode]
  }

  async createMiddleware(
    options: CaseCoordinationMiddlewareOptions | undefined,
    context: IAgentMiddlewareContext
  ): Promise<AgentMiddleware> {
    if (await documentMiddlewarePolicy(this.policyDataSource, context)) return withManagedKnowledgeToolGuard({ name: this.meta.name, tools: [] }, context)
    const scope = scopeFromContext(context)
    const tools = [
      createDrawingRuleTrialCompletionTool(context, BOM_LIFECYCLE_DRAWING_TRIAL_TOOL_NAME),
      defineAgentTool(async () => JSON.stringify({
        knowledgeSetup: await this.fourLayerKnowledge.getStatus(context.workspaceId, uniqueStrings(context.knowledgebaseIds))
      }), lifecycleToolFields(
        'get_knowledge_setup',
        'Read the live four-layer knowledgebase provisioning and Agent connection status. Initialization itself requires explicit user confirmation in the shared Workbench.',
        getKnowledgeSetupSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof caseKnowledgeScopeSchema> & { caseId: string }) => JSON.stringify({
        caseKnowledgeScope: await this.caseKnowledgeScope.getCaseScope(input.caseId, scope) ?? null
      }), lifecycleToolFields('get_case_knowledge_scope', 'Read the four knowledgebase folder boundaries assigned to one Case.', caseKnowledgeScopeSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof caseKnowledgeScopeSchema> & { caseId: string }) => JSON.stringify({
        caseKnowledgeScope: await this.caseKnowledgeScope.ensureCaseScope({
          workspaceId: requireWorkspaceId(context),
          xpertId: requireXpertId(context),
          agentKey: requireAgentKey(context),
          connectedKnowledgebaseIds: uniqueStrings(context.knowledgebaseIds),
          middlewareProviders: [BOM_CASE_COORDINATION_MIDDLEWARE_NAME],
          caseId: input.caseId,
          scope
        })
      }), lifecycleToolFields(
        'ensure_case_knowledge_scope',
        'Create or repair the customer/Case folder boundaries in all four knowledgebases. Use only after the user explicitly asks to initialize the Case knowledge scope.',
        caseKnowledgeScopeSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof caseKnowledgeScopeSchema> & { caseId: string }) => JSON.stringify({
        caseKnowledgeScope: await this.caseKnowledgeScope.validateCaseScope(input.caseId, scope)
      }), lifecycleToolFields('validate_case_knowledge_scope', 'Validate that every Case folder still exists in the expected knowledgebase path.', caseKnowledgeScopeSchema)),
      defineAgentTool(async (input: z.infer<typeof createCaseSchema>) => JSON.stringify(
        await this.inquiry.createCase({ ...input, scope })
      ), lifecycleToolFields('create_case', 'Create a new isolated BOM lifecycle case. Use a stable case number and idempotency key.', createCaseSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof getCaseSchema> & { caseId: string }) => JSON.stringify({
        case: await this.query.getCaseSummary(input.caseId, scope) ?? null
      }), lifecycleToolFields('get_case_summary', 'Read a compact Case summary, current revision, references, counts and blockers for lifecycle orchestration.', getCaseSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof getCaseSchema> & { caseId: string }) => JSON.stringify({
        masterDataContext: await this.masterDataContext.getCurrent(input.caseId, scope) ?? null
      }), lifecycleToolFields(
        'get_case_master_data_context',
        'Read the immutable Super BOM master-data versions frozen for one Case.',
        getCaseSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof bindMasterDataContextSchema> & { caseId: string }) => JSON.stringify(
        await this.masterDataContext.bind({ ...input, scope })
      ), lifecycleToolFields(
        'bind_case_master_data_context',
        'Freeze one published Super BOM master-data version package for a Case before requirement extraction. Never infer among multiple product families.',
        bindMasterDataContextSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof reassignMasterDataContextSchema> & { caseId: string }) => JSON.stringify(
        await this.masterDataContext.reassign({ ...input, scope })
      ), lifecycleToolFields(
        'reassign_case_master_data_context',
        'Rebind one Case to another published Super BOM version. This creates a new requirement baseline revision and invalidates dependent projections; use only after explicit human instruction.',
        reassignMasterDataContextSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof listCaseDataSchema> & { caseId: string }) => JSON.stringify({
        featureSnapshot: await this.featureSnapshots.getCurrent({ ...input, scope }) ?? null
      }), lifecycleToolFields(
        'get_case_feature_snapshot',
        'Read the locked Case Feature projection consumed by PBOM matching and downstream engineering. Missing required match Features remain explicit blockers.',
        listCaseDataSchema
      )),
      createSubmitSopWorkTool(this.sopPipeline, context)
    ]
    const allowedToolNames = new Set(CASE_COORDINATION_TOOLS_BY_MODE[options?.mode ?? 'shared'])
    return createLifecycleMiddlewareRuntime({
      providerName: BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
      tools: tools.filter((tool) => allowedToolNames.has(tool.name)),
      progressToolNames: CASE_COORDINATION_PROGRESS_TOOL_NAMES,
      includeModelContext: true,
      allowedRoleKeys: ['orchestrator', 'inquiry_engineer', 'bom_engineer', 'commercial_engineer', 'fulfillment_coordinator']
    }, context)
  }
}
