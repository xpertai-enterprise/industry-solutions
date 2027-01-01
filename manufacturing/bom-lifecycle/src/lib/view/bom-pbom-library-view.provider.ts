import { assertMasterDataManage, canManageMasterData } from '../application/core/master-data-access'
import { beginMappingReviewSchema, mappingReviewIdSchema } from '../application/capabilities/master-data/pbom-mapping-review'
import { isPublicWorkbenchOnly } from './public-visitor-context'
import { assertPanel, publicEntry, publicManifests } from './public-workbench'
import { CaseProjectService } from '../application/core/case-project/case-project.service'
import { PBOM_LIBRARY_ICON as ICON } from '../ui/module-icons'
import { importPbomObjectDataSchema } from '../application/capabilities/master-data/pbom-object-batch'
import { pbomObjectMatchSchema } from '../application/capabilities/master-data/pbom-object-matching'
import { savePbomFeatureWorkspaceSchema } from '../application/capabilities/master-data/pbom-feature-workspace'
import { PbomDocumentDraftEntity } from '../infrastructure/entities/pbom-document.entities'
import { scopedWhere } from '../application/core/scope'
import { PbomDocumentImportService } from '../application/capabilities/master-data/pbom-document/import.service'
import { startExtraction, extractionStatus } from './pbom-extraction-actions'
import { PbomExtractionTasksService } from '../application/capabilities/master-data/pbom-extraction-tasks.service'
import { z } from 'zod/v3'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type {
  IconDefinition,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewFileAccessRequest,
  XpertViewQuery
} from '@xpert-ai/contracts'
import { ASSISTANT_CHAT_SEND_MESSAGE_COMMAND, WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  ViewExtensionProvider,
  WorkspaceFilesRuntimeCapability,
  type IXpertViewExtensionProvider,
  type XpertViewFileActionFile,
  type XpertViewFileResource,
  type XpertViewProviderRuntime,
  XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import { PbomLibraryService } from '../application/capabilities/master-data/pbom-library.service'
import { addPbomFeatureSchema } from '../application/capabilities/master-data/pbom-feature-maintenance'
import { PbomRecallService } from '../application/nodes/pbom-selection/pbom-recall.service'
import { PbomWorkbookService } from '../application/capabilities/master-data/pbom-workbook.service'
import { FourLayerKnowledgeService } from '../application/capabilities/knowledge/four-layer-knowledge.service'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES,
  BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY
} from '../constants'
import { failure, inputNumber, inputString, loadRemoteComponent, parameter, scopeFromContext, success, viewWorkspaceFileReference, viewWorkspaceFileScope } from './master-data-view.helpers'
import { toolCompletedHostEvents } from './tool-completed-host-events'

const EXPORT_FOLDER = 'exports/pbom-library'
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'


