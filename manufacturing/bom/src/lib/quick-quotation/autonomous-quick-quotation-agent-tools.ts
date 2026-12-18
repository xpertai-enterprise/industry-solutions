import { createHash } from 'node:crypto'
import type { AgentMiddleware, IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import {
  ArtifactsRuntimeCapability,
  KnowledgebaseRuntimeCapability,
  WorkspaceFilesRuntimeCapability
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  bomArtifactName
} from '../constants'
import { defineAutonomousAgentTool as defineAgentTool } from './define-autonomous-agent-tool'
import type {
  ConfigurationFactDto,
  QuickCostingLineDto,
  QuickCostingSummary,
  QuickQuotationProjectDetailDto,
  QuickQuotationRevisionDto,
  QuickQuotationScope,
  QuickQuotationSourceDocumentDto,
  QuickQuotePbomMatchDto,
  TechnicalBomLineDto
} from './quick-quotation.types'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { QuickQuotationExcelService } from './quick-quotation-excel.service'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import { QuickQuotationSourceUploadService } from './quick-quotation-source-upload.service'
import { SuperBomService } from './super-bom.service'
import {
  createAutonomousQuickQuotationOntologyTools,
  type AutonomousQuickQuotationOntologyToolServices
} from './autonomous-quick-quotation-ontology-tools'

const idSchema = z.string().trim().min(1)
const factValueSchema = z.union([
  z.string().max(4_000),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string().max(1_000)).max(100)
])
const workspacePathSchema = z.string().trim().min(1).max(4_096).refine(
  (value) => !value.toLocaleLowerCase().startsWith('data:') && !/^[A-Za-z0-9+/]{256,}={0,2}$/.test(value),
  { message: 'Pass the attachment workspacePath string, never base64 or a data URL.' }
)
const listCatalogSchema = z.object({
  search: z.string().trim().max(200).optional()
}).strict()
const projectReadSchema = z.object({
  projectId: idSchema,
  section: z.enum(['summary', 'configuration', 'sources', 'pbom', 'technical', 'costing', 'quotation']).default('summary'),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25)
}).strict()
const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(240),
  customerName: z.string().trim().max(240).optional(),
  familyId: idSchema,
  superBomVersionId: idSchema.optional(),
  quantity: z.number().positive().default(1)
}).strict()
const uploadSourceSchema = z.object({
  projectId: idSchema,
  sourceDocumentType: z.enum(['drawing', 'technical_agreement', 'excel', 'image', 'other']),
  filePath: workspacePathSchema.describe('The workspacePath string shown on the current chat attachment.')
}).strict()
const upsertFactSchema = z.object({
  projectId: idSchema,
  key: z.string().trim().min(1).max(160),
  value: factValueSchema
}).strict()
const reviewFactSchema = z.object({
  projectId: idSchema,
  factId: idSchema,
  decision: z.enum(['accept', 'reject', 'override']),
  value: factValueSchema.optional()
}).strict().superRefine((input, context) => {
  if (input.decision === 'override' && input.value === undefined) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'An override value is required.' })
  }
})
const acceptFactsSchema = z.object({
  projectId: idSchema,
  factIds: z.array(idSchema).min(1).max(100)
}).strict()
const projectMutationSchema = z.object({ projectId: idSchema }).strict()
const selectPbomSchema = z.object({
  projectId: idSchema,
  candidateKey: z.string().trim().min(1).max(500)
}).strict()
const technicalRevisionSchema = z.object({ technicalRevisionId: idSchema }).strict()
const costingPreviewSchema = z.object({ projectId: idSchema }).strict()
const costingRevisionSchema = z.object({ costingRevisionId: idSchema }).strict()
const quotationRevisionSchema = z.object({ quotationId: idSchema }).strict()
const exportSchema = z.object({
  projectId: idSchema,
  locale: z.enum(['zh-Hans', 'en-US']).default('zh-Hans')
}).strict()

const CATALOG_RESULT_LIMIT = 100
const CANDIDATE_RESULT_LIMIT = 50
const DIAGNOSTIC_RESULT_LIMIT = 50
const FACT_RESULT_LIMIT = 100
const FEATURE_OPTION_LIMIT = 100
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
// Artifact downloads currently allow generic binary files but not the XLSX MIME.
// Keep the precise MIME on the Workspace file reference used by chat connectors.
const ARTIFACT_BINARY_MIME_TYPE = 'application/octet-stream'

export interface AutonomousQuickQuotationAgentToolServices
  extends AutonomousQuickQuotationOntologyToolServices {
  superBomService: SuperBomService
  projectService: QuickQuotationProjectService
  costingService: QuickQuotationCostingService
  excelService: QuickQuotationExcelService
  sourceUploadService: QuickQuotationSourceUploadService
}

