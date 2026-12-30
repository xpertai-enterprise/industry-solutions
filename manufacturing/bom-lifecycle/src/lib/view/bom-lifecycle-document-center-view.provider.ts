import { CaseProjectService } from '../application/core/case-project/case-project.service'
import { CASE_PROJECT_TABLE, OPEN_CASE_PROJECT_ACTION, openCaseProjectSchema } from '../domain/case-project'
import { caseProjectActionManifest } from './case-project-view'
import { LifecycleCustomerService } from '../application/core/lifecycle-customer.service'
import { DocumentCenterCreationService, createDocumentCenterCustomerSchema, createDocumentCenterCaseSchema } from '../application/core/document-center-creation.service'
import { canCreateCaseTypeForAgent } from '../application/core/case-creation-policy'
import { isPublicWorkbenchOnly } from './public-visitor-context'
import { assertPanel, publicEntry, publicManifests } from './public-workbench'
import { DOCUMENT_CENTER_ICON } from '../ui/module-icons'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Injectable, Optional } from '@nestjs/common'
import {
  ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
  ASSISTANT_CONTEXT_SET_COMMAND,
  WORKBENCH_NAVIGATION_OPEN_COMMAND,
  type IconDefinition,
  type XpertExtensionViewManifest,
  type XpertRemoteComponentEntry,
  type XpertRemoteComponentViewSchema,
  type XpertResolvedViewHostContext,
  type XpertViewActionRequest,
  type XpertViewActionResult,
  type XpertViewDataResult,
  type XpertViewQuery,
  type XpertViewFileAccessRequest
} from '@xpert-ai/contracts'
import {
  ViewExtensionProvider,
  renderRemoteReactIframeHtml,
  type IXpertViewExtensionProvider,
  type KnowledgebaseDocumentRecord,
  type XpertViewFileResource,
  type XpertViewFileActionFile,
  type XpertViewProviderRuntime
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { CaseDocumentIntakeService } from '../application/nodes/source-package/case-document-intake.service'
import { CaseDocumentOperationsService } from '../application/nodes/source-package/case-document-operations.service'
import { CaseKnowledgeScopeService, sourceTypeFromFolderPath } from '../application/nodes/source-package/case-knowledge-scope.service'
import { InquiryLifecycleService } from '../application/nodes/requirement-baseline/inquiry-lifecycle.service'
import { InquiryWorkbenchService } from '../application/nodes/requirement-baseline/inquiry-workbench.service'
import { LifecycleQueryService } from '../application/core/lifecycle-query.service'
import { OcrIntegrationCatalogService } from '../application/nodes/source-package/ocr-integration-catalog.service'
import { RequirementExtractionActivationService } from '../application/nodes/requirement-baseline/requirement-extraction-activation.service'
import { RequirementExtractionService } from '../application/nodes/requirement-baseline/requirement-extraction.service'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES
} from '../constants'
import type { LifecycleScope } from '../domain/types'
import { DomainRuleViolation } from '../domain/errors'
import { UPLOADABLE_SOURCE_TYPES, isUploadableSourceType } from '../domain/source-document-type.catalog'
import { toolCompletedHostEvents } from './tool-completed-host-events'
import { readSourcePreviewEngines } from './master-data-view.helpers'

