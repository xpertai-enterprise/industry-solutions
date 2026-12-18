import { Injectable } from '@nestjs/common'
import { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddleware,
  AgentMiddlewareStrategy,
  IAgentMiddlewareContext,
  IAgentMiddlewareStrategy,
  KnowledgebaseRuntimeCapability,
  PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { defineAgentTool } from './define-agent-tool'
import {
  BOM_ICON,
  BOM_TECHNICAL_NOTICE_FEATURE,
  BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
  bomArtifactName
} from './constants'
import { BomTechnicalNoticeService } from './bom-technical-notice.service'
import { readRuntimeContext, scopeFromContext } from './bom-document-intake.middleware'
import type {
  BindTechnicalNoticeOriginalBomInput,
  BomTechnicalNoticeChangeLineInput,
  SearchImportedBomRootsInput,
  SearchBomMaterialMasterInput,
  UpsertBomTechnicalNoticeInput
} from './types'

const technicalNoticeStatusSchema = z.enum(['parsing', 'parsed', 'reviewing', 'confirmed', 'failed'])
const technicalNoticeLineOperationSchema = z.enum(['replace', 'delete', 'add'])
const technicalNoticeLineReviewStatusSchema = z.enum(['pending', 'confirmed', 'modified', 'rejected'])

const technicalNoticeHeaderSchema = z.object({
  noticeId: z.string().optional().describe('Existing BomTechnicalNotice primary key when updating.'),
  noticeNo: z.string().optional().describe('Technical notice number when available.'),
  workOrderNo: z.string().optional().describe('Work order number, such as 26E0981AN600.'),
  projectNo: z.string().optional().describe('Project number, such as 2026PJ-15613.'),
  contractNo: z.string().optional().describe('Contract number from the notice input information.'),
  customerName: z.string().optional().describe('Customer name from the notice.'),
  productModel: z.string().optional().describe('Product model, such as YBX4-225S-4THWF2.'),
  productSpec: z.string().optional().describe('Product characteristics/specification text.'),
  quantity: z.string().optional().describe('Quantity text, such as 2台.'),
  originalBomCode: z.string().optional().describe('Original BOM or production material code used by this notice.'),
  originalBomVersion: z.string().optional().describe('Original BOM version when available.'),
  originalBomItemId: z
    .string()
    .optional()
    .describe('Imported BOM root BomMaterialItem primary key returned by bom_search_imported_bom_roots.'),
  noticeDate: z.string().optional().describe('Notice date when available.'),
  sourceFileName: z.string().optional().describe('Source technical notice file name.'),
  sourceFileHash: z.string().optional().describe('Source technical notice hash if available.'),
  documentText: z.string().optional().describe('Plain text extracted from the source notice document.'),
  documentSummary: z.string().optional().describe('Short source notice summary.'),
  technicalRequirementsText: z
    .string()
    .optional()
    .describe(
      'Non-material requirements from the notice, such as inspection, coating, random documents, process requirements, or unresolved notes.'
    ),
  status: technicalNoticeStatusSchema.optional().describe('Parse status. Defaults to parsing.'),
  parseConfidence: z.number().min(0).max(1).optional().describe('Overall parse confidence.'),
  modelName: z.string().optional().describe('Parser model name.'),
  modelRationale: z.string().optional().describe('Short rationale for the parsed notice header.'),
  errorMessage: z.string().optional().describe('Failure reason when status is failed.'),
  replaceExistingLines: z
    .boolean()
    .optional()
    .describe('When true, clear existing change lines for the matched notice before saving new lines. Defaults to true.')
})

const technicalNoticeChangeLineSchema = z.object({
  lineId: z.string().optional().describe('Existing change line id when updating one row.'),
  noticeId: z.string().optional().describe('BomTechnicalNotice primary key returned by bom_upsert_technical_notice.'),
  noticeNo: z.string().optional().describe('Technical notice number fallback lookup.'),
  workOrderNo: z.string().optional().describe('Work order number fallback lookup.'),
  lineNo: z
    .union([z.string(), z.number()])
    .optional()
    .describe('Stable line number in the parsed change list. Required for new rows.'),
  operationType: technicalNoticeLineOperationSchema.describe(
    'Material operation: replace for 原物料 -> 目标物料, delete for 删除原物料, add for 新增目标物料.'
  ),
  bomSection: z.string().optional().describe('BOM section, assembly, or source subsection, such as 总装 or 有绕组.'),
  componentContext: z.string().optional().describe('BOM hierarchy/component context around this material change.'),
  originalMaterialNo: z.string().optional().describe('Original material number for replace/delete rows.'),
  originalMaterialName: z.string().optional().describe('Original material name or description.'),
  targetMaterialNo: z.string().optional().describe('Target/new material number for replace/add rows.'),
  targetMaterialName: z.string().optional().describe('Target/new material name or description.'),
  targetMaterialSpec: z.string().optional().describe('Target/new material specification.'),
  quantity: z.string().optional().describe('Quantity text parsed from the row.'),
  unit: z.string().optional().describe('Unit text parsed from the row.'),
  evidenceText: z.string().optional().describe('Exact source text evidence for this change row.'),
  confidence: z.number().min(0).max(1).optional().describe('Line parse confidence.'),
  aiJudgement: z.string().optional().describe('Agent judgement for this row.'),
  reviewSuggestion: z.string().optional().describe('Suggested human review note.')
})

const finalizeTechnicalNoticeSchema = z.object({
  noticeId: z.string().optional().describe('BomTechnicalNotice primary key.'),
  noticeNo: z.string().optional().describe('Technical notice number fallback lookup.'),
  workOrderNo: z.string().optional().describe('Work order number fallback lookup.'),
  status: technicalNoticeStatusSchema.optional().describe('Final status. Defaults to parsed.'),
  parseConfidence: z.number().min(0).max(1).optional().describe('Overall parse confidence.'),
  modelName: z.string().optional().describe('Parser model name.'),
  modelRationale: z.string().optional().describe('Final parser rationale.')
})

const matchTechnicalNoticeMaterialsSchema = z.object({
  noticeId: z.string().optional().describe('BomTechnicalNotice primary key.'),
  noticeNo: z.string().optional().describe('Technical notice number fallback lookup.'),
  workOrderNo: z.string().optional().describe('Work order number fallback lookup.'),
  lineIds: z.array(z.string()).optional().describe('Optional subset of change line ids to match.'),
  topK: z.number().int().min(1).max(10).optional().describe('Top K candidate material count per line. Defaults to 5.'),
  retrievalProvider: z
    .enum(['internal', 'knowledgebase', 'dual', 'multi'])
    .optional()
    .describe('Material recall mode. multi behaves like dual in this round and records a warning.'),
  knowledgebaseIds: z.array(z.string()).optional().describe('Knowledgebase ids for knowledgebase or dual recall.'),
  retrievalMode: z
    .enum(['vector', 'graph', 'hybrid'])
    .optional()
    .describe('Knowledgebase retrieval mode when knowledgebase recall is enabled.'),
  scoreThreshold: z.number().min(0).max(1).optional().describe('Optional minimum score threshold for keeping candidates.')
})

const reviewTechnicalNoticeLineSchema = z.object({
  lineId: z.string().min(1).describe('BomTechnicalNoticeChangeLine primary key.'),
  reviewStatus: technicalNoticeLineReviewStatusSchema.describe('Human review status for this line.'),
  reviewComment: z.string().optional().describe('Human review comment.'),
  finalOriginalMaterialNo: z.string().optional().describe('Final original material number.'),
  finalOriginalMaterialName: z.string().optional().describe('Final original material name.'),
  finalTargetMaterialNo: z.string().optional().describe('Final target/new material number.'),
  finalTargetMaterialName: z.string().optional().describe('Final target/new material name.'),
  finalQuantity: z.string().optional().describe('Final quantity.'),
  finalUnit: z.string().optional().describe('Final unit.'),
  matchedMaterialMasterId: z.string().optional().describe('Human selected BomMaterialMaster id.')
})

const failureTechnicalNoticeSchema = z.object({
  noticeId: z.string().optional().describe('Existing BomTechnicalNotice primary key when available.'),
  noticeNo: z.string().optional().describe('Technical notice number when available.'),
  workOrderNo: z.string().optional().describe('Work order number when available.'),
  sourceFileName: z.string().optional().describe('Source file name.'),
  sourceFileHash: z.string().optional().describe('Source file hash.'),
  errorMessage: z.string().min(1).describe('Failure reason.'),
  modelName: z.string().optional().describe('Parser model name.'),
  modelRationale: z.string().optional().describe('Failure rationale.')
})

const searchMaterialMasterSchema = z.object({
  query: z.string().optional().describe('Fuzzy search query.'),
  materialNo: z.string().optional().describe('Material number to search.'),
  materialName: z.string().optional().describe('Material name to search.'),
  status: z.enum(['active', 'inactive']).optional().describe('Status filter.'),
  limit: z.number().int().min(1).max(100).optional().describe('Maximum records to return. Defaults to 20.')
})

const searchImportedBomRootsSchema = z.object({
  bomItemId: z.string().optional().describe('Known imported BOM root BomMaterialItem primary key.'),
  originalBomCode: z
    .string()
    .optional()
    .describe('Original BOM code or production data code extracted from the notice. This is the preferred primary search field.'),
  originalBomVersion: z
    .string()
    .optional()
    .describe('Original BOM version from the notice when available.'),
  workOrderNo: z.string().optional().describe('Work order number from the technical notice, used as a secondary filter.'),
  productModel: z.string().optional().describe('Product model from the technical notice, used as a secondary fuzzy clue.'),
  sourceFileName: z.string().optional().describe('Imported BOM source file name when known. Supports fuzzy matching.'),
  sourceFileHash: z.string().optional().describe('Exact imported BOM source file hash when known.'),
  query: z
    .string()
    .optional()
    .describe('Fallback fuzzy search text. You can put code fragments, model text, file name fragments, or mixed clues here.'),
  limit: z.number().int().min(1).max(20).optional().describe('Maximum imported BOM root records to return. Defaults to 10.')
})

const bindTechnicalNoticeOriginalBomSchema = z.object({
  noticeId: z.string().min(1).describe('BomTechnicalNotice primary key to update.'),
  originalBomItemId: z.string().min(1).describe('Imported BOM root BomMaterialItem primary key returned by bom_search_imported_bom_roots.'),
  originalBomCode: z.string().optional().describe('Original BOM code to save or confirm on the technical notice.'),
  originalBomVersion: z.string().optional().describe('Original BOM version to save or confirm on the technical notice.')
})

@Injectable()
@AgentMiddlewareStrategy(BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME)
export class BomTechnicalNoticeMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(private readonly technicalNoticeService: BomTechnicalNoticeService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Technical Notice Tools',
      zh_Hans: 'BOM 技术通知单工具'
    },
    description: {
      en_US: 'Adds tools for technical notice parsing, material replacement review, original BOM binding, and material lookup.',
      zh_Hans: '提供技术通知单解析、物料替换确认、原BOM绑定和物料查询工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_TECHNICAL_NOTICE_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const knowledgebase = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)

    const searchImportedBomRootsTool = defineAgentTool(
      async (input: z.infer<typeof searchImportedBomRootsSchema>) => {
        const boms = await this.technicalNoticeService.searchImportedBomRoots(
          scope,
          normalizeSearchImportedBomRootsInput(input)
        )
        return JSON.stringify({
          message: boms.length
            ? 'Imported BOM root records were found. Use bomItemId as originalBomItemId when saving the technical notice.'
            : 'No imported BOM root records matched.',
          bomCount: boms.length,
          boms
        })
      },
      {
        name: bomArtifactName('search_imported_bom_roots'),
        description:
          'Search imported BOM root records using technical-notice business clues such as originalBomCode, originalBomVersion, workOrderNo, productModel, sourceFileName, free-text query, or a known bomItemId. Prefer originalBomCode first, then add version/workOrderNo/productModel/query when the match is not unique.',
        schema: searchImportedBomRootsSchema,
        verboseParsingErrors: true
      }
    )

    const upsertNoticeTool = defineAgentTool(
      async (input: z.infer<typeof technicalNoticeHeaderSchema>) => {
        const notice = await this.technicalNoticeService.upsertTechnicalNotice(scope, normalizeNoticeInput(input))
        return JSON.stringify({
          message:
            'Technical notice header was saved. Next call bom_upsert_technical_notice_change_line once per material change row.',
          noticeId: notice.id,
          noticeNo: notice.noticeNo,
          workOrderNo: notice.workOrderNo,
          originalBomItemId: notice.originalBomItemId,
          status: notice.status
        })
      },
      {
        name: bomArtifactName('upsert_technical_notice'),
        description:
          'Create or reset one parsed technical notice header. Call this before saving material change rows. Put non-material requirements into technicalRequirementsText, not into change lines.',
        schema: technicalNoticeHeaderSchema,
        verboseParsingErrors: true
      }
    )

    const bindOriginalBomTool = defineAgentTool(
      async (input: z.infer<typeof bindTechnicalNoticeOriginalBomSchema>) => {
        const notice = await this.technicalNoticeService.bindTechnicalNoticeOriginalBom(
          scope,
          normalizeBindTechnicalNoticeOriginalBomInput(input)
        )
        return JSON.stringify({
          message: 'Technical notice original BOM was bound without changing material change lines.',
          noticeId: notice.id,
          originalBomItemId: notice.originalBomItemId,
          originalBomCode: notice.originalBomCode,
          originalBomVersion: notice.originalBomVersion,
          status: notice.status
        })
      },
      {
        name: bomArtifactName('bind_technical_notice_original_bom'),
        description:
          'Bind one technical notice to an imported BOM root record by primary key. Use this after bom_search_imported_bom_roots finds exactly one trustworthy BOM root. This tool does not reset or modify technical notice change lines.',
        schema: bindTechnicalNoticeOriginalBomSchema,
        verboseParsingErrors: true
      }
    )

    const upsertLineTool = defineAgentTool(
      async (input: z.infer<typeof technicalNoticeChangeLineSchema>) => {
        const line = await this.technicalNoticeService.upsertTechnicalNoticeChangeLine(scope, normalizeLineInput(input))
        return JSON.stringify({
          message:
            'One technical notice material change line was saved. Continue calling this tool once per replace/delete/add row.',
          lineId: line.id,
          noticeId: line.noticeId,
          lineNo: line.lineNo,
          operationType: line.operationType,
          reviewStatus: line.reviewStatus,
          matchStatus: line.matchStatus
        })
      },
      {
        name: bomArtifactName('upsert_technical_notice_change_line'),
        description:
          'Save exactly one material change row from a technical notice. Use replace/delete/add only for material rows; do not include process, inspection, coating, random-document, or unresolved requirement notes as material rows.',
        schema: technicalNoticeChangeLineSchema,
        verboseParsingErrors: true
      }
    )

    const finalizeTool = defineAgentTool(
      async (input: z.infer<typeof finalizeTechnicalNoticeSchema>) => {
        const notice = await this.technicalNoticeService.finalizeTechnicalNoticeParse(scope, input)
        return JSON.stringify({
          message:
            'Technical notice parsing was finalized. Call bom_match_technical_notice_materials to match target materials against material master data.',
          noticeId: notice.id,
          status: notice.status,
          parseConfidence: notice.parseConfidence
        })
      },
      {
        name: bomArtifactName('finalize_technical_notice_parse'),
        description:
          'Finalize a technical notice after all material change rows have been saved one by one.',
        schema: finalizeTechnicalNoticeSchema,
        verboseParsingErrors: true
      }
    )

    const matchMaterialsTool = defineAgentTool(
      async (input: z.infer<typeof matchTechnicalNoticeMaterialsSchema>) => {
        const result = await this.technicalNoticeService.matchTechnicalNoticeMaterials(scope, input, {
          knowledgebase
        })
        return JSON.stringify({
          message:
            'Technical notice target materials were matched against material master data. Review ambiguous or unmatched rows in Workbench.',
          ...result
        })
      },
      {
        name: bomArtifactName('match_technical_notice_materials'),
        description:
          'Match replace/add target materials from a saved technical notice against BomMaterialMaster. Delete rows are marked not_required.',
        schema: matchTechnicalNoticeMaterialsSchema,
        verboseParsingErrors: true
      }
    )

    const saveLineReviewTool = defineAgentTool(
      async (input: z.infer<typeof reviewTechnicalNoticeLineSchema>) => {
        const line = await this.technicalNoticeService.saveTechnicalNoticeLineReview(scope, {
          lineId: input.lineId ?? '',
          reviewStatus: input.reviewStatus ?? 'pending',
          reviewComment: getOptionalString(input.reviewComment),
          finalOriginalMaterialNo: getOptionalString(input.finalOriginalMaterialNo),
          finalOriginalMaterialName: getOptionalString(input.finalOriginalMaterialName),
          finalTargetMaterialNo: getOptionalString(input.finalTargetMaterialNo),
          finalTargetMaterialName: getOptionalString(input.finalTargetMaterialName),
          finalQuantity: getOptionalString(input.finalQuantity),
          finalUnit: getOptionalString(input.finalUnit),
          matchedMaterialMasterId: getOptionalString(input.matchedMaterialMasterId)
        })
        return JSON.stringify({
          message: 'Technical notice change line review was saved.',
          lineId: line.id,
          noticeId: line.noticeId,
          reviewStatus: line.reviewStatus,
          finalTargetMaterialNo: line.finalTargetMaterialNo,
          matchedMaterialMasterId: line.matchedMaterialMasterId
        })
      },
      {
        name: bomArtifactName('save_technical_notice_line_review'),
        description:
          'Save a human or Agent-assisted review decision for one technical notice change line by primary key.',
        schema: reviewTechnicalNoticeLineSchema,
        verboseParsingErrors: true
      }
    )

    const failureTool = defineAgentTool(
      async (input: z.infer<typeof failureTechnicalNoticeSchema>) => {
        const notice = await this.technicalNoticeService.reportTechnicalNoticeFailure(scope, {
          noticeId: getOptionalString(input.noticeId),
          noticeNo: getOptionalString(input.noticeNo),
          workOrderNo: getOptionalString(input.workOrderNo),
          sourceFileName: getOptionalString(input.sourceFileName),
          sourceFileHash: getOptionalString(input.sourceFileHash),
          errorMessage: input.errorMessage ?? 'Technical notice parsing failed',
          modelName: getOptionalString(input.modelName),
          modelRationale: getOptionalString(input.modelRationale)
        })
        return JSON.stringify({
          message: 'Technical notice parse failure was recorded.',
          noticeId: notice.id,
          noticeNo: notice.noticeNo,
          workOrderNo: notice.workOrderNo,
          status: notice.status,
          errorMessage: notice.errorMessage
        })
      },
      {
        name: bomArtifactName('report_technical_notice_parse_failure'),
        description:
          'Record a technical notice parsing failure when the source file cannot be read or required extraction cannot be completed.',
        schema: failureTechnicalNoticeSchema,
        verboseParsingErrors: true
      }
    )

    const searchMaterialTool = defineAgentTool(
      async (input: z.infer<typeof searchMaterialMasterSchema>) => {
        const materials = await this.technicalNoticeService.searchMaterialMaster(scope, normalizeSearchMaterialInput(input))
        return JSON.stringify({
          message: materials.length ? 'Material master records were found.' : 'No material master records matched.',
          materialCount: materials.length,
          materials
        })
      },
      {
        name: bomArtifactName('search_material_master'),
        description:
          'Search existing system material master records by material number, name, aliases, keywords, specification, or category.',
        schema: searchMaterialMasterSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
      tools: [
        searchImportedBomRootsTool,
        bindOriginalBomTool,
        upsertNoticeTool,
        upsertLineTool,
        finalizeTool,
        matchMaterialsTool,
        saveLineReviewTool,
        failureTool,
        searchMaterialTool
      ]
    }
  }
}

function normalizeNoticeInput(input: z.infer<typeof technicalNoticeHeaderSchema>): UpsertBomTechnicalNoticeInput {
  return {
    noticeId: getOptionalString(input.noticeId),
    noticeNo: getOptionalString(input.noticeNo),
    workOrderNo: getOptionalString(input.workOrderNo),
    projectNo: getOptionalString(input.projectNo),
    contractNo: getOptionalString(input.contractNo),
    customerName: getOptionalString(input.customerName),
    productModel: getOptionalString(input.productModel),
    productSpec: getOptionalString(input.productSpec),
    quantity: getOptionalString(input.quantity),
    originalBomCode: getOptionalString(input.originalBomCode),
    originalBomVersion: getOptionalString(input.originalBomVersion),
    originalBomItemId: getOptionalString(input.originalBomItemId),
    noticeDate: getOptionalString(input.noticeDate),
    sourceFileName: getOptionalString(input.sourceFileName),
    sourceFileHash: getOptionalString(input.sourceFileHash),
    documentText: input.documentText,
    documentSummary: getOptionalString(input.documentSummary),
    technicalRequirementsText: getOptionalString(input.technicalRequirementsText),
    status: input.status,
    parseConfidence: input.parseConfidence,
    modelName: getOptionalString(input.modelName),
    modelRationale: getOptionalString(input.modelRationale),
    errorMessage: getOptionalString(input.errorMessage),
    replaceExistingLines: input.replaceExistingLines
  }
}

function normalizeSearchImportedBomRootsInput(
  input: z.infer<typeof searchImportedBomRootsSchema>
): SearchImportedBomRootsInput {
  return {
    bomItemId: getOptionalString(input.bomItemId),
    originalBomCode: getOptionalString(input.originalBomCode),
    originalBomVersion: getOptionalString(input.originalBomVersion),
    workOrderNo: getOptionalString(input.workOrderNo),
    productModel: getOptionalString(input.productModel),
    sourceFileName: getOptionalString(input.sourceFileName),
    sourceFileHash: getOptionalString(input.sourceFileHash),
    query: getOptionalString(input.query),
    limit: input.limit
  }
}

function normalizeBindTechnicalNoticeOriginalBomInput(
  input: z.infer<typeof bindTechnicalNoticeOriginalBomSchema>
): BindTechnicalNoticeOriginalBomInput {
  return {
    noticeId: input.noticeId,
    originalBomItemId: input.originalBomItemId,
    originalBomCode: getOptionalString(input.originalBomCode),
    originalBomVersion: getOptionalString(input.originalBomVersion)
  }
}

function normalizeLineInput(input: z.infer<typeof technicalNoticeChangeLineSchema>): BomTechnicalNoticeChangeLineInput {
  return {
    lineId: getOptionalString(input.lineId),
    noticeId: getOptionalString(input.noticeId),
    noticeNo: getOptionalString(input.noticeNo),
    workOrderNo: getOptionalString(input.workOrderNo),
    lineNo: input.lineNo,
    operationType: input.operationType,
    bomSection: getOptionalString(input.bomSection),
    componentContext: getOptionalString(input.componentContext),
    originalMaterialNo: getOptionalString(input.originalMaterialNo),
    originalMaterialName: getOptionalString(input.originalMaterialName),
    targetMaterialNo: getOptionalString(input.targetMaterialNo),
    targetMaterialName: getOptionalString(input.targetMaterialName),
    targetMaterialSpec: getOptionalString(input.targetMaterialSpec),
    quantity: getOptionalString(input.quantity),
    unit: getOptionalString(input.unit),
    evidenceText: getOptionalString(input.evidenceText),
    confidence: input.confidence,
    aiJudgement: getOptionalString(input.aiJudgement),
    reviewSuggestion: getOptionalString(input.reviewSuggestion)
  }
}

function normalizeSearchMaterialInput(input: z.infer<typeof searchMaterialMasterSchema>): SearchBomMaterialMasterInput {
  return {
    query: getOptionalString(input.query),
    materialNo: getOptionalString(input.materialNo),
    materialName: getOptionalString(input.materialName),
    status: input.status,
    limit: input.limit
  }
}

function getOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
