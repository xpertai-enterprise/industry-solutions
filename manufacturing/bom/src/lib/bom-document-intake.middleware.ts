import { Injectable } from '@nestjs/common'
import { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddleware,
  AgentMiddlewareStrategy,
  IAgentMiddlewareContext,
  IAgentMiddlewareStrategy,
  KnowledgebaseRuntimeCapability,
  PromiseOrValue,
  RequestContext
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { defineAgentTool } from './define-agent-tool'
import {
  BOM_DOCUMENT_INTAKE_FEATURE,
  BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME,
  BOM_ICON,
  bomArtifactName
} from './constants'
import { BomContractDocumentService } from './bom-contract-document.service'
import { BomContractProductMatcherService } from './bom-contract-product-matcher.service'
import { BomDocumentIntakeService } from './bom-document-intake.service'
import { BomPbomGenerationService } from './bom-pbom-generation.service'
import type {
  BomContractInfo,
  BomContractProductLine,
  BomContractProductTechnicalAttribute,
  BomContractTechnicalDifference,
  BomContractSourceDocument,
  BomDocumentScope,
  BomMatchAgentReview,
  FinalizeParsedBomContractInput,
  GenerateContractPbomInput,
  MatchContractProductsInput,
  SaveParsedBomContractInput,
  SaveParsedBomWorkOrderInput,
  UpsertBomContractProductLineInput,
  UpsertParsedBomContractInput
} from './types'

const sourceHighlightSchema = z.object({
  text: z.string().min(1).describe('Source text segment supporting one or more parsed BOM changes.'),
  tokens: z.array(z.string()).optional().describe('Material codes or other tokens to highlight in the source text.'),
  level: z.enum(['info', 'change', 'warning']).optional().describe('Highlight severity.')
})

const contractSourceDocumentSchema = z.object({
  role: z
    .enum(['contract', 'technical_agreement', 'drawing', 'other'])
    .describe('Source document role in the contract package.'),
  name: z.string().optional().describe('Source document name.'),
  hash: z.string().optional().describe('Source document hash.'),
  pages: z.union([z.string(), z.number()]).optional().describe('Page range or page count.'),
  textDigest: z.string().optional().describe('Short source document text digest.'),
  fileId: z.string().optional().describe('Platform file asset id used by the Agent to read the original document.'),
  fileAssetId: z
    .string()
    .optional()
    .describe('Platform file asset id used by the Agent to read the original document.'),
  storageFileId: z.string().optional().describe('Storage file id for legacy file references.'),
  url: z.string().optional().describe('Direct source document URL, when already available to the host UI.'),
  fileUrl: z.string().optional().describe('Direct storage file URL, when already available to the host UI.'),
  previewUrl: z.string().optional().describe('Direct preview URL, when already available to the host UI.'),
  mimeType: z.string().optional().describe('Source document MIME type.'),
  size: z.number().optional().describe('Source document file size in bytes.')
})

const workOrderSchema = z.object({
  workOrderNo: z.string().min(1).describe('Work order number parsed from the source document.'),
  motorModel: z.string().optional().describe('Motor model parsed from the document.'),
  ratedPower: z.string().optional().describe('Rated power parsed from the document.'),
  explosionProofMark: z.string().optional().describe('Explosion-proof mark parsed from the document.'),
  wiringMode: z.string().optional().describe('Wiring mode parsed from the document.'),
  bearingBrand: z.string().optional().describe('Bearing brand parsed from the document.'),
  noticeDate: z.string().optional().describe('Notice date parsed from the document.'),
  documentName: z.string().optional().describe('Optional source document name.'),
  documentHash: z.string().optional().describe('Optional source document hash.'),
  documentText: z.string().optional().describe('Optional source document plain text.'),
  sourceHighlights: z
    .array(sourceHighlightSchema)
    .optional()
    .describe('Source text highlights supporting parsed changes.'),
  status: z.enum(['parsed', 'failed']).optional().describe('Parsed work order status to save.'),
  parseConfidence: z.number().min(0).max(1).optional().describe('Overall parse confidence between 0 and 1.'),
  modelName: z.string().optional().describe('Optional parser/model name used by the Agent.'),
  modelRationale: z.string().optional().describe('Optional rationale for the Agent parsing result.'),
  errorMessage: z.string().optional().describe('Optional parsing error message when status is failed.')
})

const changeDetailSchema = z.object({
  bomSection: z.string().min(1).describe('BOM section or assembly affected by the change.'),
  operationType: z.enum(['add', 'modify', 'delete']).describe('BOM change operation.'),
  beforeCode: z.string().optional().describe('Material code before the change.'),
  afterCode: z.string().optional().describe('Material code after the change or newly added material code.'),
  quantity: z.string().optional().describe('Quantity parsed from the document.'),
  unit: z.string().optional().describe('Unit parsed from the document.'),
  confidence: z.number().min(0).max(1).optional().describe('Line-level parse confidence between 0 and 1.'),
  evidenceText: z.string().optional().describe('Source text evidence for this detail.'),
  aiJudgement: z.string().optional().describe('Agent judgement for this change detail.'),
  reviewSuggestion: z.string().optional().describe('Suggested human review note.')
})

const saveParsedWorkOrderSchema = z.object({
  workOrder: workOrderSchema.describe('Parsed work order header data.'),
  changes: z.array(changeDetailSchema).default([]).describe('Parsed BOM change details for the work order.'),
  replaceExistingDetails: z
    .boolean()
    .optional()
    .describe('When true, replace existing uncommitted details for the same work order. Defaults to true.')
})

const contractInfoSchema = z.object({
  contractNo: z.string().optional().describe('Contract number.'),
  seller: z.string().optional().describe('Seller name.'),
  buyer: z.string().optional().describe('Buyer name.'),
  projectName: z.string().optional().describe('Project name.'),
  endCustomer: z.string().optional().describe('End customer.'),
  signedLocation: z.string().optional().describe('Signed location.'),
  signedDate: z.string().optional().describe('Signed date.'),
  documentName: z.string().optional().describe('Source contract document name.'),
  documentHash: z.string().optional().describe('Source contract document hash.'),
  documentText: z.string().optional().describe('Optional contract plain text used by the Agent.'),
  sourceDocuments: z
    .array(contractSourceDocumentSchema)
    .optional()
    .describe('Documents used to parse the contract package, including contract, technical agreement, and drawings.'),
  referencePackageId: z
    .string()
    .optional()
    .describe('Business reference package id selected for long-term technical requirement comparison. Do not pass a Knowledgebase id here.'),
  referencePackageCode: z
    .string()
    .optional()
    .describe('Business reference package code selected for long-term technical requirement comparison, such as 25C13087.'),
  referencePackageVersion: z.string().optional().describe('Optional reference package version.'),
  referenceBindingMode: z
    .enum(['uploaded_sources', 'reference_package', 'auto_matched', 'none'])
    .optional()
    .describe('How this contract is bound to technical comparison sources. Use reference_package when a reusable package is selected.')
})

const parsedContractInfoSchema = contractInfoSchema.extend({
  contractNo: z.string().min(1).describe('Contract number.')
})

const contractTechnicalAttributeSchema = z.object({
  id: z.string().optional().describe('Existing technical attribute id, when updating a saved record.'),
  contractId: z.string().optional().describe('Parsed contract id, when this attribute belongs to a saved contract.'),
  contractNo: z.string().optional().describe('Contract number, when this attribute belongs to a contract.'),
  lineNo: z
    .union([z.string(), z.number()])
    .optional()
    .describe('Contract or BOM row number this attribute applies to, when available.'),
  key: z
    .string()
    .min(1)
    .describe(
      'Normalized technical attribute key, such as bearingBrand, paintColor, fanMaterial, glandMaterial, rainCover, oilNozzle, terminalBoxPosition.'
    ),
  label: z.string().optional().describe('Human-readable attribute label.'),
  value: z.string().min(1).describe('Attribute value extracted from remark, technical agreement, or drawing.'),
  normalizedValue: z.string().optional().describe('Normalized comparable value.'),
  category: z
    .string()
    .optional()
    .describe('Technical category, such as bearing, surface treatment, terminal box, or protection accessory.'),
  sourceRole: z
    .enum(['contract', 'technical_agreement', 'drawing', 'other'])
    .optional()
    .describe(
      'Source role. Use contract for remark requirements, technical_agreement for agreement clauses, and drawing for drawings.'
    ),
  sourceDocumentName: z.string().optional().describe('Source document name.'),
  sourceLocation: z
    .string()
    .optional()
    .describe('Structured source location inside the document, such as clause number, table row, paragraph, drawing zone, or sheet/cell range.'),
  page: z.union([z.string(), z.number()]).optional().describe('Source page.'),
  evidenceText: z.string().optional().describe('Source evidence text for this attribute.'),
  confidence: z.number().min(0).max(1).optional().describe('Attribute extraction confidence.'),
  appliesToLineNos: z
    .array(z.union([z.string(), z.number()]))
    .optional()
    .describe('Contract product line numbers this attribute applies to.')
})

const contractTechnicalDifferenceSchema = z.object({
  lineNo: z
    .union([z.string(), z.number()])
    .optional()
    .describe('Contract product row number this difference applies to. Optional when nested under a product row.'),
  attributeKey: z
    .string()
    .min(1)
    .describe('Technical attribute key being compared, such as bearingBrand or paintColor.'),
  label: z.string().optional().describe('Human-readable attribute label.'),
  category: z.string().optional().describe('Technical category.'),
  differenceType: z
    .enum(['value_conflict', 'missing_in_remark', 'missing_in_agreement', 'scope_ambiguous', 'source_uncertain'])
    .describe(
      'Difference type judged by the Agent after comparing contract remark with technical agreement/drawing content.'
    ),
  severity: z
    .enum(['info', 'warning', 'error'])
    .optional()
    .describe('Difference severity. Defaults to warning, or error for value_conflict.'),
  status: z
    .enum(['pending', 'confirmed', 'ignored', 'needs_correction'])
    .optional()
    .describe('Human review status. Defaults to pending.'),
  remarkValue: z.string().optional().describe('Value or requirement found in the contract remark.'),
  agreementValue: z.string().optional().describe('Value or requirement found in the technical agreement or drawing.'),
  remarkAttribute: contractTechnicalAttributeSchema
    .optional()
    .describe('Structured source attribute for the contract remark side, including sourceDocumentName, page, sourceLocation, and evidenceText when available.'),
  agreementAttributes: z
    .array(contractTechnicalAttributeSchema)
    .optional()
    .describe('Structured source attributes supporting the agreement/drawing side. Use this to make agreementValue traceable and clickable in the review UI.'),
  evidence: z.array(z.string()).optional().describe('Source evidence text snippets supporting the Agent judgement.'),
  suggestion: z.string().optional().describe('Agent suggestion for human review.')
})

export const contractProductLineSchema = z.object({
  lineNo: z.union([z.string(), z.number()]).optional().describe('Contract product row number.'),
  productName: z.string().optional().describe('Product name from the contract row.'),
  model: z.string().optional().describe('Motor model.'),
  frameSize: z.string().optional().describe('Frame size, such as 180M or 315L1.'),
  capacityKw: z.string().optional().describe('Rated capacity in kW.'),
  power: z.string().optional().describe('Rated power text.'),
  poles: z.string().optional().describe('Pole count.'),
  voltage: z.string().optional().describe('Voltage, such as 380/660.'),
  frequency: z.string().optional().describe('Frequency.'),
  insulationClass: z.string().optional().describe('Insulation class.'),
  explosionProofGrade: z.string().optional().describe('Explosion-proof grade.'),
  coolingMethod: z.string().optional().describe('Cooling method, such as IC411.'),
  environment: z.string().optional().describe('Environmental condition, such as WF2.'),
  protectionGrade: z.string().optional().describe('Protection grade, such as IP55.'),
  mountingMode: z.string().optional().describe('Mounting mode, such as B35 or B5.'),
  rotationDirection: z.string().optional().describe('Rotation direction.'),
  terminalBoxInletMode: z.string().optional().describe('Main terminal box inlet mode.'),
  terminalBoxPosition: z.string().optional().describe('Main terminal box position and direction.'),
  quantity: z.string().optional().describe('Ordered quantity.'),
  deliveryDate: z.string().optional().describe('Delivery date.'),
  unitPrice: z.string().optional().describe('Unit price.'),
  totalPrice: z.string().optional().describe('Total price.'),
  remark: z.string().optional().describe('Contract remark for this product row.'),
  technicalAgreement: z.string().optional().describe('Technical agreement text that applies to this row.'),
  protocolFeatures: z
    .array(z.string())
    .optional()
    .describe('Extracted protocol features, such as SKF, RAL7035, stainless gland.'),
  technicalAttributes: z
    .array(contractTechnicalAttributeSchema)
    .optional()
    .describe('Structured technical attributes extracted from remark, technical agreement, and drawings.'),
  technicalDifferences: z
    .array(contractTechnicalDifferenceSchema)
    .optional()
    .describe('LLM-judged differences between the row remark and applicable technical agreement/drawing terms.'),
  rawText: z.string().optional().describe('Raw row text evidence.')
})

const matchContractProductsSchema = z.object({
  contractId: z
    .string()
    .optional()
    .describe('Parsed contract id saved by bom_upsert_parsed_contract and finalized by bom_finalize_parsed_contract.'),
  contract: contractInfoSchema.optional().describe('Contract header information.'),
  products: z
    .array(contractProductLineSchema)
    .optional()
    .describe('Structured finished-product rows parsed from the contract. Required unless contractId is provided.'),
  retrievalProvider: z
    .enum(['internal', 'knowledgebase', 'ontology', 'dual', 'multi'])
    .optional()
    .describe(
      'Retrieval provider. ontology queries generic data-xpert business ontology resources; multi runs internal, knowledgebase, and ontology recall when available.'
    ),
  knowledgebaseIds: z
    .array(z.string().min(1))
    .optional()
    .describe(
      'Knowledgebase ids for knowledgebase or dual recall. The workbench supplies ids selected from the current assistant workspace.'
    ),
  ontologyResourceId: z
    .string()
    .optional()
    .describe(
      'Optional data-xpert business ontology resourceId for recall. When omitted, the plugin searches ready BOM ontology snapshots.'
    ),
  retrievalMode: z
    .enum(['vector', 'graph', 'hybrid'])
    .optional()
    .describe('Optional knowledgebase retrieval mode override. When omitted, the knowledgebase retrieval settings are used.'),
  scoreThreshold: z.number().min(0).max(1).optional().describe('Optional minimum candidate score after recall merge.'),
  topK: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('Number of candidate BOM roots to return per contract row.'),
  persist: z.boolean().optional().describe('When true, persist match results for workbench review. Defaults to true.')
})

const contractProductLineUpsertSchema = contractProductLineSchema.extend({
  lineNo: z
    .union([z.string(), z.number()])
    .describe(
      'Required contract product row number. Call this tool once per lineNo, and wait for the previous bom_upsert_contract_product_line call to return before sending the next line.'
    ),
  technicalAttributes: z
    .array(contractTechnicalAttributeSchema)
    .describe(
      'Required. Structured technical attributes for this row extracted from remark, technical agreement, and drawings. Pass [] only when this row truly has no technical attributes after analysis.'
    ),
  technicalDifferences: z
    .array(contractTechnicalDifferenceSchema)
    .describe(
      'Required. LLM-judged differences for this row after comparing the row remark with applicable technical agreement/drawing terms. Pass [] when no differences are found.'
    )
})

const upsertParsedContractSchema = z.object({
  contract: parsedContractInfoSchema.describe('Parsed sales contract header data.'),
  replaceContractId: z
    .string()
    .optional()
    .describe(
      'Existing parsed contract id to overwrite during a reparse task. This header call resets product lines, so call it exactly once at the beginning of a parse/reparse run.'
    ),
  reparseJobId: z
    .string()
    .optional()
    .describe('Contract reparse job id. Pass it again later to bom_finalize_parsed_contract.'),
  referencePackageId: z
    .string()
    .optional()
    .describe('Business reference package id selected for technical analysis. Prefer this over packageCode when provided by the workbench.'),
  referencePackageCode: z
    .string()
    .optional()
    .describe('Business reference package code selected for technical analysis. Do not pass Knowledgebase ids.'),
  referencePackageVersion: z.string().optional().describe('Optional reference package version.'),
  referenceBindingMode: z
    .enum(['uploaded_sources', 'reference_package', 'auto_matched', 'none'])
    .optional()
    .describe('Reference binding mode to persist on the parsed contract.'),
  forceReferencePackage: z
    .boolean()
    .optional()
    .describe('When true, use the selected reference package even if uploaded supplemental sources are present.')
})

const upsertContractProductLineSchema = z.object({
  contractId: z
    .string()
    .optional()
    .describe('Parsed contract id returned by bom_upsert_parsed_contract. Prefer this over contractNo.'),
  contractNo: z.string().optional().describe('Contract number fallback when contractId is unavailable.'),
  product: contractProductLineUpsertSchema.describe(
    'Exactly one structured finished-product row. Must include product.technicalAttributes and product.technicalDifferences, even when either array is empty.'
  )
})

const finalizeParsedContractSchema = z.object({
  contractId: z
    .string()
    .optional()
    .describe('Parsed contract id returned by bom_upsert_parsed_contract. Prefer this over contractNo.'),
  contractNo: z.string().optional().describe('Contract number fallback when contractId is unavailable.'),
  reparseJobId: z
    .string()
    .optional()
    .describe('Contract reparse job id to mark succeeded after all product lines have been saved.'),
  parseConfidence: z.number().min(0).max(1).optional().describe('Overall parse confidence between 0 and 1.'),
  modelName: z.string().optional().describe('Optional parser/model name used by the Agent.'),
  modelRationale: z.string().optional().describe('Optional rationale for the Agent parsing result.')
})

const reportContractReparseFailureSchema = z.object({
  reparseJobId: z.string().optional().describe('Contract reparse job id to mark failed.'),
  contractId: z.string().optional().describe('Parsed contract id whose latest reparse job should be marked failed.'),
  errorMessage: z.string().min(1).describe('Failure reason from the Agent.')
})

const generateContractPbomSchema = z.object({
  contractId: z
    .string()
    .optional()
    .describe('Parsed contract id whose accepted PBOM matches should be materialized into a generated PBOM snapshot.'),
  contractNo: z.string().optional().describe('Contract number fallback when contractId is unavailable.'),
  runId: z
    .string()
    .optional()
    .describe('Specific PBOM matching run id. When omitted, the latest run for the contract is used.'),
  force: z
    .boolean()
    .optional()
    .describe('When true, create a new PBOM snapshot even if this contract and run already have one.')
})

const matchAgentCandidateAssessmentSchema = z.object({
  candidateKey: z.string().min(1).describe('Candidate key from the provided BOM candidate references.'),
  rank: z.number().optional().describe('Candidate rank shown in the match result.'),
  itemNumber: z.string().optional().describe('Candidate BOM item number.'),
  summary: z.string().optional().describe('Short assessment for this candidate.'),
  strengths: z.array(z.string()).optional().describe('Reasons this candidate is suitable.'),
  risks: z.array(z.string()).optional().describe('Risks or mismatches for this candidate.'),
  differenceSummary: z.string().optional().describe('Condensed difference summary for this candidate.')
})

const matchAgentDifferenceReasonSchema = z.object({
  category: z.string().optional().describe('Difference category, such as base specification or component.'),
  field: z.string().optional().describe('Field key when the reason is about a base specification.'),
  component: z.string().optional().describe('Component name when the reason is about a component fact.'),
  targetValue: z.string().optional().describe('Target contract value.'),
  bomValue: z.string().optional().describe('Candidate BOM current value.'),
  status: z.string().optional().describe('Difference status, such as 沿用, 替换, 新增, 删除候选, 数量调整, 需确认.'),
  reason: z.string().min(1).describe('Human-readable evidence-based reason.'),
  evidence: z.array(z.string()).optional().describe('Evidence snippets copied or summarized from the provided references.')
})

const saveContractMatchAiReviewSchema = z.object({
  matchId: z.string().min(1).describe('BOM contract product match id from the AI review prompt.'),
  recommendedCandidateKey: z
    .string()
    .optional()
    .describe('Candidate key selected by the Agent. Must come from the provided candidate list.'),
  decision: z
    .enum(['agree_with_algorithm', 'override_algorithm', 'no_recommendation', 'needs_human_review'])
    .describe('Agent review decision.'),
  confidence: z.number().min(0).max(1).optional().describe('Agent review confidence between 0 and 1.'),
  summary: z.string().optional().describe('One to three sentence review conclusion.'),
  candidateAssessments: z
    .array(matchAgentCandidateAssessmentSchema)
    .optional()
    .describe('Per-candidate strengths, risks, and difference summary.'),
  differenceReasons: z
    .array(matchAgentDifferenceReasonSchema)
    .optional()
    .describe('Structured field/component difference reasons supporting the recommendation.'),
  openQuestions: z.array(z.string()).optional().describe('Questions that still require human confirmation.'),
  clientMessageId: z.string().optional().describe('Client message id from the review request, when available.'),
  conversationId: z.string().optional().describe('Assistant conversation id, when available.'),
  threadId: z.string().optional().describe('Assistant thread id, when available.')
})

@Injectable()
@AgentMiddlewareStrategy(BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME)
export class BomDocumentIntakeMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly service: BomDocumentIntakeService,
    private readonly contractDocumentService: BomContractDocumentService,
    private readonly matcherService: BomContractProductMatcherService,
    private readonly pbomGenerationService?: BomPbomGenerationService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Document Intake',
      zh_Hans: 'BOM 文档解析'
    },
    description: {
      en_US:
        'Adds tools for extracting sales contracts, saving contract product lines, PBOM matching, AI review, and PBOM generation.',
      zh_Hans: '提供合同识别、合同行保存、PBOM 匹配、AI 复核和技术 PBOM 生成工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_DOCUMENT_INTAKE_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)

    /*
     * Temporarily hidden while the BOM work-order parsing workflow is paused.
     * Restore this block and add saveParsedWorkOrderTool back to tools when needed.
     *
    const saveParsedWorkOrderTool = defineAgentTool(
      async (input: z.infer<typeof saveParsedWorkOrderSchema>) => {
        const payload: SaveParsedBomWorkOrderInput = {
          workOrder: normalizeWorkOrderInput(input.workOrder),
          changes: (input.changes ?? []).map(normalizeChangeInput),
          replaceExistingDetails: input.replaceExistingDetails
        }
        const workOrder = await this.service.saveParsedWorkOrder(payload, scope)
        return JSON.stringify({
          message: 'Parsed BOM work order and change details were saved for human review.',
          workOrderId: workOrder.id,
          workOrderNo: workOrder.workOrderNo,
          changeCount: workOrder.changes?.length ?? 0
        })
      },
      {
        name: bomArtifactName('save_parsed_work_order'),
        description:
          'Save a BOM work order and BOM change details already parsed by the Agent. Use this after extracting structured data from a BOM notification or engineering document.',
        schema: saveParsedWorkOrderSchema,
        verboseParsingErrors: true
      }
    )
    */
    const knowledgebase = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)

    const upsertParsedContractTool = defineAgentTool(
      async (input: z.infer<typeof upsertParsedContractSchema>, config: unknown) => {
        const parsedContract = normalizeParsedContractInfoInput(input.contract)
        parsedContract.sourceDocuments = mergeSourceDocuments(
          parsedContract.sourceDocuments,
          getRuntimeSourceDocuments(config)
        )
        const payload: UpsertParsedBomContractInput = {
          contract: parsedContract,
          replaceContractId: input.replaceContractId,
          referencePackageId: input.referencePackageId ?? parsedContract.referencePackageId,
          referencePackageCode: input.referencePackageCode ?? parsedContract.referencePackageCode,
          referencePackageVersion: input.referencePackageVersion ?? parsedContract.referencePackageVersion,
          referenceBindingMode: input.referenceBindingMode ?? parsedContract.referenceBindingMode,
          forceReferencePackage: input.forceReferencePackage
        }
        const contract = await this.contractDocumentService.upsertParsedContract(payload, scope)
        return JSON.stringify({
          message:
            'Parsed sales contract header was saved and product lines were reset. Do not call bom_upsert_parsed_contract again in this parse run; next call bom_upsert_contract_product_line once per product line, then bom_finalize_parsed_contract.',
          contractId: contract.id,
          contractNo: contract.contractNo,
          productCount: contract.products?.length ?? 0,
          status: contract.status,
          reparseJobId: input.reparseJobId,
          referencePackageId: contract.referencePackageId,
          referencePackageCode: contract.referencePackageCode,
          referencePackageVersion: contract.referencePackageVersion,
          referenceBindingMode: contract.referenceBindingMode,
          referenceBindingStatus: contract.referenceBindingStatus,
          referenceBindingReason: contract.referenceBindingReason,
          attributeCount: (contract as any).technicalSummary?.attributeCount ?? 0,
          differenceCount: (contract as any).technicalSummary?.differenceCount ?? 0,
          pendingDifferenceCount: (contract as any).technicalSummary?.pendingDifferenceCount ?? 0
        })
      },
      {
        name: bomArtifactName('upsert_parsed_contract'),
        description:
          'Create or reset the parsed sales contract header before saving product lines. This tool clears existing product lines for the target contract, so call it exactly once at the beginning of a contract parse/reparse run and never after calling bom_upsert_contract_product_line. If the contract is being compared against a reusable reference library, pass referencePackageId or referencePackageCode; never pass a Knowledgebase id. After it returns contractId, call bom_upsert_contract_product_line once for each product row, then call bom_finalize_parsed_contract.',
        schema: upsertParsedContractSchema,
        verboseParsingErrors: true
      }
    )

    const upsertContractProductLineTool = defineAgentTool(
      async (input: z.infer<typeof upsertContractProductLineSchema>) => {
        const payload: UpsertBomContractProductLineInput = {
          contractId: input.contractId,
          contractNo: input.contractNo,
          product: normalizeContractProductLineInput(input.product)
        }
        const contract = await this.contractDocumentService.upsertContractProductLine(payload, scope)
        const lineNo = payload.product.lineNo == null ? undefined : String(payload.product.lineNo)
        return JSON.stringify({
          message:
            'One parsed contract product line was saved. Wait for this result before sending the next line; do not run bom_upsert_contract_product_line calls in parallel. Continue sequentially, or call bom_finalize_parsed_contract after all product lines are saved.',
          contractId: contract.id,
          contractNo: contract.contractNo,
          lineNo,
          productCount: contract.products?.length ?? 0,
          status: contract.status,
          attributeCount: (contract as any).technicalSummary?.attributeCount ?? 0,
          differenceCount: (contract as any).technicalSummary?.differenceCount ?? 0,
          pendingDifferenceCount: (contract as any).technicalSummary?.pendingDifferenceCount ?? 0
        })
      },
      {
        name: bomArtifactName('upsert_contract_product_line'),
        description:
          'Create or update exactly one product line on a parsed contract. Use the contractId returned by bom_upsert_parsed_contract. Before calling this tool, finish extracting this row technical attributes and comparing its remark with applicable technical agreement/drawing terms. product.technicalAttributes and product.technicalDifferences are required; pass [] only after analysis finds none. Repeat this tool sequentially for each contract row: wait for each tool result before sending the next row, and do not call this tool concurrently/in parallel for the same contract. Do not build a products array.',
        schema: upsertContractProductLineSchema,
        verboseParsingErrors: true
      }
    )

    const finalizeParsedContractTool = defineAgentTool(
      async (input: z.infer<typeof finalizeParsedContractSchema>) => {
        const payload: FinalizeParsedBomContractInput = {
          contractId: input.contractId,
          contractNo: input.contractNo,
          reparseJobId: input.reparseJobId,
          parseConfidence: input.parseConfidence,
          modelName: input.modelName,
          modelRationale: input.modelRationale
        }
        const contract = await this.contractDocumentService.finalizeParsedContract(payload, scope)
        return JSON.stringify({
          message: 'Parsed sales contract was finalized for BOM matching.',
          contractId: contract.id,
          contractNo: contract.contractNo,
          productCount: contract.products?.length ?? 0,
          status: contract.status,
          attributeCount: (contract as any).technicalSummary?.attributeCount ?? 0,
          differenceCount: (contract as any).technicalSummary?.differenceCount ?? 0,
          pendingDifferenceCount: (contract as any).technicalSummary?.pendingDifferenceCount ?? 0
        })
      },
      {
        name: bomArtifactName('finalize_parsed_contract'),
        description:
          'Finalize a parsed contract after all product rows have been saved with bom_upsert_contract_product_line. This marks the contract parsed and, when reparseJobId is provided, marks the reparse job succeeded.',
        schema: finalizeParsedContractSchema,
        verboseParsingErrors: true
      }
    )

    const reportContractReparseFailureTool = defineAgentTool(
      async (input: z.infer<typeof reportContractReparseFailureSchema>) => {
        const result = await this.contractDocumentService.failReparseJob(scope, {
          reparseJobId: input.reparseJobId,
          contractId: input.contractId,
          errorMessage: input.errorMessage
        })
        return JSON.stringify({
          message: 'Contract reparse job was marked as failed.',
          ...result
        })
      },
      {
        name: bomArtifactName('report_contract_reparse_failure'),
        description:
          'Mark a contract reparse job as failed when the Agent cannot read the source documents or cannot produce a complete structured contract result.',
        schema: reportContractReparseFailureSchema,
        verboseParsingErrors: true
      }
    )

    const matchContractProductsTool = defineAgentTool(
      async (input: z.infer<typeof matchContractProductsSchema>) => {
        let contract = input.contract ? normalizeContractInfoInput(input.contract) : undefined
        let products = (input.products ?? []).map(normalizeContractProductLineInput)
        if (input.contractId && !products.length) {
          const saved = await this.contractDocumentService.getContractForMatch(scope, {
            contractId: input.contractId
          })
          contract = {
            ...saved.contract,
            ...contract
          }
          products = saved.products
        }
        const payload: MatchContractProductsInput = {
          contractId: input.contractId,
          contract,
          products,
          retrievalProvider: input.retrievalProvider,
          knowledgebaseIds: input.knowledgebaseIds ?? context.knowledgebaseIds,
          ontologyResourceId: input.ontologyResourceId,
          retrievalMode: input.retrievalMode,
          scoreThreshold: input.scoreThreshold,
          topK: input.topK,
          persist: input.persist
        }
        if (payload.contract?.contractNo && payload.products.length) {
          await this.contractDocumentService.saveParsedContract(
            {
              contract: {
                ...payload.contract,
                contractNo: payload.contract.contractNo
              },
              products: payload.products
            },
            scope
          )
        }
        const result = await this.matcherService.matchContractProducts(payload, scope, {
          knowledgebase
        })
        return JSON.stringify({
          message: 'Contract product rows were matched to reference finished-product BOM roots.',
          runId: result.runId,
          contractNo: result.matches?.[0]?.contractNo,
          retrievalProvider: result.retrievalProvider,
          requestedRetrievalProvider: result.requestedRetrievalProvider,
          recallProviders: result.recallProviders,
          warningCount: result.warnings.length,
          matchCount: result.total,
          matches: result.matches,
          warnings: result.warnings
        })
      },
      {
        name: bomArtifactName('match_contract_products'),
        description:
          'Match structured finished-product rows parsed from a sales contract to the most similar imported BOM root. Returns candidate BOMs, similarity confidence, and concrete differences for human review.',
        schema: matchContractProductsSchema,
        verboseParsingErrors: true
      }
    )

    const saveContractMatchAiReviewTool = defineAgentTool(
      async (input: z.infer<typeof saveContractMatchAiReviewSchema>) => {
        const result = await this.matcherService.saveMatchAgentReview(scope, input.matchId, {
          recommendedCandidateKey: input.recommendedCandidateKey,
          decision: input.decision,
          confidence: input.confidence,
          summary: input.summary,
          candidateAssessments: input.candidateAssessments as BomMatchAgentReview['candidateAssessments'],
          differenceReasons: input.differenceReasons as BomMatchAgentReview['differenceReasons'],
          openQuestions: input.openQuestions,
          clientMessageId: input.clientMessageId,
          conversationId: input.conversationId,
          threadId: input.threadId
        })
        return JSON.stringify({
          message: 'BOM contract match AI review was saved for human review.',
          matchId: result.id,
          recommendedCandidateKey: result.agentReview?.recommendedCandidateKey,
          decision: result.agentReview?.decision,
          status: result.agentReview?.status
        })
      },
      {
        name: bomArtifactName('save_contract_match_ai_review'),
        description:
          'Save the Agent review result for one BOM contract product match. This only writes the agentReview field and does not accept or change the selected BOM.',
        schema: saveContractMatchAiReviewSchema,
        verboseParsingErrors: true
      }
    )

    const generateContractPbomTool = defineAgentTool(
      async (input: z.infer<typeof generateContractPbomSchema>) => {
        if (!this.pbomGenerationService) {
          throw new Error('PBOM generation service is not available')
        }
        const payload: GenerateContractPbomInput = {
          contractId: input.contractId,
          contractNo: input.contractNo,
          runId: input.runId,
          force: input.force
        }
        const result = await this.pbomGenerationService.generateContractPbom(scope, payload)
        return JSON.stringify({
          message: 'Generated PBOM snapshot was created from accepted contract product matches.',
          generatedPbomId: result.id,
          pbomNo: result.pbomNo,
          status: result.status,
          contractId: result.contractId,
          contractNo: result.contractNo,
          runId: result.sourceRunId,
          productCount: result.snapshot?.statistics.productCount ?? 0,
          warnings: result.warnings ?? []
        })
      },
      {
        name: bomArtifactName('generate_contract_pbom'),
        description:
          'Generate an append-only PBOM snapshot for a parsed contract after every contract product line has an accepted local PBOM match. Use contractId when available. The tool does not write ERP/PDM; it stores the generated PBOM snapshot inside this plugin.',
        schema: generateContractPbomSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME,
      tools: [
        // saveParsedWorkOrderTool,
        upsertParsedContractTool,
        upsertContractProductLineTool,
        finalizeParsedContractTool,
        matchContractProductsTool,
        saveContractMatchAiReviewTool,
        generateContractPbomTool,
        reportContractReparseFailureTool
      ]
    }
  }
}