export function createAutonomousQuickQuotationAgentTools(
  services: AutonomousQuickQuotationAgentToolServices,
  scope: QuickQuotationScope,
  context: IAgentMiddlewareContext
): NonNullable<AgentMiddleware['tools']> {
  const listCatalog = defineAgentTool(
    async (input: z.infer<typeof listCatalogSchema>) => {
      const search = input.search?.toLocaleLowerCase()
      const allOptions = (await services.superBomService.listLibrary(scope))
        .filter((family) => family.status === 'active')
        .filter((family) => !search || [family.code, family.name, family.description]
          .some((value) => value?.toLocaleLowerCase().includes(search)))
        .flatMap((family) => family.versions
          .filter((version) => version.status === 'published')
          .map((version) => ({
            familyId: family.id,
            familyCode: family.code,
            familyName: family.name,
            versionId: version.id,
            version: version.version
          })))
      return JSON.stringify({
        code: 'quick_quotation_catalog_loaded',
        options: allOptions.slice(0, CATALOG_RESULT_LIMIT),
        optionCount: allOptions.length,
        truncated: allOptions.length > CATALOG_RESULT_LIMIT,
        nextAction: allOptions.length > CATALOG_RESULT_LIMIT
          ? 'Narrow the catalog with search, then choose exactly one active family and published version.'
          : 'Choose exactly one active family and published version, then create the quotation project.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_list_catalog'),
      description: 'List active product families and published Super BOM versions available for a new Quick Quotation project. Call before project creation unless the exact familyId is already known.',
      schema: listCatalogSchema,
      verboseParsingErrors: true
    }
  )

  const getProject = defineAgentTool(
    async (input: z.infer<typeof projectReadSchema>) => JSON.stringify(
      await readProjectSection(services, scope, input)
    ),
    {
      name: bomArtifactName('auto_quick_quotation_get_project'),
      description: 'Read one bounded section of a Quick Quotation project. Read summary after every mutation; read configuration before reviewing facts, sources while extraction is pending, PBOM before selection, and costing before locking.',
      schema: projectReadSchema,
      verboseParsingErrors: true
    }
  )

  const createProject = defineAgentTool(
    async (input: z.infer<typeof createProjectSchema>) => {
      const project = await services.projectService.createProject(scope, {
        name: input.name,
        customerName: input.customerName,
        familyId: input.familyId,
        superBomVersionId: input.superBomVersionId,
        quantity: input.quantity
      })
      return JSON.stringify({
        code: 'quick_quotation_project_created',
        projectId: project.id,
        projectNo: project.projectNo,
        status: project.status,
        nextAction: 'Upload every customer source attachment, then read the sources and configuration sections.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_create_project'),
      description: 'Create one traceable Quick Quotation project pinned to a published Super BOM version. Call after catalog selection and before uploading sources.',
      schema: createProjectSchema,
      verboseParsingErrors: true
    }
  )

  const uploadSource = defineAgentTool(
    async (input: z.infer<typeof uploadSourceSchema>) => {
      const workspaceFiles = requireWorkspaceFiles(context)
      const runtimeFile = await workspaceFiles.readRuntimeBuffer(input.filePath)
      const xpertId = context.xpertId?.trim()
      if (!xpertId) throw new Error('The current Agent xpertId is required to persist Quick Quotation source files')
      const result = await services.sourceUploadService.uploadAutonomous(
        workspaceFiles,
        {
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          userId: scope.userId,
          workspaceId: context.workspaceId,
          xpertId,
          conversationId: context.conversationId
        },
        input.projectId,
        input.sourceDocumentType,
        {
          buffer: runtimeFile.buffer,
          originalname: runtimeFile.reference.originalName ?? runtimeFile.name,
          mimetype: runtimeFile.mimeType,
          size: runtimeFile.buffer.length
        }
      )
      return JSON.stringify({
        code: 'quick_quotation_source_uploaded',
        projectId: input.projectId,
        sourceId: result.source.id,
        status: result.source.status,
        candidateFacts: result.importedFacts.slice(0, FACT_RESULT_LIMIT).map(factReference),
        candidateFactCount: result.importedFacts.length,
        warnings: result.warnings.slice(0, DIAGNOSTIC_RESULT_LIMIT),
        warningCount: result.warnings.length,
        nextAction: result.source.status === 'processing'
          ? 'Read the sources section until extraction is ready or failed. Use the dedicated source extraction tools when an asynchronous image task invokes this Assistant.'
          : 'Read the configuration section and review every candidate fact.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_upload_source'),
      description: 'Persist one current chat attachment. Pass only its workspacePath string in filePath; never pass the whole attachment object, base64, or a data URL. Call once per file after project creation.',
      schema: uploadSourceSchema,
      verboseParsingErrors: true
    }
  )

  const syncSources = defineAgentTool(
    async (input: z.infer<typeof projectMutationSchema>) => {
      const before = await services.projectService.getProject(scope, input.projectId)
      for (const source of before.sources) {
        if (source.type === 'drawing' && source.drawingDocumentId && source.status === 'processing') {
          await services.projectService.linkAutonomousDrawing(scope, input.projectId, source.drawingDocumentId)
        }
      }
      const project = await services.projectService.getProject(scope, input.projectId)
      const processingSourceCount = project.sources.filter((source) => source.status === 'processing').length
      const failedSources = project.sources
        .filter((source) => source.status === 'failed')
        .map(sourceFailure)
      const candidateFacts = project.facts.filter((fact) => fact.status === 'candidate' || fact.status === 'conflict')
      return JSON.stringify({
        code: 'quick_quotation_sources_synchronized',
        projectId: project.id,
        sourceCounts: sourceStatusCounts(project),
        failedSources: failedSources.slice(0, DIAGNOSTIC_RESULT_LIMIT),
        candidateFacts: candidateFacts.slice(0, FACT_RESULT_LIMIT).map(factReference),
        candidateFactCount: candidateFacts.length,
        nextAction: processingSourceCount
          ? 'A managed extraction task is still running. Its continuation will resume this project automatically.'
          : failedSources.length
            ? 'Stop and report every failed source; do not quote from incomplete evidence.'
            : 'Review all candidate configuration facts, then continue Standard PBOM matching.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_sync_sources'),
      description: 'Synchronize completed drawing extraction results into one Quick Quotation project. Call after uploading sources and from managed extraction continuation tasks before reviewing configuration facts.',
      schema: projectMutationSchema,
      verboseParsingErrors: true
    }
  )

  const upsertFact = defineAgentTool(
    async (input: z.infer<typeof upsertFactSchema>) => {
      const fact = await services.projectService.upsertFact(scope, input.projectId, {
        key: input.key,
        value: input.value,
        sourceType: 'manual',
        sourceReference: context.conversationId ? `conversation:${context.conversationId}` : 'conversation',
        status: 'confirmed'
      })
      return JSON.stringify({
        code: 'quick_quotation_fact_saved',
        projectId: input.projectId,
        fact: factReference(fact),
        nextAction: 'Continue until every required Super BOM feature has one confirmed value.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_upsert_fact'),
      description: 'Save exactly one configuration value explicitly stated by the user in the current conversation. Extracted attachment facts are created by source tools and must be reviewed instead of copied here.',
      schema: upsertFactSchema,
      verboseParsingErrors: true
    }
  )

  const reviewFact = defineAgentTool(
    async (input: z.infer<typeof reviewFactSchema>) => {
      const facts = await services.projectService.reviewConfigurationFact(
        scope,
        input.projectId,
        input.factId,
        { decision: input.decision, value: input.value }
      )
      const fact = facts.find((item) => item.id === input.factId)
      return JSON.stringify({
        code: 'quick_quotation_fact_reviewed',
        projectId: input.projectId,
        decision: input.decision,
        fact: fact ? factReference(fact) : { id: input.factId },
        factCounts: factStatusCounts(facts),
        nextAction: 'Read the configuration section and resolve all required, conflicting, or pending facts before PBOM matching.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_review_fact'),
      description: 'Accept, reject, or override exactly one candidate/conflicting fact after reading its evidence. For override, pass value; otherwise omit value.',
      schema: reviewFactSchema,
      verboseParsingErrors: true
    }
  )

  const acceptFacts = defineAgentTool(
    async (input: z.infer<typeof acceptFactsSchema>) => {
      const facts = await services.projectService.acceptConfigurationFacts(scope, input.projectId, input.factIds)
      return JSON.stringify({
        code: 'quick_quotation_facts_accepted',
        projectId: input.projectId,
        acceptedFactIds: input.factIds,
        factCounts: factStatusCounts(facts),
        nextAction: 'Confirm that all required features are resolved, then match Standard PBOM candidates.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_accept_facts'),
      description: 'Accept 1-100 non-conflicting candidate facts in one audited decision. Pass at most one candidate per feature key and only after verifying each source evidence.',
      schema: acceptFactsSchema,
      verboseParsingErrors: true
    }
  )

  const matchPbom = defineAgentTool(
    async (input: z.infer<typeof projectMutationSchema>) => {
      const project = await services.projectService.matchPbomCandidates(scope, input.projectId, {
        knowledgebase: context.runtime.capabilities?.get(KnowledgebaseRuntimeCapability)
      })
      return JSON.stringify({
        code: 'quick_quotation_pbom_matched',
        projectId: project.id,
        status: project.status,
        match: compactPbomMatch(project.pbomMatch),
        nextAction: 'Select one eligible candidate with local detail. In automatic mode choose the highest-ranked eligible candidate and record the decision reason.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_match_pbom_candidates'),
      description: 'Run governed Standard PBOM matching. All required product features must already be confirmed and conflicts resolved.',
      schema: projectMutationSchema,
      verboseParsingErrors: true
    }
  )

  const selectPbom = defineAgentTool(
    async (input: z.infer<typeof selectPbomSchema>) => {
      const project = await services.projectService.selectPbomCandidate(scope, input.projectId, {
        candidateKey: input.candidateKey
      })
      return JSON.stringify({
        code: 'quick_quotation_pbom_selected',
        projectId: project.id,
        matchId: project.currentPbomMatchId,
        candidateKey: project.selectedPbomCandidateKey,
        rootId: project.selectedPbomRootId,
        nextAction: 'Generate the technical BOM from this selected candidate.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_select_pbom_candidate'),
      description: 'Select exactly one eligible Standard PBOM candidate from the current match. Automatic mode may choose the highest-ranked eligible candidate; never select an ineligible or detail-unavailable candidate.',
      schema: selectPbomSchema,
      verboseParsingErrors: true
    }
  )

  const generateTechnicalBom = defineAgentTool(
    async (input: z.infer<typeof projectMutationSchema>) => {
      const revision = await services.projectService.generateTechnicalBom(scope, input.projectId)
      return JSON.stringify(technicalRevisionResult('quick_quotation_technical_bom_generated', revision, 'Validate the technical BOM and inspect every blocking issue before locking.'))
    },
    {
      name: bomArtifactName('auto_quick_quotation_generate_technical_bom'),
      description: 'Generate a traceable draft technical BOM after selecting an eligible Standard PBOM candidate.',
      schema: projectMutationSchema,
      verboseParsingErrors: true
    }
  )

  const validateTechnicalBom = defineAgentTool(
    async (input: z.infer<typeof technicalRevisionSchema>) => {
      const revision = await services.projectService.validateTechnicalBom(scope, input.technicalRevisionId)
      return JSON.stringify(technicalRevisionResult('quick_quotation_technical_bom_validated', revision, revision.status === 'validated' ? 'Lock the validated technical BOM.' : 'Resolve every error before locking.'))
    },
    {
      name: bomArtifactName('auto_quick_quotation_validate_technical_bom'),
      description: 'Validate the current draft technical BOM. Continue to locking only when status is validated and no error-severity issue remains.',
      schema: technicalRevisionSchema,
      verboseParsingErrors: true
    }
  )

  const lockTechnicalBom = defineAgentTool(
    async (input: z.infer<typeof technicalRevisionSchema>) => {
      const revision = await services.projectService.lockTechnicalBom(scope, input.technicalRevisionId)
      return JSON.stringify(technicalRevisionResult('quick_quotation_technical_bom_locked', revision, 'Preview costing prices for this locked revision.'))
    },
    {
      name: bomArtifactName('auto_quick_quotation_lock_technical_bom'),
      description: 'Validate and irreversibly lock one technical BOM revision. Call only after inspecting validation results; later changes require an adjustment revision.',
      schema: technicalRevisionSchema,
      verboseParsingErrors: true
    }
  )

  const previewCosting = defineAgentTool(
    async (input: z.infer<typeof costingPreviewSchema>) => {
      const preview = await services.costingService.previewCostingRevision(scope, input.projectId, {})
      const unpricedLines = preview.lines
        .filter((line) => line.effectiveUnitPrice === undefined)
        .slice(0, 50)
        .map((line) => ({
          lineId: line.technicalBomLineId,
          materialNo: line.materialNo,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit
        }))
      return JSON.stringify({
        code: 'quick_quotation_costing_previewed',
        projectId: input.projectId,
        technicalBomRevisionId: preview.technicalBomRevisionId,
        summary: compactCostingSummary(preview.summary, preview.assumptions.currency),
        unpricedLines,
        nextAction: preview.summary.unpricedLineCount
          ? 'Update the governed material price list; never invent prices in Agent input.'
          : 'Create a costing revision from this governed preview.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_preview_costing'),
      description: 'Preview governed price-list matches for the locked technical BOM. Pass only projectId. This read-only tool must run before costing creation; unpriced lines block the workflow.',
      schema: costingPreviewSchema,
      verboseParsingErrors: true
    }
  )

  const createCosting = defineAgentTool(
    async (input: z.infer<typeof projectMutationSchema>) => {
      const costing = await services.costingService.createCostingRevision(scope, input.projectId, {})
      return JSON.stringify({
        code: 'quick_quotation_costing_created',
        projectId: input.projectId,
        costingRevisionId: costing.id,
        status: costing.status,
        summary: compactCostingSummary(costing.summary, costing.assumptions.currency),
        nextAction: costing.summary.unpricedLineCount
          ? 'Resolve all unpriced material lines and create a new costing revision.'
          : 'Lock the validated costing revision.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_create_costing'),
      description: 'Create one costing revision from the current locked technical BOM using governed defaults and price lists. Pass only projectId after a successful preview.',
      schema: projectMutationSchema,
      verboseParsingErrors: true
    }
  )

  const lockCosting = defineAgentTool(
    async (input: z.infer<typeof costingRevisionSchema>) => {
      const costing = await services.costingService.lockCostingRevision(scope, input.costingRevisionId)
      return JSON.stringify({
        code: 'quick_quotation_costing_locked',
        projectId: costing.projectId,
        costingRevisionId: costing.id,
        status: costing.status,
        summary: compactCostingSummary(costing.summary, costing.assumptions.currency),
        nextAction: 'Create a quotation revision from this locked costing revision.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_lock_costing'),
      description: 'Irreversibly lock a validated costing revision. Every material line must already be priced.',
      schema: costingRevisionSchema,
      verboseParsingErrors: true
    }
  )

  const createQuotation = defineAgentTool(
    async (input: z.infer<typeof projectMutationSchema>) => {
      const quotation = await services.costingService.createQuotationRevision(scope, input.projectId, {})
      return JSON.stringify({
        code: 'quick_quotation_revision_created',
        projectId: quotation.projectId,
        quotationId: quotation.id,
        quotationNo: quotation.quotationNo,
        status: quotation.status,
        currency: quotation.currency,
        total: quotation.total,
        validUntil: quotation.validUntil,
        nextAction: 'Verify the quotation totals and then lock it as the official output.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_create_quotation'),
      description: 'Create one priced quotation revision from current locked costing using the project customer and default validity. Pass only projectId.',
      schema: projectMutationSchema,
      verboseParsingErrors: true
    }
  )

  const lockQuotation = defineAgentTool(
    async (input: z.infer<typeof quotationRevisionSchema>) => {
      const quotation = await services.costingService.lockQuotationRevision(scope, input.quotationId)
      return JSON.stringify({
        code: 'quick_quotation_revision_locked',
        projectId: quotation.projectId,
        quotationId: quotation.id,
        quotationNo: quotation.quotationNo,
        status: quotation.status,
        currency: quotation.currency,
        total: quotation.total,
        lockedAt: quotation.lockedAt,
        nextAction: 'Export the locked Quick Quotation Excel workbook.'
      })
    },
    {
      name: bomArtifactName('auto_quick_quotation_lock_quotation'),
      description: 'Irreversibly lock a priced quotation revision as the official deliverable.',
      schema: quotationRevisionSchema,
      verboseParsingErrors: true
    }
  )

  const exportExcel = defineAgentTool(
    async (input: z.infer<typeof exportSchema>) => {
      const chain = await services.costingService.requireLockedQuotationExportChain(scope, input.projectId)
      const workspaceFiles = requireWorkspaceFiles(context)
      const artifacts = requireArtifacts(context)
      const created = await services.excelService.exportProjectWorkbook(scope, input.projectId, input.locale)
      const written = await workspaceFiles.writeRuntimeBuffer({
        buffer: created.buffer,
        originalName: created.fileName,
        fileName: created.fileName,
        folder: `files/quick-quotation/${input.projectId}/exports`,
        mimeType: XLSX_MIME_TYPE,
        metadata: { plugin: 'bom', workflow: 'quick-quotation', projectId: input.projectId, kind: 'official-quotation' }
      })
      const sha256 = createHash('sha256').update(created.buffer).digest('hex')
      const artifact = await artifacts.createArtifact({
        source: {
          pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
          resourceType: 'quick_quotation_excel',
          resourceId: input.projectId,
          checksum: chain.quotation.id
        },
        kind: 'file',
        title: created.fileName,
        description: 'Official locked Quick Quotation Excel workbook.',
        metadata: { workflow: 'quick-quotation', projectId: input.projectId }
      })
      const version = await artifacts.ensureArtifactVersion({
        artifactId: artifact.id,
        idempotencyKey: `${chain.quotation.id}:${input.locale}:${sha256}`,
        sourceVersionId: chain.quotation.id,
        checksum: sha256,
        workspaceFileRef: written.reference,
        mimeType: ARTIFACT_BINARY_MIME_TYPE,
        fileName: created.fileName,
        title: created.fileName,
        size: created.buffer.length,
        sha256,
        metadata: { quotationId: chain.quotation.id, locale: input.locale, originalMimeType: XLSX_MIME_TYPE }
      })
      const share = await artifacts.ensureArtifactShare({
        artifactId: artifact.id,
        artifactVersionId: version.version.id,
        shareKey: `official-download-${version.version.id}`,
        versionMode: 'version',
        access: { mode: 'owner_only' },
        presentation: { disposition: 'attachment', allowDownload: true },
        metadata: { workflow: 'quick-quotation', projectId: input.projectId }
      })
      const content = JSON.stringify({
        code: 'quick_quotation_excel_exported',
        projectId: input.projectId,
        download: {
          url: share.link.publicUrl,
          fileName: created.fileName
        },
        file: written.reference,
        nextAction: 'Reply with download.url as a Markdown link. If the active chat connector has a send-file tool, also pass it this exact file reference.'
      })
      return [content, {
        files: [{
          fileName: created.fileName,
          filePath: written.reference.filePath,
          fileUrl: share.link.publicUrl,
          mimeType: written.mimeType ?? XLSX_MIME_TYPE,
          extension: 'xlsx',
          fileRef: written.reference,
          artifactId: artifact.id,
          artifactVersionId: version.version.id
        }]
      }]
    },
    {
      name: bomArtifactName('auto_quick_quotation_export_excel'),
      description: 'Export only the current fully locked Quick Quotation as an Excel workbook. Returns a governed download URL plus a portable file reference for connector delivery.',
      schema: exportSchema,
      responseFormat: 'content_and_artifact',
      verboseParsingErrors: true
    }
  )

  const ontologyTools = createAutonomousQuickQuotationOntologyTools(services, scope)
  const tools = [
    listCatalog,
    getProject,
    ...ontologyTools.slice(0, 3),
    createProject,
    uploadSource,
    syncSources,
    upsertFact,
    reviewFact,
    acceptFacts,
    matchPbom,
    selectPbom,
    generateTechnicalBom,
    validateTechnicalBom,
    lockTechnicalBom,
    previewCosting,
    createCosting,
    lockCosting,
    ...ontologyTools.slice(3),
    createQuotation,
    lockQuotation,
    exportExcel
  ]
  assertToolContract(tools)
  return tools
}

async function readProjectSection(
  services: AutonomousQuickQuotationAgentToolServices,
  scope: QuickQuotationScope,
  input: z.infer<typeof projectReadSchema>
) {
  const project = await services.projectService.getProject(scope, input.projectId)
  if (input.section === 'summary') return projectSummary(project)
  if (input.section === 'configuration') {
    const items = project.features.map((feature) => {
      const facts = project.facts.filter((fact) => fact.key === feature.key)
      return {
        key: feature.key,
        name: feature.name,
        valueType: feature.valueType,
        required: feature.required || feature.matchPolicy.requiredForMatch,
        options: feature.options.slice(0, FEATURE_OPTION_LIMIT).map((option) => ({ label: option.label, value: option.value })),
        optionCount: feature.options.length,
        facts: facts.slice(0, DIAGNOSTIC_RESULT_LIMIT).map(factContext),
        factCount: facts.length
      }
    })
    return sectionPage(project, input, items)
  }
  if (input.section === 'sources') return sectionPage(project, input, project.sources.map(sourceSummary))
  if (input.section === 'pbom') {
    return {
      code: 'quick_quotation_project_pbom_loaded',
      projectId: project.id,
      status: project.status,
      match: compactPbomMatch(project.pbomMatch)
    }
  }
  if (input.section === 'technical') {
    const revision = project.technicalBom
    return {
      code: 'quick_quotation_project_technical_loaded',
      projectId: project.id,
      technicalBom: revision ? {
        id: revision.id,
        revisionNo: revision.revisionNo,
        status: revision.status,
        lineCount: revision.lineCount,
        issueCount: revision.validationIssues.length,
        issues: revision.validationIssues.slice(0, DIAGNOSTIC_RESULT_LIMIT),
        lines: pageItems((revision.lines ?? []).map(technicalLineSummary), input.page, input.pageSize)
      } : undefined
    }
  }
  if (input.section === 'costing') {
    const costing = project.currentCostingRevisionId
      ? await services.costingService.getCostingRevision(scope, project.currentCostingRevisionId, true)
      : undefined
    return {
      code: 'quick_quotation_project_costing_loaded',
      projectId: project.id,
      costing: costing ? {
        id: costing.id,
        technicalBomRevisionId: costing.technicalBomRevisionId,
        status: costing.status,
        summary: compactCostingSummary(costing.summary, costing.assumptions.currency),
        lines: pageItems((costing.lines ?? []).map(costingLineSummary), input.page, input.pageSize)
      } : undefined
    }
  }
  const quotation = project.currentQuotationRevisionId
    ? await services.costingService.getQuotationRevision(scope, project.currentQuotationRevisionId)
    : undefined
  return {
    code: 'quick_quotation_project_quotation_loaded',
    projectId: project.id,
    quotation: quotation ? compactQuotation(quotation) : undefined
  }
}

function projectSummary(project: QuickQuotationProjectDetailDto) {
  const requiredFeatures = project.features.filter((feature) => feature.required || feature.matchPolicy.requiredForMatch)
  const confirmedKeys = new Set(project.facts.filter((fact) => fact.status === 'confirmed').map((fact) => fact.key))
  const missingRequiredFeatures = requiredFeatures.filter((feature) => !confirmedKeys.has(feature.key)).map((feature) => ({
    key: feature.key,
    name: feature.name
  }))
  const conflictingFactKeys = [...new Set(project.facts
    .filter((fact) => fact.status === 'conflict')
    .map((fact) => fact.key))]
  const failedSources = project.sources.filter((source) => source.status === 'failed').map(sourceFailure)
  const technicalErrors = project.technicalBom?.validationIssues.filter((issue) => issue.severity === 'error') ?? []
  return {
    code: 'quick_quotation_project_summary_loaded',
    project: {
      id: project.id,
      projectNo: project.projectNo,
      name: project.name,
      customerName: project.customerName,
      status: project.status,
      quantity: project.quantity,
      familyId: project.familyId,
      superBomVersionId: project.superBomVersionId,
      currentPbomMatchId: project.currentPbomMatchId,
      selectedPbomCandidateKey: project.selectedPbomCandidateKey,
      currentTechnicalRevisionId: project.currentTechnicalRevisionId,
      currentCostingRevisionId: project.currentCostingRevisionId,
      currentQuotationRevisionId: project.currentQuotationRevisionId
    },
    counts: {
      features: project.features.length,
      facts: project.facts.length,
      pendingFacts: project.facts.filter((fact) => fact.status === 'candidate' || fact.status === 'conflict').length,
      sources: project.sources.length,
      processingSources: project.sources.filter((source) => source.status === 'processing').length,
      failedSources: project.sources.filter((source) => source.status === 'failed').length,
      pbomCandidates: project.pbomMatch?.candidates.length ?? 0,
      technicalBomLines: project.technicalBom?.lineCount ?? 0
    },
    blockingDiagnostics: {
      missingRequiredFeatures: missingRequiredFeatures.slice(0, DIAGNOSTIC_RESULT_LIMIT),
      missingRequiredFeatureCount: missingRequiredFeatures.length,
      conflictingFactKeys: conflictingFactKeys.slice(0, DIAGNOSTIC_RESULT_LIMIT),
      conflictingFactCount: conflictingFactKeys.length,
      failedSources: failedSources.slice(0, DIAGNOSTIC_RESULT_LIMIT),
      technicalErrors: technicalErrors.slice(0, DIAGNOSTIC_RESULT_LIMIT),
      technicalErrorCount: technicalErrors.length
    }
  }
}

function sectionPage<T>(
  project: QuickQuotationProjectDetailDto,
  input: z.infer<typeof projectReadSchema>,
  items: T[]
) {
  return {
    code: `quick_quotation_project_${input.section}_loaded`,
    projectId: project.id,
    status: project.status,
    section: input.section,
    ...pageItems(items, input.page, input.pageSize)
  }
}

function pageItems<T>(items: T[], page: number, pageSize: number) {
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
}

function factContext(fact: ConfigurationFactDto) {
  return {
    id: fact.id,
    value: fact.value,
    sourceType: fact.sourceType,
    sourceReference: fact.sourceReference,
    status: fact.status,
    confidence: fact.confidence,
    evidence: fact.evidence ? {
      documentId: fact.evidence.documentId,
      page: fact.evidence.page,
      evidenceText: fact.evidence.evidenceText
    } : undefined
  }
}

function factReference(fact: ConfigurationFactDto) {
  return { id: fact.id, key: fact.key, value: fact.value, status: fact.status }
}

function factStatusCounts(facts: ConfigurationFactDto[]) {
  return {
    confirmed: facts.filter((fact) => fact.status === 'confirmed').length,
    candidate: facts.filter((fact) => fact.status === 'candidate').length,
    conflict: facts.filter((fact) => fact.status === 'conflict').length,
    rejected: facts.filter((fact) => fact.status === 'rejected').length
  }
}

function sourceSummary(source: QuickQuotationSourceDocumentDto) {
  return {
    id: source.id,
    type: source.type,
    name: source.name,
    status: source.status,
    errorCode: source.errorCode,
    errorMessage: source.errorMessage
  }
}

function sourceFailure(source: QuickQuotationSourceDocumentDto) {
  return {
    sourceId: source.id,
    name: source.name,
    errorCode: source.errorCode,
    errorMessage: source.errorMessage
  }
}

function sourceStatusCounts(project: QuickQuotationProjectDetailDto) {
  return {
    ready: project.sources.filter((source) => source.status === 'ready').length,
    processing: project.sources.filter((source) => source.status === 'processing').length,
    failed: project.sources.filter((source) => source.status === 'failed').length
  }
}

function compactPbomMatch(match: QuickQuotePbomMatchDto | undefined) {
  if (!match) return undefined
  return {
    runId: match.runId,
    matchId: match.matchId,
    status: match.status,
    selectedCandidateKey: match.selectedCandidateKey,
    warnings: match.warnings.slice(0, DIAGNOSTIC_RESULT_LIMIT),
    warningCount: match.warnings.length,
    candidateCount: match.candidates.length,
    candidates: match.candidates.slice(0, CANDIDATE_RESULT_LIMIT).map((candidate) => ({
      rank: candidate.rank,
      candidateKey: candidate.candidateKey,
      rootId: candidate.localRootId,
      itemNumber: candidate.itemNumber,
      name: candidate.name,
      score: candidate.score,
      eligible: candidate.eligible,
      detailAvailable: candidate.detailAvailable,
      differenceCount: candidate.differenceCount,
      disqualificationReasons: candidate.disqualificationReasons.slice(0, DIAGNOSTIC_RESULT_LIMIT),
      missingRoleKeys: candidate.roleCoverage.missingRoleKeys.slice(0, DIAGNOSTIC_RESULT_LIMIT)
    }))
  }
}

function technicalLineSummary(line: TechnicalBomLineDto) {
  return {
    id: line.id,
    lineKey: line.lineKey,
    parentLineKey: line.parentLineKey,
    materialNo: line.materialNo,
    description: line.description,
    specification: line.specification,
    quantity: line.quantity,
    unit: line.unit,
    status: line.status,
    roleKey: line.sourceRoleKey,
    projectionStatus: line.projectionStatus
  }
}

function costingLineSummary(line: QuickCostingLineDto) {
  return {
    id: line.id,
    materialNo: line.materialNo,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    totalCost: line.totalCost,
    pricingStatus: line.pricingStatus
  }
}

function compactCostingSummary(summary: QuickCostingSummary, currency: string) {
  return {
    currency,
    materialCost: summary.materialCost,
    manufacturingCost: summary.manufacturingCost,
    salesCost: summary.salesCost,
    taxAmount: summary.taxAmount,
    total: summary.total,
    grossMarginRate: summary.grossMarginRate,
    unpricedLineCount: summary.unpricedLineCount
  }
}

function compactQuotation(quotation: QuickQuotationRevisionDto) {
  return {
    id: quotation.id,
    costingRevisionId: quotation.costingRevisionId,
    quotationNo: quotation.quotationNo,
    status: quotation.status,
    customerName: quotation.customerName,
    validUntil: quotation.validUntil,
    currency: quotation.currency,
    amount: quotation.amount,
    taxAmount: quotation.taxAmount,
    total: quotation.total,
    lockedAt: quotation.lockedAt
  }
}

function technicalRevisionResult(
  code: string,
  revision: Awaited<ReturnType<QuickQuotationProjectService['getTechnicalRevision']>>,
  nextAction: string
) {
  return {
    code,
    projectId: revision.projectId,
    technicalRevisionId: revision.id,
    status: revision.status,
    lineCount: revision.lineCount,
    issueCount: revision.validationIssues.length,
    blockingIssues: revision.validationIssues.filter((issue) => issue.severity === 'error').slice(0, 50),
    warningCount: revision.validationIssues.filter((issue) => issue.severity === 'warning').length,
    nextAction
  }
}

function requireWorkspaceFiles(context: IAgentMiddlewareContext) {
  const capabilities = context.runtime.capabilities
  if (!capabilities) throw new Error('Agent runtime capabilities are unavailable')
  return capabilities.require(WorkspaceFilesRuntimeCapability)
}

function requireArtifacts(context: IAgentMiddlewareContext) {
  const capabilities = context.runtime.capabilities
  if (!capabilities) throw new Error('Agent runtime capabilities are unavailable')
  return capabilities.require(ArtifactsRuntimeCapability)
}

function assertToolContract(tools: NonNullable<AgentMiddleware['tools']>) {
  const names = tools.map((tool) => tool.name)
  const expected = [...BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES]
  if (names.length !== expected.length || expected.some((name, index) => names[index] !== name)) {
    throw new Error('Quick Quotation Agent tool registration does not match the declared capability contract')
  }
}
