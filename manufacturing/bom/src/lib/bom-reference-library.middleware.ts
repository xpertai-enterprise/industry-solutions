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
  BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
  BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
  BOM_REFERENCE_LIBRARY_USE_FEATURE,
  BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME,
  bomArtifactName
} from './constants'
import { BomReferenceLibraryService } from './bom-reference-library.service'
import {
  contractProductLineSchema,
  normalizeContractProductLineInput,
  readRuntimeContext,
  scopeFromContext
} from './bom-document-intake.middleware'
import type { BomReferenceKnowledgebaseIndexInput, BomReferenceRequirementStatus } from './types'

const referenceSourceDocumentRoleSchema = z.enum([
  'contract',
  'purchase_order',
  'production_order',
  'technical_spec',
  'datasheet',
  'drawing',
  'inspection',
  'certificate',
  'other'
])

const referenceRequirementStatusSchema = z.enum(['pending', 'confirmed', 'active', 'discarded'])

const referencePackageSchema = z.object({
  packageId: z.string().optional().describe('Existing reference package id, when updating a package.'),
  packageCode: z
    .string()
    .min(1)
    .describe('Stable project/contract package code, such as 25C13087, 26B31301, or HT25W617.'),
  name: z.string().optional().describe('Human-readable reference package name.'),
  customerId: z.string().optional().describe('Customer id or normalized customer code.'),
  customerName: z.string().optional().describe('Customer name.'),
  projectNo: z.string().optional().describe('Project number, when distinct from packageCode.'),
  projectName: z.string().optional().describe('Project name.'),
  endCustomer: z.string().optional().describe('End customer.'),
  version: z.string().optional().describe('Package version. Defaults to v1.'),
  description: z.string().optional().describe('Short package description.'),
  sourceRootPath: z.string().optional().describe('Original folder/archive path used for this reference package.'),
  sourceHash: z.string().optional().describe('Hash of the package root or manifest, when available.'),
  fileHashDigest: z.string().optional().describe('Digest built from member file hashes for version dedupe.'),
  boundProductProfileId: z
    .string()
    .optional()
    .describe('Optional BomProductProfile.id bound to this reference package for contract attribute extraction.'),
  boundProductProfileKey: z
    .string()
    .optional()
    .describe('Optional BomProductProfile.profileKey bound to this reference package.'),
  boundProductProfileRootId: z
    .string()
    .optional()
    .describe('Optional BomProductProfile.rootId / imported PBOM root id bound to this reference package.'),
  status: z.enum(['draft', 'ingesting', 'reviewing', 'active', 'archived', 'failed']).optional(),
  active: z
    .boolean()
    .optional()
    .describe('When true, this package becomes the active package for its code/customer/project.')
})

const upsertReferenceSourceDocumentSchema = z.object({
  id: z.string().optional().describe('Existing source document id, when updating a saved document.'),
  packageId: z.string().optional().describe('Reference package id returned by bom_create_reference_package.'),
  packageCode: z.string().optional().describe('Reference package code fallback when packageId is unavailable.'),
  packageVersion: z.string().optional().describe('Reference package version fallback when packageId is unavailable.'),
  role: referenceSourceDocumentRoleSchema
    .optional()
    .describe(
      'Document role. If omitted, the server classifies from fileName: contract, purchase_order, production_order, technical_spec, datasheet, drawing, inspection, certificate, or other.'
    ),
  fileName: z.string().min(1).describe('Source file name.'),
  relativePath: z.string().optional().describe('Path inside the uploaded folder/archive.'),
  hash: z.string().optional().describe('File content hash for dedupe.'),
  version: z.string().optional().describe('Document version/revision parsed from file name or content.'),
  mimeType: z.string().optional().describe('MIME type.'),
  size: z.number().optional().describe('File size in bytes.'),
  pages: z.union([z.string(), z.number()]).optional().describe('Page count or page range.'),
  fileId: z.string().optional().describe('Platform file id.'),
  fileAssetId: z.string().optional().describe('Platform FileAsset id for File Understanding.'),
  storageFileId: z.string().optional().describe('Storage file id.'),
  knowledgeDocumentId: z.string().optional().describe('Knowledgebase document id when original text was indexed.'),
  knowledgebaseId: z.string().optional().describe('Knowledgebase id containing the original document.'),
  textDigest: z.string().optional().describe('Short source text digest.'),
  parseStatus: z
    .enum(['not_linked', 'pending', 'processing', 'parsed', 'failed', 'cancelled', 'missing'])
    .optional()
    .describe('Source document parsing status.'),
  warnings: z.array(z.string().min(1)).optional().describe('Non-fatal parse/classification warnings.')
})

