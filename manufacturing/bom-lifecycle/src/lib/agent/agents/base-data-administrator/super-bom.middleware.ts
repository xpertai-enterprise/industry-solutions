import { superBomFeatureDefinitionSchema, superBomFeatureAssignmentSchema, superBomObjectClassSchema, superBomComponentRoleSchema } from '../../../domain/super-bom-characteristics'
import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { type TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  KnowledgebaseDocumentsRuntimeCapability,
  KnowledgebaseRuntimeCapability,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type KnowledgebaseDocument,
  type KnowledgebaseDocumentRecord,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { FourLayerKnowledgeService } from '../../../application/capabilities/knowledge/four-layer-knowledge.service'
import { SuperBomManifestService } from '../../../application/capabilities/master-data/super-bom-manifest.service'
import { SuperBomService } from '../../../application/capabilities/master-data/super-bom.service'
import {
  BOM_SUPER_BOM_FEATURE,
  BOM_SUPER_BOM_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_TOOL_NAMES
} from '../../../constants'
import {
  superBomFeatureBindingSchema,
  superBomNodeSchema,
  superBomRequirementCategorySchema,
  superBomRuleSchema,
  superBomSourceEvidenceSchema
} from '../../../domain/super-bom-model'
import { defineAgentTool } from '../../core/define-agent-tool'
import {
  createDrawingRuleTrialCompletionTool,
  SUPER_BOM_DRAWING_TRIAL_TOOL_NAME
} from '../../core/drawing-rule-trial-tool'
import {
  changeSummarySchema,
  confirmedSchema,
  connectedKnowledgebaseIds,
  masterDataToolFields,
  requireWorkspaceId,
  scopeFromMiddlewareContext,
  withMasterDataProgress
} from '../../core/master-data-middleware.helpers'
import { SUPER_BOM_ICON } from '../../core/middleware-icons'

const versionId = z.string().uuid()
const expectedRevision = z.number().int().positive()
const noInputSchema = z.object({}).strict()
const draftMutationShape = { versionId, expectedRevision, changeSummary: changeSummarySchema }
const sourceDocumentListSchema = z.object({
  layer: z.enum(['source', 'domain']).default('source'),
  page: z.number().int().min(1).max(10_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(30),
  search: z.string().trim().max(240).optional()
}).strict()
const evidenceSearchSchema = z.object({
  knowledgebaseId: z.string().trim().min(1).max(200),
  knowledgeDocumentId: z.string().trim().min(1).max(200),
  query: z.string().trim().min(2).max(1_000),
  k: z.number().int().min(1).max(20).default(8)
}).strict()
const visualReviewSchema = evidenceSearchSchema.extend({
  pages: z.array(z.number().int().positive().max(20_000)).max(20).optional(),
  chunkIds: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  maxImages: z.number().int().min(1).max(8).default(4)
}).strict()
const sourceFailureSchema = z.object({
  knowledgebaseId: z.string().trim().min(1).max(200),
  knowledgeDocumentId: z.string().trim().min(1).max(200),
  errorCode: z.string().trim().min(1).max(80),
  errorMessage: z.string().trim().min(1).max(2_000),
  retryable: z.boolean().default(false)
}).strict()
const versionSummarySchema = z.object({ versionId }).strict()
const listItemsSchema = z.object({
  versionId,
  itemType: z.enum(['evidence', 'category', 'definition', 'assignment', 'object_class', 'component_role', 'binding', 'node', 'rule']),
  page: z.number().int().min(1).max(10_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(30)
}).strict()
const createFamilySchema = z.object({
  code: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(240),
  description: z.string().trim().max(2_000).optional(),
  changeSummary: changeSummarySchema
}).strict()
const updateFamilySchema = z.object({
  familyId: z.string().uuid(),
  name: z.string().trim().min(1).max(240),
  description: z.string().trim().max(2_000).optional(),
  changeSummary: changeSummarySchema
}).strict()
const createDraftSchema = z.object({
  familyId: z.string().uuid(),
  upgrade: z.enum(['minor', 'major']).default('minor'),
  baseVersionId: z.string().uuid().optional(),
  changeSummary: changeSummarySchema
}).strict()
const registerEvidenceSchema = z.object({ ...draftMutationShape, evidence: superBomSourceEvidenceSchema }).strict()
const upsertCategorySchema = z.object({ ...draftMutationShape, category: superBomRequirementCategorySchema }).strict()
const upsertDefinitionSchema = z.object({ ...draftMutationShape, definition: superBomFeatureDefinitionSchema }).strict()
const upsertAssignmentSchema = z.object({ ...draftMutationShape, assignment: superBomFeatureAssignmentSchema }).strict()
const upsertObjectClassSchema = z.object({ ...draftMutationShape, objectClass: superBomObjectClassSchema }).strict()
const upsertComponentRoleSchema = z.object({ ...draftMutationShape, componentRole: superBomComponentRoleSchema }).strict()
const upsertBindingSchema = z.object({ ...draftMutationShape, binding: superBomFeatureBindingSchema }).strict()
const upsertNodeSchema = z.object({ ...draftMutationShape, node: superBomNodeSchema }).strict()
const upsertRuleSchema = z.object({ ...draftMutationShape, rule: superBomRuleSchema }).strict()
const removeItemSchema = z.object({
  ...draftMutationShape,
  itemType: z.enum(['evidence', 'category', 'definition', 'assignment', 'object_class', 'component_role', 'binding', 'node', 'rule']),
  itemKey: z.string().trim().min(1).max(500)
}).strict()
const yamlManifestSchema = z.object({
  mode: z.enum(['create', 'replace_draft']),
  manifestYaml: z.string().min(1).max(512 * 1024),
  targetVersionId: versionId.optional(),
  expectedRevision: expectedRevision.optional(),
  changeSummary: changeSummarySchema
}).strict()
const publishSchema = z.object({ ...draftMutationShape, confirmed: confirmedSchema }).strict()
const familyStatusSchema = z.object({
  familyId: z.string().uuid(),
  status: z.enum(['active', 'inactive']),
  confirmed: confirmedSchema,
  changeSummary: changeSummarySchema
}).strict()
const deleteDraftSchema = z.object({ ...draftMutationShape, confirmed: confirmedSchema }).strict()
@Injectable()
@AgentMiddlewareStrategy(BOM_SUPER_BOM_MIDDLEWARE_NAME)
export class SuperBomMiddleware implements IAgentMiddlewareStrategy {
  constructor(
    private readonly superBom: SuperBomService,
    private readonly manifests: SuperBomManifestService,
    private readonly knowledge: FourLayerKnowledgeService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_SUPER_BOM_MIDDLEWARE_NAME,
    label: { en_US: 'Super BOM', zh_Hans: '超级 BOM' },
    description: { en_US: 'Evidence-driven, revision-safe tools for Super BOM family and draft maintenance.', zh_Hans: '基于受控文档证据、逐项写入和修订校验维护超级 BOM 草稿。' },
    icon: SUPER_BOM_ICON,
    features: [BOM_SUPER_BOM_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_SUPER_BOM_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromMiddlewareContext(context)
    const fields = (name: typeof BOM_SUPER_BOM_TOOL_NAMES[number], description: string, schema: z.ZodTypeAny) => masterDataToolFields(name, description, schema)
    const tools: NonNullable<AgentMiddleware['tools']> = [
      createDrawingRuleTrialCompletionTool(context, SUPER_BOM_DRAWING_TRIAL_TOOL_NAME),
      defineAgentTool(async (input: z.infer<typeof sourceDocumentListSchema>) => {
        const knowledgebaseId = await this.requireManagedKnowledgebase(context, input.layer)
        const api = context.runtime?.capabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
        if (!api) throw new Error('KnowledgeDocument 运行时能力不可用')
        const result = await api.listDocuments({ knowledgebaseId, page: input.page, pageSize: input.pageSize, search: input.search, includeFolders: false })
        return JSON.stringify({
          layer: input.layer,
          knowledgebaseId,
          documents: result.documents.map((document) => compactDocument(document)),
          total: result.total,
          page: result.page,
          pageSize: result.pageSize
        })
      }, fields('super_bom_list_source_documents', 'List compact metadata for governed Source or Domain KnowledgeDocuments that may support Super BOM modeling.', sourceDocumentListSchema)),
      defineAgentTool(async (input: z.infer<typeof evidenceSearchSchema>) => {
        await this.assertManagedDocument(context, input.knowledgebaseId, input.knowledgeDocumentId)
        const runtime = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)
        if (!runtime) throw new Error('Xpert 知识检索能力不可用')
        const raw = await runtime.search({
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          knowledgebaseIds: [input.knowledgebaseId],
          query: input.query,
          k: input.k,
          filter: exactDocumentFilter(input.knowledgeDocumentId),
          retrieval: { mode: 'hybrid' },
          source: 'super_bom_search_source_evidence',
          requestId: `${input.knowledgeDocumentId}:${createHash('sha256').update(input.query).digest('hex').slice(0, 16)}`
        })
        const result = normalizeSearchResult(raw)
        const hits = result.documents.filter((document) => documentId(document) === input.knowledgeDocumentId).slice(0, input.k).map((document) => compactEvidenceHit(document, input))
        return JSON.stringify({ knowledgebaseId: input.knowledgebaseId, knowledgeDocumentId: input.knowledgeDocumentId, hits, hitCount: hits.length, diagnosticCount: result.diagnostics.length })
      }, fields('super_bom_search_source_evidence', 'Search text chunks inside exactly one governed KnowledgeDocument. Returned anchors may be registered as model evidence; no hit means no value may be inferred.', evidenceSearchSchema)),
      defineAgentTool(async (input: z.infer<typeof visualReviewSchema>) => {
        await this.assertManagedDocument(context, input.knowledgebaseId, input.knowledgeDocumentId)
        const runtime = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)
        if (!runtime) throw new Error('Xpert 知识检索能力不可用')
        const result = normalizeSearchResult(await runtime.search({
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          knowledgebaseIds: [input.knowledgebaseId],
          query: input.query,
          k: Math.max(input.k, input.maxImages),
          filter: exactDocumentFilter(input.knowledgeDocumentId),
          retrieval: { mode: 'hybrid' },
          source: 'super_bom_prepare_visual_review',
          requestId: `${input.knowledgeDocumentId}:visual:${Date.now()}`
        }))
        const pages = new Set(input.pages ?? [])
        const chunks = new Set(input.chunkIds ?? [])
        const assets = result.documents
          .filter((document) => documentId(document) === input.knowledgeDocumentId)
          .filter((document) => !pages.size && !chunks.size || pages.has(pageNumber(document.metadata) ?? -1) || chunks.has(chunkId(document.metadata) ?? ''))
          .flatMap(visualAssets)
          .slice(0, input.maxImages)
        return JSON.stringify({ knowledgebaseId: input.knowledgebaseId, knowledgeDocumentId: input.knowledgeDocumentId, assets, assetCount: assets.length, diagnosticCount: result.diagnostics.length })
      }, fields('super_bom_prepare_visual_review', 'Prepare bounded image references from one exact governed drawing or image document for host visual inspection. Preserve returned page, chunk and block anchors.', visualReviewSchema)),
      defineAgentTool(async (input: z.infer<typeof sourceFailureSchema>) => JSON.stringify({
        status: 'reported',
        ...input,
        nextAction: input.retryable ? '修复文档处理后重试定向检索。' : '保持相关模型项缺失，并交由基础数据管理员人工处理。'
      }), fields('super_bom_report_source_failure', 'Report an unreadable, unprocessed or incomplete source instead of silently inventing or skipping model facts.', sourceFailureSchema)),
      defineAgentTool(async () => JSON.stringify({ families: await this.superBom.listLibrary(scope) }), fields('super_bom_list_library', 'List Super BOM product families and compact version summaries.', noInputSchema)),
      defineAgentTool(async (input: z.infer<typeof versionSummarySchema>) => JSON.stringify(await this.superBom.getVersionSummary(scope, input.versionId)), fields('super_bom_get_version_summary', 'Read one compact version summary with evidence coverage and publication blockers.', versionSummarySchema)),
      defineAgentTool(async (input: z.infer<typeof listItemsSchema>) => JSON.stringify(await this.superBom.listItems(scope, input)), fields('super_bom_list_items', 'Page through one model section without returning the complete Super BOM model.', listItemsSchema)),
      defineAgentTool(async (input: z.infer<typeof createFamilySchema>) => JSON.stringify(await this.superBom.createFamily(scope, input)), fields('super_bom_create_family', 'Create one Super BOM product family together with its first 1.0 draft; use the returned version for import and editing. Product facts must come from governed sources or explicit user input.', createFamilySchema)),
      defineAgentTool(async (input: z.infer<typeof updateFamilySchema>) => JSON.stringify(await this.superBom.updateFamily(scope, input.familyId, input)), fields('super_bom_update_family', 'Update product-family display metadata without changing a published model.', updateFamilySchema)),
      defineAgentTool(async (input: z.infer<typeof createDraftSchema>) => {
        const draft = await this.superBom.createDraft(scope, input)
        return JSON.stringify(await this.superBom.getVersionSummary(scope, draft.version.id))
      }, fields('super_bom_create_draft', 'Create a new editable draft with a system-allocated numeric version. Choose minor (default) or major. Optionally derive from an existing version. This never publishes.', createDraftSchema)),
      defineAgentTool(async (input: z.infer<typeof registerEvidenceSchema>) => JSON.stringify(await this.superBom.registerEvidence(scope, input)), fields('super_bom_register_evidence', 'Register exactly one governed KnowledgeDocument or explicit human evidence anchor in a draft.', registerEvidenceSchema)),
      defineAgentTool(async (input: z.infer<typeof upsertCategorySchema>) => JSON.stringify(await this.superBom.upsertCategory(scope, input)), fields('super_bom_upsert_category', 'Create or replace one requirement category in a draft using optimistic revision control.', upsertCategorySchema)),
      defineAgentTool(async (input: z.infer<typeof upsertDefinitionSchema>) => JSON.stringify(await this.superBom.upsertDefinition(scope, input)), fields('super_bom_upsert_definition', 'Create or replace a reusable v2 feature definition.', upsertDefinitionSchema)),
      defineAgentTool(async (input: z.infer<typeof upsertAssignmentSchema>) => JSON.stringify(await this.superBom.upsertAssignment(scope, input)), fields('super_bom_upsert_assignment', 'Bind a definition revision to an explicit owner and constraints.', upsertAssignmentSchema)),
      defineAgentTool(async (input: z.infer<typeof upsertObjectClassSchema>) => JSON.stringify(await this.superBom.upsertObjectClass(scope, input)), fields('super_bom_upsert_object_class', 'Create or replace a versioned object class with a single inheritance parent.', upsertObjectClassSchema)),
      defineAgentTool(async (input: z.infer<typeof upsertComponentRoleSchema>) => JSON.stringify(await this.superBom.upsertComponentRole(scope, input)), fields('super_bom_upsert_component_role', 'Create or replace a component role and its allowed object classes.', upsertComponentRoleSchema)),
      defineAgentTool(async (input: z.infer<typeof upsertBindingSchema>) => JSON.stringify(await this.superBom.upsertBinding(scope, input)), fields('super_bom_upsert_binding', 'Create or replace one Feature source binding in a draft using optimistic revision control.', upsertBindingSchema)),
      defineAgentTool(async (input: z.infer<typeof upsertNodeSchema>) => JSON.stringify(await this.superBom.upsertNode(scope, input)), fields('super_bom_upsert_node', 'Create or replace one evidence-linked structural node in a draft using optimistic revision control.', upsertNodeSchema)),
      defineAgentTool(async (input: z.infer<typeof upsertRuleSchema>) => JSON.stringify(await this.superBom.upsertRule(scope, input)), fields('super_bom_upsert_rule', 'Create or replace one evidence-linked configuration rule in a draft using optimistic revision control.', upsertRuleSchema)),
      defineAgentTool(async (input: z.infer<typeof removeItemSchema>) => JSON.stringify(await this.superBom.removeItem(scope, input)), fields('super_bom_remove_item', 'Remove one unreferenced draft item using optimistic revision control. Referenced objects are rejected.', removeItemSchema)),
      defineAgentTool(async (input: z.infer<typeof yamlManifestSchema>) => JSON.stringify(await this.manifests.apply(scope, input)), fields('super_bom_apply_yaml_manifest', 'Convert a bounded schemaVersion 2 YAML manifest to the canonical JSON model and create or replace a draft. Aliases, merge keys, custom tags and direct publication are forbidden.', yamlManifestSchema)),
      defineAgentTool(async (input: z.infer<typeof versionSummarySchema>) => JSON.stringify(await this.superBom.validateDraft(scope, input.versionId)), fields('super_bom_validate_draft', 'Validate draft references, evidence coverage, warnings and publication blockers.', versionSummarySchema)),
      defineAgentTool(async (input: z.infer<typeof publishSchema>) => {
        await this.superBom.publish(scope, input.versionId, input.expectedRevision)
        return JSON.stringify(await this.superBom.getVersionSummary(scope, input.versionId))
      }, fields('super_bom_publish_version', 'Publish a validated Super BOM draft and retire the prior active version. Explain downstream impact and execute only after explicit user confirmation.', publishSchema)),
      defineAgentTool(async (input: z.infer<typeof familyStatusSchema>) => JSON.stringify(await this.superBom.setFamilyStatus(scope, input.familyId, input.status)), fields('super_bom_set_family_status', 'Activate or deactivate a Super BOM family after explicit user confirmation.', familyStatusSchema)),
      defineAgentTool(async (input: z.infer<typeof deleteDraftSchema>) => JSON.stringify(await this.superBom.deleteDraft(scope, input.versionId, input.expectedRevision)), fields('super_bom_delete_draft', 'Permanently delete one draft version after explaining impact and obtaining explicit user confirmation.', deleteDraftSchema))
    ]
    return withMasterDataProgress(BOM_SUPER_BOM_MIDDLEWARE_NAME, new Set(BOM_SUPER_BOM_TOOL_NAMES.filter((name) => ![
      'super_bom_complete_drawing_rule_trial',
      'super_bom_list_source_documents', 'super_bom_search_source_evidence', 'super_bom_prepare_visual_review',
      'super_bom_report_source_failure', 'super_bom_list_library', 'super_bom_get_version_summary',
      'super_bom_list_items', 'super_bom_validate_draft'
    ].includes(name))), tools, context, ['base_data_administrator'])
  }

  private async requireManagedKnowledgebase(context: IAgentMiddlewareContext, layer: 'source' | 'domain') {
    const status = await this.knowledge.getStatus(requireWorkspaceId(context), connectedKnowledgebaseIds(context))
    const target = status.layers.find((item) => item.key === layer)
    if (!target?.knowledgebaseId) throw new Error(`受控 ${layer} 知识库尚未初始化`)
    return target.knowledgebaseId
  }

  private async assertManagedDocument(context: IAgentMiddlewareContext, knowledgebaseId: string, knowledgeDocumentId: string) {
    const sourceId = await this.requireManagedKnowledgebase(context, 'source')
    const domainId = await this.requireManagedKnowledgebase(context, 'domain')
    if (knowledgebaseId !== sourceId && knowledgebaseId !== domainId) throw new Error('文档不属于受控 Source 或 Domain 知识库')
    const api = context.runtime?.capabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
    if (!api) throw new Error('KnowledgeDocument 运行时能力不可用')
    const result = await api.getDocumentStatus({ knowledgebaseId, documentIds: [knowledgeDocumentId] })
    const document = result.documents[0]
    if (!document || document.disabled === true) throw new Error('受控 KnowledgeDocument 不存在或已停用')
    if (document.status && !['ready', 'recognized', 'completed', 'success'].includes(document.status.toLowerCase())) {
      throw new Error(`KnowledgeDocument 尚未完成处理：${document.status}`)
    }
    return document
  }
}

function compactDocument(document: KnowledgebaseDocumentRecord) {
  return { id: document.id, name: document.name, status: document.status, disabled: document.disabled === true, folderPath: document.folderPath ?? null, version: document.version ?? null, chunkNum: document.chunkNum ?? null, processorType: document.processorType ?? null, updatedAt: document.updatedAt ?? null }
}

function exactDocumentFilter(value: string) {
  return { kind: 'condition' as const, field: 'document.id', operator: 'eq' as const, value: { kind: 'literal' as const, value } }
}

function normalizeSearchResult(value: unknown): { documents: KnowledgebaseDocument[]; diagnostics: unknown[] } {
  if (Array.isArray(value)) return { documents: value as KnowledgebaseDocument[], diagnostics: [] }
  if (!value || typeof value !== 'object') return { documents: [], diagnostics: [] }
  const result = value as { documents?: unknown; diagnostics?: unknown }
  return { documents: Array.isArray(result.documents) ? result.documents as KnowledgebaseDocument[] : [], diagnostics: Array.isArray(result.diagnostics) ? result.diagnostics : [] }
}

function compactEvidenceHit(document: KnowledgebaseDocument, input: z.infer<typeof evidenceSearchSchema>) {
  return {
    knowledgebaseId: input.knowledgebaseId,
    knowledgeDocumentId: input.knowledgeDocumentId,
    evidenceText: document.pageContent.slice(0, 8_000),
    page: pageNumber(document.metadata),
    chunkId: chunkId(document.metadata),
    sourceBlockIds: sourceBlockIds(document.metadata),
    score: finiteNumber(document.metadata?.['score'] ?? document.metadata?.['relevanceScore'])
  }
}

function documentId(document: KnowledgebaseDocument) {
  const extended = document as KnowledgebaseDocument & { documentId?: unknown; document?: { id?: unknown } }
  return stringValue(extended.documentId) ?? stringValue(extended.document?.id) ?? stringValue(document.metadata?.['documentId']) ?? stringValue(document.metadata?.['knowledgeId'])
}

function chunkId(metadata?: Record<string, unknown>) { return stringValue(metadata?.['chunkId']) ?? stringValue(metadata?.['docPageId']) }
function pageNumber(metadata?: Record<string, unknown>) { return positiveInteger(metadata?.['page'] ?? metadata?.['pageNumber'] ?? metadata?.['pageIndex']) }
function sourceBlockIds(metadata?: Record<string, unknown>) {
  const values = metadata?.['sourceBlockIds']
  return Array.isArray(values) ? values.map(stringValue).filter((value): value is string => Boolean(value)).slice(0, 100) : []
}

function visualAssets(document: KnowledgebaseDocument) {
  const metadata = document.metadata ?? {}
  const assets = Array.isArray(metadata['assets']) ? metadata['assets'] : []
  return assets.flatMap((value, index) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return []
    const asset = value as Record<string, unknown>
    if (asset['type'] !== 'image') return []
    const imageRef = stringValue(asset['filePath']) ?? stringValue(asset['url'])
    if (!imageRef) return []
    return [{ imageRef, page: positiveInteger(asset['page']) ?? pageNumber(metadata), order: positiveInteger(asset['order']) ?? index, altText: stringValue(asset['altText']) ?? null, chunkId: chunkId(metadata), sourceBlockIds: sourceBlockIds(metadata), evidenceText: document.pageContent.slice(0, 2_000) }]
  })
}

function stringValue(value: unknown) { return typeof value === 'string' && value.trim() ? value.trim() : undefined }
function positiveInteger(value: unknown) { return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.trunc(value)) : undefined }
function finiteNumber(value: unknown) { return typeof value === 'number' && Number.isFinite(value) ? value : undefined }
