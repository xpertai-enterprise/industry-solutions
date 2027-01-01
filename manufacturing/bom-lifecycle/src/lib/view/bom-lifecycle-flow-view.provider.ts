import { knowledgeGuardProvidersFromView } from '../application/capabilities/knowledge/managed-knowledge-policy'
import { CaseProjectService } from '../application/core/case-project/case-project.service'
import { assertPanel, publicEntry, publicManifests } from './public-workbench'
import { hasViewFeatureOrProjectHost, isPublicWorkbenchOnly, isReadOnlyViewContext, PROJECT_CONTENT_SLOT, supportsShowcaseViewHost } from './public-visitor-context'
import { CASE_PROJECT_TABLE, OPEN_CASE_PROJECT_ACTION, openCaseProjectSchema } from '../domain/case-project'
import { caseProjectActionManifest } from './case-project-view'
import { canCreateAnyCaseForAgent, canCreateCaseTypeForAgent } from '../application/core/case-creation-policy'
import { LIFECYCLE_FLOW_ICON } from '../ui/module-icons'
import { readFile } from 'node:fs/promises'
import { documentBomPreviewCatalog } from './bom-document-studio-view.provider'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { BadRequestException, Injectable, Optional } from '@nestjs/common'
import type {
  IconDefinition,
  JsonSchemaObjectType,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewQuery
} from '@xpert-ai/contracts'
import {
  ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
  ASSISTANT_CONTEXT_SET_COMMAND,
  WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
  WORKBENCH_KNOWLEDGEBASE_DOCUMENTS_TARGET,
  WORKBENCH_NAVIGATION_OPEN_COMMAND,
  resolveI18nText
} from '@xpert-ai/contracts'
import {
  ViewExtensionProvider,
  renderRemoteReactIframeHtml,
  type IXpertViewExtensionProvider,
  type XpertViewFileActionFile,
  type XpertViewProviderRuntime
} from '@xpert-ai/plugin-sdk'
import { CaseDocumentIntakeService } from '../application/nodes/source-package/case-document-intake.service'
import { CaseKnowledgeScopeService } from '../application/nodes/source-package/case-knowledge-scope.service'
import { z } from 'zod/v3'
import { InquiryLifecycleService } from '../application/nodes/requirement-baseline/inquiry-lifecycle.service'
import { EngineeringLifecycleService } from '../application/nodes/technical-bom/engineering-lifecycle.service'
import { InquiryWorkbenchService } from '../application/nodes/requirement-baseline/inquiry-workbench.service'
import { FourLayerKnowledgeService } from '../application/capabilities/knowledge/four-layer-knowledge.service'
import { OcrIntegrationCatalogService } from '../application/nodes/source-package/ocr-integration-catalog.service'
import { toKnowledgeDocumentReference } from '../application/nodes/source-package/knowledge-document-reference'
import { LifecycleQueryService } from '../application/core/lifecycle-query.service'
import { RequirementExtractionService } from '../application/nodes/requirement-baseline/requirement-extraction.service'
import { CaseMasterDataContextService } from '../application/nodes/master-data-context/case-master-data-context.service'
import { CaseFeatureSnapshotService } from '../application/nodes/pbom-selection/case-feature-snapshot.service'
import { PbomSelectionService } from '../application/nodes/pbom-selection/pbom-selection.service'
import { ConfigurationProjectionService } from '../application/nodes/configuration-projection/configuration-projection.service'
import { FlowNodeExecutionService } from '../application/flow/flow-node-execution.service'
import {
  FlowAccessPolicyService,
  type FlowViewerContext,
  type SafeAvailableAgent,
  type SafeAvailableAssistant
} from '../application/flow/flow-access-policy.service'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_ENGINEERING_FEATURE,
  BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES,
  BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_TOOL_NAMES
} from '../constants'
import type { JsonObject, JsonValue, LifecycleScope } from '../domain/types'
import { DomainRuleViolation } from '../domain/errors'
import { FlowTemplateRegistry } from '../domain/flow-template.registry'
import {
  UPLOADABLE_SOURCE_TYPES,
  allowedUploadSourceTypesForTemplate,
  defaultUploadSourceTypeForTemplate
} from '../domain/source-document-type.catalog'
import { SalesInquiryQueryService } from '../sales-inquiry/application/sales-inquiry-query.service'
import { SalesInquiryService } from '../sales-inquiry/application/sales-inquiry.service'
import { CaseOperationsService } from '../operations/application/case-operations.service'
import { TechnicalNoticeInterpretationService } from '../technical-notice/application/technical-notice-interpretation.service'
import { BomChangePlanService } from '../technical-notice/application/bom-change-plan.service'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../assistant/assistant-role.constants'