const requireFromHere = createRequire(__filename)
const processors = ['default', 'baidu-paddleocr-vl', 'baidu-unlimited-ocr'] as const
const targetScopes = ['customer_shared', 'case_specific'] as const
const documentScopeFilters = ['all', ...targetScopes] as const
const uploadInputSchema = z.object({
  caseId: z.string().uuid(),
  expectedRevision: z.number().int().positive(),
  targetScope: z.enum(targetScopes),
  sourceType: z.enum(UPLOADABLE_SOURCE_TYPES),
  processor: z.enum(processors),
  transformerIntegration: z.string().uuid().optional(),
  changeSummary: z.string().trim().min(3).max(1000),
  idempotencyKey: z.string().trim().min(8).max(128)
}).strict()
const retryInputSchema = z.object({
  caseId: z.string().uuid(),
  knowledgebaseId: z.string().uuid(),
  documentId: z.string().trim().min(1).max(200)
}).strict()
const extractionStartInputSchema = z.object({
  caseId: z.string().uuid(),
  expectedRevision: z.number().int().positive(),
  mode: z.enum(['production', 'test']).default('test'),
  changeSummary: z.string().trim().min(3).max(1000),
  idempotencyKey: z.string().trim().min(8).max(128)
}).strict()
const extractionDecisionInputSchema = z.object({
  caseId: z.string().uuid(),
  baselineId: z.string().uuid(),
  extractionRunId: z.string().uuid(),
  expectedRevision: z.number().int().positive().optional(),
  changeSummary: z.string().trim().min(3).max(1000),
  idempotencyKey: z.string().trim().min(8).max(128)
}).strict()



@Injectable()
@ViewExtensionProvider(BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY)
export class BomLifecycleDocumentCenterViewProvider implements IXpertViewExtensionProvider {
  private previewEngines?: Awaited<ReturnType<typeof readSourcePreviewEngines>>

  constructor(
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    private readonly caseDocumentIntake: CaseDocumentIntakeService,
    private readonly ocrIntegrations: OcrIntegrationCatalogService,
    private readonly documentOperations: CaseDocumentOperationsService,
    private readonly inquiryLifecycle: InquiryLifecycleService,
    private readonly inquiryWorkbench: InquiryWorkbenchService,
    private readonly lifecycleQuery: LifecycleQueryService,
    private readonly requirementExtraction: RequirementExtractionService,
    private readonly extractionActivation: RequirementExtractionActivationService,
    private readonly customers: LifecycleCustomerService,
    private readonly creation: DocumentCenterCreationService,
    @Optional() private readonly caseProjects?: CaseProjectService
  ) {}

