import { knowledgeGuardProvidersFromView } from '../application/capabilities/knowledge/managed-knowledge-policy'
import { assertMasterDataManage, canManageMasterData } from '../application/core/master-data-access'
import { KNOWLEDGE_GOVERNANCE_ICON } from '../ui/module-icons'
import { BomRuleAdminService } from '../evolution/bom-rule-admin.service'
import { FeatureEvaluationModelService } from '../document-bom/evolution/feature-evaluation-model.service'
import { publishBomRuleSchema } from '../evolution/bom-rule-admin.contracts'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Injectable } from '@nestjs/common'
import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import type {
  IconDefinition,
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
  ViewExtensionProvider,
  renderRemoteReactIframeHtml,
  type IXpertViewExtensionProvider,
  type KnowledgebaseDocumentRecord,
  type XpertViewFileActionFile,
  type XpertViewProviderRuntime
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { CaseKnowledgeScopeService } from '../application/nodes/source-package/case-knowledge-scope.service'
import { CaseDocumentIntakeService } from '../application/nodes/source-package/case-document-intake.service'
import { CaseDocumentOperationsService } from '../application/nodes/source-package/case-document-operations.service'
import { FourLayerKnowledgeService } from '../application/capabilities/knowledge/four-layer-knowledge.service'
import { OcrIntegrationCatalogService } from '../application/nodes/source-package/ocr-integration-catalog.service'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_REMOTE_ENTRY_KEY,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES
} from '../constants'
import type { LifecycleScope } from '../domain/types'
import { UPLOADABLE_SOURCE_TYPES } from '../domain/source-document-type.catalog'
import { buildPlatformGovernancePayload } from '../platform-governance'
import { toolCompletedHostEvents } from './tool-completed-host-events'

const requireFromHere = createRequire(__filename)
const processors = ['default', 'baidu-paddleocr-vl', 'baidu-unlimited-ocr'] as const
const targetScopes = ['customer_shared', 'case_specific'] as const
const caseInputSchema = z.object({ caseId: z.string().uuid() }).strict()
const moveInputSchema = z.object({
  caseId: z.string().uuid(),
  expectedRevision: z.number().int().positive(),
  documentId: z.string().trim().min(1).max(200),
  targetScope: z.enum(targetScopes),
  sourceType: z.enum(UPLOADABLE_SOURCE_TYPES),
  expectedVersion: z.number().int().nonnegative().optional(),
  changeSummary: z.string().trim().min(3).max(1000),
  idempotencyKey: z.string().trim().min(8).max(128)
}).strict()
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
const saveEvaluationModelSchema = z.object({ copilotId: z.string().uuid(), model: z.string().trim().min(1).max(200) }).strict()