const requireFromHere = createRequire(__filename)
const CASE_TABLES = new Set(['case_overview', 'sales_inquiry_workspace', 'sources', 'requirements', 'requirement_review_fields', 'requirement_summary', 'requirement_detail', 'requirement_extraction', 'agent_execution', 'agent_executions', 'master_data_context', 'technical_notice_interpretation', 'technical_notice_items', 'technical_notice_review_tree', 'notice_reference_resolutions', 'case_features', 'pbom_facets', 'pbom_match', 'pbom_candidate', 'configuration_projection', 'bom_change_plan', 'bom_change_operations', 'technical_bom', 'bom_lines', 'material_requests', 'formal_materials', 'learning_events'])
const FLOW_ACTION_FEATURES: Readonly<Record<string, readonly string[]>> = {
  open_case_project: [BOM_LIFECYCLE_WORKBENCH_FEATURE],
  refresh: [BOM_LIFECYCLE_WORKBENCH_FEATURE],
  create_case: [BOM_LIFECYCLE_WORKBENCH_FEATURE],
  update_sales_inquiry: [BOM_SALES_INQUIRY_FEATURE],
  upsert_inquiry_parameter: [BOM_SALES_INQUIRY_FEATURE],
  confirm_inquiry_parameters: [BOM_SALES_INQUIRY_FEATURE],
  classify_sales_inquiry: [BOM_SALES_INQUIRY_FEATURE],
  review_inquiry_deviation: [BOM_SALES_INQUIRY_FEATURE],
  complete_inquiry_technical_review: [BOM_SALES_INQUIRY_FEATURE],
  match_inquiry_pbom_candidates: [BOM_SALES_INQUIRY_FEATURE],
  select_inquiry_pbom_candidate: [BOM_SALES_INQUIRY_FEATURE],
  generate_inquiry_agreement: [BOM_SALES_INQUIRY_FEATURE],
  approve_inquiry_agreement: [BOM_SALES_INQUIRY_FEATURE],
  handoff_inquiry_to_bom: [BOM_SALES_INQUIRY_FEATURE],
  handoff_inquiry_to_ipd: [BOM_SALES_INQUIRY_FEATURE],
  ensure_case_scope: [BOM_CASE_DOCUMENTS_FEATURE],
  upload_case_document: [BOM_CASE_DOCUMENTS_FEATURE],
  register_source: [BOM_REQUIREMENT_BASELINE_FEATURE],
  register_all_sources: [BOM_REQUIREMENT_BASELINE_FEATURE],
  sync_source: [BOM_REQUIREMENT_BASELINE_FEATURE],
  start_baseline: [BOM_REQUIREMENT_BASELINE_FEATURE],
  bind_master_data_context: [BOM_REQUIREMENT_BASELINE_FEATURE],
  reassign_master_data_context: [BOM_REQUIREMENT_BASELINE_FEATURE],
  run_inquiry_agent: [BOM_REQUIREMENT_BASELINE_FEATURE],
  restart_inquiry_agent: [BOM_REQUIREMENT_BASELINE_FEATURE],
  refresh_agent_execution: [BOM_LIFECYCLE_WORKBENCH_FEATURE],
  update_requirement_value: [BOM_REQUIREMENT_BASELINE_FEATURE],
  upsert_requirement_value: [BOM_REQUIREMENT_BASELINE_FEATURE],
  lock_baseline: [BOM_REQUIREMENT_BASELINE_FEATURE],
  run_pbom_match: [BOM_PBOM_CONFIGURATION_FEATURE],
  select_pbom_candidate: [BOM_PBOM_CONFIGURATION_FEATURE],
  generate_configuration_projection: [BOM_PBOM_CONFIGURATION_FEATURE],
  review_configuration_difference: [BOM_PBOM_CONFIGURATION_FEATURE],
  confirm_configuration_projection: [BOM_PBOM_CONFIGURATION_FEATURE, BOM_ENGINEERING_FEATURE],
  create_technical_bom: [BOM_ENGINEERING_FEATURE],
  upsert_bom_line: [BOM_ENGINEERING_FEATURE],
  create_material_request: [BOM_ENGINEERING_FEATURE],
  submit_material_request: [BOM_ENGINEERING_FEATURE],
  resolve_material_request: [BOM_ENGINEERING_FEATURE],
  cancel_material_request: [BOM_ENGINEERING_FEATURE],
  simulate_approve_all_material_requests: [BOM_ENGINEERING_FEATURE],
  validate_technical_bom: [BOM_ENGINEERING_FEATURE],
  lock_technical_bom: [BOM_ENGINEERING_FEATURE],
  run_flow_node_agent: [BOM_LIFECYCLE_WORKBENCH_FEATURE]
}
const FLOW_TABLE_FEATURES: Readonly<Record<string, readonly string[]>> = {
  knowledge_setup: [BOM_CASE_DOCUMENTS_FEATURE],
  processor_connections: [BOM_CASE_DOCUMENTS_FEATURE],
  source_catalog: [BOM_CASE_DOCUMENTS_FEATURE],
  sources: [BOM_CASE_DOCUMENTS_FEATURE],
  requirements: [BOM_REQUIREMENT_BASELINE_FEATURE],
  requirement_review_fields: [BOM_REQUIREMENT_BASELINE_FEATURE],
  requirement_summary: [BOM_REQUIREMENT_BASELINE_FEATURE],
  requirement_detail: [BOM_REQUIREMENT_BASELINE_FEATURE],
  requirement_extraction: [BOM_REQUIREMENT_BASELINE_FEATURE],
  agent_execution: [BOM_LIFECYCLE_WORKBENCH_FEATURE],
  agent_executions: [BOM_LIFECYCLE_WORKBENCH_FEATURE],
  master_data_context: [BOM_REQUIREMENT_BASELINE_FEATURE],
  technical_notice_interpretation: [BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE],
  technical_notice_items: [BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE],
  technical_notice_review_tree: [BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE],
  notice_reference_resolutions: [BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE, BOM_PBOM_CONFIGURATION_FEATURE],
  case_features: [BOM_PBOM_CONFIGURATION_FEATURE],
  pbom_facets: [BOM_PBOM_CONFIGURATION_FEATURE],
  pbom_match: [BOM_PBOM_CONFIGURATION_FEATURE],
  pbom_candidate: [BOM_PBOM_CONFIGURATION_FEATURE],
  configuration_projection: [BOM_PBOM_CONFIGURATION_FEATURE],
  bom_change_plan: [BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE, BOM_PBOM_CONFIGURATION_FEATURE],
  bom_change_operations: [BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE, BOM_PBOM_CONFIGURATION_FEATURE],
  technical_bom: [BOM_ENGINEERING_FEATURE],
  bom_lines: [BOM_ENGINEERING_FEATURE],
  material_requests: [BOM_ENGINEERING_FEATURE],
  formal_materials: [BOM_ENGINEERING_FEATURE],
  learning_events: [BOM_REQUIREMENT_BASELINE_FEATURE],
  sales_inquiry_workspace: [BOM_SALES_INQUIRY_FEATURE]
}
const FLOW_TABLE_NODE_KEYS: Readonly<Record<string, readonly string[]>> = {
  source_catalog: ['source-package', 'external-technical-notice', 'sales-inquiry-source-package'],
  sources: ['source-package', 'external-technical-notice', 'sales-inquiry-source-package'],
  requirements: ['requirement-baseline', 'technical-notice-baseline'],
  requirement_review_fields: ['requirement-baseline', 'technical-notice-baseline'],
  requirement_summary: ['requirement-baseline', 'technical-notice-baseline'],
  requirement_detail: ['requirement-baseline', 'technical-notice-baseline'],
  requirement_extraction: ['requirement-baseline', 'technical-notice-baseline'],
  master_data_context: ['master-data-context'],
  technical_notice_interpretation: ['technical-notice-interpretation', 'technical-notice-bom-review'],
  technical_notice_items: ['technical-notice-interpretation', 'technical-notice-bom-review'],
  technical_notice_review_tree: ['technical-notice-interpretation', 'technical-notice-bom-review'],
  notice_reference_resolutions: ['technical-notice-bom-review'],
  case_features: ['pbom-selection', 'technical-notice-bom-review'],
  pbom_facets: ['pbom-selection', 'technical-notice-bom-review'],
  pbom_match: ['pbom-selection', 'technical-notice-bom-review'],
  pbom_candidate: ['pbom-selection', 'technical-notice-bom-review'],
  configuration_projection: ['configuration-difference', 'technical-notice-change-projection'],
  bom_change_plan: ['bom-change-plan', 'technical-notice-bom-review'],
  bom_change_operations: ['bom-change-plan', 'technical-notice-bom-review'],
  technical_bom: ['technical-bom-draft', 'technical-bom-lock'],
  bom_lines: ['technical-bom-draft', 'technical-bom-lock'],
  material_requests: ['new-material'],
  formal_materials: ['new-material'],
  learning_events: ['requirement-baseline', 'technical-notice-baseline']
}
const evidenceSourceTypes = ['inquiry_form', 'technical_agreement', 'quotation', 'contract', 'technical_notice', 'bom', 'drawing', 'datasheet', 'plm', 'sap', 'human', 'other'] as const
const actionJsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string().max(20_000), z.number().finite(), z.boolean(), z.null(),
  z.array(actionJsonValueSchema).max(200), z.record(z.string().max(80), actionJsonValueSchema)
]))
const actionJsonObjectSchema = z.record(z.string().max(80), actionJsonValueSchema)
const mutationActionShape = {
  caseId: z.string().uuid(), expectedRevision: z.number().int().positive(),
  changeSummary: z.string().trim().min(3).max(1000), idempotencyKey: z.string().trim().min(8).max(128)
}
const createCaseActionSchema = z.object({
  caseNo: z.string().trim().min(1).max(80), title: z.string().trim().min(1).max(240),
  customerCode: z.string().trim().min(1).max(80), productFamily: z.string().trim().max(120).optional(),
  caseType: z.enum(['sales_inquiry', 'bom']),
  flowTemplateKey: z.enum(['sales_inquiry', 'full_lifecycle']),
  applicationScenario: z.string().trim().max(500).optional(),
  quantity: z.number().int().positive().optional(),
  requestedDeliveryDate: z.string().trim().optional(),
  idempotencyKey: z.string().trim().min(8).max(128)
}).strict()
const updateSalesInquiryActionSchema = z.object({
  ...mutationActionShape,
  title: z.string().trim().min(1).max(240).optional(), customerCode: z.string().trim().min(1).max(80).optional(),
  productFamily: z.string().trim().min(1).max(160).optional(), applicationScenario: z.string().trim().min(1).max(500).optional(),
  quantity: z.number().int().positive().optional(), requestedDeliveryDate: z.string().trim().optional(),
  salesOwnerId: z.string().trim().max(120).optional(), notes: z.string().trim().max(4000).optional()
}).strict()
const upsertInquiryParameterActionSchema = z.object({
  ...mutationActionShape, parameterKey: z.string().trim().min(1).max(120), rawValue: actionJsonValueSchema,
  normalizedValue: actionJsonValueSchema, unit: z.string().trim().max(40).optional(),
  source: z.enum(['manual', 'document', 'agent']), confirmed: z.boolean()
}).strict()
const classifySalesInquiryActionSchema = z.object({
  ...mutationActionShape, productRoute: z.enum(['standard', 'derivative', 'new_product']),
  driveType: z.enum(['asynchronous', 'synchronous', 'dc', 'other']), confidence: z.number().min(0).max(1),
  reason: z.string().trim().min(1).max(2000)
}).strict()
const reviewInquiryDeviationActionSchema = z.object({
  ...mutationActionShape, deviationKey: z.string().trim().min(1).max(160), title: z.string().trim().min(1).max(300),
  severity: z.enum(['low', 'medium', 'high', 'critical']), demandValue: actionJsonValueSchema.optional(),
  referenceValue: actionJsonValueSchema.optional(), disposition: z.string().trim().min(1).max(2000),
  status: z.enum(['open', 'accepted', 'resolved', 'rejected'])
}).strict()
const selectInquiryCandidateActionSchema = z.object({
  ...mutationActionShape, candidateId: z.string().uuid(), justification: z.string().trim().min(1).max(2000)
}).strict()
const approveInquiryAgreementActionSchema = z.object({ ...mutationActionShape, agreementId: z.string().uuid() }).strict()
const handoffInquiryToBomActionSchema = z.object({
  ...mutationActionShape, targetCaseNo: z.string().trim().min(1).max(80), targetTitle: z.string().trim().min(1).max(240).optional()
}).strict()
const handoffInquiryToIpdActionSchema = z.object({ ...mutationActionShape, targetReference: z.string().trim().min(1).max(180) }).strict()
const salesInquiryMutationActionSchema = z.object(mutationActionShape).strict()
const registerSourceActionSchema = z.object({
  ...mutationActionShape, sourceType: z.enum(evidenceSourceTypes), knowledgebaseId: z.string().uuid(), knowledgeDocumentId: z.string().trim().min(1).max(200)
}).strict()
const registerAllSourcesActionSchema = z.object({
  ...mutationActionShape,
  search: z.string().trim().max(200).optional()
}).strict()
const caseScopeActionSchema = z.object({ caseId: z.string().uuid() }).strict()
const uploadCaseDocumentActionSchema = z.object({
  caseId: z.string().uuid(), expectedRevision: z.number().int().positive(), sourceType: z.enum(UPLOADABLE_SOURCE_TYPES),
  processor: z.enum(['default', 'baidu-paddleocr-vl', 'baidu-unlimited-ocr']),
  spreadsheetMode: z.enum(['form_document', 'per_sheet', 'records']).optional(),
  transformerIntegration: z.string().uuid().optional(),
  changeSummary: z.string().trim().min(3).max(1000), idempotencyKey: z.string().trim().min(8).max(128)
}).strict()
const syncSourceActionSchema = z.object({ ...mutationActionShape, sourceDocumentId: z.string().uuid() }).strict()
const baselineActionSchema = z.object({ ...mutationActionShape, baselineId: z.string().uuid().optional() }).strict()
const bindMasterDataContextActionSchema = z.object({
  ...mutationActionShape,
  superBomVersionId: z.string().uuid().optional()
}).strict()
const reassignMasterDataContextActionSchema = z.object({
  ...mutationActionShape,
  superBomVersionId: z.string().uuid()
}).strict()
const runAgentActionSchema = z.object({
  caseId: z.string().uuid(), expectedRevision: z.number().int().positive(), idempotencyKey: z.string().uuid(),
  targetRequirementKeys: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
  userGuidance: z.string().trim().max(2000).optional()
}).strict()
const restartAgentActionSchema = z.object({
  caseId: z.string().uuid(), expectedRevision: z.number().int().positive(), idempotencyKey: z.string().uuid(),
  runId: z.string().uuid(), confirmRestart: z.literal(true)
}).strict()
const refreshAgentExecutionActionSchema = z.object({
  caseId: z.string().uuid(),
  nodeKey: z.string().trim().min(1).max(160)
}).strict()
const runFlowNodeAgentActionSchema = z.object({
  caseId: z.string().uuid(),
  nodeKey: z.string().trim().min(1).max(160),
  expectedCaseRevision: z.number().int().positive(),
  flowRouteRevision: z.number().int().nonnegative(),
  operationId: z.string().uuid(),
  artifactIds: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  targetRequirementKeys: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
  userGuidance: z.string().trim().max(2000).optional()
}).strict()
const updateRequirementValueActionSchema = z.object({
  ...mutationActionShape,
  requirementId: z.string().uuid(), normalizedValue: actionJsonValueSchema,
  comment: z.string().trim().min(3).max(2000)
}).strict()
const upsertRequirementValueActionSchema = z.object({
  caseId: z.string().uuid(), baselineId: z.string().uuid(),
  scopeId: z.string().trim().min(1).max(180), requirementKey: z.string().trim().min(1).max(160),
  category: z.string().trim().min(1).max(120), normalizedValue: actionJsonValueSchema,
  unit: z.string().trim().min(1).max(40).optional(), riskLevel: z.enum(['low', 'medium', 'high', 'critical']),
  sourceDocumentId: z.string().uuid().optional(), evidenceText: z.string().trim().min(3).max(2000),
  changeSummary: z.string().trim().min(3).max(1000), idempotencyKey: z.string().trim().min(8).max(128)
}).strict()
const requirementListFilterSchema = z.object({
  status: z.enum(['candidate', 'confirmed', 'rejected', 'conflict']).optional(),
  confidenceBand: z.enum(['high', 'medium', 'low']).optional(),
  riskLevel: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  category: z.string().trim().max(120).optional(),
  sourceDocumentId: z.string().uuid().optional()
}).strict()
const technicalBomMutationActionSchema = z.object({ ...mutationActionShape, technicalBomId: z.string().uuid() }).strict()
const upsertBomLineActionSchema = z.object({
  ...mutationActionShape, technicalBomId: z.string().uuid(), lineKey: z.string().trim().min(1).max(120), parentLineKey: z.string().trim().max(120).optional(),
  level: z.number().int().min(0).max(30), componentRole: z.string().trim().max(120).optional(), materialNo: z.string().trim().max(120).optional(),
  materialName: z.string().trim().max(300).optional(), materialReferenceStatus: z.enum(['formal', 'placeholder']), quantity: z.number().positive().max(1_000_000_000),
  unit: z.string().trim().min(1).max(40), status: z.enum(['active', 'excluded', 'replaced', 'deleted']), featureSnapshot: actionJsonObjectSchema.optional()
}).strict()
const createMaterialRequestActionSchema = z.object({
  ...mutationActionShape, technicalBomId: z.string().uuid(), placeholderKey: z.string().trim().min(1).max(120), proposedName: z.string().trim().min(1).max(300),
  characteristics: actionJsonObjectSchema
}).strict()
const submitMaterialRequestActionSchema = z.object({
  ...mutationActionShape, materialRequestId: z.string().uuid(), externalRequestId: z.string().trim().max(120).optional()
}).strict()
const resolveMaterialRequestActionSchema = z.object({
  ...mutationActionShape, materialRequestId: z.string().uuid(), materialNo: z.string().trim().min(1).max(120),
  materialName: z.string().trim().max(300).optional(), resolutionMode: z.enum(['reuse', 'new_code'])
}).strict()
const cancelMaterialRequestActionSchema = z.object({
  ...mutationActionShape, materialRequestId: z.string().uuid(), reason: z.string().trim().min(3).max(1000)
}).strict()
const simulateApproveAllMaterialRequestsActionSchema = z.object({
  ...mutationActionShape,
  technicalBomId: z.string().uuid(),
  developmentOverride: z.literal(true)
}).strict()
const runPbomMatchActionSchema = z.object({
  ...mutationActionShape,
  manualFilters: actionJsonObjectSchema.optional(),
  developmentOverride: z.boolean().optional(),
  selectionPolicy: z.enum(['manual', 'auto_best_eligible']).optional()
}).strict()
const selectPbomCandidateActionSchema = z.object({
  ...mutationActionShape,
  matchRunId: z.string().uuid(),
  candidateId: z.string().uuid(),
  justification: z.string().trim().min(3).max(2000),
  reasonCode: z.enum(['recommended_correct', 'better_candidate', 'no_eligible_candidate', 'ranking_error', 'eligibility_rule_error', 'master_data_gap', 'custom_engineering_required', 'insufficient_evidence', 'other'])
}).strict()
const generateConfigurationProjectionActionSchema = z.object({ ...mutationActionShape }).strict()
const reviewConfigurationDifferenceActionSchema = z.object({
  ...mutationActionShape,
  projectionId: z.string().uuid(),
  differenceId: z.string().uuid(),
  decision: z.enum(['accepted', 'modified', 'ignored', 'conflict']),
  resolution: actionJsonObjectSchema.optional(),
  comment: z.string().trim().min(2).max(2000),
  decisionSource: z.enum(['human', 'agent']).optional()
}).strict()
const confirmConfigurationProjectionActionSchema = z.object({
  ...mutationActionShape,
  projectionId: z.string().uuid(),
  baselineId: z.string().uuid()
}).strict()

export const BOM_LIFECYCLE_FLOW_VIEW_ICON = LIFECYCLE_FLOW_ICON