const referenceEvidenceSchema = z.object({
  id: z.string().optional().describe('Existing evidence id, when updating.'),
  sourceDocumentId: z.string().optional().describe('Source document id supporting this requirement.'),
  sourceDocumentName: z.string().optional().describe('Source document name supporting this requirement.'),
  page: z.union([z.string(), z.number()]).optional().describe('Source page or page label.'),
  pageStart: z.number().int().optional().describe('Start page when the evidence spans pages.'),
  pageEnd: z.number().int().optional().describe('End page when the evidence spans pages.'),
  chunkId: z.string().optional().describe('Knowledgebase/File Understanding chunk id, when available.'),
  artifactId: z
    .string()
    .optional()
    .describe('File Understanding artifact id, such as page_text, page_image, or ocr_text.'),
  evidenceText: z.string().min(1).describe('Exact or near-exact source text supporting this requirement.'),
  confidence: z.number().min(0).max(1).optional().describe('Evidence confidence.'),
  locator: z
    .record(z.unknown())
    .optional()
    .describe('Optional structured locator such as bbox, sheet, row, column, or page anchor.')
})

const referenceApplicabilitySchema = z.object({
  id: z.string().optional().describe('Existing applicability id, when updating.'),
  customerId: z.string().optional().describe('Customer id/code.'),
  customerName: z.string().optional().describe('Customer name.'),
  projectNo: z.string().optional().describe('Project number.'),
  productSeries: z.string().optional().describe('Product series.'),
  model: z.string().optional().describe('Motor model/series.'),
  frameSize: z.string().optional().describe('Frame size.'),
  powerKwMin: z.number().optional().describe('Minimum applicable rated power in kW.'),
  powerKwMax: z.number().optional().describe('Maximum applicable rated power in kW.'),
  voltage: z.string().optional().describe('Applicable voltage.'),
  explosionProofGrade: z.string().optional().describe('Applicable explosion-proof grade.'),
  drawingNo: z.string().optional().describe('Applicable drawing number.'),
  productLineNo: z.union([z.string(), z.number()]).optional().describe('Applicable contract/product row number.'),
  scopeText: z.string().optional().describe('Human-readable applicability text.'),
  tags: z.array(z.string().min(1)).optional().describe('Additional scope tags.')
})

const upsertReferenceRequirementSchema = z.object({
  id: z.string().optional().describe('Existing requirement id, when updating.'),
  packageId: z.string().optional().describe('Reference package id returned by bom_create_reference_package.'),
  packageCode: z.string().optional().describe('Reference package code fallback when packageId is unavailable.'),
  packageVersion: z.string().optional().describe('Reference package version fallback when packageId is unavailable.'),
  sourceDocumentId: z.string().optional().describe('Primary source document id.'),
  sourceDocumentName: z.string().optional().describe('Primary source document name fallback.'),
  requirementKey: z.string().min(1).describe('Stable requirement key unique within this package.'),
  title: z.string().optional().describe('Short requirement title.'),
  category: z
    .string()
    .optional()
    .describe(
      'Requirement category, such as electrical, mechanical, inspection, painting, drawing, delivery, certificate.'
    ),
  subcategory: z.string().optional().describe('Optional category refinement.'),
  requirementType: z
    .string()
    .optional()
    .describe('Requirement type, such as technical, inspection, delivery, certificate.'),
  content: z.string().min(1).describe('Structured requirement content extracted from the package.'),
  normalizedValue: z
    .string()
    .optional()
    .describe('Comparable normalized value, if this requirement is a key/value constraint.'),
  unit: z.string().optional().describe('Unit for normalizedValue.'),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional().describe('Requirement priority.'),
  status: referenceRequirementStatusSchema.optional().describe('Review status. Defaults to pending.'),
  confidence: z.number().min(0).max(1).optional().describe('Extraction confidence.'),
  extractionMethod: z.string().optional().describe('Extraction method, such as text, OCR, VLM, table, or human.'),
  modelName: z.string().optional().describe('Model name used by the Agent.'),
  modelRationale: z.string().optional().describe('Short Agent rationale.'),
  reviewComment: z.string().optional().describe('Human or Agent review comment.'),
  evidence: z
    .array(referenceEvidenceSchema)
    .min(1)
    .describe(
      'Required source evidence. Every important requirement must have sourceDocument/page/evidenceText/confidence when available.'
    ),
  applicability: z
    .array(referenceApplicabilitySchema)
    .optional()
    .describe('Applicability scope such as customer, project, model, frame size, power range, voltage, drawing number.')
})