function normalizeParsedContractInfoInput(
  input: z.infer<typeof parsedContractInfoSchema>
): BomContractInfo & { contractNo: string } {
  return {
    ...normalizeContractInfoInput(input),
    contractNo: input.contractNo ?? ''
  }
}

function normalizeContractInfoInput(input: z.infer<typeof contractInfoSchema>): BomContractInfo {
  return {
    ...input,
    sourceDocuments: normalizeSourceDocuments(input.sourceDocuments)
  }
}

export function normalizeContractProductLineInput(input: z.infer<typeof contractProductLineSchema>): BomContractProductLine {
  const hasTechnicalAttributes = hasOwn(input, 'technicalAttributes')
  const hasTechnicalDifferences = hasOwn(input, 'technicalDifferences')
  const {
    technicalAttributes: rawTechnicalAttributes,
    technicalDifferences: rawTechnicalDifferences,
    ...product
  } = input
  const technicalAttributes = (rawTechnicalAttributes ?? [])
    .filter((attribute) => attribute.key && attribute.value)
    .map((attribute) => normalizeContractTechnicalAttributeInput(attribute, input.lineNo))
  const normalized: BomContractProductLine = {
    ...product
  }
  if (hasTechnicalAttributes) {
    normalized.technicalAttributes = technicalAttributes
  } else {
    delete normalized.technicalAttributes
  }
  if (hasTechnicalDifferences) {
    normalized.technicalDifferences = (rawTechnicalDifferences ?? []).map((difference) =>
      normalizeContractTechnicalDifferenceInput(difference, input.lineNo)
    )
  } else {
    delete normalized.technicalDifferences
  }
  return normalized
}