  supports(context: XpertResolvedViewHostContext): boolean {
    return context.hostType === 'agent'
  }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (isPublicWorkbenchOnly(context)) return publicManifests(context, slot, 'documents')
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY,
      title: { en_US: 'Document Center', zh_Hans: '资料中心' },
      description: {
        en_US: 'Store, preview, search and ask AI about daily customer and Case documents.',
        zh_Hans: '集中存放、查看、检索并通过 AI 使用客户日常业务资料。'
      },
      icon: DOCUMENT_CENTER_ICON,
      hostType: 'agent',
      slot,
      order: fixed ? 10 : 2,
      refreshable: true,
      fileAccess: { purposes: ['preview', 'download'] },
      activation: { requiredFeatures: [BOM_CASE_DOCUMENTS_FEATURE] },
      ...(fixed ? {
        workbench: {
          fixed: true,
          menu: { enabled: true, label: { en_US: 'Document Center', zh_Hans: '资料中心' }, order: 10, icon: DOCUMENT_CENTER_ICON }
        }
      } : {}),
      source: { provider: BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: {
        type: 'remote_component', runtime: 'react', protocolVersion: 1,
        component: { isolation: 'iframe', entry: BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY },
        dataSource: { mode: 'platform' }
      },
      dataSource: {
        mode: 'platform',
        querySchema: { supportsPagination: true, supportsSearch: true, supportsSelection: true, supportsParameters: true, defaultPageSize: 20 },
        cache: { enabled: false }
      },
      hostEvents: toolCompletedHostEvents('document-center', BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES),
      clientCommands: [{
        key: WORKBENCH_NAVIGATION_OPEN_COMMAND,
        label: { en_US: 'Open knowledge document', zh_Hans: '打开知识库文档' }
      }, {
        key: ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
        label: { en_US: 'Ask the BOM assistant', zh_Hans: '询问 BOM 助理' }
      }, {
        key: ASSISTANT_CONTEXT_SET_COMMAND,
        label: { en_US: 'Set active Case context', zh_Hans: '设置当前 Case 上下文' }
      }],
      actions: [caseProjectActionManifest, ...(canCreate(context) ? [
        { key: 'create_customer', label: { en_US: 'New customer', zh_Hans: '新建客户' }, actionType: 'invoke' as const, placement: 'toolbar' as const, icon: 'ri-add-line' },
        { key: 'create_case', label: { en_US: 'New BOM business task', zh_Hans: '新建 BOM 业务任务' }, actionType: 'invoke' as const, placement: 'toolbar' as const, icon: 'ri-add-line' }
      ] : []), {
        key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar', icon: 'ri-refresh-line'
      }, {
        key: 'load_source_preview_engines', label: { en_US: 'Load file preview', zh_Hans: '加载文件预览' }, actionType: 'invoke', placement: 'toolbar'
      }, {
        key: 'promote_extraction_run', label: { en_US: 'Promote test result', zh_Hans: '采纳测试结果' }, actionType: 'invoke', placement: 'row', icon: 'ri-checkbox-circle-line'
      }, {
        key: 'discard_extraction_run', label: { en_US: 'Discard test result', zh_Hans: '丢弃测试结果' }, actionType: 'invoke', placement: 'row', icon: 'ri-close-circle-line'
      }, {
        key: 'retry_document_processing', label: { en_US: 'Retry document processing', zh_Hans: '重试文档解析' }, actionType: 'invoke', placement: 'row', icon: 'ri-restart-line'
      }, {
        key: 'delete_document', label: { en_US: 'Delete document', zh_Hans: '删除资料' }, actionType: 'invoke', placement: 'row', icon: 'ri-delete-bin-line'
      }, {
        key: 'upload_source_document', label: { en_US: 'Upload to selected folder', zh_Hans: '上传到所选文件夹' }, actionType: 'invoke', placement: 'row', icon: 'ri-upload-cloud-line', transport: 'file'
      }]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, _runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    if (isPublicWorkbenchOnly(context)) assertPanel(context, viewKey, 'documents')
    if (viewKey !== BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY) return {}
    if (!hasFeature(context, BOM_CASE_DOCUMENTS_FEATURE)) return { meta: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_CASE_DOCUMENTS_FEATURE] } }
    const scope = scopeFromContext(context)
    const table = parameter(query, 'table') ?? 'case_scopes'
    const page = boundedInteger(query.page, 1, 10_000, 1)
    const pageSize = boundedInteger(query.pageSize, 1, 50, 20)
    if (isPublicWorkbenchOnly(context)) {
      if (!this.caseProjects || ![CASE_PROJECT_TABLE, 'case_scopes', 'effective_documents', 'extraction_runs'].includes(table)) throw new Error('view_data_unavailable')
      const target = parameter(query, 'caseId')
      if (target) await this.caseProjects.assertCaseReadableInContext(context, requiredUuid(target, 'caseId'))
    }
    if (table === CASE_PROJECT_TABLE) return { item: await this.caseProjects!.selection(context) }
    if (table === 'creation_options') {
      return { item: canCreate(context) ? await this.creation.options(scope) : {}, meta: { canCreate: canCreate(context) } }
    }
    if (table === 'case_customers') {
      const items = await this.customers.list(scope, page, pageSize, boundedSearch(query.search))
      return { items: items.slice(0, pageSize), meta: { table, page, pageSize, hasMore: items.length > pageSize } }
    }
    if (table === 'case_scopes') {
      const customerCode = boundedCustomerCode(parameter(query, 'customerCode'))
      const selectedCaseId = parameter(query, 'caseId')
      const availableCaseIds = isPublicWorkbenchOnly(context) ? await this.caseProjects!.availableCaseIdsForContext(context) : await this.caseProjects!.availableCaseIds(scope)
      const result = await this.caseKnowledgeScope.listCaseScopes(scope, page, pageSize, boundedSearch(query.search), customerCode, selectedCaseId ? requiredUuid(selectedCaseId, 'caseId') : undefined, availableCaseIds)
      return { items: result.items, total: result.total, meta: { table, page, pageSize, customerCode: customerCode ?? null } }
    }
    if (table === 'effective_documents') {
      const caseId = requiredUuid(parameter(query, 'caseId'), 'caseId')
      const projectOnly = isPublicWorkbenchOnly(context)
      const targetScope = projectOnly ? 'case_specific' : enumParameter(query, 'targetScope', documentScopeFilters)
      const sourceType = enumParameter(query, 'sourceType', UPLOADABLE_SOURCE_TYPES)
      try {
        const result = await this.caseKnowledgeScope.listEffectiveSourceDocuments({
          caseId,
          scope,
          page,
          pageSize,
          search: boundedSearch(query.search),
          targetScope,
          ...(projectOnly && { projectOnly }),
          sourceType
        })
        return {
          items: result.documents.map((document) => documentItem(document, result.caseFolder.knowledgebaseId, result.sharedFolder.folderPath)),
          total: result.total,
          meta: {
            table,
            caseFolder: result.caseFolder,
            ...(!projectOnly && { sharedFolder: result.sharedFolder }),
            counts: result.counts,
            targetScope: targetScope ?? 'all',
            sourceType: sourceType ?? null,
            page: result.page,
            pageSize: result.pageSize
          }
        }
      } catch (error) {
        if (!(error instanceof DomainRuleViolation) || error.code !== 'case_knowledge_scope_required') throw error
        return {
          items: [],
          total: 0,
          meta: {
            table,
            targetScope: targetScope ?? 'all',
            sourceType: sourceType ?? null,
            page,
            pageSize
          }
        }
      }
    }
    if (table === 'processor_connections') {
      const items = await this.ocrIntegrations.listBaiduOcrConnections()
      return { items, total: items.length, meta: { table, provider: 'baidu-ocr' } }
    }
    if (table === 'extraction_runs') {
      const caseId = requiredUuid(parameter(query, 'caseId'), 'caseId')
      const baselineId = parameter(query, 'baselineId')
      if (baselineId) requiredUuid(baselineId, 'baselineId')
      const runs = await this.requirementExtraction.listRuns({ caseId, baselineId, scope })
      const start = (page - 1) * pageSize
      return {
        items: runs.slice(start, start + pageSize),
        total: runs.length,
        meta: { table, page, pageSize }
      }
    }
    return { meta: { errorCode: 'unsupported_table', table } }
  }

  async resolveViewFile(context: XpertResolvedViewHostContext, viewKey: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    if (isPublicWorkbenchOnly(context)) {
      assertPanel(context, viewKey, 'documents')
      if (request.purpose !== 'preview' || !this.caseProjects) throw new Error('view_file_access_unavailable')
      await this.caseProjects.assertCaseReadableInContext(context, requiredUuid(request.targetId, 'caseId'))
    }
    if (viewKey !== BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY || !hasFeature(context, BOM_CASE_DOCUMENTS_FEATURE) || !['preview', 'download'].includes(request.purpose)) throw new Error('view_file_access_unavailable')
    return this.documentOperations.originalFile(requiredUuid(request.targetId, 'caseId'), request.fileKey, scopeFromContext(context), isPublicWorkbenchOnly(context))
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    if (isPublicWorkbenchOnly(context)) return failure('当前公开项目仅供查看。')
    if (viewKey !== BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY) return failure('Unsupported view')
    if (!hasFeature(context, BOM_CASE_DOCUMENTS_FEATURE)) return featureFailure(BOM_CASE_DOCUMENTS_FEATURE)
    if (actionKey === 'refresh') return success('Document center refreshed', '资料中心已刷新')
    try {
      if (actionKey === 'load_source_preview_engines') {
        this.previewEngines ??= await readSourcePreviewEngines(BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY)
        return { success: true, refresh: false, data: this.previewEngines }
      }
      if (actionKey === OPEN_CASE_PROJECT_ACTION) return { success: true, refresh: false, data: await this.caseProjects!.open(context, openCaseProjectSchema.parse(request.input).caseId) }
      const projectCaseId = z.object({ caseId: z.string().uuid().optional() }).passthrough().parse(request.input ?? {}).caseId
      if (projectCaseId) await this.caseProjects?.assertSelectedCase(context, projectCaseId)
      if (actionKey === 'create_customer' || actionKey === 'create_case') {
        if (!canCreate(context)) return { ...failure('Creation is not available for this role'), data: { errorCode: 'flow_action_not_available' } }
        const scope = scopeFromContext(context)
        if (actionKey === 'create_customer') {
          const input = createDocumentCenterCustomerSchema.parse(request.input)
          return { success: true, refresh: false, data: await this.customers.create(input.customerCode, scope) }
        }
        const input = createDocumentCenterCaseSchema.parse(request.input)
        const receipt = await this.creation.create(input, scope)
        return { success: true, refresh: false, data: { receipt } }
      }
      if (actionKey === 'retry_document_processing') {
        const input = parse(retryInputSchema, request.input, 'Invalid document retry input')
        const data = await this.documentOperations.retryProcessing({ ...input, scope: scopeFromContext(context) })
        return { ...success('Document processing restarted', '文档解析已重新启动'), data }
      }
      if (actionKey === 'delete_document') {
        const input = parse(retryInputSchema, request.input, 'Invalid document deletion input')
        const data = await this.documentOperations.deleteDocument({ ...input, scope: scopeFromContext(context) })
        return { ...success('Document deleted', '资料已删除'), data }
      }
      if (actionKey === 'prepare_and_start_extraction') {
        const input = parse(extractionStartInputSchema, request.input, 'Invalid extraction start input')
        const scope = scopeFromContext(context)
        const caseSummary = await this.lifecycleQuery.getCaseSummary(input.caseId, scope)
        if (!caseSummary) throw new Error('Lifecycle Case was not found')
        const baseline = await this.inquiryLifecycle.ensureDraftBaseline({
          caseId: input.caseId,
          expectedRevision: input.expectedRevision,
          changeSummary: input.changeSummary,
          idempotencyKey: `${input.idempotencyKey}:baseline`,
          scope
        })
        const task = await this.inquiryWorkbench.startAgentExtraction({
          xpertId: context.hostId,
          agentKey: agentKeyFromContext(context),
          caseId: input.caseId,
          caseNo: caseSummary.caseNo,
          baselineId: baseline.baselineId,
          requestId: `${input.idempotencyKey}:run`,
          mode: input.mode,
          scope
        })
        const runByRequest = await this.requirementExtraction.getRunByRequest({
          caseId: input.caseId,
          requestId: `${input.idempotencyKey}:run`,
          scope
        })
        const run = runByRequest ?? (await this.requirementExtraction.listRuns({
          caseId: input.caseId,
          baselineId: baseline.baselineId,
          scope
        })).find((candidate) => candidate.id === task.extractionRunId)
        if (!run) throw new Error('Requirement extraction run was not created')
        return {
          ...success(
            task.disposition === 'existing_active' ? 'Requirement extraction is already running' : 'Requirement extraction started',
            task.disposition === 'existing_active' ? '需求提取正在进行中' : '需求提取已开始'
          ),
          data: {
            baselineId: baseline.baselineId,
            extractionRunId: run.extractionRunId,
            mode: run.mode,
            status: 'queued',
            runStatus: run.status,
            nextAction: 'poll_diagnostics',
            baselineDisposition: baseline.disposition,
            task
          }
        }
      }
      if (actionKey === 'promote_extraction_run') {
        const input = parse(extractionDecisionInputSchema, request.input, 'Invalid extraction promotion input')
        if (!input.expectedRevision) throw new Error('expectedRevision is required to promote a test extraction run')
        const data = await this.extractionActivation.promote({
          caseId: input.caseId,
          baselineId: input.baselineId,
          runId: input.extractionRunId,
          expectedRevision: input.expectedRevision,
          changeSummary: input.changeSummary,
          idempotencyKey: input.idempotencyKey,
          scope: scopeFromContext(context)
        })
        return { ...success('Test extraction result promoted', '已采纳测试提取结果'), data }
      }
      if (actionKey === 'discard_extraction_run') {
        const input = parse(extractionDecisionInputSchema, request.input, 'Invalid extraction discard input')
        const data = await this.extractionActivation.discard({
          caseId: input.caseId,
          baselineId: input.baselineId,
          runId: input.extractionRunId,
          changeSummary: input.changeSummary,
          idempotencyKey: input.idempotencyKey,
          scope: scopeFromContext(context)
        })
        return { ...success('Test extraction result discarded', '已丢弃测试提取结果'), data }
      }
    } catch (error) {
      return failure(errorMessage(error))
    }
    return failure('Unsupported action')
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    if (isPublicWorkbenchOnly(context)) return failure('当前公开项目仅供查看。')
    if (viewKey !== BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY || actionKey !== 'upload_source_document') return failure('Unsupported file action')
    if (!hasFeature(context, BOM_CASE_DOCUMENTS_FEATURE)) return featureFailure(BOM_CASE_DOCUMENTS_FEATURE)
    try {
      if (!Buffer.isBuffer(file.buffer) || !file.buffer.length) throw new Error('Uploaded file is empty')
      if (file.buffer.length > 100 * 1024 * 1024) throw new Error('Uploaded file exceeds the 100 MB limit')
      const input = parse(uploadInputSchema, request.input, 'Invalid upload input')
      await this.caseProjects?.assertSelectedCase(context, input.caseId)
      const data = await this.caseDocumentIntake.uploadAndRegister({ ...input, file, scope: scopeFromContext(context) })
      return { ...success('Document uploaded and processing started', '资料已上传并开始解析'), data }
    } catch (error) {
      return failure(errorMessage(error))
    }
  }

  async getRemoteComponentEntry(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    if (isPublicWorkbenchOnly(context)) return publicEntry(context, viewKey, 'documents', component)
    if (viewKey !== BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY || component.entry !== BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY) {
      return { html: '<!doctype html><html><body>Unsupported document center component.</body></html>', contentType: 'text/html; charset=utf-8' }
    }
    const componentRoot = join(__dirname, '..', 'remote-components', BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY)
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(join(componentRoot, 'app.js'), 'utf8'),
      readFile(join(componentRoot, 'app.css'), 'utf8'),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])
    return {
      html: renderRemoteReactIframeHtml({ title: 'BOM Lifecycle Document Center', lang: 'zh-Hans', reactUmd: react, reactDomUmd: reactDom, appCss, appScript }),
      contentType: 'text/html; charset=utf-8'
    }
  }
}