@Injectable()
@ViewExtensionProvider(BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY)
export class BomLifecycleFlowViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly queryService: LifecycleQueryService,
    private readonly flowTemplates: FlowTemplateRegistry,
    private readonly inquiryService: InquiryLifecycleService,
    private readonly engineeringService: EngineeringLifecycleService,
    private readonly fourLayerKnowledge: FourLayerKnowledgeService,
    private readonly inquiryWorkbench: InquiryWorkbenchService,
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    private readonly caseDocumentIntake: CaseDocumentIntakeService,
    private readonly ocrIntegrations: OcrIntegrationCatalogService,
    private readonly requirementExtraction: RequirementExtractionService,
    private readonly masterDataContext: CaseMasterDataContextService,
    private readonly featureSnapshots: CaseFeatureSnapshotService,
    private readonly pbomSelection: PbomSelectionService,
    private readonly configurationProjection: ConfigurationProjectionService,
    private readonly technicalNoticeInterpretation: TechnicalNoticeInterpretationService,
    private readonly bomChangePlans: BomChangePlanService,
    private readonly flowAccess: FlowAccessPolicyService,
    private readonly salesInquiry: SalesInquiryService,
    private readonly salesInquiryQuery: SalesInquiryQueryService,
    @Optional() private readonly flowNodeExecutions?: FlowNodeExecutionService,
    @Optional() private readonly caseOperations?: CaseOperationsService,
    @Optional() private readonly caseProjects?: CaseProjectService
  ) {}

  supports(context: XpertResolvedViewHostContext): boolean {
    return supportsShowcaseViewHost(context, { publicSummary: true })
  }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (isPublicWorkbenchOnly(context)) return publicManifests(context, slot, 'flow')
    const isProjectSlot = slot === PROJECT_CONTENT_SLOT
    if (isProjectSlot ? context.hostType !== 'project' : (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT)) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_LIFECYCLE_FLOW_VIEW_KEY,
      title: { en_US: 'BOM Lifecycle Flow', zh_Hans: 'BOM 全流程泳道' },
      description: {
        en_US: 'Role-based swimlane overview for the governed BOM lifecycle.',
        zh_Hans: '以角色泳道、流程节点和人工门禁呈现 BOM 全生命周期。'
      },
      icon: BOM_LIFECYCLE_FLOW_VIEW_ICON,
      hostType: isProjectSlot ? 'project' : 'agent',
      slot,
      order: isProjectSlot ? 11 : fixed ? 11 : 3,
      refreshable: true,
      access: { publicVisitor: 'allow' },
      ...(!isProjectSlot ? {
        activation: { requiredFeatures: [BOM_LIFECYCLE_WORKBENCH_FEATURE] },
        ...(fixed ? {
          workbench: {
            fixed: true,
            menu: {
              enabled: true,
              label: { en_US: 'Lifecycle Flow', zh_Hans: '全流程泳道' },
              order: 11,
              icon: BOM_LIFECYCLE_FLOW_VIEW_ICON
            }
          }
        } : {}),
        hostEvents: {
          subscriptions: [{
            key: 'bom-lifecycle-flow-tool-completed',
            event: 'assistant.tool.completed',
            filter: { sources: ['chatkit'], toolNames: [...BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES, ...BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES, ...BOM_SALES_INQUIRY_TOOL_NAMES] },
            action: { type: 'forward', debounceMs: 500 }
          }]
        }
      } : {}),
      source: { provider: BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: {
        type: 'remote_component',
        runtime: 'react',
        protocolVersion: 1,
        component: { isolation: 'iframe', entry: BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY },
        dataSource: { mode: 'platform' }
      },
      dataSource: {
        mode: 'platform',
        querySchema: {
          supportsPagination: true,
          supportsSearch: true,
          supportsSelection: true,
          supportsParameters: true,
          defaultPageSize: 20
        },
        cache: { enabled: false }
      },
      clientCommands: [{
        key: WORKBENCH_NAVIGATION_OPEN_COMMAND,
        label: { en_US: 'Open linked resource', zh_Hans: '打开关联资源' }
      }, {
        key: ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
        label: { en_US: 'Send differences to Agent', zh_Hans: '发送配置差异给 Agent' }
      }, {
        key: ASSISTANT_CONTEXT_SET_COMMAND,
        label: { en_US: 'Set current Case context', zh_Hans: '设置当前 Case 上下文' }
      }],
      actions: [caseProjectActionManifest, {
        key: 'refresh',
        label: { en_US: 'Refresh', zh_Hans: '刷新' },
        actionType: 'refresh',
        placement: 'toolbar',
        icon: 'ri-refresh-line'
      }, {
        key: 'create_case', label: { en_US: 'Create Case', zh_Hans: '新建 Case' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-add-line',
        inputSchema: { type: 'object', additionalProperties: false, required: ['caseNo', 'title', 'customerCode', 'caseType', 'flowTemplateKey', 'idempotencyKey'], properties: {
          caseNo: { type: 'string', minLength: 1, maxLength: 80 }, title: { type: 'string', minLength: 1, maxLength: 240 },
          customerCode: { type: 'string', maxLength: 80 }, productFamily: { type: 'string', maxLength: 120 },
          caseType: { type: 'string', enum: ['sales_inquiry', 'bom'] },
          flowTemplateKey: { type: 'string', enum: ['sales_inquiry', 'full_lifecycle'] },
          applicationScenario: { type: 'string', maxLength: 500 }, quantity: { type: 'integer', minimum: 1 },
          requestedDeliveryDate: { type: 'string' },
          idempotencyKey: { type: 'string', minLength: 8, maxLength: 128 }
        } }
      }, {
        key: 'ensure_case_scope', label: { en_US: 'Initialize Case folders', zh_Hans: '初始化 Case 目录' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-folder-add-line',
        inputSchema: { type: 'object', additionalProperties: false, required: ['caseId'], properties: { caseId: { type: 'string', format: 'uuid' } } }
      }, {
        key: 'upload_case_document', label: { en_US: 'Upload Case document', zh_Hans: '上传 Case 专属文档' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-upload-cloud-line', transport: 'file'
      }, {
        key: 'register_source', label: { en_US: 'Link source document', zh_Hans: '关联原始资料' }, actionType: 'invoke', placement: 'row', icon: 'ri-link',
        inputSchema: mutationInputSchema({ sourceType: { type: 'string', enum: [...evidenceSourceTypes] }, knowledgebaseId: { type: 'string', format: 'uuid' }, knowledgeDocumentId: { type: 'string', minLength: 1, maxLength: 200 } }, ['sourceType', 'knowledgebaseId', 'knowledgeDocumentId'])
      }, {
        key: 'register_all_sources', label: { en_US: 'Link all source documents', zh_Hans: '关联全部原始资料' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-links-line',
        inputSchema: mutationInputSchema({ search: { type: 'string', maxLength: 200 } })
      }, {
        key: 'sync_source', label: { en_US: 'Sync document status', zh_Hans: '同步解析状态' }, actionType: 'invoke', placement: 'row', icon: 'ri-loop-left-line',
        inputSchema: mutationInputSchema({ sourceDocumentId: { type: 'string', format: 'uuid' } }, ['sourceDocumentId'])
      }, {
        key: 'bind_master_data_context', label: { en_US: 'Freeze Case master data', zh_Hans: '冻结 Case 主数据' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-database-2-line',
        inputSchema: mutationInputSchema({ superBomVersionId: { type: 'string', format: 'uuid' } })
      }, {
        key: 'reassign_master_data_context', label: { en_US: 'Reassign Case master data', zh_Hans: '重新分配 Case 主数据' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-git-branch-line',
        inputSchema: mutationInputSchema({ superBomVersionId: { type: 'string', format: 'uuid' } }, ['superBomVersionId'])
      }, {
        key: 'start_baseline', label: { en_US: 'Start requirement baseline', zh_Hans: '启动需求基线' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-git-commit-line', inputSchema: mutationInputSchema()
      }, {
        key: 'run_inquiry_agent', label: { en_US: 'Run inquiry Agent', zh_Hans: '启动征询 Agent' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-sparkling-line',
        inputSchema: agentRunInputSchema()
      }, {
        key: 'run_flow_node_agent', label: { en_US: 'Run node Agent', zh_Hans: '运行节点 Agent' }, actionType: 'invoke', placement: 'row', icon: 'ri-sparkling-line',
        inputSchema: {
          type: 'object', additionalProperties: false,
          required: ['caseId', 'nodeKey', 'expectedCaseRevision', 'flowRouteRevision', 'operationId'],
          properties: {
            caseId: { type: 'string', format: 'uuid' }, nodeKey: { type: 'string' },
            expectedCaseRevision: { type: 'integer', minimum: 1 }, flowRouteRevision: { type: 'integer', minimum: 0 },
            operationId: { type: 'string', format: 'uuid' }, artifactIds: { type: 'array', items: { type: 'string' } },
            targetRequirementKeys: { type: 'array', items: { type: 'string' } }, userGuidance: { type: 'string' }
          }
        }
      }, {
        key: 'restart_inquiry_agent', label: { en_US: 'Terminate and restart', zh_Hans: '终止并重启' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-restart-line',
        inputSchema: restartAgentInputSchema()
      }, {
        key: 'refresh_agent_execution', label: { en_US: 'Refresh Agent execution', zh_Hans: '刷新 Agent 执行' }, actionType: 'invoke', placement: 'row', icon: 'ri-refresh-line',
        inputSchema: { type: 'object', additionalProperties: false, required: ['caseId'], properties: { caseId: { type: 'string', format: 'uuid' } } }
      }, {
        key: 'update_requirement_value', label: { en_US: 'Update requirement value', zh_Hans: '修改需求值' }, actionType: 'invoke', placement: 'row', icon: 'ri-edit-line',
        inputSchema: mutationInputSchema({ requirementId: { type: 'string', format: 'uuid' }, normalizedValue: {}, comment: { type: 'string', minLength: 3, maxLength: 2000 } }, ['requirementId', 'normalizedValue', 'comment'])
      }, {
        key: 'upsert_requirement_value', label: { en_US: 'Supply missing requirement value', zh_Hans: '补充缺失需求值' }, actionType: 'invoke', placement: 'row', icon: 'ri-add-circle-line',
        inputSchema: {
          type: 'object', additionalProperties: false,
          required: ['caseId', 'baselineId', 'scopeId', 'requirementKey', 'category', 'normalizedValue', 'riskLevel', 'evidenceText', 'changeSummary', 'idempotencyKey'],
          properties: {
            caseId: { type: 'string', format: 'uuid' }, baselineId: { type: 'string', format: 'uuid' },
            scopeId: { type: 'string', minLength: 1, maxLength: 180 }, requirementKey: { type: 'string', minLength: 1, maxLength: 160 },
            category: { type: 'string', minLength: 1, maxLength: 120 }, normalizedValue: {}, unit: { type: 'string', minLength: 1, maxLength: 40 },
            riskLevel: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] }, sourceDocumentId: { type: 'string', format: 'uuid' },
            evidenceText: { type: 'string', minLength: 3, maxLength: 2000 }, changeSummary: { type: 'string', minLength: 3, maxLength: 1000 },
            idempotencyKey: { type: 'string', minLength: 8, maxLength: 128 }
          }
        }
      }, {
        key: 'lock_baseline', label: { en_US: 'Lock requirement baseline', zh_Hans: '锁定需求基线' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-lock-line',
        inputSchema: mutationInputSchema({ baselineId: { type: 'string', format: 'uuid' } }, ['baselineId'])
      }, {
        key: 'run_pbom_match', label: { en_US: 'Match standard PBOM', zh_Hans: '匹配标准 PBOM' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-search-eye-line',
        inputSchema: mutationInputSchema()
      }, {
        key: 'select_pbom_candidate', label: { en_US: 'Select PBOM candidate', zh_Hans: '选择 PBOM 候选' }, actionType: 'invoke', placement: 'row', icon: 'ri-checkbox-circle-line',
        inputSchema: mutationInputSchema({
          matchRunId: { type: 'string', format: 'uuid' },
          candidateId: { type: 'string', format: 'uuid' },
          justification: { type: 'string', minLength: 3, maxLength: 2000 },
          reasonCode: {
            type: 'string',
            enum: ['recommended_correct', 'better_candidate', 'no_eligible_candidate', 'ranking_error', 'eligibility_rule_error', 'master_data_gap', 'custom_engineering_required', 'insufficient_evidence', 'other']
          }
        }, ['matchRunId', 'candidateId', 'justification', 'reasonCode'])
      }, {
        key: 'generate_configuration_projection', label: { en_US: 'Recalculate configuration differences', zh_Hans: '重新计算配置差异' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-loop-left-line',
        inputSchema: mutationInputSchema()
      }, {
        key: 'review_configuration_difference', label: { en_US: 'Review configuration difference', zh_Hans: '确认配置差异' }, actionType: 'invoke', placement: 'row', icon: 'ri-check-double-line',
        inputSchema: mutationInputSchema({ projectionId: { type: 'string', format: 'uuid' }, differenceId: { type: 'string', format: 'uuid' }, decision: { type: 'string', enum: ['accepted', 'modified', 'ignored', 'conflict'] }, resolution: { type: 'object' }, comment: { type: 'string', minLength: 2, maxLength: 2000 }, decisionSource: { type: 'string', enum: ['human', 'agent'] } }, ['projectionId', 'differenceId', 'decision', 'comment'])
      }, {
        key: 'confirm_configuration_projection', label: { en_US: 'Confirm and generate Technical BOM', zh_Hans: '确认全部并生成技术 BOM' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-git-merge-line',
        inputSchema: mutationInputSchema({ projectionId: { type: 'string', format: 'uuid' }, baselineId: { type: 'string', format: 'uuid' } }, ['projectionId', 'baselineId'])
      }, {
        key: 'create_technical_bom', label: { en_US: 'Create Technical BOM', zh_Hans: '创建技术 BOM' }, actionType: 'invoke',
        inputSchema: mutationInputSchema({ baselineId: { type: 'string', format: 'uuid' }, configurationProjectionId: { type: 'string', format: 'uuid' } }, ['baselineId', 'configurationProjectionId'])
      }, {
        key: 'upsert_bom_line', label: { en_US: 'Save BOM line', zh_Hans: '保存 BOM 行' }, actionType: 'invoke',
        inputSchema: mutationInputSchema({ technicalBomId: { type: 'string', format: 'uuid' }, lineKey: { type: 'string', minLength: 1, maxLength: 120 }, parentLineKey: { type: 'string', maxLength: 120 }, level: { type: 'integer', minimum: 0, maximum: 30 }, componentRole: { type: 'string', maxLength: 120 }, materialNo: { type: 'string', maxLength: 120 }, materialName: { type: 'string', maxLength: 300 }, materialReferenceStatus: { type: 'string', enum: ['formal', 'placeholder'] }, quantity: { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000_000 }, unit: { type: 'string', minLength: 1, maxLength: 40 }, status: { type: 'string', enum: ['active', 'excluded', 'replaced', 'deleted'] }, featureSnapshot: { type: 'object' } }, ['technicalBomId', 'lineKey', 'level', 'materialReferenceStatus', 'quantity', 'unit', 'status'])
      }, {
        key: 'create_material_request', label: { en_US: 'Create material request', zh_Hans: '创建新物料申请' }, actionType: 'invoke',
        inputSchema: mutationInputSchema({ technicalBomId: { type: 'string', format: 'uuid' }, placeholderKey: { type: 'string', minLength: 1, maxLength: 120 }, proposedName: { type: 'string', minLength: 1, maxLength: 300 }, characteristics: { type: 'object' } }, ['technicalBomId', 'placeholderKey', 'proposedName', 'characteristics'])
      }, {
        key: 'submit_material_request', label: { en_US: 'Submit material request', zh_Hans: '提交新物料申请' }, actionType: 'invoke',
        inputSchema: mutationInputSchema({ materialRequestId: { type: 'string', format: 'uuid' }, externalRequestId: { type: 'string', maxLength: 120 } }, ['materialRequestId'])
      }, {
        key: 'resolve_material_request', label: { en_US: 'Assign formal material', zh_Hans: '回写正式物料' }, actionType: 'invoke',
        inputSchema: mutationInputSchema({ materialRequestId: { type: 'string', format: 'uuid' }, materialNo: { type: 'string', minLength: 1, maxLength: 120 }, materialName: { type: 'string', maxLength: 300 }, resolutionMode: { type: 'string', enum: ['reuse', 'new_code'] } }, ['materialRequestId', 'materialNo', 'resolutionMode'])
      }, {
        key: 'cancel_material_request', label: { en_US: 'Cancel material request', zh_Hans: '取消新物料申请' }, actionType: 'invoke',
        inputSchema: mutationInputSchema({ materialRequestId: { type: 'string', format: 'uuid' }, reason: { type: 'string', minLength: 3, maxLength: 1000 } }, ['materialRequestId', 'reason'])
      }, {
        key: 'simulate_approve_all_material_requests', label: { en_US: 'Simulate all approvals', zh_Hans: '模拟审批全部待办' }, actionType: 'invoke',
        inputSchema: mutationInputSchema({ technicalBomId: { type: 'string', format: 'uuid' }, developmentOverride: { type: 'boolean', const: true } }, ['technicalBomId', 'developmentOverride'])
      }, {
        key: 'validate_technical_bom', label: { en_US: 'Validate Technical BOM', zh_Hans: '校验技术 BOM' }, actionType: 'invoke', inputSchema: mutationInputSchema({ technicalBomId: { type: 'string', format: 'uuid' } }, ['technicalBomId'])
      }, {
        key: 'lock_technical_bom', label: { en_US: 'Lock Technical BOM', zh_Hans: '锁定技术 BOM' }, actionType: 'invoke', inputSchema: mutationInputSchema({ technicalBomId: { type: 'string', format: 'uuid' } }, ['technicalBomId'])
      }, {
        key: 'update_sales_inquiry', label: { en_US: 'Update inquiry intake', zh_Hans: '更新征询受理' }, actionType: 'invoke', inputSchema: mutationInputSchema({ applicationScenario: { type: 'string' }, quantity: { type: 'integer', minimum: 1 }, requestedDeliveryDate: { type: 'string' } })
      }, {
        key: 'upsert_inquiry_parameter', label: { en_US: 'Save inquiry parameter', zh_Hans: '保存征询参数' }, actionType: 'invoke', inputSchema: mutationInputSchema({ parameterKey: { type: 'string' }, rawValue: {}, normalizedValue: {}, unit: { type: 'string' }, source: { type: 'string', enum: ['manual', 'document', 'agent'] }, confirmed: { type: 'boolean' } }, ['parameterKey', 'rawValue', 'normalizedValue', 'source', 'confirmed'])
      }, {
        key: 'confirm_inquiry_parameters', label: { en_US: 'Confirm inquiry parameters', zh_Hans: '确认征询参数' }, actionType: 'invoke', inputSchema: mutationInputSchema()
      }, {
        key: 'classify_sales_inquiry', label: { en_US: 'Confirm product classification', zh_Hans: '确认产品分类' }, actionType: 'invoke', inputSchema: mutationInputSchema({ productRoute: { type: 'string', enum: ['standard', 'derivative', 'new_product'] }, driveType: { type: 'string', enum: ['asynchronous', 'synchronous', 'dc', 'other'] }, confidence: { type: 'number', minimum: 0, maximum: 1 }, reason: { type: 'string' } }, ['productRoute', 'driveType', 'confidence', 'reason'])
      }, {
        key: 'review_inquiry_deviation', label: { en_US: 'Review inquiry deviation', zh_Hans: '复核征询偏差' }, actionType: 'invoke', inputSchema: mutationInputSchema({ deviationKey: { type: 'string' }, title: { type: 'string' }, severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] }, demandValue: {}, referenceValue: {}, disposition: { type: 'string' }, status: { type: 'string', enum: ['open', 'accepted', 'resolved', 'rejected'] } }, ['deviationKey', 'title', 'severity', 'disposition', 'status'])
      }, {
        key: 'complete_inquiry_technical_review', label: { en_US: 'Complete technical review', zh_Hans: '完成技术复核' }, actionType: 'invoke', inputSchema: mutationInputSchema()
      }, {
        key: 'match_inquiry_pbom_candidates', label: { en_US: 'Match reference PBOMs', zh_Hans: '匹配参考 PBOM' }, actionType: 'invoke', inputSchema: mutationInputSchema()
      }, {
        key: 'select_inquiry_pbom_candidate', label: { en_US: 'Select reference PBOM', zh_Hans: '选择参考 PBOM' }, actionType: 'invoke', inputSchema: mutationInputSchema({ candidateId: { type: 'string', format: 'uuid' }, justification: { type: 'string' } }, ['candidateId', 'justification'])
      }, {
        key: 'generate_inquiry_agreement', label: { en_US: 'Generate technical agreement', zh_Hans: '生成技术协议' }, actionType: 'invoke', inputSchema: mutationInputSchema()
      }, {
        key: 'approve_inquiry_agreement', label: { en_US: 'Approve technical agreement', zh_Hans: '批准技术协议' }, actionType: 'invoke', inputSchema: mutationInputSchema({ agreementId: { type: 'string', format: 'uuid' } }, ['agreementId'])
      }, {
        key: 'handoff_inquiry_to_bom', label: { en_US: 'Create BOM Case handoff', zh_Hans: '创建 BOM Case 移交' }, actionType: 'invoke', inputSchema: mutationInputSchema({ targetCaseNo: { type: 'string' }, targetTitle: { type: 'string' } }, ['targetCaseNo'])
      }, {
        key: 'handoff_inquiry_to_ipd', label: { en_US: 'Create IPD handoff', zh_Hans: '创建 IPD 移交' }, actionType: 'invoke', inputSchema: mutationInputSchema({ targetReference: { type: 'string' } }, ['targetReference'])
      }]
    }]
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery,
    _runtime?: XpertViewProviderRuntime
  ): Promise<XpertViewDataResult> {
    if (isPublicWorkbenchOnly(context)) assertPanel(context, viewKey, 'flow')
    if (viewKey !== BOM_LIFECYCLE_FLOW_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    const readOnly = isReadOnlyViewContext(context)
    const tableKey = parameter(query, 'table') ?? 'cases'
    if (isPublicWorkbenchOnly(context) && ![CASE_PROJECT_TABLE, 'cases', 'flow_case', 'case_overview'].includes(tableKey)) {
      throw new DomainRuleViolation('case_project_mismatch', '此查询不属于当前项目。')
    }
    if (tableKey === 'document_bom_preview_templates') {
      return hasViewFeatureOrProjectHost(context, BOM_LIFECYCLE_WORKBENCH_FEATURE) ? documentBomPreviewCatalog(context) : { meta: { errorCode: 'view_feature_not_available' } }
    }
    const requiredTableFeatures = tableKey in FLOW_TABLE_FEATURES
      ? FLOW_TABLE_FEATURES[tableKey]
      : ['cases', CASE_PROJECT_TABLE, 'create_case_options', 'flow_case', 'case_overview'].includes(tableKey)
        ? [BOM_LIFECYCLE_WORKBENCH_FEATURE]
        : undefined
    if (!requiredTableFeatures) return { meta: { errorCode: 'flow_action_not_available', tableKey } }
    const missingTableFeatures = missingFeatures(context, requiredTableFeatures)
    if (missingTableFeatures.length) return { meta: { errorCode: 'flow_action_not_available', requiredFeatureKeys: missingTableFeatures, tableKey } }
    const page = boundedInteger(query.page, 1, 10_000, 1)
    const pageSize = boundedInteger(query.pageSize, 1, ['requirement_review_fields', 'agent_executions'].includes(tableKey) ? 200 : 50, 20)
    if (tableKey === CASE_PROJECT_TABLE) return { item: await this.caseProjects!.selection(context) }
    if (readOnly && ['knowledge_setup', 'processor_connections', 'create_case_options'].includes(tableKey)) {
      return { item: null, items: [], total: 0, meta: { tableKey, readOnly: true } }
    }
    if (tableKey === 'knowledge_setup') {
      return { item: await this.fourLayerKnowledge.getStatus(context.workspaceId, connectedKnowledgebaseIds(context)), meta: { tableKey } }
    }
    if (tableKey === 'processor_connections') {
      const items = await this.ocrIntegrations.listBaiduOcrConnections()
      return { items, total: items.length, meta: { tableKey, provider: 'baidu-ocr' } }
    }
    if (tableKey === 'cases') {
      const availableCaseIds = this.caseProjects
        ? await this.caseProjects.availableCaseIdsForContext(context)
        : readOnly ? [] : undefined
      const result = await this.queryService.listCases(scope, page, pageSize, boundedSearch(query.search), availableCaseIds)
      return {
        items: result.items,
        total: result.total,
        meta: {
          table: result,
          flowTemplates: this.flowTemplates.listOptions(),
          ...flowCapabilityMeta(context)
        }
      }
    }
    if (tableKey === 'create_case_options') {
      const [customerProjectCodes, publishedVersions] = await Promise.all([
        this.queryService.listCustomerProjectOptions(scope),
        this.masterDataContext.listPublishedOptions(scope)
      ])
      const productFamilies = publishedVersions.map((option) => ({
        value: option.familyCode,
        label: option.familyName ? `${option.familyCode} · ${option.familyName}` : option.familyCode,
        description: `v${option.version} · R${option.revision}`,
        familyId: option.familyId,
        versionId: option.versionId
      }))
      return {
        item: { customerProjectCodes, productFamilies, flowTemplates: this.flowTemplates.listOptions() },
        meta: { tableKey, customerSource: 'existing_cases_and_knowledge_governance', productFamilySource: 'published_super_bom' }
      }
    }
    if (tableKey === 'source_catalog') {
      const workspaceId = context.workspaceId?.trim()
      if (!workspaceId) return { items: [], total: 0, meta: readOnly ? { tableKey, readOnly: true } : { errorCode: 'workspace_required', tableKey } }
      try {
        const caseId = requiredUuid(parameter(query, 'caseId'), 'caseId')
        if (readOnly) {
          if (!this.caseProjects) throw new DomainRuleViolation('case_project_mismatch', '当前公开项目未关联此 Case。')
          await this.caseProjects.assertCaseReadableInContext(context, caseId)
        } else if (!await this.canManageAnyNode(context, scope, caseId, FLOW_TABLE_NODE_KEYS[tableKey])) {
          return { items: [], total: 0, meta: { errorCode: 'flow_action_not_available', tableKey } }
        }
        const result = await this.inquiryWorkbench.listSourceDocuments({
          caseId, scope, page, pageSize, search: boundedSearch(query.search)
        })
        return {
          items: result.documents.map((document) => {
            const reference = toKnowledgeDocumentReference(document, result.knowledgebaseId)
            return {
              id: document.id, name: document.name ?? document.id, type: document.type ?? null, category: document.category ?? null,
              sourceType: document.sourceType ?? null, status: document.status ?? null, progress: document.progress ?? null,
              processMessage: document.processMsg ?? null, chunkCount: document.chunkNum ?? null, tokenCount: document.tokenNum ?? null,
              disabled: document.disabled ?? false, updatedAt: document.updatedAt ?? null, knowledgebaseId: result.knowledgebaseId,
              processorType: reference.processorType ?? null,
              recognitionProvider: reference.recognitionProvider ?? null,
              processorLabel: resolveI18nText(reference.processorLabel, context.locale) ?? null
            }
          }),
          total: result.total,
          meta: { table: { key: tableKey, total: result.total, page: result.page, pageSize: result.pageSize }, knowledgebaseId: result.knowledgebaseId }
        }
      } catch (error) {
        return { items: [], total: 0, meta: { errorCode: 'source_catalog_unavailable', tableKey, message: errorMessage(error) } }
      }
    }
    const caseId = requiredUuid(parameter(query, 'caseId'), 'caseId')
    if (readOnly) {
      if (!this.caseProjects) throw new DomainRuleViolation('case_project_mismatch', '当前公开项目未关联此 Case。')
      await this.caseProjects.assertCaseReadableInContext(context, caseId)
    }
    if (tableKey === 'sales_inquiry_workspace') {
      const nodeKey = requiredParameter(parameter(query, 'nodeKey'), 'nodeKey')
      if (!readOnly && !await this.canManageAnyNode(context, scope, caseId, [nodeKey])) {
        return { item: null, meta: { errorCode: 'flow_action_not_available', tableKey } }
      }
      return { item: await this.salesInquiryQuery.getWorkspace(caseId, scope), meta: { tableKey, nodeKey, ...(readOnly ? { readOnly: true } : {}) } }
    }
    if (tableKey === 'flow_case' || tableKey === 'case_overview') {
      const overview = await this.queryService.getCaseOverview(caseId, scope)
      if (overview?.documentBom && ['contract_document_to_bom', 'sales_order_to_bom'].includes(overview.flowTemplateKey)) {
        const flow = this.flowAccess.apply(overview.flow, flowViewerContext(context))
        const status = { id: overview.id, caseNo: overview.caseNo, title: overview.title, caseType: overview.caseType,
          revision: overview.revision, status: overview.status, stage: overview.stage,
          flowTemplateKey: overview.flowTemplateKey, flowTemplateVersion: overview.flowTemplateVersion,
          documentBom: overview.documentBom, flow, activeAgentKey: agentKeyFromContext(context) ?? null }
        return { item: tableKey === 'flow_case' ? { overview: status } : status,
          meta: { tableKey, ...flowCapabilityMeta(context, flow) } }
      }
      const [knowledgeScope, masterDataOptions, agentExecutions, operationsDetail] = await Promise.all([
        this.caseKnowledgeScope.getCaseScope(caseId, scope).catch(() => null),
        readOnly ? Promise.resolve([]) : this.masterDataContext.listPublishedOptions(scope),
        this.flowNodeExecutions
          ? this.flowNodeExecutions.listCaseExecutions({
              caseId,
              xpertId: context.hostId,
              requesterAgentKey: agentKeyFromContext(context),
              scope
            })
          : this.inquiryWorkbench.listLatestAgentExecutions({ caseId, xpertId: context.hostId, scope }),
        !readOnly && this.caseOperations && scope.organizationId
          ? this.caseOperations.detail(scope, caseId).catch(() => undefined)
          : Promise.resolve(undefined)
      ])
      const authorizedFlow = overview ? this.flowAccess.apply(overview.flow, flowViewerContext(context)) : undefined
      const laneSlaByKey = new Map(operationsDetail?.lanes.map((item) => [item.laneKey, item]) ?? [])
      const nodeSlaByKey = new Map(operationsDetail?.nodes.map((item) => [item.nodeKey, item]) ?? [])
      const flowWithSla = authorizedFlow ? {
        ...authorizedFlow,
        lanes: authorizedFlow.lanes.map((lane) => ({ ...lane, operationsSla: laneSlaByKey.get(lane.laneKey) ?? null })),
        nodes: authorizedFlow.nodes.map((node) => ({ ...node, operationsSla: nodeSlaByKey.get(node.nodeKey) ?? null }))
      } : undefined
      const manageableNodeKeys = new Set(flowWithSla?.nodes.filter((node) => node.accessLevel === 'manage').map((node) => node.nodeKey) ?? [])
      const visibleExecutions = readOnly
        ? agentExecutions
        : agentExecutions.filter((execution) => Boolean(execution.nodeKey && manageableNodeKeys.has(execution.nodeKey)))
      const enriched = overview && flowWithSla ? {
        ...overview,
        flow: flowWithSla,
        activeAgentKey: agentKeyFromContext(context) ?? null,
        masterDataOptions,
        agentExecutions: visibleExecutions,
        allowedUploadSourceTypes: [...allowedUploadSourceTypesForTemplate(overview.flowTemplateKey)],
        defaultUploadSourceType: defaultUploadSourceTypeForTemplate(overview.flowTemplateKey),
        caseKnowledgeScope: knowledgeScope ? {
        status: knowledgeScope.status,
        revision: knowledgeScope.revision,
        layerFolders: knowledgeScope.layerFolders,
        validationIssues: knowledgeScope.validationIssues
      } : null
      } : null
      return { item: enriched ? (tableKey === 'flow_case' ? { overview: enriched } : enriched) : null, meta: { tableKey, ...flowCapabilityMeta(context, flowWithSla) } }
    }
    if (!CASE_TABLES.has(tableKey)) return { meta: { errorCode: 'unsupported_table', tableKey } }
    const tableNodeKeys = FLOW_TABLE_NODE_KEYS[tableKey]
    if (!readOnly && tableNodeKeys && !await this.canManageAnyNode(context, scope, caseId, tableNodeKeys)) {
      return { meta: { errorCode: 'flow_action_not_available', tableKey } }
    }
    if (tableKey === 'requirement_summary') {
      return { item: await this.queryService.getRequirementReviewSummary(caseId, scope), meta: { tableKey } }
    }
    if (tableKey === 'requirement_detail') {
      const requirementId = parameter(query, 'requirementId')
      const item = requirementId
        ? await this.queryService.getRequirementDetail(requiredUuid(requirementId, 'requirementId'), caseId, scope)
        : await this.queryService.getRequirementReviewFieldDetail(
            caseId,
            requiredParameter(parameter(query, 'scopeId'), 'scopeId'),
            requiredParameter(parameter(query, 'fieldKey'), 'fieldKey'),
            scope
          )
      return { item: item ?? null, meta: { tableKey } }
    }
    if (tableKey === 'requirement_extraction') {
      return {
        item: await this.requirementExtraction.getLatestDiagnostics({ caseId, scope }) ?? null,
        meta: { tableKey }
      }
    }
    if (tableKey === 'agent_execution') {
      const nodeKey = requiredParameter(parameter(query, 'nodeKey'), 'nodeKey')
      if (!readOnly && !await this.canManageAnyNode(context, scope, caseId, [nodeKey])) {
        return { item: null, meta: { errorCode: 'flow_action_not_available', tableKey } }
      }
      return {
        item: await this.flowNodeExecutions?.getLatestNodeExecution({
          caseId,
          nodeKey,
          xpertId: context.hostId ?? undefined,
          requesterAgentKey: agentKeyFromContext(context),
          scope
        }) ?? null,
        meta: { tableKey }
      }
    }
    if (tableKey === 'agent_executions') {
      const nodeKey = requiredParameter(parameter(query, 'nodeKey'), 'nodeKey')
      if (!readOnly && !await this.canManageAnyNode(context, scope, caseId, [nodeKey])) {
        return { items: [], total: 0, meta: { errorCode: 'flow_action_not_available', tableKey } }
      }
      const result = await this.flowNodeExecutions?.listNodeExecutions({
        caseId,
        nodeKey,
        xpertId: context.hostId,
        requesterAgentKey: agentKeyFromContext(context),
        page,
        pageSize,
        scope
      }) ?? { items: [], total: 0, page, pageSize }
      return { items: result.items, total: result.total, meta: { table: result } }
    }
    if (tableKey === 'master_data_context') {
      return { item: await this.masterDataContext.getCurrent(caseId, scope) ?? null, meta: { tableKey } }
    }
    if (tableKey === 'technical_notice_interpretation') {
      return { item: await this.technicalNoticeInterpretation.getCurrent(caseId, scope) ?? null, meta: { tableKey } }
    }
    if (tableKey === 'technical_notice_items') {
      const targetId = requiredUuid(parameter(query, 'targetId'), 'targetId')
      const kind = technicalNoticeListKind(parameter(query, 'kind'))
      const result = await this.technicalNoticeInterpretation.list({ targetId, kind, cursor: parameter(query, 'cursor') ?? undefined, limit: pageSize, scope })
      return { items: result.items, total: result.total, meta: { tableKey, revision: result.revision, nextCursor: result.nextCursor } }
    }
    if (tableKey === 'technical_notice_review_tree') {
      return { item: await this.technicalNoticeInterpretation.getReviewTree(caseId, scope) ?? null, meta: { tableKey } }
    }
    if (tableKey === 'notice_reference_resolutions') {
      const items = await this.bomChangePlans.listReferenceResolutions({ caseId, scope })
      return { items, total: items.length, meta: { tableKey } }
    }
    if (tableKey === 'case_features') {
      return { item: await this.featureSnapshots.getCurrent({ caseId, page, pageSize, scope }) ?? null, meta: { tableKey } }
    }
    if (tableKey === 'pbom_facets') {
      const manualFilters = parseJsonObjectParameter(parameter(query, 'manualFiltersJson'))
      const developmentOverride = parameter(query, 'developmentOverride') === 'true'
      return {
        item: await this.pbomSelection.getFacetState(caseId, scope, manualFilters, developmentOverride) ?? null,
        meta: { tableKey }
      }
    }
    if (tableKey === 'pbom_match') {
      return { item: await this.pbomSelection.getCurrent(caseId, scope, page, pageSize) ?? null, meta: { tableKey } }
    }
    if (tableKey === 'pbom_candidate') {
      const candidateId = requiredUuid(parameter(query, 'candidateId'), 'candidateId')
      return { item: await this.pbomSelection.getCandidateDetail(caseId, candidateId, scope) ?? null, meta: { tableKey } }
    }
    if (tableKey === 'configuration_projection') {
      return { item: await this.configurationProjection.getCurrent(scope, caseId), meta: { tableKey } }
    }
    if (tableKey === 'bom_change_plan') {
      return { item: await this.bomChangePlans.getCurrent({ caseId, scope }) ?? null, meta: { tableKey } }
    }
    if (tableKey === 'bom_change_operations') {
      const currentPlan = await this.bomChangePlans.getCurrent({ caseId, scope })
      if (!currentPlan) {
        return { items: [], total: 0, meta: { tableKey, revision: null, nextCursor: null } }
      }
      const result = await this.bomChangePlans.listOperations({ caseId, cursor: parameter(query, 'cursor') ?? undefined, limit: pageSize, scope })
      return { items: result.items, total: result.total, meta: { tableKey, revision: result.revision, nextCursor: result.nextCursor } }
    }
    if (tableKey === 'technical_bom') return { item: await this.queryService.getCurrentTechnicalBom(caseId, scope) ?? null, meta: { tableKey } }
    if (tableKey === 'formal_materials') {
      const items = await this.queryService.searchFormalMaterials(caseId, scope, boundedSearch(query.search), pageSize)
      return { items, total: items.length, meta: { tableKey } }
    }
    if (tableKey === 'sources') {
      const result = await this.queryService.listSources(caseId, scope, page, pageSize)
      if (readOnly) return { items: result.items, total: result.total, meta: { table: result, readOnly: true } }
      const items = await Promise.all(result.items.map(async (source) => {
        if (!source.knowledgeDocumentId) return source
        try {
          const current = await this.inquiryWorkbench.requireDocumentReference({
            caseId,
            scope,
            knowledgebaseId: source.knowledgebaseId ?? undefined,
            knowledgeDocumentId: source.knowledgeDocumentId
          })
          return {
            ...source,
            platformStatus: current.platformStatus ?? source.platformStatus,
            processingProgress: current.processingProgress ?? source.processingProgress,
            processMessage: current.processMessage ?? source.processMessage,
            processorType: current.processorType ?? source.processorType,
            recognitionProvider: current.recognitionProvider ?? source.recognitionProvider,
            chunkCount: current.chunkCount ?? source.chunkCount,
            processorLabel: resolveI18nText(current.processorLabel, context.locale) ?? null
          }
        } catch {
          return source
        }
      }))
      return { items, total: result.total, meta: { table: result } }
    }
    const result = tableKey === 'requirement_review_fields'
        ? await this.queryService.listRequirementReviewFields(caseId, scope, page, pageSize, boundedSearch(query.search))
        : tableKey === 'requirements'
        ? await this.queryService.listRequirements(
            caseId,
            scope,
            page,
            pageSize,
            requirementListFilterSchema.parse({
              status: parameter(query, 'status'),
              confidenceBand: parameter(query, 'confidenceBand'),
              riskLevel: parameter(query, 'riskLevel'),
              category: parameter(query, 'category'),
              sourceDocumentId: parameter(query, 'sourceDocumentId')
            }),
            boundedSearch(query.search)
          )
        : tableKey === 'bom_lines'
          ? await this.queryService.listBomLines(caseId, scope, page, pageSize)
          : tableKey === 'material_requests'
            ? await this.queryService.listMaterialRequests(caseId, scope, page, pageSize)
            : await this.queryService.listLearningEvents(caseId, scope, page, pageSize)
    return { items: result.items, total: result.total, meta: { table: result } }
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey !== BOM_LIFECYCLE_FLOW_VIEW_KEY) return failure('Unsupported view', '不支持的视图')
    if (isReadOnlyViewContext(context)) return codedFailure('flow_action_not_available', 'This view is read-only.', '当前为只读模式，不可执行修改或运行操作。')
    const requiredActionFeatures = FLOW_ACTION_FEATURES[actionKey]
    if (!requiredActionFeatures) return codedFailure('flow_action_not_available', 'This flow action is not available', '当前流程操作不可用')
    const missingActionFeatures = missingFeatures(context, requiredActionFeatures)
    if (missingActionFeatures.length) return flowActionCapabilityFailure(missingActionFeatures)
    if (actionKey === 'refresh') return success('Lifecycle flow refreshed', '全流程泳道已刷新')
    const scope = scopeFromContext(context)
    try {
      if (actionKey === OPEN_CASE_PROJECT_ACTION) return { success: true, refresh: false, data: await this.caseProjects!.open(context, openCaseProjectSchema.parse(request.input).caseId) }
      const projectCaseId = inputCaseId(request.input)
      if (projectCaseId) await this.caseProjects?.assertSelectedCase(context, projectCaseId)
      if (actionKey === 'create_case') {
        if (!canCreateAnyCaseForAgent(agentKeyFromContext(context))) {
          return codedFailure('flow_action_not_available', 'This Assistant cannot create lifecycle Cases', '当前 Assistant 无权创建流程 Case')
        }
      } else {
        const caseId = inputCaseId(request.input)
        if (caseId) {
          const overview = await this.requireAuthorizedOverview(context, scope, caseId)
          const requestedNodeKey = ['run_flow_node_agent', 'refresh_agent_execution'].includes(actionKey)
            ? inputNodeKey(request.input)
            : this.flowTemplates.assertActionAvailable(overview.flow.templateKey, overview.flow.templateVersion, actionKey).nodeKey
          if (!requestedNodeKey || !this.flowAccess.canManageNode(overview.flow, requestedNodeKey, flowViewerContext(context))) {
            return codedFailure('flow_action_not_available', 'This flow action is not available', '当前流程操作不可用')
          }
        }
      }
      if (actionKey === 'run_flow_node_agent') {
        const parsed = runFlowNodeAgentActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid flow node Agent input', '流程节点 Agent 输入不合法')
        if (!this.flowNodeExecutions) return codedFailure('executor_unavailable', 'Flow node executor is unavailable', '流程节点执行器不可用')
        const execution = await this.flowNodeExecutions.start({
          ...parsed.data,
          xpertId: context.hostId,
          activeAgentKey: agentKeyFromContext(context),
          availableFeatureKeys: context.capabilities?.features ?? [],
          availableAgents: availableAgentsFromContext(context),
          availableAssistants: availableAssistantsFromContext(context),
          scope
        })
        return execution.disposition === 'human_fallback'
          ? actionSuccess('Use the human workspace for this node', '当前节点回退人工工作台', { execution }, false)
          : actionSuccess('Flow node Agent task started', '流程节点 Agent 任务已启动', { execution, task: execution.task }, false)
      }
      if (actionKey === 'create_case') {
        const parsed = createCaseActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Case input', 'Case 输入不合法')
        if (!canCreateCaseTypeForAgent(agentKeyFromContext(context), parsed.data.caseType)) {
          return codedFailure('flow_action_not_available', 'This Assistant cannot create the selected Case type', '当前 Assistant 无权创建所选 Case 类型')
        }
        if (parsed.data.caseType === 'sales_inquiry' && (!parsed.data.productFamily || !parsed.data.applicationScenario || !parsed.data.quantity)) {
          return failure('Sales inquiry requires product family, application scenario and quantity', '销售征询必须填写产品族、应用场景和数量')
        }
        const productFamilyOptions = parsed.data.productFamily
          ? await this.masterDataContext.listPublishedOptions(scope)
          : []
        if (parsed.data.productFamily && !productFamilyOptions.some((option) => option.familyCode === parsed.data.productFamily)) {
          return failure('Select a published Super BOM product family', '请选择已有已发布版本的超级 BOM 产品族')
        }
        const receipt = parsed.data.caseType === 'sales_inquiry'
          ? await this.salesInquiry.create({
              caseNo: parsed.data.caseNo,
              title: parsed.data.title,
              customerCode: parsed.data.customerCode,
              productFamily: parsed.data.productFamily!,
              applicationScenario: parsed.data.applicationScenario!,
              quantity: parsed.data.quantity!,
              requestedDeliveryDate: parsed.data.requestedDeliveryDate,
              flowTemplateKey: 'sales_inquiry',
              idempotencyKey: parsed.data.idempotencyKey,
              scope
            })
          : await this.inquiryService.createCase({
              caseNo: parsed.data.caseNo,
              title: parsed.data.title,
              customerCode: parsed.data.customerCode,
              productFamily: parsed.data.productFamily,
              caseType: 'bom',
              flowTemplateKey: parsed.data.flowTemplateKey,
              idempotencyKey: parsed.data.idempotencyKey,
              scope
            })
        return actionSuccess('Case created', 'Case 已创建', { receipt })
      }
      if (actionKey === 'update_sales_inquiry') {
        const parsed = updateSalesInquiryActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid sales inquiry input', '销售征询输入不合法')
        return actionSuccess('Sales inquiry updated', '销售征询已更新', { receipt: await this.salesInquiry.update({ ...parsed.data, scope }) })
      }
      if (actionKey === 'upsert_inquiry_parameter') {
        const parsed = upsertInquiryParameterActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid inquiry parameter input', '征询参数输入不合法')
        return actionSuccess('Inquiry parameter saved', '征询参数已保存', { receipt: await this.salesInquiry.upsertParameter({ ...parsed.data, scope }) })
      }
      if (actionKey === 'confirm_inquiry_parameters') {
        const parsed = salesInquiryMutationActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid inquiry parameter confirmation', '征询参数确认输入不合法')
        return actionSuccess('Inquiry parameters confirmed', '征询参数已确认', { receipt: await this.salesInquiry.confirmParameters({ ...parsed.data, scope }) })
      }
      if (actionKey === 'classify_sales_inquiry') {
        const parsed = classifySalesInquiryActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid inquiry classification', '征询分类输入不合法')
        return actionSuccess('Product classification confirmed', '产品分类已确认', { receipt: await this.salesInquiry.classify({ ...parsed.data, scope }) })
      }
      if (actionKey === 'review_inquiry_deviation') {
        const parsed = reviewInquiryDeviationActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid inquiry deviation', '征询偏差输入不合法')
        return actionSuccess('Inquiry deviation reviewed', '征询偏差已复核', { receipt: await this.salesInquiry.reviewDeviation({ ...parsed.data, scope }) })
      }
      if (actionKey === 'complete_inquiry_technical_review') {
        const parsed = salesInquiryMutationActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid technical review input', '技术复核输入不合法')
        return actionSuccess('Technical review completed', '技术复核已完成', { receipt: await this.salesInquiry.completeTechnicalReview({ ...parsed.data, scope }) })
      }
      if (actionKey === 'match_inquiry_pbom_candidates') {
        const parsed = salesInquiryMutationActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid PBOM matching input', 'PBOM 匹配输入不合法')
        return actionSuccess('Reference PBOM candidates matched', '参考 PBOM 候选已匹配', { receipt: await this.salesInquiry.matchCandidates({ ...parsed.data, scope }) })
      }
      if (actionKey === 'select_inquiry_pbom_candidate') {
        const parsed = selectInquiryCandidateActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid PBOM selection input', 'PBOM 选择输入不合法')
        return actionSuccess('Reference PBOM selected', '参考 PBOM 已选择', { receipt: await this.salesInquiry.selectCandidate({ ...parsed.data, scope }) })
      }
      if (actionKey === 'generate_inquiry_agreement') {
        const parsed = salesInquiryMutationActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid agreement generation input', '技术协议生成输入不合法')
        return actionSuccess('Technical agreement generated', '技术协议已生成', { receipt: await this.salesInquiry.generateAgreement({ ...parsed.data, scope }) })
      }
      if (actionKey === 'approve_inquiry_agreement') {
        const parsed = approveInquiryAgreementActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid agreement approval input', '技术协议批准输入不合法')
        return actionSuccess('Technical agreement approved', '技术协议已批准', { receipt: await this.salesInquiry.approveAgreement({ ...parsed.data, scope }) })
      }
      if (actionKey === 'handoff_inquiry_to_bom') {
        const parsed = handoffInquiryToBomActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid BOM handoff input', 'BOM 移交输入不合法')
        return actionSuccess('BOM Case created from inquiry', '已从征询创建 BOM Case', { receipt: await this.salesInquiry.handoffToBom({ ...parsed.data, scope }) })
      }
      if (actionKey === 'handoff_inquiry_to_ipd') {
        const parsed = handoffInquiryToIpdActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid IPD handoff input', 'IPD 移交输入不合法')
        return actionSuccess('IPD handoff created', 'IPD 移交已创建', { receipt: await this.salesInquiry.handoffToIpd({ ...parsed.data, scope }) })
      }
      if (actionKey === 'ensure_case_scope') {
        const parsed = caseScopeActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Case input', 'Case 输入不合法')
        const caseKnowledgeScope = await this.caseKnowledgeScope.ensureCaseScope({
          workspaceId: requiredWorkspaceId(context), xpertId: context.hostId, agentKey: requiredAgentKey(context),
          connectedKnowledgebaseIds: connectedKnowledgebaseIds(context), middlewareProviders: knowledgeGuardProvidersFromView(context),
          caseId: parsed.data.caseId, scope
        })
        return actionSuccess('Case folders are ready', 'Case 四层目录已就绪', { caseKnowledgeScope })
      }
      if (actionKey === 'register_source') {
        const parsed = registerSourceActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid source input', '原始资料输入不合法')
        const document = await this.inquiryWorkbench.requireDocumentReference({
          caseId: parsed.data.caseId, scope,
          knowledgebaseId: parsed.data.knowledgebaseId, knowledgeDocumentId: parsed.data.knowledgeDocumentId
        })
        const receipt = await this.inquiryService.registerSource({ ...parsed.data, ...document, scope })
        return actionSuccess('Source document linked', '原始资料已关联', { receipt })
      }
      if (actionKey === 'register_all_sources') {
        const parsed = registerAllSourcesActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid bulk source input', '批量关联原始资料输入不合法')
        const pageSize = 50
        const firstPage = await this.inquiryWorkbench.listSourceDocuments({
          caseId: parsed.data.caseId,
          scope,
          page: 1,
          pageSize,
          search: parsed.data.search
        })
        const documents = [...firstPage.documents]
        for (let nextPage = 2; (nextPage - 1) * pageSize < firstPage.total; nextPage += 1) {
          const result = await this.inquiryWorkbench.listSourceDocuments({
            caseId: parsed.data.caseId,
            scope,
            page: nextPage,
            pageSize,
            search: parsed.data.search
          })
          documents.push(...result.documents)
        }
        const uniqueDocuments = [...new Map(documents.map((document) => [`${document.knowledgebaseId ?? firstPage.knowledgebaseId}:${document.id}`, document])).values()]
        const sources = await Promise.all(uniqueDocuments.map(async (catalogDocument) => {
          const document = await this.inquiryWorkbench.requireDocumentReference({
            caseId: parsed.data.caseId,
            scope,
            knowledgebaseId: catalogDocument.knowledgebaseId ?? firstPage.knowledgebaseId,
            knowledgeDocumentId: catalogDocument.id
          })
          return { ...document, sourceType: inferEvidenceSourceType(catalogDocument) }
        }))
        const receipt = await this.inquiryService.registerSources({ ...parsed.data, sources, scope })
        return actionSuccess('All matching source documents linked', '已关联当前筛选结果中的全部原始资料', {
          receipt,
          linkedCount: receipt.changedIds?.length ?? 0,
          skippedCount: Math.max(0, sources.length - (receipt.changedIds?.length ?? 0))
        })
      }
      if (actionKey === 'sync_source') {
        const parsed = syncSourceActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid source sync input', '资料同步输入不合法')
        const identity = await this.queryService.getSourceIdentity(parsed.data.sourceDocumentId, parsed.data.caseId, scope)
        if (!identity) throw new Error('The source is not linked to a platform KnowledgeDocument in this case')
        const document = await this.inquiryWorkbench.requireDocumentReference({
          caseId: parsed.data.caseId, scope,
          knowledgebaseId: identity.knowledgebaseId, knowledgeDocumentId: identity.knowledgeDocumentId
        })
        const receipt = await this.inquiryService.syncSource({ ...parsed.data, ...document, scope })
        return actionSuccess('Document processing status synchronized', '文档解析状态已同步', { receipt })
      }
      if (actionKey === 'start_baseline') {
        const parsed = baselineActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid baseline input', '需求基线输入不合法')
        const receipt = await this.inquiryService.startBaseline({ ...parsed.data, scope })
        return actionSuccess('Requirement baseline started', '需求基线已启动', { receipt })
      }
      if (actionKey === 'bind_master_data_context') {
        const parsed = bindMasterDataContextActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Case master data input', 'Case 主数据输入不合法')
        const receipt = await this.masterDataContext.bind({ ...parsed.data, scope })
        return actionSuccess('Case master data frozen', 'Case 主数据上下文已冻结', { receipt })
      }
      if (actionKey === 'reassign_master_data_context') {
        const parsed = reassignMasterDataContextActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Case master data reassignment input', 'Case 主数据重新分配输入不合法')
        const receipt = await this.masterDataContext.reassign({ ...parsed.data, scope })
        return actionSuccess('Case master data reassigned', 'Case 主数据已重新分配并创建新的需求基线修订', { receipt })
      }
      if (actionKey === 'run_inquiry_agent') {
        const parsed = runAgentActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Agent task input', 'Agent 任务输入不合法')
        const caseSummary = await this.queryService.getCaseSummary(parsed.data.caseId, scope)
        if (!caseSummary) throw new Error('Inquiry case was not found')
        if (caseSummary.revision !== parsed.data.expectedRevision) throw new Error('Case revision changed; refresh before starting Agent extraction')
        if (caseSummary.stage !== 'difference_review' || !caseSummary.references.baselineId) throw new Error('Start a draft requirement baseline before Agent extraction')
        if (!this.flowNodeExecutions) return codedFailure('executor_unavailable', 'Flow node executor is unavailable', '流程节点执行器不可用')
        const overview = await this.queryService.getCaseOverview(parsed.data.caseId, scope)
        const node = overview?.flow.nodes.find((candidate) => candidate.visible && candidate.allowedActions.includes('run_inquiry_agent') && ['ready', 'active'].includes(candidate.status))
        if (!overview || !node) return codedFailure('flow_action_not_available', 'Inquiry Agent node is not executable', '征询 Agent 节点当前不可执行')
        const execution = await this.flowNodeExecutions.start({
          xpertId: context.hostId, activeAgentKey: agentKeyFromContext(context), availableFeatureKeys: context.capabilities?.features ?? [], caseId: parsed.data.caseId,
          nodeKey: node.nodeKey, expectedCaseRevision: parsed.data.expectedRevision,
          flowRouteRevision: overview.flow.routeRevision, operationId: parsed.data.idempotencyKey,
          targetRequirementKeys: parsed.data.targetRequirementKeys, userGuidance: parsed.data.userGuidance, scope
        })
        return actionSuccess(execution.disposition === 'human_fallback' ? 'Use the human workspace for this node' : 'Agent extraction started', execution.disposition === 'human_fallback' ? '当前节点回退人工工作台' : 'Agent 候选提取已启动', { execution, ...('task' in execution ? { task: execution.task } : {}) }, false)
      }
      if (actionKey === 'restart_inquiry_agent') {
        const parsed = restartAgentActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid restart confirmation', '终止并重启确认输入不合法')
        const caseSummary = await this.queryService.getCaseSummary(parsed.data.caseId, scope)
        if (!caseSummary) throw new Error('Inquiry case was not found')
        if (caseSummary.revision !== parsed.data.expectedRevision) throw new Error('Case revision changed; refresh before restarting Agent extraction')
        if (caseSummary.stage !== 'difference_review' || !caseSummary.references.baselineId) throw new Error('A draft requirement baseline is required')
        const result = await this.inquiryWorkbench.restartAgentExtraction({
          xpertId: context.hostId,
          agentKey: agentKeyFromContext(context),
          caseId: caseSummary.id,
          caseNo: caseSummary.caseNo,
          baselineId: caseSummary.references.baselineId,
          runId: parsed.data.runId,
          requestId: parsed.data.idempotencyKey,
          scope
        })
        return actionSuccess('Extraction terminated and restarted', '需求提取已终止并重新启动', result, false)
      }
      if (actionKey === 'refresh_agent_execution') {
        const parsed = refreshAgentExecutionActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Agent execution selector', 'Agent 执行标识不合法')
        const agentExecution = await this.flowNodeExecutions?.refresh({
          caseId: parsed.data.caseId,
          nodeKey: parsed.data.nodeKey,
          xpertId: context.hostId ?? undefined,
          requesterAgentKey: agentKeyFromContext(context),
          scope
        })
        return actionSuccess('Agent execution refreshed', 'Agent 执行状态已更新', { agentExecution }, false)
      }
      if (actionKey === 'update_requirement_value') {
        const parsed = updateRequirementValueActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid requirement value input', '需求值修改输入不合法')
        const receipt = await this.inquiryService.updateRequirementValue({ ...parsed.data, scope })
        return actionSuccess('Requirement value updated', '需求值已修改', { receipt })
      }
      if (actionKey === 'upsert_requirement_value') {
        const parsed = upsertRequirementValueActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid missing requirement input', '缺失需求补充输入不合法')
        if (parsed.data.sourceDocumentId) {
          const identity = await this.queryService.getSourceIdentity(parsed.data.sourceDocumentId, parsed.data.caseId, scope)
          if (!identity) throw new Error('The evidence source is not linked to this Case')
        }
        const receipt = await this.inquiryService.upsertRequirement({
          caseId: parsed.data.caseId,
          baselineId: parsed.data.baselineId,
          scopeId: parsed.data.scopeId,
          requirementKey: parsed.data.requirementKey,
          category: parsed.data.category,
          rawValue: parsed.data.normalizedValue,
          normalizedValue: parsed.data.normalizedValue,
          unit: parsed.data.unit,
          status: 'candidate',
          riskLevel: parsed.data.riskLevel,
          confidence: 1,
          evidence: [{
            sourceType: 'human',
            ...(parsed.data.sourceDocumentId ? { sourceDocumentId: parsed.data.sourceDocumentId } : {}),
            evidenceText: parsed.data.evidenceText
          }],
          changeSummary: parsed.data.changeSummary,
          idempotencyKey: parsed.data.idempotencyKey,
          scope
        })
        return actionSuccess('Missing requirement value supplied', '缺失需求值已补充', { receipt })
      }
      if (actionKey === 'lock_baseline') {
        const parsed = baselineActionSchema.safeParse(request.input)
        if (!parsed.success || !parsed.data.baselineId) return failure('Invalid baseline lock input', '基线锁定输入不合法')
        const receipt = await this.inquiryService.lockBaseline({ ...parsed.data, baselineId: parsed.data.baselineId, scope })
        return actionSuccess('Requirement baseline locked', '需求基线已锁定', { receipt })
      }
      if (actionKey === 'run_pbom_match') {
        const parsed = runPbomMatchActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid PBOM matching input', 'PBOM 匹配输入不合法')
        const connectedIds = connectedKnowledgebaseIds(context)
        const knowledgeStatus = await this.fourLayerKnowledge.getStatus(context.workspaceId, connectedIds)
        const receipt = await this.pbomSelection.runMatch({ ...parsed.data, scope }, {
          workspaceId: context.workspaceId ?? undefined,
          xpertId: context.hostId ?? undefined,
          agentKey: agentKeyFromContext(context),
          knowledgebaseIds: connectedIds,
          domainKnowledgebaseId: knowledgeStatus.layers.find((layer) => layer.key === 'domain' && layer.connected)?.knowledgebaseId,
          requestedRetrievalMode: 'hybrid'
        })
        return actionSuccess('Standard PBOM candidates generated', '标准 PBOM 候选已生成', { receipt })
      }
      if (actionKey === 'select_pbom_candidate') {
        const parsed = selectPbomCandidateActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid PBOM selection input', 'PBOM 选择输入不合法')
        const receipt = await this.pbomSelection.selectCandidate({ ...parsed.data, scope })
        return actionSuccess('Standard PBOM candidate selected', '标准 PBOM 候选已选择', { receipt })
      }
      if (actionKey === 'generate_configuration_projection') {
        const parsed = generateConfigurationProjectionActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Configuration Projection input', '配置差异计算输入不合法')
        const receipt = await this.configurationProjection.generate({ ...parsed.data, scope })
        return actionSuccess('Configuration differences recalculated', '配置差异已重新计算', { receipt })
      }
      if (actionKey === 'review_configuration_difference') {
        const parsed = reviewConfigurationDifferenceActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Configuration Difference review', '配置差异复核输入不合法')
        const receipt = await this.configurationProjection.review({ ...parsed.data, scope })
        return actionSuccess('Configuration difference reviewed', '配置差异决策已保存', { receipt })
      }
      if (actionKey === 'confirm_configuration_projection') {
        const parsed = confirmConfigurationProjectionActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Configuration Projection confirmation', '配置差异确认输入不合法')
        const projectionReceipt = await this.configurationProjection.confirm({ ...parsed.data, scope })
        const technicalBomReceipt = await this.engineeringService.createTechnicalBom({
          ...parsed.data,
          expectedRevision: projectionReceipt.revision,
          idempotencyKey: `tbom:${parsed.data.idempotencyKey}`.slice(0, 128),
          changeSummary: 'Materialize confirmed Configuration Projection into Technical BOM',
          configurationProjectionId: parsed.data.projectionId,
          baselineId: parsed.data.baselineId,
          scope
        })
        return actionSuccess('Configuration confirmed and Technical BOM generated', '配置差异已确认并生成技术 BOM 草稿', { projectionReceipt, technicalBomReceipt })
      }
      if (actionKey === 'create_technical_bom') {
        const parsed = confirmConfigurationProjectionActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Technical BOM input', '技术 BOM 输入不合法')
        const receipt = await this.engineeringService.createTechnicalBom({ ...parsed.data, configurationProjectionId: parsed.data.projectionId, scope })
        return actionSuccess('Technical BOM draft created', '技术 BOM 草稿已创建', { receipt })
      }
      if (actionKey === 'upsert_bom_line') {
        const parsed = upsertBomLineActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid BOM line input', 'BOM 行输入不合法')
        const receipt = await this.engineeringService.upsertBomLine({ ...parsed.data, scope })
        return actionSuccess('Technical BOM line saved', '技术 BOM 行已保存', { receipt })
      }
      if (actionKey === 'create_material_request') {
        const parsed = createMaterialRequestActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid material request input', '新物料申请输入不合法')
        const receipt = await this.engineeringService.createMaterialRequest({ ...parsed.data, scope })
        return actionSuccess('Material request created', '新物料申请已创建', { receipt })
      }
      if (actionKey === 'submit_material_request') {
        const parsed = submitMaterialRequestActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid material request submission', '新物料申请提交输入不合法')
        const receipt = await this.engineeringService.submitMaterialRequest({ ...parsed.data, scope })
        return actionSuccess('Material request submitted', '新物料申请已提交', { receipt })
      }
      if (actionKey === 'resolve_material_request') {
        const parsed = resolveMaterialRequestActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid material assignment', '正式物料回写输入不合法')
        const receipt = await this.engineeringService.resolveMaterialRequest({ ...parsed.data, scope })
        return actionSuccess('Formal material assigned to Technical BOM', '正式物料已回写技术 BOM', { receipt })
      }
      if (actionKey === 'cancel_material_request') {
        const parsed = cancelMaterialRequestActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid material request cancellation', '新物料申请取消输入不合法')
        const receipt = await this.engineeringService.cancelMaterialRequest({ ...parsed.data, scope })
        return actionSuccess('Material request cancelled', '新物料申请已取消', { receipt })
      }
      if (actionKey === 'simulate_approve_all_material_requests') {
        const parsed = simulateApproveAllMaterialRequestsActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid material approval simulation', '新物料模拟审批输入不合法')
        const receipt = await this.engineeringService.simulateApproveAllMaterialRequests({ ...parsed.data, scope })
        return actionSuccess(
          'Development simulation completed; material codes were written back and the Technical BOM was revalidated',
          '开发模拟审批已完成：正式料号已回写并重新校验技术 BOM',
          { receipt }
        )
      }
      if (actionKey === 'validate_technical_bom' || actionKey === 'lock_technical_bom') {
        const parsed = technicalBomMutationActionSchema.safeParse(request.input)
        if (!parsed.success) return failure('Invalid Technical BOM input', '技术 BOM 输入不合法')
        const receipt = actionKey === 'validate_technical_bom'
          ? await this.engineeringService.validateTechnicalBom({ ...parsed.data, scope })
          : await this.engineeringService.lockTechnicalBom({ ...parsed.data, scope })
        return actionSuccess(actionKey === 'validate_technical_bom' ? 'Technical BOM validation completed' : 'Technical BOM locked', actionKey === 'validate_technical_bom' ? '技术 BOM 校验已完成' : '技术 BOM 已锁定', { receipt })
      }
      return failure('Unsupported action', '不支持的操作')
    } catch (error) {
      if (error instanceof DomainRuleViolation) return codedFailure(error.code, error.message, error.message)
      const message = errorMessage(error)
      return failure(message, message)
    }
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    if (viewKey !== BOM_LIFECYCLE_FLOW_VIEW_KEY || actionKey !== 'upload_case_document') return failure('Unsupported file action', '不支持的文件操作')
    if (isReadOnlyViewContext(context)) return codedFailure('flow_action_not_available', 'This view is read-only.', '当前为只读模式，不可执行修改或运行操作。')
    const requiredActionFeatures = FLOW_ACTION_FEATURES[actionKey]
    if (!requiredActionFeatures) return codedFailure('flow_action_not_available', 'This flow file action is not available', '当前流程文件操作不可用')
    const missingActionFeatures = missingFeatures(context, requiredActionFeatures)
    if (missingActionFeatures.length) return flowActionCapabilityFailure(missingActionFeatures)
    try {
      if (!Buffer.isBuffer(file.buffer) || !file.buffer.length) throw new Error('Uploaded file is empty')
      if (file.buffer.length > 100 * 1024 * 1024) throw new Error('Uploaded file exceeds the 100 MB limit')
      const parsed = uploadCaseDocumentActionSchema.safeParse(request.input)
      if (!parsed.success) throw new Error('Invalid Case document upload input')
      await this.caseProjects?.assertSelectedCase(context, parsed.data.caseId)
      await this.assertActionAccess(context, scopeFromContext(context), parsed.data.caseId, actionKey)
      const data = await this.caseDocumentIntake.uploadAndRegister({
        ...parsed.data,
        targetScope: 'case_specific',
        file,
        scope: scopeFromContext(context)
      })
      return actionSuccess('Document uploaded and linked to the Case', '文档已上传并自动关联 Case', data)
    } catch (error) {
      if (error instanceof DomainRuleViolation) return codedFailure(error.code, error.message, error.message)
      const message = errorMessage(error)
      return failure(message, message)
    }
  }

  async getRemoteComponentEntry(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    if (isPublicWorkbenchOnly(context)) return publicEntry(context, viewKey, 'flow', component)
    if (viewKey !== BOM_LIFECYCLE_FLOW_VIEW_KEY || component.entry !== BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY) {
      return {
        html: '<!doctype html><html><body>Unsupported BOM lifecycle flow component.</body></html>',
        contentType: 'text/html; charset=utf-8'
      }
    }
    const componentRoot = join(__dirname, '..', 'remote-components', BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY)
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(join(componentRoot, 'app.js'), 'utf8'),
      readFile(join(componentRoot, 'app.css'), 'utf8'),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])
    return {
      html: renderRemoteReactIframeHtml({
        title: 'BOM Lifecycle Flow',
        lang: 'zh-Hans',
        reactUmd: react,
        reactDomUmd: reactDom,
        appCss,
        appScript
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  private async requireAuthorizedOverview(context: XpertResolvedViewHostContext, scope: LifecycleScope, caseId: string) {
    const overview = await this.queryService.getCaseOverview(caseId, scope)
    if (!overview) throw new DomainRuleViolation('flow_node_not_available', 'Lifecycle Case was not found')
    return overview
  }

  private async canManageNode(
    context: XpertResolvedViewHostContext,
    scope: LifecycleScope,
    caseId: string,
    nodeKey: string
  ) {
    const overview = await this.requireAuthorizedOverview(context, scope, caseId)
    return this.flowAccess.canManageNode(overview.flow, nodeKey, flowViewerContext(context))
  }

  private async canManageAnyNode(
    context: XpertResolvedViewHostContext,
    scope: LifecycleScope,
    caseId: string,
    nodeKeys: readonly string[]
  ) {
    const overview = await this.requireAuthorizedOverview(context, scope, caseId)
    return nodeKeys.some((nodeKey) => this.flowAccess.canManageNode(overview.flow, nodeKey, flowViewerContext(context)))
  }

  private async assertActionAccess(
    context: XpertResolvedViewHostContext,
    scope: LifecycleScope,
    caseId: string,
    actionKey: string
  ) {
    const overview = await this.requireAuthorizedOverview(context, scope, caseId)
    const node = this.flowTemplates.assertActionAvailable(overview.flow.templateKey, overview.flow.templateVersion, actionKey)
    if (!this.flowAccess.canManageNode(overview.flow, node.nodeKey, flowViewerContext(context))) {
      throw new DomainRuleViolation('flow_action_not_available', 'This flow action is not available to the current Assistant')
    }
  }
}

function missingFeatures(context: XpertResolvedViewHostContext, requiredFeatures: readonly string[]) {
  if (context.hostType === 'project') return []
  const available = new Set(context.capabilities?.features ?? [])
  if (
    (agentKeyFromContext(context) === BOM_LIFECYCLE_AGENT_KEYS.orchestrator || isReadOnlyViewContext(context))
    && available.has(BOM_LIFECYCLE_WORKBENCH_FEATURE)
  ) return []
  return requiredFeatures.filter((featureKey) => !available.has(featureKey))
}

function flowCapabilityMeta(context: XpertResolvedViewHostContext, flow?: import('../application/flow/flow-case-projection.service').FlowCaseProjection) {
  const availableFeatureKeys = [...new Set(context.capabilities?.features ?? [])]
  const readOnly = isReadOnlyViewContext(context)
  const laneActionKeys = flow
    ? new Set(flow.nodes.filter((node) => node.accessLevel === 'manage').flatMap((node) => [...node.allowedActions]))
    : undefined
  return {
    readOnly,
    availableFeatureKeys,
    availableActionKeys: readOnly ? [] : Object.entries(FLOW_ACTION_FEATURES)
      .filter(([, requiredFeatures]) => missingFeatures(context, requiredFeatures).length === 0)
      .filter(([actionKey]) => actionKey !== 'create_case' || canCreateAnyCaseForAgent(agentKeyFromContext(context)))
      .filter(([actionKey]) => !laneActionKeys || ['refresh', 'create_case', 'run_flow_node_agent', 'refresh_agent_execution'].includes(actionKey) || laneActionKeys.has(actionKey))
      .map(([actionKey]) => actionKey)
  }
}

function flowActionCapabilityFailure(requiredFeatureKeys: readonly string[]): XpertViewActionResult {
  return {
    success: false,
    message: {
      en_US: 'This flow action is not available to the current Assistant.',
      zh_Hans: '当前 Assistant 未挂载该流程操作所需能力。'
    },
    data: { errorCode: 'flow_action_not_available' }
  }
}




function codedFailure(errorCode: string, en_US: string, zh_Hans: string): XpertViewActionResult {
  return { success: false, message: { en_US, zh_Hans }, data: { errorCode } }
}

function scopeFromContext(context: XpertResolvedViewHostContext): LifecycleScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId ?? undefined,
    userId: context.userId,
    xpertId: context.hostId,
    agentKey: agentKeyFromContext(context)
  }
}

function agentKeyFromContext(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('key' in agent)) return undefined
  return typeof agent.key === 'string' && agent.key.trim() ? agent.key.trim() : undefined
}

function flowViewerContext(context: XpertResolvedViewHostContext): FlowViewerContext {
  return {
    activeAgentKey: agentKeyFromContext(context),
    assistantTitle: assistantTitleFromContext(context),
    availableFeatureKeys: context.capabilities?.features ?? [],
    availableAgents: availableAgentsFromContext(context),
    availableAssistants: availableAssistantsFromContext(context),
    readOnly: isReadOnlyViewContext(context)
  }
}

function assistantTitleFromContext(context: XpertResolvedViewHostContext) {
  const snapshot = context.hostSnapshot
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return undefined
  const title = 'title' in snapshot ? snapshot.title : undefined
  const name = 'name' in snapshot ? snapshot.name : undefined
  return typeof title === 'string' && title.trim()
    ? title.trim()
    : typeof name === 'string' && name.trim() ? name.trim() : undefined
}

function availableAgentsFromContext(context: XpertResolvedViewHostContext): SafeAvailableAgent[] {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('availableAgents' in agent) || !Array.isArray(agent.availableAgents)) return []
  return agent.availableAgents.flatMap((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || !('key' in value)) return []
    const key = typeof value.key === 'string' ? value.key.trim() : ''
    if (!key) return []
    const title = 'title' in value && typeof value.title === 'string' && value.title.trim() ? value.title.trim() : undefined
    const role = 'role' in value && typeof value.role === 'string' && value.role.trim() ? value.role.trim() : undefined
    return [{ key, ...(title ? { title } : {}), ...(role ? { role } : {}) }]
  })
}

function availableAssistantsFromContext(context: XpertResolvedViewHostContext): SafeAvailableAssistant[] {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('externalAssistants' in agent) || !Array.isArray(agent.externalAssistants)) return []
  return agent.externalAssistants.flatMap((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return []
    const title = readRecordString(value, 'title')
    const name = readRecordString(value, 'name')
    const status = readRecordString(value, 'status')
    if (!title || !name || !isExternalAssistantStatus(status)) return []
    const primaryAgentKey = readRecordString(value, 'primaryAgentKey')
    const publishedVersion = readRecordString(value, 'publishedVersion')
    const templateSource = readTemplateSource(value)
    const avatar = readAssistantAvatar(value)
    return [{
      title,
      name,
      status,
      templateSource,
      ...(avatar ? { avatar } : {}),
      ...(primaryAgentKey ? { primaryAgentKey } : {}),
      ...(publishedVersion ? { publishedVersion } : {})
    }]
  })
}

function readTemplateSource(value: object): SafeAvailableAssistant['templateSource'] {
  if (!('templateSource' in value) || !value.templateSource || typeof value.templateSource !== 'object' || Array.isArray(value.templateSource)) return null
  const templateId = readRecordString(value.templateSource, 'templateId')
  const templateKey = readRecordString(value.templateSource, 'templateKey')
  if (!templateId || !templateKey) return null
  const pluginName = readRecordString(value.templateSource, 'pluginName')
  const source = readRecordString(value.templateSource, 'source')
  return { templateId, templateKey, ...(pluginName ? { pluginName } : {}), ...(source ? { source } : {}) }
}

function readAssistantAvatar(value: object): SafeAvailableAssistant['avatar'] | undefined {
  if (!('avatar' in value) || !value.avatar || typeof value.avatar !== 'object' || Array.isArray(value.avatar)) return undefined
  const background = readRecordString(value.avatar, 'background')
  if (!('emoji' in value.avatar) || !value.avatar.emoji || typeof value.avatar.emoji !== 'object' || Array.isArray(value.avatar.emoji)) return undefined
  const id = readRecordString(value.avatar.emoji, 'id')
  const colons = readRecordString(value.avatar.emoji, 'colons')
  const unified = readRecordString(value.avatar.emoji, 'unified')
  return background && id && colons && unified ? { background, emoji: { id, colons, unified } } : undefined
}

function readRecordString(value: object, key: string) {
  if (!(key in value)) return undefined
  const candidate = Reflect.get(value, key)
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined
}

function isExternalAssistantStatus(value: string | undefined): value is SafeAvailableAssistant['status'] {
  return value === 'available' || value === 'incompatible' || value === 'unpublished' || value === 'cross_organization'
}

function inputCaseId(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !('caseId' in input)) return undefined
  return typeof input.caseId === 'string' && input.caseId.trim() ? input.caseId.trim() : undefined
}

function inputNodeKey(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !('nodeKey' in input)) return undefined
  return typeof input.nodeKey === 'string' && input.nodeKey.trim() ? input.nodeKey.trim() : undefined
}