function normalizeContractTechnicalDifferenceInput(
  input: z.infer<typeof contractTechnicalDifferenceSchema>,
  fallbackLineNo?: string | number
): BomContractTechnicalDifference {
  return {
    lineNo:
      input.lineNo == null && fallbackLineNo != null
        ? String(fallbackLineNo)
        : input.lineNo == null
          ? undefined
          : String(input.lineNo),
    attributeKey: input.attributeKey,
    label: input.label,
    category: input.category,
    differenceType: input.differenceType,
    severity: input.severity ?? (input.differenceType === 'value_conflict' ? 'error' : 'warning'),
    status: input.status ?? 'pending',
    remarkValue: input.remarkValue,
    agreementValue: input.agreementValue,
    remarkAttribute: input.remarkAttribute
      ? normalizeContractTechnicalAttributeInput(input.remarkAttribute, input.lineNo ?? fallbackLineNo)
      : undefined,
    agreementAttributes: (input.agreementAttributes ?? [])
      .filter((attribute) => attribute.key && attribute.value)
      .map((attribute) => normalizeContractTechnicalAttributeInput(attribute, input.lineNo ?? fallbackLineNo)),
    evidence: input.evidence,
    suggestion: input.suggestion
  }
}

function normalizeContractTechnicalAttributeInput(
  attribute: z.infer<typeof contractTechnicalAttributeSchema>,
  fallbackLineNo?: string | number
): BomContractProductTechnicalAttribute {
  return {
    ...attribute,
    lineNo:
      attribute.lineNo == null && fallbackLineNo != null
        ? String(fallbackLineNo)
        : attribute.lineNo == null
          ? undefined
          : String(attribute.lineNo),
    key: attribute.key ?? '',
    value: attribute.value ?? ''
  }
}

