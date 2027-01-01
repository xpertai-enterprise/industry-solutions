import { SALES_INQUIRY_ICON } from '../../ui/module-icons'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import { documentMiddlewarePolicy } from '../../document-bom/runtime/middleware-policy'
import { Injectable, Optional } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
  lifecycleArtifactName
} from '../../constants'
import { defineAgentTool, defineContextualCaseAgentTool } from '../../agent/core/define-agent-tool'
import {
  caseIdSchema,
  createLifecycleMiddlewareRuntime,
  idempotencyKeySchema,
  lifecycleToolFields,
  mutationShape,
  scopeFromContext
} from '../../agent/core/lifecycle-middleware.shared'
import { SalesInquiryQueryService } from '../application/sales-inquiry-query.service'
import { SalesInquiryService } from '../application/sales-inquiry.service'
import { BomSopPipelineService } from '../../sop-pipeline/service'
import { createSubmitSopWorkTool } from '../../sop-pipeline/submit-sop-work.tool'

const jsonPrimitiveSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])
type RecursiveJson = string | number | boolean | null | RecursiveJson[] | { [key: string]: RecursiveJson }
const jsonValueSchema: z.ZodType<RecursiveJson> = z.lazy(() => z.union([
  jsonPrimitiveSchema,
  z.array(jsonValueSchema),
  z.record(jsonValueSchema)
]))
const parameterEvidenceSchema = z.object({
  sourceDocumentId: z.string().uuid().optional(),
  knowledgebaseId: z.string().uuid().optional(),
  knowledgeDocumentId: z.string().trim().max(200).optional(),
  chunkId: z.string().trim().max(200).optional(),
  sourceBlockIds: z.array(z.string().trim().max(200)).max(100).optional(),
  snapshotRevision: z.string().trim().max(200).optional(),
  textHash: z.string().trim().max(200).optional(),
  sourceType: z.enum(['inquiry_form', 'technical_agreement', 'quotation', 'contract', 'technical_notice', 'bom', 'drawing', 'datasheet', 'plm', 'sap', 'human', 'other']),
  page: z.number().int().positive().max(20_000).optional(),
  evidenceText: z.string().trim().min(1).max(8000),
  locator: z.record(jsonValueSchema).optional(),
  recognitionConfidence: z.number().min(0).max(1).optional()
}).strict()

const createSchema = z.object({
  caseNo: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(240),
  customerCode: z.string().trim().min(1).max(80),
  productFamily: z.string().trim().min(1).max(160),
  applicationScenario: z.string().trim().min(1).max(500),
  quantity: z.number().int().positive(),
  requestedDeliveryDate: z.string().trim().optional(),
  flowTemplateKey: z.literal('sales_inquiry'),
  idempotencyKey: idempotencyKeySchema
}).strict()
const getSchema = z.object({ caseId: caseIdSchema }).strict()
const updateSchema = z.object({
  ...mutationShape,
  title: z.string().trim().min(1).max(240).optional(),
  customerCode: z.string().trim().min(1).max(80).optional(),
  productFamily: z.string().trim().min(1).max(160).optional(),
  applicationScenario: z.string().trim().min(1).max(500).optional(),
  quantity: z.number().int().positive().optional(),
  requestedDeliveryDate: z.string().trim().optional(),
  salesOwnerId: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(4000).optional()
}).strict()
const parameterSchema = z.object({
  ...mutationShape,
  parameterKey: z.string().trim().min(1).max(120),
  rawValue: jsonValueSchema,
  normalizedValue: jsonValueSchema.describe('Catalog-typed normalized value. Use a JSON number, not a quoted string, when the catalog valueType is number.'),
  unit: z.string().trim().max(40).optional(),
  source: z.enum(['manual', 'document', 'agent']),
  confirmed: z.boolean(),
  evidence: z.array(parameterEvidenceSchema).max(50).optional()
}).strict()
const classificationSchema = z.object({
  ...mutationShape,
  productRoute: z.enum(['standard', 'derivative', 'new_product']),
  driveType: z.enum(['asynchronous', 'synchronous', 'dc', 'other']),
  confidence: z.number().min(0).max(1),
  reason: z.string().trim().min(1).max(2000)
}).strict()
const deviationSchema = z.object({
  ...mutationShape,
  deviationKey: z.string().trim().min(1).max(160),
  title: z.string().trim().min(1).max(300),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  demandValue: jsonValueSchema.optional(),
  referenceValue: jsonValueSchema.optional(),
  disposition: z.string().trim().min(1).max(2000),
  status: z.enum(['open', 'accepted', 'resolved', 'rejected'])
}).strict()
const selectCandidateSchema = z.object({
  ...mutationShape,
  candidateId: z.string().uuid(),
  justification: z.string().trim().min(1).max(2000)
}).strict()
const approveAgreementSchema = z.object({ ...mutationShape, agreementId: z.string().uuid() }).strict()
const bomHandoffSchema = z.object({
  ...mutationShape,
  targetCaseNo: z.string().trim().min(1).max(80),
  targetTitle: z.string().trim().min(1).max(240).optional()
}).strict()
const ipdHandoffSchema = z.object({ ...mutationShape, targetReference: z.string().trim().min(1).max(180) }).strict()
const mutationSchema = z.object(mutationShape).strict()