function requiredAgentKey(context: XpertResolvedViewHostContext) {
  const agentKey = agentKeyFromContext(context)
  if (!agentKey) throw new Error('Open this view from an Agent before initializing the Case knowledge scope')
  return agentKey
}

function connectedKnowledgebaseIds(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('connections' in agent) || !Array.isArray(agent.connections)) return []
  return [...new Set(agent.connections.flatMap((connection) => {
    if (!connection || typeof connection !== 'object' || Array.isArray(connection)) return []
    if (!('type' in connection) || connection.type !== 'knowledgebase' || !('id' in connection)) return []
    return typeof connection.id === 'string' && connection.id.trim() ? [connection.id.trim()] : []
  }))]
}

function parameter(query: XpertViewQuery, key: string): string | undefined {
  const value = query.parameters?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function technicalNoticeListKind(value: string | undefined): 'features' | 'work' | 'clauses' | 'diagnostics' {
  if (!value || value === 'features') return 'features'
  if (value === 'work' || value === 'clauses' || value === 'diagnostics') return value
  throw new BadRequestException('kind must be features, work, clauses or diagnostics')
}

function parseJsonObjectParameter(value: string | undefined): JsonObject | undefined {
  if (!value) return undefined
  try {
    const parsed = actionJsonObjectSchema.safeParse(JSON.parse(value))
    if (!parsed.success) throw new Error('manualFiltersJson must be a JSON object')
    return parsed.data
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'manualFiltersJson must be valid JSON')
  }
}