function normalizeSourceDocuments(
  documents: z.infer<typeof contractSourceDocumentSchema>[] | undefined
): BomContractSourceDocument[] | undefined {
  if (!documents?.length) {
    return undefined
  }
  return documents.map((document) => ({
    role: document.role ?? 'other',
    name: document.name,
    hash: document.hash,
    pages: document.pages,
    textDigest: document.textDigest,
    fileId: document.fileId,
    fileAssetId: document.fileAssetId,
    storageFileId: document.storageFileId,
    url: document.url,
    fileUrl: document.fileUrl,
    previewUrl: document.previewUrl,
    mimeType: document.mimeType,
    size: document.size
  }))
}

function mergeSourceDocuments(
  explicitDocuments: BomContractSourceDocument[] | undefined,
  runtimeDocuments: BomContractSourceDocument[] | undefined
): BomContractSourceDocument[] | undefined {
  if (!explicitDocuments?.length) {
    return runtimeDocuments?.length ? runtimeDocuments : undefined
  }
  if (!runtimeDocuments?.length) {
    return explicitDocuments
  }

  const runtimeByName = new Map<string, BomContractSourceDocument>()
  runtimeDocuments.forEach((document) => {
    const key = normalizeDocumentName(document.name)
    if (key && !runtimeByName.has(key)) {
      runtimeByName.set(key, document)
    }
  })

  const usedRuntime = new Set<BomContractSourceDocument>()
  const merged = explicitDocuments.map((document) => {
    const runtime = runtimeByName.get(normalizeDocumentName(document.name))
    if (runtime) {
      usedRuntime.add(runtime)
    }
    return mergeSourceDocument(document, runtime)
  })

  runtimeDocuments.forEach((document) => {
    if (!usedRuntime.has(document)) {
      merged.push(document)
    }
  })

  return merged
}