const finalizeReferencePackageSchema = z.object({
  packageId: z.string().optional().describe('Reference package id.'),
  packageCode: z.string().optional().describe('Reference package code fallback when packageId is unavailable.'),
  packageVersion: z.string().optional().describe('Reference package version fallback when packageId is unavailable.'),
  status: z.enum(['draft', 'ingesting', 'reviewing', 'active', 'archived', 'failed']).optional(),
  active: z
    .boolean()
    .optional()
    .describe('When true, marks this package active and deactivates sibling package versions.'),
  reviewComment: z.string().optional().describe('Package-level review note or failure reason.')
})

const reindexReferencePackageSchema = z.object({
  packageId: z.string().optional().describe('Reference package id.'),
  packageCode: z.string().optional().describe('Reference package code fallback when packageId is unavailable.'),
  packageVersion: z.string().optional().describe('Reference package version fallback when packageId is unavailable.'),
  knowledgebaseId: z.string().optional().describe('Target platform knowledgebase id.'),
  requirementIds: z.array(z.string().min(1)).optional().describe('Optional selected requirement ids to index.'),
  statuses: z
    .array(referenceRequirementStatusSchema)
    .optional()
    .describe('Requirement statuses to index. Defaults to confirmed and active.'),
  limit: z.number().int().min(1).max(1000).optional().describe('Maximum requirements to index.'),
  indexVersion: z
    .literal(1)
    .optional()
    .describe('Reference requirement index version. Version 1 writes one chunk per requirement.')
})

const searchReferenceRequirementsSchema = z.object({
  packageId: z.string().optional().describe('Reference package id.'),
  packageCode: z.string().optional().describe('Reference package code fallback when packageId is unavailable.'),
  packageVersion: z.string().optional().describe('Reference package version fallback when packageId is unavailable.'),
  query: z
    .string()
    .optional()
    .describe(
      'Search query with product and requirement terms. Required when the Agent needs Knowledgebase fallback/source-document evidence. If omitted, the tool only lists already structured requirements.'
    ),
  categories: z.array(z.string().min(1)).optional().describe('Requirement category filters.'),
  sourceRoles: z.array(referenceSourceDocumentRoleSchema).optional().describe('Source document role filters.'),
  statuses: z
    .array(referenceRequirementStatusSchema)
    .optional()
    .describe('Requirement status filters. Defaults to confirmed and active.'),
  customerId: z.string().optional(),
  customerName: z.string().optional(),
  projectNo: z.string().optional(),
  productSeries: z.string().optional(),
  model: z.string().optional(),
  frameSize: z.string().optional(),
  powerKw: z.union([z.string(), z.number()]).optional(),
  voltage: z.string().optional(),
  explosionProofGrade: z.string().optional(),
  drawingNo: z.string().optional(),
  retrievalMode: z
    .enum(['vector', 'graph', 'hybrid'])
    .optional()
    .describe(
      'Optional KB retrieval mode. The target Knowledgebase is selected from the resolved reference package binding.'
    ),
  knowledgebaseGraphStatuses: z
    .record(z.unknown())
    .optional()
    .describe('Runtime GraphRAG status map keyed by knowledgebase id.'),
  scoreThreshold: z.number().min(0).max(1).optional(),
  topK: z.number().int().min(1).max(100).optional()
})