function boundedInteger(value: number | undefined, min: number, max: number, fallback: number) {
  return Number.isInteger(value) && value !== undefined && value >= min && value <= max ? value : fallback
}

function boundedSearch(value: string | undefined) {
  const normalized = value?.trim()
  return normalized ? normalized.slice(0, 120) : undefined
}

function inferEvidenceSourceType(document: Record<string, unknown>): typeof evidenceSourceTypes[number] {
  const value = `${String(document['sourceType'] ?? '')} ${String(document['category'] ?? '')} ${String(document['name'] ?? '')}`.toLowerCase()
  if (value.includes('contract') || value.includes('合同')) return 'contract'
  if (value.includes('agreement') || value.includes('协议')) return 'technical_agreement'
  if (value.includes('drawing') || value.includes('图')) return 'drawing'
  if (value.includes('datasheet') || value.includes('数据')) return 'datasheet'
  return 'other'
}

function requiredUuid(value: string | undefined, field: string) {
  if (!value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new BadRequestException(`${field} must be a UUID`)
  }
  return value
}

function requiredParameter(value: string | undefined, field: string) {
  const normalized = value?.trim()
  if (!normalized || normalized.length > 200 || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new BadRequestException(`${field} is required and must be a valid scalar value`)
  }
  return normalized
}