@Injectable()
@ViewExtensionProvider(BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY)
export class BomLifecycleApplicationManagementViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly fourLayerKnowledge: FourLayerKnowledgeService,
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    private readonly caseDocumentIntake: CaseDocumentIntakeService,
    private readonly ocrIntegrations: OcrIntegrationCatalogService,
    private readonly documentOperations: CaseDocumentOperationsService,
    private readonly ruleAdmin: BomRuleAdminService,
    private readonly evaluationModels: FeatureEvaluationModelService
  ) {}

  supports(context: XpertResolvedViewHostContext): boolean {
    return context.hostType === 'agent'
  }

  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!canManageMasterData()) return []

    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY,
      title: { en_US: 'Application Management', zh_Hans: '应用管理' },
      description: {
        en_US: 'Manage application knowledge, connections, governed folders and organization rule versions.',
        zh_Hans: '管理应用知识库、解析连接、受控目录与当前组织的规则版本。'
      },
      icon: KNOWLEDGE_GOVERNANCE_ICON,
      hostType: 'agent',
      slot,
      order: fixed ? 12 : 4,
      refreshable: true,
      activation: { requiredFeatures: [BOM_KNOWLEDGE_GOVERNANCE_FEATURE] },
      ...(fixed ? {
        workbench: {
          fixed: true,
          menu: { enabled: true, label: { en_US: 'Application Management', zh_Hans: '应用管理' }, order: 12, icon: KNOWLEDGE_GOVERNANCE_ICON }
        }
      } : {}),
      source: { provider: BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: {
        type: 'remote_component', runtime: 'react', protocolVersion: 1,
        component: { isolation: 'iframe', entry: BOM_LIFECYCLE_APPLICATION_MANAGEMENT_REMOTE_ENTRY_KEY },
        dataSource: { mode: 'platform' }
      },
      dataSource: {
        mode: 'platform',
        querySchema: { supportsPagination: true, supportsSearch: true, supportsParameters: true, defaultPageSize: 20 },
        cache: { enabled: false }
      },
      hostEvents: toolCompletedHostEvents('knowledge-governance', BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES),
      clientCommands: [{
        key: WORKBENCH_NAVIGATION_OPEN_COMMAND,
        label: { en_US: 'View in platform', zh_Hans: '在平台查看' },
        description: {
          en_US: 'Open governed knowledge content or an application rule in its platform detail page.',
          zh_Hans: '在平台详情页查看受控知识内容或应用规则。'
        }
      }],
      actions: [{
        key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar', icon: 'ri-refresh-line'
      }, {
        key: 'publish_rule_baseline', label: { en_US: 'Publish application rules', zh_Hans: '发布应用规则' }, actionType: 'invoke', placement: 'toolbar'
      }, {
        key: 'initialize_four_layers', label: { en_US: 'Initialize four layers', zh_Hans: '一键初始化四层知识库' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-stack-line'
      }, {
        key: 'ensure_case_scope', label: { en_US: 'Initialize Case folders', zh_Hans: '初始化 Case 目录' }, actionType: 'invoke', placement: 'row', icon: 'ri-folder-add-line',
        inputSchema: caseInputSchemaDef()
      }, {
        key: 'validate_case_scope', label: { en_US: 'Validate Case folders', zh_Hans: '校验 Case 目录' }, actionType: 'invoke', placement: 'row', icon: 'ri-shield-check-line',
        inputSchema: caseInputSchemaDef()
      }, {
        key: 'move_document_to_scope', label: { en_US: 'Move document to governed scope', zh_Hans: '迁移文档到受控目录' }, actionType: 'invoke', placement: 'row', icon: 'ri-folder-transfer-line'
      }, {
        key: 'retry_document_processing', label: { en_US: 'Retry document processing', zh_Hans: '重试文档解析' }, actionType: 'invoke', placement: 'row', icon: 'ri-restart-line'
      }, {
        key: 'upload_source_document', label: { en_US: 'Upload governed source document', zh_Hans: '上传受控资料' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-upload-cloud-line', transport: 'file'
      }, {
        key: 'save_feature_evaluation_model', label: { en_US: 'Save evaluation model', zh_Hans: '保存特征原文评测模型' }, actionType: 'invoke'
      }]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, _runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    const table = parameter(query, 'table') ?? 'case_scopes'
    const page = boundedInteger(query.page, 1, 10_000, 1)
    const pageSize = boundedInteger(query.pageSize, 1, 50, 20)
    if (table === 'rule_baselines') {
      return { items: await this.ruleAdmin.ensureMissing(scope), meta: { table } }
    }
    if (table === 'knowledge_setup') {
      return { item: await this.fourLayerKnowledge.initialize({ workspaceId: requiredWorkspaceId(context),
        xpertId: context.hostId, agentKey: requiredAgentKey(context), connectedKnowledgebaseIds: connectedKnowledgebaseIds(context), middlewareProviders: knowledgeGuardProvidersFromView(context) }), meta: { table } }
    }
    if (table === 'processor_connections') {
      const items = await this.ocrIntegrations.listBaiduOcrConnections()
      return { items, total: items.length, meta: { table, provider: 'baidu-ocr' } }
    }
    if (table === 'feature_evaluation_model') {
      return { item: await this.evaluationModels.inspect(scope), meta: { table } }
    }
    if (table === 'case_scopes') {
      const result = await this.caseKnowledgeScope.listCaseScopes(scope, page, pageSize, boundedSearch(query.search))
      return { items: result.items, total: result.total, meta: { table: result } }
    }
    if (table === 'customer_folders') {
      const items = await this.caseKnowledgeScope.listCustomerFolders(scope)
      return { items, total: items.length, meta: { table } }
    }
    if (table === 'case_documents') {
      const caseId = requiredUuid(parameter(query, 'caseId'), 'caseId')
      const result = await this.caseKnowledgeScope.listCaseDocuments({ caseId, scope, page, pageSize, search: boundedSearch(query.search) })
      return {
        items: result.documents.map((document) => documentItem(document, result.knowledgebaseId)),
        total: result.total,
        meta: { table, folder: result.folder, page: result.page, pageSize: result.pageSize }
      }
    }
    if (table === 'customer_shared_documents') {
      const caseId = requiredUuid(parameter(query, 'caseId'), 'caseId')
      const result = await this.caseKnowledgeScope.listCustomerSharedDocuments({ caseId, scope, page, pageSize, search: boundedSearch(query.search) })
      return {
        items: result.documents.map((document) => documentItem(document, result.knowledgebaseId)),
        total: result.total,
        meta: { table, folder: result.folder, page: result.page, pageSize: result.pageSize }
      }
    }
    if (table === 'platform_governance') {
      return { item: buildPlatformGovernancePayload(), meta: { table } }
    }
    return { meta: { errorCode: 'unsupported_table', table } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY) return failure('Unsupported view')
    if (actionKey === 'refresh') return success('Application management refreshed', '应用管理已刷新')
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'publish_rule_baseline') {
        const input = publishBomRuleSchema.parse(request.input)
        const data = await this.ruleAdmin.publish(scope, input)
        return { ...success('Application rules published', '应用规则已发布'), data }
      }
      if (actionKey === 'initialize_four_layers') {
        const workspaceId = requiredWorkspaceId(context)
        const agentKey = agentKeyFromContext(context)
        if (!agentKey) throw new Error('Open this view from an Agent before initializing knowledgebases')
        const knowledgeSetup = await this.fourLayerKnowledge.initialize({
          workspaceId,
          xpertId: context.hostId,
          agentKey,
          connectedKnowledgebaseIds: connectedKnowledgebaseIds(context), middlewareProviders: knowledgeGuardProvidersFromView(context)
        })
        return { ...success(knowledgeSetup.state === 'ready' ? 'Four knowledge layers are ready' : 'Knowledge setup checked; review unavailable layers',
          knowledgeSetup.state === 'ready' ? '四层知识库已就绪' : '已检查初始化，请查看尚未就绪的知识层'), data: { knowledgeSetup } }
      }
      if (actionKey === 'ensure_case_scope') {
        const input = parse(caseInputSchema, request.input, 'Invalid Case input')
        const caseKnowledgeScope = await this.caseKnowledgeScope.ensureCaseScope({
          workspaceId: requiredWorkspaceId(context),
          xpertId: context.hostId,
          agentKey: requiredAgentKey(context),
          connectedKnowledgebaseIds: connectedKnowledgebaseIds(context), middlewareProviders: knowledgeGuardProvidersFromView(context),
          caseId: input.caseId,
          scope
        })
        return { ...success('Case folders are ready', 'Case 四层目录已就绪'), data: { caseKnowledgeScope } }
      }
      if (actionKey === 'validate_case_scope') {
        const input = parse(caseInputSchema, request.input, 'Invalid Case input')
        const caseKnowledgeScope = await this.caseKnowledgeScope.validateCaseScope(input.caseId, scope)
        return { ...success('Case folder validation completed', 'Case 目录校验完成'), data: { caseKnowledgeScope } }
      }
      if (actionKey === 'move_document_to_scope') {
        const input = parse(moveInputSchema, request.input, 'Invalid document move input')
        const result = await this.caseDocumentIntake.moveAndRegister({ ...input, scope })
        return { ...success('Document moved to the governed scope and linked to the Case', '文档已迁移到受控目录并关联当前 Case'), data: result }
      }
      if (actionKey === 'retry_document_processing') {
        const input = parse(retryInputSchema, request.input, 'Invalid document retry input')
        const data = await this.documentOperations.retryProcessing({ ...input, scope })
        return { ...success('Document processing restarted', '文档解析已重新启动'), data }
      }
      if (actionKey === 'save_feature_evaluation_model') {
        const input = parse(saveEvaluationModelSchema, request.input, 'Invalid evaluation model')
        const data = await this.evaluationModels.save(scope, input)
        return { ...success('Feature extraction evaluation model saved', '特征原文评测模型已保存'), data }
      }
      return failure('Unsupported action')
    } catch (error) {
      return failure(errorMessage(error))
    }
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY || actionKey !== 'upload_source_document') return failure('Unsupported file action')
    try {
      if (!Buffer.isBuffer(file.buffer) || !file.buffer.length) throw new Error('Uploaded file is empty')
      if (file.buffer.length > 100 * 1024 * 1024) throw new Error('Uploaded file exceeds the 100 MB limit')
      const input = parse(uploadInputSchema, request.input, 'Invalid upload input')
      const scope = scopeFromContext(context)
      const data = await this.caseDocumentIntake.uploadAndRegister({ ...input, file, scope })
      return {
        ...success('Document uploaded to the governed scope, processing started and Case link recorded', '文档已上传到受控目录、开始解析并关联当前 Case'),
        data
      }
    } catch (error) {
      return failure(errorMessage(error))
    }
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    assertMasterDataManage()

    if (viewKey !== BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY || component.entry !== BOM_LIFECYCLE_APPLICATION_MANAGEMENT_REMOTE_ENTRY_KEY) {
      return { html: '<!doctype html><html><body>Unsupported application management component.</body></html>', contentType: 'text/html; charset=utf-8' }
    }
    // The asset copier maps the renamed source directory to the stable published entry path.
    const componentRoot = join(__dirname, '..', 'remote-components', BOM_LIFECYCLE_APPLICATION_MANAGEMENT_REMOTE_ENTRY_KEY)
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(join(componentRoot, 'app.js'), 'utf8'),
      readFile(join(componentRoot, 'app.css'), 'utf8'),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])
    return {
      html: renderRemoteReactIframeHtml({ title: 'Application Management', lang: 'zh-Hans', reactUmd: react, reactDomUmd: reactDom, appCss, appScript }),
      contentType: 'text/html; charset=utf-8'
    }
  }
}

