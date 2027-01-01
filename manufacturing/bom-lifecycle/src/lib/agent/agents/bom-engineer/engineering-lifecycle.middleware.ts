import { ENGINEERING_LIFECYCLE_ICON } from '../../../ui/module-icons'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import { documentMiddlewarePolicy } from '../../../document-bom/runtime/middleware-policy'
import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { EngineeringLifecycleService } from '../../../application/nodes/technical-bom/engineering-lifecycle.service'
import { LifecycleQueryService } from '../../../application/core/lifecycle-query.service'
import { ComponentSubstitutionPolicyService } from '../../../technical-notice/application/component-substitution-policy.service'
import {
  BOM_ENGINEERING_FEATURE,
  BOM_ENGINEERING_MIDDLEWARE_NAME,
  BOM_ENGINEERING_TOOL_NAMES,
  lifecycleArtifactName
} from '../../../constants'
import { defineContextualCaseAgentTool } from '../../core/define-agent-tool'
import {
  caseIdSchema,
  createLifecycleMiddlewareRuntime,
  jsonObjectSchema,
  lifecycleToolFields,
  listCaseDataSchema,
  mutationShape,
  scopeFromContext
} from '../../core/lifecycle-middleware.shared'

const bomMutationSchema = z.object({ ...mutationShape, technicalBomId: z.string().uuid() }).strict()
const upsertBomLineSchema = z.object({
  ...mutationShape,
  technicalBomId: z.string().uuid(),
  lineKey: z.string().trim().min(1).max(120),
  parentLineKey: z.string().trim().max(120).optional(),
  level: z.number().int().min(0).max(30),
  componentRole: z.string().trim().max(120).optional(),
  materialNo: z.string().trim().max(120).optional(),
  materialName: z.string().trim().max(300).optional(),
  materialReferenceStatus: z.enum(['formal', 'placeholder']),
  quantity: z.number().positive().max(1_000_000_000),
  unit: z.string().trim().min(1).max(40),
  status: z.enum(['active', 'excluded', 'replaced', 'deleted']),
  featureSnapshot: jsonObjectSchema.optional()
}).strict()
const materialRequestSchema = z.object({
  ...mutationShape,
  technicalBomId: z.string().uuid(),
  placeholderKey: z.string().trim().min(1).max(120),
  proposedName: z.string().trim().min(1).max(300),
  characteristics: jsonObjectSchema
}).strict()
const formalMaterialSearchSchema = z.object({
  caseId: caseIdSchema,
  search: z.string().trim().max(120).optional(),
  limit: z.number().int().min(1).max(30).default(12)
}).strict()
const submitMaterialRequestSchema = z.object({
  ...mutationShape,
  materialRequestId: z.string().uuid(),
  externalRequestId: z.string().trim().max(120).optional()
}).strict()
const resolveMaterialRequestSchema = z.object({
  ...mutationShape,
  materialRequestId: z.string().uuid(),
  materialNo: z.string().trim().min(1).max(120),
  materialName: z.string().trim().max(300).optional(),
  resolutionMode: z.enum(['reuse', 'new_code'])
}).strict()
const cancelMaterialRequestSchema = z.object({
  ...mutationShape,
  materialRequestId: z.string().uuid(),
  reason: z.string().trim().min(3).max(1000)
}).strict()
const substitutionPolicyDraftFromCaseSchema = z.object({
  ...mutationShape,
  productFamilyKey: z.string().trim().min(1).max(160),
  superBomVersionFrom: z.string().trim().max(80).optional(),
  superBomVersionTo: z.string().trim().max(80).optional(),
  sourceMaterialNo: z.string().trim().max(160).optional(),
  materialClass: z.string().trim().max(160).optional(),
  componentRole: z.string().trim().max(160).optional(),
  nodeType: z.string().trim().max(160).optional(),
  featureConditions: jsonObjectSchema.default({}),
  targetMaterialNo: z.string().trim().min(1).max(160),
  targetMaterialName: z.string().trim().max(300).optional(),
  priority: z.number().int().min(0).max(1_000_000).default(100),
  autoBindAllowed: z.boolean().default(false),
  evidence: z.array(jsonObjectSchema).min(1).max(20)
}).strict()

const ENGINEERING_PROGRESS_TOOL_NAMES = new Set<string>([
  'upsert_bom_line',
  'validate_technical_bom',
  'lock_technical_bom',
  'create_material_request',
  'submit_material_request',
  'resolve_material_request',
  'cancel_material_request'
  ,'create_substitution_policy_draft_from_case'
].map(lifecycleArtifactName))