function mergeSourceDocument(
  explicitDocument: BomContractSourceDocument,
  runtimeDocument?: BomContractSourceDocument
): BomContractSourceDocument {
  if (!runtimeDocument) {
    return explicitDocument
  }
  return {
    ...runtimeDocument,
    ...explicitDocument,
    name: explicitDocument.name ?? runtimeDocument.name,
    fileId: explicitDocument.fileId ?? runtimeDocument.fileId,
    fileAssetId: explicitDocument.fileAssetId ?? runtimeDocument.fileAssetId,
    storageFileId: explicitDocument.storageFileId ?? runtimeDocument.storageFileId,
    url: explicitDocument.url ?? runtimeDocument.url,
    fileUrl: explicitDocument.fileUrl ?? runtimeDocument.fileUrl,
    previewUrl: explicitDocument.previewUrl ?? runtimeDocument.previewUrl,
    mimeType: explicitDocument.mimeType ?? runtimeDocument.mimeType,
    size: explicitDocument.size ?? runtimeDocument.size
  }
}

function getRuntimeSourceDocuments(config: unknown): BomContractSourceDocument[] | undefined {
  const configurable = readConfigurable(config)
  const context = toRecord(configurable?.['context'])
  const humanInput = toRecord(context?.['humanInput']) ?? toRecord(context?.['human'])
  const bomDocumentIntake = toRecord(context?.['bomDocumentIntake'])
  const files =
    toArray(humanInput?.['files']) ??
    toArray(context?.['files']) ??
    toArray(bomDocumentIntake?.['files']) ??
    toArray(bomDocumentIntake?.['sourceDocuments'])

  if (!files?.length) {
    return undefined
  }

  const documents = files
    .map(runtimeFileToSourceDocument)
    .filter((document): document is BomContractSourceDocument => Boolean(document))
  return documents.length ? documents : undefined
}