const compareContractLineWithReferencePackageSchema = z.object({
  packageId: z.string().optional().describe('Reference package id.'),
  packageCode: z.string().optional().describe('Reference package code fallback when packageId is unavailable.'),
  packageVersion: z.string().optional().describe('Reference package version fallback when packageId is unavailable.'),
  contractId: z.string().optional().describe('Parsed contract id.'),
  contractNo: z.string().optional().describe('Contract number.'),
  lineNo: z.union([z.string(), z.number()]).optional().describe('Contract product line number.'),
  product: contractProductLineSchema.describe(
    'One parsed contract product line to compare with reusable reference requirements.'
  ),
  retrievalMode: z
    .enum(['vector', 'graph', 'hybrid'])
    .optional()
    .describe(
      'Optional KB retrieval mode. The target Knowledgebase is selected from the resolved reference package binding.'
    ),
  knowledgebaseGraphStatuses: z
    .record(z.unknown())
    .optional()
    .describe('Runtime GraphRAG status map keyed by knowledgebase id.'),
  topK: z.number().int().min(1).max(100).optional(),
  persist: z.boolean().optional().describe('When true, persist comparisons for Workbench review. Defaults to true.')
})

const reportReferencePackageFailureSchema = z.object({
  packageId: z.string().optional().describe('Reference package id.'),
  packageCode: z.string().optional().describe('Reference package code fallback when packageId is unavailable.'),
  packageVersion: z.string().optional().describe('Reference package version fallback when packageId is unavailable.'),
  errorMessage: z.string().min(1).describe('Failure reason from the Agent.')
})