async function readPackageFile(packageName: string, relativePath: string) {
  const packageJsonPath = requireFromHere.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJsonPath), relativePath), 'utf8')
}

function success(en_US: string, zh_Hans: string): XpertViewActionResult {
  return { success: true, refresh: true, message: { en_US, zh_Hans } }
}

function failure(en_US: string, zh_Hans: string): XpertViewActionResult {
  return { success: false, refresh: false, message: { en_US, zh_Hans } }
}

function actionSuccess(en_US: string, zh_Hans: string, data?: Record<string, unknown>, refresh = true): XpertViewActionResult {
  return { success: true, refresh, message: { en_US, zh_Hans }, ...(data ? { data } : {}) }
}

function requiredWorkspaceId(context: XpertResolvedViewHostContext) {
  const workspaceId = context.workspaceId?.trim()
  if (!workspaceId) throw new Error('The Agent must belong to a workspace')
  return workspaceId
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 300) : 'BOM lifecycle action failed'
}

function mutationInputSchema(properties: NonNullable<JsonSchemaObjectType['properties']> = {}, required: string[] = []): JsonSchemaObjectType {
  return {
    type: 'object', additionalProperties: false,
    required: ['caseId', 'expectedRevision', 'changeSummary', 'idempotencyKey', ...required],
    properties: {
      caseId: { type: 'string', format: 'uuid' }, expectedRevision: { type: 'integer', minimum: 1 },
      changeSummary: { type: 'string', minLength: 3, maxLength: 1000 }, idempotencyKey: { type: 'string', minLength: 8, maxLength: 128 },
      ...properties
    }
  }
}