@Injectable()
@ViewExtensionProvider(BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY)
export class BomPbomLibraryViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly library: PbomLibraryService,
    private readonly workbooks: PbomWorkbookService,
    private readonly recall: PbomRecallService,
    private readonly fourLayerKnowledge: FourLayerKnowledgeService,
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional() private readonly documentImports?: PbomDocumentImportService,
    @Optional() private readonly extractionTasks?: PbomExtractionTasksService,
    @Optional() private readonly caseProjects?: CaseProjectService
  ) {}

  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (isPublicWorkbenchOnly(context)) return publicManifests(context, slot, 'pbom')
    if (!canManageMasterData()) return []

    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    const readOnly = pbomReadOnly(context)
    return [{
      key: BOM_PBOM_LIBRARY_VIEW_KEY,
      title: { en_US: 'Standard PBOM Library', zh_Hans: '标准 PBOM 库' },
      description: { en_US: 'Import and synchronize immutable production BOM revisions used by Case matching.', zh_Hans: '导入和同步可追溯的标准生产 BOM 修订，供 Case 候选匹配与选择。' },
      icon: ICON,
      hostType: 'agent',
      slot,
      order: fixed ? 34 : 24,
      refreshable: true,
      activation: { requiredFeatures: [readOnly ? BOM_LIFECYCLE_WORKBENCH_FEATURE : BOM_PBOM_LIBRARY_FEATURE] },
      ...(fixed ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'PBOM Library', zh_Hans: 'PBOM 库' }, order: 34, icon: ICON } } } : {}),
      fileAccess: { purposes: ['download'] },
      source: { provider: BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, supportsSearch: true, supportsSelection: true, supportsParameters: true, defaultPageSize: 30 }, cache: { enabled: false } },
      hostEvents: toolCompletedHostEvents('pbom-library', BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES, 0),
      clientCommands: [{
        key: WORKBENCH_NAVIGATION_OPEN_COMMAND,
        label: { en_US: 'Open related business page', zh_Hans: '打开关联业务页面' },
        description: { en_US: 'Open the related Super BOM, PBOM revision, knowledge folder, or knowledge document.', zh_Hans: '打开关联的 Super BOM、PBOM 修订、知识库目录或知识库文档。' }
      }, {
        key: ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
        label: { en_US: 'Ask Agent to review component mapping', zh_Hans: '让 Agent 复核组件对应关系' }
      }],
      actions: readOnly ? [{ key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh' }] : [
        ...['begin_pbom_mapping_review', 'get_pbom_mapping_review', 'cancel_pbom_mapping_review'].map(key => ({ key, label: { en_US: 'Component confirmation', zh_Hans: '组件自动确认' }, actionType: 'invoke' as const })),
        { key: 'import_pbom_object_package', label: { en_US: 'Import full package', zh_Hans: '导入完整数据包' }, actionType: 'invoke' },
        { key: 'preview_pbom_object_match', label: { en_US: 'Match preview', zh_Hans: '匹配预览' }, actionType: 'invoke' },
        { key: 'save_pbom_object_features', label: { en_US: 'Save new revision', zh_Hans: '保存为新修订' }, actionType: 'invoke' },
        { key: 'start_pbom_extraction', label: { en_US: 'Extract features with Agent', zh_Hans: 'Agent 提取特征' }, actionType: 'invoke', inputSchema: { type: 'object', additionalProperties: false, required: ['rootId', 'expectedRevision', 'requestId'], properties: { rootId: { type: 'string', format: 'uuid' }, expectedRevision: { type: 'integer', minimum: 1 }, requestId: { type: 'string', format: 'uuid' } } } },
        { key: 'retry_pbom_extraction_batches', label: { en_US: 'Resume failed batches', zh_Hans: '继续失败批次' }, actionType: 'invoke', inputSchema: { type: 'object', additionalProperties: false, required: ['runId'], properties: { runId: { type: 'string', format: 'uuid' } } } },
        { key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar', icon: 'ri-refresh-line' },
        { key: 'download_pbom_template', label: { en_US: 'Download template', zh_Hans: '下载模板' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-file-download-line' },
        { key: 'preview_pbom_workbook', label: { en_US: 'Preview workbook', zh_Hans: '预览工作簿' }, actionType: 'invoke', transport: 'file', icon: 'ri-file-search-line' },
        { key: 'import_pbom_workbook', label: { en_US: 'Upload data', zh_Hans: '上传数据' }, actionType: 'invoke', transport: 'file', icon: 'ri-upload-cloud-line' },
        { key: 'sync_pbom_library', label: { en_US: 'Synchronize', zh_Hans: '同步数据' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-loop-left-line' },
        { key: 'index_pbom_domain_knowledge', label: { en_US: 'Rebuild knowledge index', zh_Hans: '重建知识索引' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-database-2-line' },
        { key: 'preview_pbom_super_bom_rebind', label: { en_US: 'Preview Super BOM version change', zh_Hans: '预检 Super BOM 版本变更' }, actionType: 'invoke', inputSchema: rebindInputSchema(false) },
        { key: 'rebind_pbom_super_bom_version', label: { en_US: 'Change linked Super BOM version', zh_Hans: '更改关联 Super BOM 版本' }, actionType: 'invoke', inputSchema: rebindInputSchema(true) },
        { key: 'set_pbom_status', label: { en_US: 'Set status', zh_Hans: '设置状态' }, actionType: 'invoke', placement: 'row' },
        { key: 'add_pbom_feature', label: { en_US: 'Add feature', zh_Hans: '添加特征' }, actionType: 'invoke', inputSchema: {
          type: 'object', required: ['rootId', 'expectedRevision', 'featureKey', 'value'], additionalProperties: false,
          properties: { rootId: { type: 'string', format: 'uuid' }, expectedRevision: { type: 'integer', minimum: 1 }, featureKey: { type: 'string', minLength: 1 },
            value: { anyOf: [{ type: 'string', minLength: 1 }, { type: 'number' }, { type: 'boolean' }, { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } }] } }
        } }
      ]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    if (isPublicWorkbenchOnly(context)) assertPanel(context, viewKey, 'pbom')
    const publicProject = isPublicWorkbenchOnly(context)
    if (!publicProject) assertMasterDataManage()
    const capabilities = runtime?.capabilities ?? this.runtimeCapabilities

    if (viewKey !== BOM_PBOM_LIBRARY_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    const table = parameter(query, 'table') ?? 'library'
    const rootIds = publicProject ? await this.caseProjects!.selectedPbomIds(context) : undefined
    if (rootIds && !['library', 'overview'].includes(table)) {
      if (!['detail', 'revisions'].includes(table) || !rootIds.includes(parameter(query, 'rootId') ?? '')) throw new Error('view_data_unavailable')
    }
    if ((publicProject && table !== 'overview') || (!publicProject && pbomReadOnly(context))) {
      const meta = { table, readOnly: true }
      if (table === 'detail') {
        const rootId = parameter(query, 'rootId')
        return { item: rootId ? await this.library.get(scope, rootId) : null, meta }
      }
      if (table === 'revisions') {
        const revisions = await this.library.revisions(scope, parameter(query, 'rootId') ?? '')
        return { items: rootIds ? revisions.filter(root => rootIds.includes(root.id)) : revisions, meta }
      }
      if (table !== 'library') return { items: [], total: 0, meta }
      const result = await this.library.list(scope, { rootIds, page: query.page, pageSize: query.pageSize, search: query.search, status: parameter(query, 'status') })
      return { items: result.items, total: result.total, meta }
    }
    if (table === 'object_package') return { item: await this.library.exportObjectPackage(scope, parameter(query, 'rootId') ?? '') }
    if (table === 'revisions') return { items: await this.library.revisions(scope, parameter(query, 'rootId') ?? '') }
    if (table === 'document_imports') return this.documentImports ? this.documentImports.list(scope, query.page) : { items: [], total: 0 }
    if (table === 'document_import') {
      const importId = parameter(query, 'importId'); if (!importId || !this.documentImports) return {}
      return { item: await this.documentImports.get(scope, { importId, draftId: parameter(query, 'draftId'), offset: ((query.page ?? 1) - 1) * 50, limit: 50 }) }
    }
    if (table === 'extractions') {
      const rootId = parameter(query, 'rootId')
      if (!rootId) return { items: [], total: 0 }
      const history = await this.library.extractionHistory(scope, rootId, query.page)
      const items = await Promise.all(history.items.map(run => extractionStatus(this.library, capabilities, context, run.id)))
      const latest = history.page === 1 ? items[0] : (await this.library.extractionHistory(scope, rootId, 1)).items[0]
      return { items, item: latest ? await extractionStatus(this.library, capabilities, context, latest.id) : null, total: history.total, meta: { page: history.page, pageSize: history.pageSize } }
    }
    if (table === 'extraction') {
      const rootId = parameter(query, 'rootId')
      const latest = rootId ? await this.library.latestExtraction(scope, rootId) : null
      return { item: latest ? await extractionStatus(this.library, capabilities, context, latest.id) : null, meta: { table } }
    }
    if (table === 'overview') {
      const overview = await this.library.overview(scope, {
        sourceSystem: parameter(query, 'sourceSystem'), productFamily: parameter(query, 'productFamily'),
        missingOnly: parameter(query, 'missingOnly') === 'true', page: query.page, pageSize: query.pageSize
      }, ...(rootIds ? [rootIds] as const : [] as const))
      return { item: overview, meta: { table, ...(publicProject ? { readOnly: true } : {}) } }
    }
    if (table === 'feature_options') {
      const rootId = parameter(query, 'rootId')
      if (!rootId) return { items: [], total: 0, meta: { table } }
      const result = await this.library.availableFeatures(scope, rootId)
      return { items: result.items, total: result.items.length, meta: { table, rootId, revision: result.revision } }
    }
    if (table === 'document_draft') {
      if (!this.documentImports) return {}
      const draftId = parameter(query, 'draftId')
      if (!draftId) throw new Error('缺少导入草稿 ID')
      const draft = await this.documentImports.dataSource.getRepository(PbomDocumentDraftEntity).findOneByOrFail(scopedWhere<PbomDocumentDraftEntity>(scope, { id: draftId }))
      if (draft.resultRootId) return { item: await this.library.get(scope, draft.resultRootId) }
      const nodes = draft.nodes.map(n => ({ ...n, id: n.nodeKey, level: nodeLevel(n.nodeKey, draft.nodes) }))
      const features = draft.features.map(f => ({ ...f, id: JSON.stringify([f.nodeKey, f.featureKey]), normalizedValue: f.value, featureName: f.featureKey, valueSource: 'agent:document' }))
      return { item: { root: { id: `draft:${draft.id}`, name: draft.name, itemNumber: draft.itemNumber, revision: draft.revision, version: draft.sourceRevision, status: 'draft', sourceType: 'agent', sourceSystem: 'agent:document', nodeCount: nodes.length }, nodes, features: features.filter(f => !f.nodeKey), nodeFeatures: features.filter(f => f.nodeKey), issues: draft.issues, projections: [] } }
    }
    if (table === 'detail') {
      const rootId = parameter(query, 'rootId')
      if (rootId) await this.recall.refreshGraphStatus(scope, rootId, context.hostId, 'Agent_BaseDataAdministrator')
      return { item: rootId ? await this.library.get(scope, rootId) : null, meta: { table } }
    }
    const page = Math.max(1, query.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 30))
    const result = await this.library.list(scope, { page, pageSize, search: query.search, status: parameter(query, 'status') })
    return { items: result.items, total: result.total, meta: { table, page, pageSize, sync: result.sync, superBomOptions: await this.library.publishedSuperBomOptions(scope) } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    if (isPublicWorkbenchOnly(context)) return failure('当前公开项目仅供查看。')
    assertMasterDataManage()

    if (viewKey !== BOM_PBOM_LIBRARY_VIEW_KEY) return failure('不支持的 View')
    if (pbomReadOnly(context)) return failure('此工作台仅支持查看 PBOM，请在基础数据管理员中维护修订。')
    const input = request.input as Record<string, unknown> | undefined
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'begin_pbom_mapping_review') return { ...success('已授权 Agent 自动确认', await this.library.beginMappingReview(scope, beginMappingReviewSchema.parse(input))), refresh: false }
      if (['get_pbom_mapping_review', 'cancel_pbom_mapping_review'].includes(actionKey)) return { ...success('组件确认状态', await this.library.mappingReview(scope, mappingReviewIdSchema.parse(input).runId, actionKey === 'cancel_pbom_mapping_review')), refresh: false }
      if (actionKey === 'start_pbom_extraction') return await startExtraction(this.library, this.runtimeCapabilities, context, request.input, this.extractionTasks)
      if (actionKey === 'retry_pbom_extraction_batches') {
        if (!this.extractionTasks) throw new Error('分批提取服务未启用')
        const input = z.object({ runId: z.string().uuid() }).strict().parse(request.input)
        return { ...success('已安排继续失败批次', { run: await this.extractionTasks.retry(scopeFromContext(context), input.runId) }), refresh: false }
      }
      if (actionKey === 'refresh') return success('标准 PBOM 库已刷新')
      if (actionKey === 'import_pbom_object_package') {
        const result = await this.library.importObjectPackage(scope, importPbomObjectDataSchema.parse(input))
        const importedRootIds = 'roots' in result ? result.roots.map((root) => root.id) : [result.root.id]
        return success('完整对象特征数据包已导入', { ...result, importedRootIds })
      }
      if (actionKey === 'preview_pbom_object_match') return { ...success('匹配预览已完成', await this.library.previewObjectMatch(scope, pbomObjectMatchSchema.parse(input))), refresh: false }
      if (actionKey === 'save_pbom_object_features') return success('对象特征已保存为新修订', await this.library.saveFeatures(scope, savePbomFeatureWorkspaceSchema.parse(input)))
      if (actionKey === 'add_pbom_feature') {
        const result = await this.library.addFeature(scope, addPbomFeatureSchema.parse(input))
        const projectionIndex = await this.indexDomainKnowledge(context, scope, [result.root.id]).catch(() => ({
          indexedRootCount: 0, unchangedCount: 0, warnings: ['特征已保存，知识索引待重建']
        }))
        return { ...success('特征已保存到新的 PBOM 修订', { ...result, projectionIndex }), refresh: false }
      }
      if (actionKey === 'download_pbom_template') return this.exportTemplate(context)
      if (actionKey === 'sync_pbom_library') {
        const result = await this.library.synchronize(scope)
        const projectionIndex = await this.indexDomainKnowledge(context, scope)
        return success(projectionMessage('标准 PBOM 同步已完成', projectionIndex), { ...result, projectionIndex })
      }
      if (actionKey === 'index_pbom_domain_knowledge') {
        const indexInput = z.object({
          rootId: z.string().uuid().optional(),
          rootIds: z.array(z.string().uuid()).min(1).max(100).optional(),
          force: z.boolean().optional()
        }).strict().parse(input ?? {})
        const targetRootIds = indexInput.rootIds ?? (indexInput.rootId ? [indexInput.rootId] : undefined)
        const force = indexInput.force ?? (indexInput.rootIds ? false : true)
        const projectionIndex = await this.indexDomainKnowledge(context, scope, targetRootIds, force)
        return success(projectionMessage('PBOM 领域知识索引已重建', projectionIndex), { projectionIndex })
      }
      if (actionKey === 'preview_pbom_super_bom_rebind') {
        return {
          ...success('PBOM 关联版本预检已完成', await this.library.previewSuperBomRebind(
            scope,
            inputString(input, 'rootId', true)!,
            inputString(input, 'targetSuperBomVersionId', true)!
          )),
          refresh: false
        }
      }
      if (actionKey === 'rebind_pbom_super_bom_version') {
        const expectedRevision = inputNumber(input, 'expectedRevision')
        if (!Number.isInteger(expectedRevision) || (expectedRevision ?? 0) < 1) throw new Error('expectedRevision 必须是正整数')
        const result = await this.library.rebindSuperBomVersion(
          scope,
          inputString(input, 'rootId', true)!,
          inputString(input, 'targetSuperBomVersionId', true)!,
          expectedRevision!
        )
        const root = result.root as { id?: string } | undefined
        const projectionIndex = await this.indexDomainKnowledge(context, scope, root?.id ? [root.id] : undefined)
        return success(projectionMessage('PBOM 已关联到新的 Super BOM 版本，并保留原修订作为历史记录', projectionIndex), {
          ...result,
          projectionIndex
        })
      }
      if (actionKey === 'set_pbom_status') {
        const status = inputString(input, 'status', true)
        if (status !== 'active' && status !== 'inactive') throw new Error('PBOM 状态无效')
        return success('标准 PBOM 状态已更新', await this.library.setStatus(scope, inputString(input, 'rootId', true)!, status))
      }
      return failure('不支持的标准 PBOM 操作')
    } catch (error) { return failure(error) }
  }

  async executeViewFileAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest, file: XpertViewFileActionFile): Promise<XpertViewActionResult> {
    if (isPublicWorkbenchOnly(context)) return failure('当前公开项目仅供查看。')
    assertMasterDataManage()

    if (pbomReadOnly(context)) return failure('此工作台仅支持查看 PBOM，请在基础数据管理员中维护修订。')
    if (viewKey !== BOM_PBOM_LIBRARY_VIEW_KEY || !['preview_pbom_workbook', 'import_pbom_workbook'].includes(actionKey)) return failure('不支持的标准 PBOM 文件操作')
    const input = request.input as Record<string, unknown> | undefined
    const superBomVersionId = inputString(input, 'superBomVersionId', actionKey === 'import_pbom_workbook')
    try {
      if (actionKey === 'preview_pbom_workbook') return { ...success('标准 PBOM 工作簿预览已生成', await this.library.previewWorkbook(scopeFromContext(context), file, superBomVersionId)), refresh: false }
      const scope = scopeFromContext(context)
      const result = await this.library.importWorkbook(scope, file, superBomVersionId!)
      if (result.indexDeferred) return success('原始 BOM 结构及资料已导入，未提取特征、未建立索引。请先启动 Agent 提取并复核特征，再手动建立知识索引。', result)
      const root = result.root as { id?: string } | undefined
      const projectionIndex = await this.indexDomainKnowledge(context, scope, root?.id ? [root.id] : undefined)
      return success(projectionMessage('标准 PBOM 工作簿已导入', projectionIndex), { ...result, projectionIndex })
    } catch (error) { return failure(error) }
  }

  async resolveViewFile(context: XpertResolvedViewHostContext, viewKey: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    if (isPublicWorkbenchOnly(context)) throw new Error('公开项目不提供原文件。')
    assertMasterDataManage()

    if (viewKey !== BOM_PBOM_LIBRARY_VIEW_KEY || request.purpose !== 'download') throw new Error('标准 PBOM 文件访问请求无效')
    const filePath = request.fileKey.trim()
    if (!filePath.startsWith(`${EXPORT_FOLDER}/`) || filePath.includes('..')) throw new Error('标准 PBOM 模板文件路径无效')
    const fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const reference = viewWorkspaceFileReference(context, { filePath, fileName, mimeType: XLSX_MIME_TYPE }, workspaceFiles)
    const resolved = await workspaceFiles.resolveFile(reference)
    return { reference: { ...reference, size: resolved.size ?? reference.size ?? null }, fileName, mimeType: XLSX_MIME_TYPE, ...(typeof resolved.size === 'number' ? { size: resolved.size } : {}) }
  }

  async getRemoteComponentEntry(context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    if (isPublicWorkbenchOnly(context)) return publicEntry(context, viewKey, 'pbom', component)
    assertMasterDataManage()

    if (viewKey !== BOM_PBOM_LIBRARY_VIEW_KEY || component.entry !== BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY) return { html: 'Unsupported component', contentType: 'text/html; charset=utf-8' }
    return loadRemoteComponent(BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY, 'Standard PBOM Library')
  }

  private async exportTemplate(context: XpertResolvedViewHostContext): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const created = this.workbooks.createTemplate(context.locale)
    const uploaded = await workspaceFiles.uploadBuffer({
      ...viewWorkspaceFileScope(context, workspaceFiles),
      buffer: created.buffer, originalName: created.fileName,
      mimeType: XLSX_MIME_TYPE, size: created.buffer.length, folder: EXPORT_FOLDER
    })
    return { ...success('标准 PBOM 导入模板已生成'), refresh: false, data: { file: { id: uploaded.filePath, fileKey: uploaded.filePath, name: created.fileName, mimeType: uploaded.mimeType, size: uploaded.size ?? created.buffer.length } } }
  }

  private async indexDomainKnowledge(
    context: XpertResolvedViewHostContext,
    scope: ReturnType<typeof scopeFromContext>,
    rootIds?: string[],
    force = false
  ) {
    const knowledgebaseIds = connectedKnowledgebaseIds(context)
    const status = await this.fourLayerKnowledge.getStatus(context.workspaceId, knowledgebaseIds)
    return this.recall.indexLibrary({
      scope,
      rootIds,
      force,
      runtime: {
        workspaceId: context.workspaceId ?? undefined,
        xpertId: context.hostId ?? undefined,
        agentKey: agentKeyFromContext(context),
        knowledgebaseIds,
        domainKnowledgebaseId: status.layers.find((layer) => layer.key === 'domain' && layer.connected)?.knowledgebaseId,
        requestedRetrievalMode: 'hybrid'
      }
    })
  }
}

function projectionMessage(
  base: string,
  projection: { indexedRootCount: number; unchangedCount: number; warnings: string[] }
) {
  if (projection.indexedRootCount > 0) return `${base}，并已将 ${projection.indexedRootCount} 个 PBOM 修订写入 BOM 领域知识库`
  if (projection.unchangedCount > 0) return `${base}；BOM 领域知识库中的 ${projection.unchangedCount} 个投影已是最新`
  return `${base}；BOM 领域知识投影未完成：${projection.warnings[0] ?? '没有可索引的启用 PBOM'}`
}

function rebindInputSchema(requireRevision: boolean) {
  return {
    type: 'object' as const,
    additionalProperties: false,
    required: ['rootId', 'targetSuperBomVersionId', ...(requireRevision ? ['expectedRevision'] : [])],
    properties: {
      rootId: { type: 'string' as const, format: 'uuid' },
      targetSuperBomVersionId: { type: 'string' as const, format: 'uuid' },
      ...(requireRevision ? { expectedRevision: { type: 'integer' as const, minimum: 1 } } : {})
    }
  }
}

function connectedKnowledgebaseIds(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('connections' in agent) || !Array.isArray(agent.connections)) return []
  return [...new Set(agent.connections.flatMap((connection) => {
    if (!connection || typeof connection !== 'object' || Array.isArray(connection)) return []
    return 'type' in connection && connection.type === 'knowledgebase' && 'id' in connection && typeof connection.id === 'string' && connection.id.trim()
      ? [connection.id.trim()]
      : []
  }))]
}

function agentKeyFromContext(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  return agent && typeof agent === 'object' && !Array.isArray(agent) && 'key' in agent && typeof agent.key === 'string' && agent.key.trim()
    ? agent.key.trim()
    : undefined
}

function nodeLevel(key: string, nodes: { nodeKey: string; parentNodeKey?: string }[]) {
  const seen = new Set<string>(); let level = 0; let node = nodes.find(n => n.nodeKey === key)
  while (node?.parentNodeKey && !seen.has(node.nodeKey)) { seen.add(node.nodeKey); level++; node = nodes.find(n => n.nodeKey === node?.parentNodeKey) }
  return level
}

/** A business workbench may inspect references without acquiring master-data mutation tools. */
function pbomReadOnly(context: XpertResolvedViewHostContext) {
  const features = context.capabilities?.features ?? []
  return features.includes(BOM_LIFECYCLE_WORKBENCH_FEATURE) && !features.includes(BOM_PBOM_LIBRARY_FEATURE)
}