@Injectable()
@AgentMiddlewareStrategy(BOM_ENGINEERING_MIDDLEWARE_NAME)
export class EngineeringLifecycleMiddleware implements IAgentMiddlewareStrategy {
  @InjectDataSource() private readonly policyDataSource!: DataSource
  constructor(
    private readonly engineering: EngineeringLifecycleService,
    private readonly query: LifecycleQueryService,
    private readonly substitutionPolicies: ComponentSubstitutionPolicyService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_ENGINEERING_MIDDLEWARE_NAME,
    label: { en_US: 'Technical BOM Engineering', zh_Hans: '技术 BOM 工程' },
    description: {
      en_US: 'Create, validate and lock Technical BOM revisions and govern new-material requests.',
      zh_Hans: '创建、校验和锁定技术 BOM 版本，并治理新物料申请。'
    },
    icon: ENGINEERING_LIFECYCLE_ICON,
    features: [BOM_ENGINEERING_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_ENGINEERING_TOOL_NAMES
  }

  async createMiddleware(_options: unknown, context: IAgentMiddlewareContext): Promise<AgentMiddleware> {
    if (await documentMiddlewarePolicy(this.policyDataSource, context)) return { name: this.meta.name, tools: [] }
    const scope = scopeFromContext(context)
    const tools = [
      defineContextualCaseAgentTool(async (input: z.infer<typeof upsertBomLineSchema> & { caseId: string }) => JSON.stringify(
        await this.engineering.upsertBomLine({ ...input, scope })
      ), lifecycleToolFields('upsert_bom_line', 'Add or update one Technical BOM line with hierarchy, material reference and quantity.', upsertBomLineSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof bomMutationSchema> & { caseId: string }) => JSON.stringify(
        await this.engineering.validateTechnicalBom({ ...input, scope })
      ), lifecycleToolFields('validate_technical_bom', 'Validate hierarchy, quantity, material coding and unresolved new-material requests.', bomMutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof bomMutationSchema> & { caseId: string }) => JSON.stringify(
        await this.engineering.lockTechnicalBom({ ...input, scope })
      ), lifecycleToolFields('lock_technical_bom', 'Lock a valid Technical BOM and advance the case to pricing.', bomMutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof materialRequestSchema> & { caseId: string }) => JSON.stringify(
        await this.engineering.createMaterialRequest({ ...input, scope })
      ), lifecycleToolFields('create_material_request', 'Create an explicit new-material request for a placeholder line; it must be formally coded before BOM lock.', materialRequestSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof listCaseDataSchema> & { caseId: string }) => JSON.stringify(
        await this.query.listMaterialRequests(input.caseId, scope, input.page, input.pageSize)
      ), lifecycleToolFields('get_material_requests', 'Read the governed new-material requests, their statuses, characteristics and formal-number results for one Case.', listCaseDataSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof formalMaterialSearchSchema> & { caseId: string }) => JSON.stringify({
        items: await this.query.searchFormalMaterials(input.caseId, scope, input.search, input.limit)
      }), lifecycleToolFields('search_formal_materials', 'Search reusable governed formal materials before deciding to request a new code.', formalMaterialSearchSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof submitMaterialRequestSchema> & { caseId: string }) => JSON.stringify(
        await this.engineering.submitMaterialRequest({ ...input, scope })
      ), lifecycleToolFields('submit_material_request', 'Submit a governed new-material request to the material-master process.', submitMaterialRequestSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof resolveMaterialRequestSchema> & { caseId: string }) => JSON.stringify(
        await this.engineering.resolveMaterialRequest({ ...input, scope })
      ), lifecycleToolFields('resolve_material_request', 'Assign or reuse a formal material number and atomically replace its Technical BOM placeholder.', resolveMaterialRequestSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof cancelMaterialRequestSchema> & { caseId: string }) => JSON.stringify(
        await this.engineering.cancelMaterialRequest({ ...input, scope })
      ), lifecycleToolFields('cancel_material_request', 'Cancel an invalid new-material request and remove its unresolved Technical BOM placeholder.', cancelMaterialRequestSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof substitutionPolicyDraftFromCaseSchema> & { caseId: string }) => JSON.stringify(
        await this.substitutionPolicies.createDraftFromCase({ ...input, caseId: input.caseId, scope })
      ), lifecycleToolFields('create_substitution_policy_draft_from_case', 'Create an unpublished substitution-policy draft from a resolved Case exception. BOM engineers cannot publish it.', substitutionPolicyDraftFromCaseSchema))
    ]
    return createLifecycleMiddlewareRuntime({
      providerName: BOM_ENGINEERING_MIDDLEWARE_NAME,
      tools,
      progressToolNames: ENGINEERING_PROGRESS_TOOL_NAMES,
      allowedRoleKeys: ['bom_engineer']
    }, context)
  }
}