function hasFeature(context: XpertResolvedViewHostContext, featureKey: string) {
  return context.capabilities?.features?.includes(featureKey) === true
}

function featureFailure(featureKey: string): XpertViewActionResult {
  return {
    success: false,
    message: { en_US: 'This Assistant does not expose the required document capability.', zh_Hans: '当前 Assistant 未挂载所需资料能力。' },
    data: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [featureKey] }
  }
}

function scopeFromContext(context: XpertResolvedViewHostContext): LifecycleScope {
  return { tenantId: context.tenantId, organizationId: context.organizationId ?? undefined, userId: context.userId, xpertId: context.hostId, agentKey: agentKeyFromContext(context) }
}

function agentKeyFromContext(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('key' in agent)) return undefined
  return typeof agent.key === 'string' && agent.key.trim() ? agent.key.trim() : undefined
}

function documentItem(document: KnowledgebaseDocumentRecord, knowledgebaseId: string, sharedFolderPath: string) {
  const folderPath = document.folderPath ?? null
  const physicalSourceType = document.sourceType
  const businessSourceType = sourceTypeFromFolderPath(folderPath)
    ?? (typeof physicalSourceType === 'string' && isUploadableSourceType(physicalSourceType) ? physicalSourceType : null)
  return {
    id: document.id,
    fileKey: JSON.stringify({ knowledgebaseId, documentId: document.id, version: document.version ?? 0 }),
    name: document.name ?? document.id,
    type: document.type ?? null,
    category: document.category ?? null,
    // KnowledgeDocument.sourceType describes the platform ingestion source (for
    // example "local"). The BOM business type is governed by the leaf folder.
    sourceType: businessSourceType,
    status: document.status ?? null,
    progress: document.progress ?? null,
    processMessage: document.processMsg ?? null,
    processorType: document.processorType ?? null,
    processorLabel: document.processorLabel ?? null,
    folderPath,
    targetScope: folderPath && (folderPath === sharedFolderPath || folderPath.startsWith(`${sharedFolderPath}/`)) ? 'customer_shared' : 'case_specific',
    knowledgebaseId,
    mimeType: document.mimeType ?? null,
    size: document.size ?? null,
    tokenNum: document.tokenNum ?? null,
    chunkNum: document.chunkNum ?? null,
    version: document.version ?? null,
    updatedAt: document.updatedAt ?? null,
    createdAt: document.createdAt ?? null
  }
}