@Injectable()
@AgentMiddlewareStrategy(BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME)
export class BomReferenceLibraryAdminMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(private readonly referenceLibraryService: BomReferenceLibraryService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Technical Agreement Library Admin',
      zh_Hans: 'BOM 技术协议资料库管理'
    },
    description: {
      en_US:
        'Adds administrator tools for reusable contract/project reference package intake, review, and knowledgebase indexing.',
      zh_Hans: '提供可复用合同/项目资料包入库、审核和知识库索引的管理工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#0f766e'
    },
    features: [BOM_REFERENCE_LIBRARY_ADMIN_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const knowledgebase = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)

    const createReferencePackageTool = defineAgentTool(
      async (input: z.infer<typeof referencePackageSchema>) => {
        const referencePackage = await this.referenceLibraryService.createReferencePackage(input, scope)
        return JSON.stringify({
          message:
            'Reference package was saved. Next call bom_upsert_reference_source_document for each source file, then bom_upsert_reference_requirement once per extracted requirement.',
          packageId: referencePackage.id,
          packageCode: referencePackage.packageCode,
          version: referencePackage.version,
          status: referencePackage.status,
          active: referencePackage.active,
          boundProductProfileId: referencePackage.boundProductProfileId,
          boundProductProfileKey: referencePackage.boundProductProfileKey,
          boundProductProfileRootId: referencePackage.boundProductProfileRootId,
          sourceDocumentCount: referencePackage.sourceDocumentCount ?? 0,
          requirementCount: referencePackage.requirementCount ?? 0
        })
      },
      {
        name: bomArtifactName('create_reference_package'),
        description:
          'Create or update a reusable contract/project reference package for long-term contract and BOM processing. Call this once before saving source documents and requirements. A reference package is long-lived, backed by Knowledgebase source documents, and reusable across conversations.',
        schema: referencePackageSchema,
        verboseParsingErrors: true
      }
    )

    const upsertReferenceSourceDocumentTool = defineAgentTool(
      async (input: z.infer<typeof upsertReferenceSourceDocumentSchema>) => {
        const document = await this.referenceLibraryService.upsertReferenceSourceDocument(input, scope)
        return JSON.stringify({
          message:
            'One reference source document was saved. Continue saving the remaining source documents, then extract requirements with evidence.',
          sourceDocumentId: document.id,
          packageId: document.packageId,
          fileName: document.fileName,
          role: document.role,
          hash: document.hash,
          parseStatus: document.parseStatus
        })
      },
      {
        name: bomArtifactName('upsert_reference_source_document'),
        description:
          'Save exactly one source document record for a reusable reference package. Use this for files from folders, zip/rar archives, PDFs, Word documents, spreadsheets, drawings, certificates, and check sheets. The tool can classify file role from fileName when role is omitted.',
        schema: upsertReferenceSourceDocumentSchema,
        verboseParsingErrors: true
      }
    )

    const upsertReferenceRequirementTool = defineAgentTool(
      async (input: z.infer<typeof upsertReferenceRequirementSchema>) => {
        const requirement = await this.referenceLibraryService.upsertReferenceRequirement(input, scope)
        return JSON.stringify({
          message:
            'One structured reference requirement was saved with evidence and applicability. Continue one requirement at a time; do not batch unrelated requirements into one record.',
          requirementId: requirement.id,
          packageId: requirement.packageId,
          requirementKey: requirement.requirementKey,
          status: requirement.status,
          category: requirement.category,
          evidenceCount: Array.isArray(requirement.evidence) ? requirement.evidence.length : 0,
          applicabilityCount: Array.isArray(requirement.applicability) ? requirement.applicability.length : 0
        })
      },
      {
        name: bomArtifactName('upsert_reference_requirement'),
        description:
          'Save exactly one reusable structured requirement extracted from a contract package source document. Prioritize core hard constraints, scoped applicability requirements, and evidence-backed descriptive requirements. New model-extracted requirements should stay pending until an administrator confirms them. The requirement must include source evidence with page/chunk/original text when available. Use OCR/VLM-derived content only as anchored evidence, not as unsupported summaries.',
        schema: upsertReferenceRequirementSchema,
        verboseParsingErrors: true
      }
    )

    const finalizeReferencePackageTool = defineAgentTool(
      async (input: z.infer<typeof finalizeReferencePackageSchema>) => {
        const referencePackage = await this.referenceLibraryService.finalizeReferencePackage(input, scope)
        return JSON.stringify({
          message:
            'Reference package was finalized. If it is active and requirements are confirmed, call bom_reindex_reference_package_to_knowledgebase to materialize requirements for future recall.',
          packageId: referencePackage.id,
          packageCode: referencePackage.packageCode,
          version: referencePackage.version,
          status: referencePackage.status,
          active: referencePackage.active,
          sourceDocumentCount: referencePackage.sourceDocumentCount ?? 0,
          requirementCount: referencePackage.requirementCount ?? 0,
          confirmedRequirementCount: referencePackage.confirmedRequirementCount ?? 0
        })
      },
      {
        name: bomArtifactName('finalize_reference_package'),
        description:
          'Finalize or activate a reusable reference package after source documents and structured requirements have been saved and reviewed. Active packages can be reused by later contract processing and BOM matching.',
        schema: finalizeReferencePackageSchema,
        verboseParsingErrors: true
      }
    )

    const reindexReferencePackageTool = defineAgentTool(
      async (input: z.infer<typeof reindexReferencePackageSchema>, config: unknown) => {
        const runtimeContext = readRuntimeContext(config)
        const payload: BomReferenceKnowledgebaseIndexInput = {
          packageId: input.packageId,
          packageCode: input.packageCode,
          packageVersion: input.packageVersion,
          knowledgebaseId: input.knowledgebaseId,
          requirementIds: input.requirementIds,
          statuses: input.statuses as BomReferenceRequirementStatus[] | undefined,
          limit: input.limit,
          indexVersion: input.indexVersion
        }
        const result = await this.referenceLibraryService.reindexReferencePackageToKnowledgebase(payload, scope, {
          knowledgebase,
          xpertId: context.xpertId,
          agentKey: context.agentKey,
          knowledgebaseIds: context.knowledgebaseIds ?? [],
          executionId: runtimeContext.executionId,
          threadId: runtimeContext.threadId
        })
        return JSON.stringify({
          message:
            'Reference package requirements were indexed into the selected knowledgebase for future contract/BOM recall.',
          ...result
        })
      },
      {
        name: bomArtifactName('reindex_reference_package_to_knowledgebase'),
        description:
          'Materialize confirmed/active reference requirements into a selected platform knowledgebase. This deletes old chunks for the package writeKeyPrefix and rewrites one anchored chunk per requirement. Use after package review or requirement changes.',
        schema: reindexReferencePackageSchema,
        verboseParsingErrors: true
      }
    )

    const reportReferencePackageFailureTool = defineAgentTool(
      async (input: z.infer<typeof reportReferencePackageFailureSchema>) => {
        const referencePackage = await this.referenceLibraryService.finalizeReferencePackage(
          {
            packageId: input.packageId,
            packageCode: input.packageCode,
            packageVersion: input.packageVersion,
            status: 'failed',
            active: false,
            reviewComment: input.errorMessage
          },
          scope
        )
        return JSON.stringify({
          message: 'Reference package intake was marked as failed.',
          packageId: referencePackage.id,
          packageCode: referencePackage.packageCode,
          status: referencePackage.status,
          active: referencePackage.active,
          errorMessage: input.errorMessage
        })
      },
      {
        name: bomArtifactName('report_reference_package_failure'),
        description:
          'Mark reference package intake as failed when the Agent cannot read source files, expand archives, extract required evidence, or complete structured requirement persistence.',
        schema: reportReferencePackageFailureSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
      tools: [
        createReferencePackageTool,
        upsertReferenceSourceDocumentTool,
        upsertReferenceRequirementTool,
        finalizeReferencePackageTool,
        reindexReferencePackageTool,
        reportReferencePackageFailureTool
      ]
    }
  }
}