function runtimeFileToSourceDocument(file: unknown, index: number): BomContractSourceDocument | null {
  const record = toRecord(file)
  if (!record) {
    return null
  }

  const storageFileId = getOptionalString(record['storageFileId'])
  const fileAssetId =
    getOptionalString(record['fileAssetId']) ??
    getOptionalString(record['fileId']) ??
    (record['type'] === 'file' || storageFileId ? getOptionalString(record['id']) : undefined)
  if (!fileAssetId && !storageFileId) {
    return null
  }

  const name =
    getOptionalString(record['name']) ??
    getOptionalString(record['originalName']) ??
    getOptionalString(record['filename']) ??
    `source-document-${index + 1}`
  return {
    role: normalizeRuntimeSourceRole(getOptionalString(record['role']), name),
    name,
    fileId: fileAssetId,
    fileAssetId,
    storageFileId,
    url: getOptionalString(record['url']),
    fileUrl: getOptionalString(record['fileUrl']) ?? getOptionalString(record['file_url']),
    previewUrl: getOptionalString(record['previewUrl']) ?? getOptionalString(record['preview_url']),
    mimeType:
      getOptionalString(record['mimeType']) ??
      getOptionalString(record['mimetype']) ??
      getOptionalString(record['mime_type']),
    size: typeof record['size'] === 'number' && Number.isFinite(record['size']) ? record['size'] : undefined
  }
}