function parameter(query: XpertViewQuery, key: string) {
  const value = query.parameters?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/**
 * Validates scalar query parameters at the remote-view boundary before they
 * enter BOM domain services. An omitted value means no filter; an unknown value
 * is rejected instead of silently widening the document scope.
 */
function enumParameter<const TValues extends readonly string[]>(
  query: XpertViewQuery,
  key: string,
  values: TValues
): TValues[number] | undefined {
  const value = parameter(query, key)
  if (!value) return undefined
  if (!values.includes(value)) throw new Error(`${key} is invalid`)
  return value as TValues[number]
}

function boundedInteger(value: number | undefined, min: number, max: number, fallback: number) {
  return Number.isInteger(value) && value !== undefined && value >= min && value <= max ? value : fallback
}

function boundedSearch(value: string | undefined) {
  const normalized = value?.trim()
  return normalized ? normalized.slice(0, 120) : undefined
}

function boundedCustomerCode(value: string | undefined) {
  const normalized = value?.trim()
  if (!normalized) return undefined
  if (normalized.length > 80) throw new Error('customerCode is invalid')
  return normalized
}

function requiredUuid(value: string | undefined, field: string) {
  if (!value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new Error(`${field} must be a UUID`)
  return value
}

function parse<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new Error(message)
  return result.data
}

function success(en_US: string, zh_Hans: string): XpertViewActionResult {
  return { success: true, refresh: true, message: { en_US, zh_Hans } }
}

function failure(message: string): XpertViewActionResult {
  return { success: false, refresh: false, message: { en_US: message, zh_Hans: message } }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 300) : 'Document center action failed'
}

async function readPackageFile(packageName: string, relativePath: string) {
  const packageJsonPath = requireFromHere.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJsonPath), relativePath), 'utf8')
}

function canCreate(context: XpertResolvedViewHostContext) {
  return hasFeature(context, BOM_CASE_DOCUMENTS_FEATURE) && hasFeature(context, BOM_LIFECYCLE_WORKBENCH_FEATURE) && canCreateCaseTypeForAgent(agentKeyFromContext(context), 'bom')
}