export type SalesInquiryMiddlewareMode = 'sales' | 'technical' | 'bom' | 'full'
export interface SalesInquiryMiddlewareOptions { mode?: SalesInquiryMiddlewareMode }

const TOOLS_BY_MODE: Record<SalesInquiryMiddlewareMode, readonly string[]> = {
  sales: ['create_sales_inquiry', 'get_sales_inquiry', 'update_sales_inquiry', 'upsert_inquiry_parameter', 'confirm_inquiry_parameters', 'submit_sop_work'],
  technical: ['get_sales_inquiry', 'classify_sales_inquiry', 'review_inquiry_deviation', 'complete_inquiry_technical_review', 'generate_inquiry_agreement', 'approve_inquiry_agreement', 'handoff_inquiry_to_ipd'],
  bom: ['get_sales_inquiry', 'match_inquiry_pbom_candidates', 'select_inquiry_pbom_candidate', 'handoff_inquiry_to_bom'],
  full: ['create_sales_inquiry', 'get_sales_inquiry', 'update_sales_inquiry', 'upsert_inquiry_parameter', 'confirm_inquiry_parameters', 'classify_sales_inquiry', 'review_inquiry_deviation', 'complete_inquiry_technical_review', 'match_inquiry_pbom_candidates', 'select_inquiry_pbom_candidate', 'generate_inquiry_agreement', 'approve_inquiry_agreement', 'handoff_inquiry_to_bom', 'handoff_inquiry_to_ipd', 'submit_sop_work']
}

@Injectable()
@AgentMiddlewareStrategy(BOM_SALES_INQUIRY_MIDDLEWARE_NAME)
export class SalesInquiryMiddleware implements IAgentMiddlewareStrategy<SalesInquiryMiddlewareOptions> {
  @InjectDataSource() private readonly policyDataSource!: DataSource
  constructor(
    private readonly service: SalesInquiryService,
    private readonly query: SalesInquiryQueryService,
    @Optional() private readonly sopPipeline?: BomSopPipelineService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
    label: { en_US: 'Sales technical inquiry', zh_Hans: '销售技术征询' },
    description: {
      en_US: 'Qualify sales inquiries, confirm product routes, compare reference PBOMs and create governed handoffs.',
      zh_Hans: '管理销售征询、确认产品路线、比较参考 PBOM，并创建受控移交。'
    },
    icon: SALES_INQUIRY_ICON,
    features: [BOM_LIFECYCLE_FEATURE, BOM_LIFECYCLE_WORKBENCH_FEATURE, BOM_SALES_INQUIRY_FEATURE],
    configSchema: {
      type: 'object',
      properties: { mode: { type: 'string', enum: ['sales', 'technical', 'bom', 'full'], default: 'sales' } },
      required: []
    }
  }

  getToolNames(options?: SalesInquiryMiddlewareOptions): readonly string[] {
    const mode = options?.mode && options.mode in TOOLS_BY_MODE ? options.mode : 'sales'
    return TOOLS_BY_MODE[mode].map((name) => lifecycleArtifactName(name))
  }