@Injectable()
@AgentMiddlewareStrategy(BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME)
export class BomReferenceLibraryUseMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(private readonly referenceLibraryService: BomReferenceLibraryService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Technical Agreement Library Use',
      zh_Hans: 'BOM 技术协议资料库使用'
    },
    description: {
      en_US:
        'Adds user tools for searching active reusable reference requirements and comparing contract product lines with reference packages.',
      zh_Hans: '提供检索已启用资料库要求、并将合同行与资料包要求比对的业务使用工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_REFERENCE_LIBRARY_USE_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const knowledgebase = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)

    const searchReferenceRequirementsTool = defineAgentTool(
      async (input: z.infer<typeof searchReferenceRequirementsSchema>, config: unknown) => {
        const runtimeContext = readRuntimeContext(config)
        const result = await this.referenceLibraryService.searchReferenceRequirements(
          {
            ...input,
            knowledgebaseGraphStatuses: input.knowledgebaseGraphStatuses as any
          },
          scope,
          {
            knowledgebase,
            requestId: runtimeContext.executionId
          }
        )
        return JSON.stringify({
          message:
            'Reference requirements were searched. Use the returned requirements and anchored evidence to support contract/BOM decisions.',
          ...result
        })
      },
      {
        name: bomArtifactName('search_reference_requirements'),
        description:
          'Search reusable reference requirements by reference package, category, applicability, and source role. Do not ask users for Knowledgebase ids: the target Knowledgebase is resolved from the selected or matched contract reference package. Use packageId/packageCode when available, or customer/project fields so the system can choose an active package. Include query whenever you need Knowledgebase fallback, source-document evidence, original text, tables, drawings, or page-level details; omitting query only lists already structured requirements. Treat confirmed/active structured requirements as the primary source; inspect returned Knowledgebase hits as fallback evidence when structured coverage is incomplete or low-confidence.',
        schema: searchReferenceRequirementsSchema,
        verboseParsingErrors: true
      }
    )

    const compareContractLineWithReferencePackageTool = defineAgentTool(
      async (input: z.infer<typeof compareContractLineWithReferencePackageSchema>, config: unknown) => {
        const runtimeContext = readRuntimeContext(config)
        const result = await this.referenceLibraryService.compareContractLineWithReferencePackage(
          {
            ...input,
            product: normalizeContractProductLineInput(input.product),
            lineNo: input.lineNo == null ? input.product.lineNo : input.lineNo,
            knowledgebaseGraphStatuses: input.knowledgebaseGraphStatuses as any
          },
          scope,
          {
            knowledgebase,
            requestId: runtimeContext.executionId
          }
        )
        return JSON.stringify({
          message:
            'One contract product line was compared with the reusable reference package. Persisted comparison rows should be reviewed in Workbench.',
          ...result
        })
      },
      {
        name: bomArtifactName('compare_contract_line_with_reference_package'),
        description:
          'Compare exactly one parsed contract product line with an active reusable reference package. Do not ask users for Knowledgebase ids: Knowledgebase recall uses the selected reference package binding. Use confirmed/active structured requirements first, then use returned Knowledgebase source hits to supplement evidence or identify gaps. If important reusable requirements are discovered only during fallback search and admin tools are available, save them later as pending requirements with evidence; do not treat them as confirmed rules until reviewed. Returns satisfied/conflict/missing/needs_review comparison rows with evidence.',
        schema: compareContractLineWithReferencePackageSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME,
      tools: [searchReferenceRequirementsTool, compareContractLineWithReferencePackageTool]
    }
  }
}