function scopeFromContext(context: XpertResolvedViewHostContext): LifecycleScope {
  return { tenantId: context.tenantId, organizationId: context.organizationId ?? undefined, userId: context.userId, xpertId: context.hostId }
}

function documentItem(document: KnowledgebaseDocumentRecord, knowledgebaseId: string) {
  return {
    id: document.id,
    name: document.name ?? document.id,
    type: document.type ?? null,
    category: document.category ?? null,
    sourceType: document.sourceType ?? null,
    status: document.status ?? null,
    progress: document.progress ?? null,
    processMessage: document.processMsg ?? null,
    processorType: document.processorType ?? null,
    folderPath: document.folderPath ?? null,
    knowledgebaseId,
    version: document.version ?? null,
    mimeType: document.mimeType ?? null,
    size: document.size ?? null,
    tokenNum: document.tokenNum ?? null,
    chunkNum: document.chunkNum ?? null,
    updatedAt: document.updatedAt ?? null
  }
}

function connectedKnowledgebaseIds(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('connections' in agent) || !Array.isArray(agent.connections)) return []
  return [...new Set(agent.connections.flatMap((connection) => {
    if (!connection || typeof connection !== 'object' || Array.isArray(connection)) return []
    return 'type' in connection && connection.type === 'knowledgebase' && 'id' in connection && typeof connection.id === 'string' && connection.id.trim() ? [connection.id.trim()] : []
  }))]
}