  async createMiddleware(options: SalesInquiryMiddlewareOptions | undefined, context: IAgentMiddlewareContext): Promise<AgentMiddleware> {
    if (await documentMiddlewarePolicy(this.policyDataSource, context)) return { name: this.meta.name, tools: [] }
    const scope = scopeFromContext(context)
    const tools = [
      defineAgentTool(async (input: z.infer<typeof createSchema>) => JSON.stringify(await this.service.create({ ...input, scope })), lifecycleToolFields('create_sales_inquiry', 'Create a sales_inquiry Case using the explicit sales_inquiry@1 template.', createSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof getSchema> & { caseId: string }) => JSON.stringify({ salesInquiry: await this.query.getWorkspace(input.caseId, scope) }), lifecycleToolFields('get_sales_inquiry', 'Read the governed sales inquiry workspace, parameter catalog, candidates, agreement and handoff. Use overview.caseRevision—not overview.revision—as expectedRevision for every mutation.', getSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof updateSchema> & { caseId: string }) => JSON.stringify(await this.service.update({ ...input, scope })), lifecycleToolFields('update_sales_inquiry', 'Update sales inquiry intake fields.', updateSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof parameterSchema> & { caseId: string }) => JSON.stringify(await this.service.upsertParameter({ ...input, scope })), lifecycleToolFields('upsert_inquiry_parameter', 'Upsert one catalog-backed inquiry parameter. Agent values remain unconfirmed unless a human confirms them.', parameterSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof mutationSchema> & { caseId: string }) => JSON.stringify(await this.service.confirmParameters({ ...input, scope })), lifecycleToolFields('confirm_inquiry_parameters', 'Confirm that every required inquiry parameter has a governed value.', mutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof classificationSchema> & { caseId: string }) => JSON.stringify(await this.service.classify({ ...input, scope })), lifecycleToolFields('classify_sales_inquiry', 'Confirm the standard, derivative or new-product route and drive category.', classificationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof deviationSchema> & { caseId: string }) => JSON.stringify(await this.service.reviewDeviation({ ...input, scope })), lifecycleToolFields('review_inquiry_deviation', 'Record and dispose one derivative-product technical deviation.', deviationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof mutationSchema> & { caseId: string }) => JSON.stringify(await this.service.completeTechnicalReview({ ...input, scope })), lifecycleToolFields('complete_inquiry_technical_review', 'Complete derivative-product technical review after high-risk deviations are resolved.', mutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof mutationSchema> & { caseId: string }) => JSON.stringify(await this.service.matchCandidates({ ...input, scope })), lifecycleToolFields('match_inquiry_pbom_candidates', 'Rank reference PBOM candidates from confirmed inquiry parameters. Never auto-select a candidate.', mutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof selectCandidateSchema> & { caseId: string }) => JSON.stringify(await this.service.selectCandidate({ ...input, scope })), lifecycleToolFields('select_inquiry_pbom_candidate', 'Select exactly one reference PBOM with a human justification.', selectCandidateSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof mutationSchema> & { caseId: string }) => JSON.stringify(await this.service.generateAgreement({ ...input, scope })), lifecycleToolFields('generate_inquiry_agreement', 'Generate a deterministic technical agreement draft from confirmed inquiry facts.', mutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof approveAgreementSchema> & { caseId: string }) => JSON.stringify(await this.service.approveAgreement({ ...input, scope })), lifecycleToolFields('approve_inquiry_agreement', 'Approve the current technical agreement revision.', approveAgreementSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof bomHandoffSchema> & { caseId: string }) => JSON.stringify(await this.service.handoffToBom({ ...input, scope })), lifecycleToolFields('handoff_inquiry_to_bom', 'Freeze the inquiry snapshot and create exactly one downstream BOM Case.', bomHandoffSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof ipdHandoffSchema> & { caseId: string }) => JSON.stringify(await this.service.handoffToIpd({ ...input, scope })), lifecycleToolFields('handoff_inquiry_to_ipd', 'Freeze a new-product inquiry snapshot for governed IPD intake.', ipdHandoffSchema)),
      createSubmitSopWorkTool(this.sopPipeline, context)
    ]
    const allowed = new Set<string>(TOOLS_BY_MODE[options?.mode ?? 'sales'].map((name) => lifecycleArtifactName(name)))
    const scopedTools = tools.filter((tool) => allowed.has(tool.name))
    return createLifecycleMiddlewareRuntime({
      providerName: BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
      tools: scopedTools,
      progressToolNames: new Set(scopedTools.filter((tool) => tool.name !== lifecycleArtifactName('get_sales_inquiry')).map((tool) => tool.name)),
      includeModelContext: true,
      allowedRoleKeys: ['sales_inquiry_coordinator', 'inquiry_engineer', 'bom_engineer']
    }, context)
  }
}