function normalizeRuntimeSourceRole(role: string | undefined, name: string): BomContractSourceDocument['role'] {
  if (role === 'contract' || role === 'technical_agreement' || role === 'drawing' || role === 'other') {
    return role
  }

  const normalizedName = name.toLowerCase()
  if (/技术协议|协议|technical|agreement|protocol/.test(normalizedName)) {
    return 'technical_agreement'
  }
  if (/图纸|drawing|drawings|blueprint/.test(normalizedName)) {
    return 'drawing'
  }
  if (/合同|contract/.test(normalizedName)) {
    return 'contract'
  }
  return 'other'
}

function normalizeDocumentName(name: string | undefined) {
  return name ? name.trim().toLowerCase().replace(/\s+/g, '') : ''
}

function readConfigurable(config: unknown): Record<string, unknown> | undefined {
  const record = toRecord(config)
  return toRecord(record?.['configurable'])
}

function toRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function hasOwn(value: object, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function toArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined
}

function getOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function scopeFromContext(context: IAgentMiddlewareContext): BomDocumentScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    userId: context.userId,
    organizationId: context.organizationId === undefined ? RequestContext.getOrganizationId() : context.organizationId,
    assistantId: context.xpertId,
    conversationId: context.conversationId
  }
}

export function readRuntimeContext(config: unknown) {
  if (!config || typeof config !== 'object' || !('configurable' in config)) {
    return {}
  }
  const configurable = (config as { configurable?: Record<string, unknown> }).configurable
  if (!configurable) {
    return {}
  }
  return {
    executionId: typeof configurable['executionId'] === 'string' ? configurable['executionId'] : undefined,
    threadId: typeof configurable['thread_id'] === 'string' ? configurable['thread_id'] : undefined
  }
}

function normalizeWorkOrderInput(input: z.infer<typeof workOrderSchema>): SaveParsedBomWorkOrderInput['workOrder'] {
  return {
    ...input,
    workOrderNo: input.workOrderNo ?? '',
    sourceHighlights: input.sourceHighlights?.map((item) => ({
      text: item.text ?? '',
      tokens: item.tokens,
      level: item.level
    }))
  }
}

function normalizeChangeInput(
  input: z.infer<typeof changeDetailSchema>
): SaveParsedBomWorkOrderInput['changes'][number] {
  return {
    ...input,
    bomSection: input.bomSection ?? '',
    operationType: input.operationType ?? 'modify'
  }
}