function agentKeyFromContext(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  return agent && typeof agent === 'object' && !Array.isArray(agent) && 'key' in agent && typeof agent.key === 'string' ? agent.key.trim() : undefined
}

function requiredAgentKey(context: XpertResolvedViewHostContext) {
  const agentKey = agentKeyFromContext(context)
  if (!agentKey) throw new Error('Open this view from an Agent before initializing the Case knowledge scope')
  return agentKey
}

function parameter(query: XpertViewQuery, key: string) {
  const value = query.parameters?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function boundedInteger(value: number | undefined, min: number, max: number, fallback: number) {
  return Number.isInteger(value) && value !== undefined && value >= min && value <= max ? value : fallback
}

function boundedSearch(value: string | undefined) {
  const normalized = value?.trim()
  return normalized ? normalized.slice(0, 120) : undefined
}

function requiredUuid(value: string | undefined, field: string) {
  if (!value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new Error(`${field} must be a UUID`)
  return value
}

function requiredWorkspaceId(context: XpertResolvedViewHostContext) {
  const workspaceId = context.workspaceId?.trim()
  if (!workspaceId) throw new Error('The Agent must belong to a workspace')
  return workspaceId
}

function parse<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new Error(message)
  return result.data
}

function caseInputSchemaDef() {
  return { type: 'object' as const, additionalProperties: false, required: ['caseId'], properties: { caseId: { type: 'string' as const, format: 'uuid' } } }
}

function success(en_US: string, zh_Hans: string): XpertViewActionResult {
  return { success: true, refresh: true, message: { en_US, zh_Hans } }
}

function failure(message: string): XpertViewActionResult {
  return { success: false, refresh: false, message: { en_US: message, zh_Hans: message } }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 300) : 'Knowledge governance action failed'
}

async function readPackageFile(packageName: string, relativePath: string) {
  const packageJsonPath = requireFromHere.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJsonPath), relativePath), 'utf8')
}