function agentRunInputSchema(): JsonSchemaObjectType {
  return {
    type: 'object', additionalProperties: false, required: ['caseId', 'expectedRevision', 'idempotencyKey'],
    properties: {
      caseId: { type: 'string', format: 'uuid' }, expectedRevision: { type: 'integer', minimum: 1 }, idempotencyKey: { type: 'string', format: 'uuid' },
      targetRequirementKeys: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 160 } },
      userGuidance: { type: 'string', maxLength: 2000 }
    }
  }
}

function restartAgentInputSchema(): JsonSchemaObjectType {
  return {
    type: 'object', additionalProperties: false,
    required: ['caseId', 'expectedRevision', 'idempotencyKey', 'runId', 'confirmRestart'],
    properties: {
      caseId: { type: 'string', format: 'uuid' },
      expectedRevision: { type: 'integer', minimum: 1 },
      idempotencyKey: { type: 'string', format: 'uuid' },
      runId: { type: 'string', format: 'uuid' },
      confirmRestart: { type: 'boolean', enum: [true] }
    }
  }
}

export const BOM_LIFECYCLE_FLOW_KNOWLEDGE_DOCUMENTS_TARGET = WORKBENCH_KNOWLEDGEBASE_DOCUMENTS_TARGET
export const BOM_LIFECYCLE_FLOW_ASSISTANT_CONVERSATION_TARGET = WORKBENCH_ASSISTANT_CONVERSATION_TARGET
