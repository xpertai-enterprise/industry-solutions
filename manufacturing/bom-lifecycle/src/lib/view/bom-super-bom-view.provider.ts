import { z } from 'zod/v3'
import { FeatureMappingGenerationService } from '../application/capabilities/master-data/feature-mapping-generation.service'
import { assertMasterDataManage, canManageMasterData } from '../application/core/master-data-access'
import { SUPER_BOM_ICON as ICON } from '../ui/module-icons'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type {
  IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult,
  XpertViewFileAccessRequest, XpertViewQuery
} from '@xpert-ai/contracts'
import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import {
  AgentMiddlewareRuntimeCapabilityRegistry, AssistantTaskRuntimeCapability, ViewExtensionProvider, WorkspaceFilesRuntimeCapability,
  type IXpertViewExtensionProvider, type WorkspacePortableFileReference, type XpertViewFileActionFile,
  type XpertViewFileResource, type XpertViewProviderRuntime, XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import { SuperBomService } from '../application/capabilities/master-data/super-bom.service'
import { SuperBomImportService } from '../application/capabilities/master-data/super-bom-import.service'
import {
  SuperBomDrawingTrialExecutionService,
  type SuperBomDrawingTrialExecutionView
} from '../application/capabilities/master-data/super-bom-drawing-trial-execution.service'
import { normalizeUploadedFileName } from '../application/nodes/source-package/uploaded-file-name'
import {
  AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_LIFECYCLE_PLUGIN_NAME, BOM_SUPER_BOM_FEATURE,
  BOM_SUPER_BOM_MUTATION_TOOL_NAMES,
  BOM_SUPER_BOM_REMOTE_ENTRY_KEY, BOM_SUPER_BOM_VIEW_KEY, BOM_SUPER_BOM_VIEW_PROVIDER_KEY
} from '../constants'
import type { JsonObject } from '../domain/types'
import { SUPER_BOM_DRAWING_SOURCE_MIME_TYPES } from '../domain/super-bom-model'
import { failure, inputBoolean, inputNumber, inputObject, inputString, loadRemoteComponent, parameter, scopeFromContext, success } from './master-data-view.helpers'
import { toolCompletedHostEvents } from './tool-completed-host-events'

const SUPER_BOM_EXPORT_FOLDER = 'exports/super-bom'
const SUPER_BOM_DRAWING_FOLDER = 'uploads/super-bom/drawing-rules'
const SUPER_BOM_DRAWING_TRIAL_FOLDER = 'runtime/super-bom/drawing-rule-trials'
const PACKAGE_MIME_TYPE = 'application/zip'
const DRAWING_FILE_MAX_BYTES = 25 * 1024 * 1024
const DRAWING_TRIAL_RESULT_GRACE_MS = 15_000
const DRAWING_TRIAL_MISSING_RESULT_MESSAGE = '图纸识别任务结束，但没有返回带证据的试运行结果'
const DRAWING_MIME_TYPES = new Set<string>(SUPER_BOM_DRAWING_SOURCE_MIME_TYPES)



@Injectable()
@ViewExtensionProvider(BOM_SUPER_BOM_VIEW_PROVIDER_KEY)
export class BomSuperBomViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly service: SuperBomService,
    private readonly imports: SuperBomImportService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional()
    private readonly drawingTrialExecutions?: SuperBomDrawingTrialExecutionService,
    @Optional() private readonly mappingGeneration?: FeatureMappingGenerationService
  ) {}
  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' }

  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!canManageMasterData()) return []

    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_SUPER_BOM_VIEW_KEY,
      title: { en_US: 'Super BOM Library', zh_Hans: '超级 BOM' },
      description: { en_US: 'Govern versioned product features, extraction rules, structure nodes and rules.', zh_Hans: '治理版本化产品特征、提取规则、结构节点与选配规则。' },
      icon: ICON, hostType: 'agent', slot, order: fixed ? 32 : 22, refreshable: true,
      activation: { requiredFeatures: [BOM_SUPER_BOM_FEATURE] },
      ...(fixed ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Super BOM', zh_Hans: '超级 BOM' }, order: 32, icon: ICON } } } : {}),
      fileAccess: { purposes: ['preview', 'download'] },
      source: { provider: BOM_SUPER_BOM_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_SUPER_BOM_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: false, supportsSearch: false, supportsSelection: true, supportsParameters: true }, cache: { enabled: false } },
      clientCommands: [{
        key: WORKBENCH_NAVIGATION_OPEN_COMMAND,
        label: { en_US: 'Open trial execution', zh_Hans: '打开试运行执行记录' }
      }],
      hostEvents: toolCompletedHostEvents('super-bom', BOM_SUPER_BOM_MUTATION_TOOL_NAMES),
      actions: [
        { key: 'generate_feature_mapping', label: { en_US: 'Generate value mapping', zh_Hans: '生成取值映射' }, actionType: 'invoke', placement: 'row' },
        { key: 'prepare_super_bom_semantics', label: { en_US: 'Analyze descriptions', zh_Hans: '识别描述片段' }, actionType: 'invoke', placement: 'row' },
        { key: 'review_super_bom_description', label: { en_US: 'Review description', zh_Hans: '保存描述复核' }, actionType: 'invoke', placement: 'row' },
        { key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar', icon: 'ri-refresh-line' },
        { key: 'export_super_bom_package', label: { en_US: 'Export current version', zh_Hans: '导出当前版本' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-file-download-line' },
        { key: 'inspect_super_bom_package', label: { en_US: 'Inspect package', zh_Hans: '检查导入包' }, actionType: 'invoke', placement: 'row', icon: 'ri-file-search-line', transport: 'file' },
        { key: 'import_super_bom_package', label: { en_US: 'Upload data', zh_Hans: '上传数据' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-file-excel-2-line', transport: 'file' },
        { key: 'upload_super_bom_drawing_source', label: { en_US: 'Upload drawing source', zh_Hans: '上传图纸资料' }, actionType: 'invoke', placement: 'row', icon: 'ri-image-add-line', transport: 'file' },
        { key: 'run_super_bom_drawing_rule_trial', label: { en_US: 'Trial run', zh_Hans: '试运行' }, actionType: 'invoke', placement: 'row', icon: 'ri-play-line' },
        { key: 'create_super_bom_family', label: { en_US: 'Create family', zh_Hans: '新建产品族' }, actionType: 'invoke', placement: 'row' },
        { key: 'update_super_bom_family', label: { en_US: 'Update family', zh_Hans: '更新产品族' }, actionType: 'invoke', placement: 'row' },
        { key: 'set_super_bom_family_status', label: { en_US: 'Set family status', zh_Hans: '设置产品族状态' }, actionType: 'invoke', placement: 'row' },
        { key: 'delete_super_bom_family', label: { en_US: 'Delete family', zh_Hans: '删除空产品族' }, actionType: 'invoke', placement: 'row' },
        { key: 'renumber_super_bom_draft', label: { en_US: 'Allocate next version', zh_Hans: '调整为下一可用版本号' }, actionType: 'invoke', placement: 'row' },
        { key: 'create_super_bom_draft', label: { en_US: 'Create revision', zh_Hans: '新建修订' }, actionType: 'invoke', placement: 'row' },
        { key: 'ensure_super_bom_initial_draft', label: { en_US: 'Prepare import', zh_Hans: '准备导入' }, actionType: 'invoke', placement: 'row' },
        { key: 'save_super_bom_model', label: { en_US: 'Save model', zh_Hans: '保存模型' }, actionType: 'invoke', placement: 'row' },
        { key: 'publish_super_bom_version', label: { en_US: 'Publish version', zh_Hans: '发布版本' }, actionType: 'invoke', placement: 'row' },
        { key: 'delete_super_bom_draft', label: { en_US: 'Delete draft', zh_Hans: '删除草稿' }, actionType: 'invoke', placement: 'row' }
      ]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    assertMasterDataManage()
    const _capabilities = runtime?.capabilities ?? this.runtimeCapabilities
    void _capabilities

    if (viewKey !== BOM_SUPER_BOM_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    if (parameter(query, 'table') === 'source') {
      const result = await this.imports.query(scope, { versionId: parameter(query, 'versionId') || '', datasetId: parameter(query, 'datasetId'), kind: parameter(query, 'kind'), configurationId: parameter(query, 'configurationId'), key: parameter(query, 'key'), definitionRef: parameter(query, 'definitionRef'), state: parameter(query, 'state'), page: Number(parameter(query, 'page') || 1), pageSize: Number(parameter(query, 'pageSize') || 30) })
      return { items: result.items, total: result.total, meta: { table: 'source', page: result.page, pageSize: result.pageSize } }
    }
    if (parameter(query, 'table') === 'version') {
      const versionId = parameter(query, 'versionId')
      if (!versionId) return {}
      const item = await this.service.getVersion(scope, versionId)
      return { item, meta: { table: 'version' } }
    }
    const items = await this.service.listLibrary(scope)
    return { items, total: items.length, meta: { table: 'library' } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_SUPER_BOM_VIEW_KEY) return failure('不支持的 View')
    const input = request.input as Record<string, unknown> | undefined
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'generate_feature_mapping') {
        if (!this.mappingGeneration) throw new Error('取值映射生成服务尚未加载，请重启 API')
        return success('映射已生成，请检查对应关系并试算后保存', await this.mappingGeneration.generate(scope, input))
      }
      if (actionKey === 'prepare_super_bom_semantics') return success('描述候选已生成，尚待工程复核', await this.imports.prepareSemantics(scope, { versionId: inputString(input, 'versionId', true)!, datasetId: inputString(input, 'datasetId', true)!, expectedRevision: inputNumber(input, 'expectedRevision')! }))
      if (actionKey === 'review_super_bom_description') return success('描述复核已保存', await this.imports.reviewDescription(scope, input))
      if (actionKey === 'refresh') return success('超级 BOM 已刷新')
      if (actionKey === 'export_super_bom_package') {
        return await this.exportTemplate(context, scope, inputString(input, 'versionId', true)!)
      }
      if (actionKey === 'ensure_super_bom_initial_draft') return success('导入草稿已就绪', await this.service.ensureInitialDraft(scope, inputString(input, 'familyId', true)!))
      if (actionKey === 'create_super_bom_family') return success('超级 BOM 已创建，首版草稿可直接导入', await this.service.createFamily(scope, {
        code: inputString(input, 'familyCode', true)!, name: inputString(input, 'familyName', true)!, description: inputString(input, 'description')
      }))
      if (actionKey === 'update_super_bom_family') return success('超级 BOM 产品族已更新', await this.service.updateFamily(scope,
        inputString(input, 'familyId', true)!, { name: inputString(input, 'familyName', true)!, description: inputString(input, 'description') }))
      if (actionKey === 'set_super_bom_family_status') {
        const status = inputString(input, 'familyStatus', true)
        if (status !== 'active' && status !== 'inactive') throw new Error('产品族状态无效')
        return success(status === 'active' ? '产品族已启用' : '产品族已停用', await this.service.setFamilyStatus(scope, inputString(input, 'familyId', true)!, status))
      }
      if (actionKey === 'delete_super_bom_family') return success('空产品族已删除', await this.service.deleteFamily(scope, inputString(input, 'familyId', true)!))
      if (actionKey === 'renumber_super_bom_draft') return success('版本号已调整', await this.service.renumberDraft(scope, inputString(input, 'versionId', true)!, z.enum(['minor', 'major']).parse(input?.['upgrade'] ?? 'minor'), inputNumber(input, 'expectedRevision')!))
      if (actionKey === 'rename_super_bom_draft') return success('草稿已重命名', await this.service.renameDraft(scope, inputString(input, 'versionId', true)!, inputString(input, 'version', true)!, inputNumber(input, 'expectedRevision')!))
      if (actionKey === 'create_super_bom_draft') return success('超级 BOM 草稿已创建', await this.service.createDraft(scope, {
        familyId: inputString(input, 'familyId', true)!, upgrade: z.enum(['minor', 'major']).parse(input?.['upgrade'] ?? 'minor'),
        baseVersionId: inputString(input, 'baseVersionId'), changeSummary: inputString(input, 'changeSummary')
      }))
      if (actionKey === 'save_super_bom_model') return success('超级 BOM 模型已保存', await this.service.saveModel(scope,
        inputString(input, 'versionId', true)!, inputObject(input, 'model') as JsonObject))
      if (actionKey === 'run_super_bom_drawing_rule_trial') {
        return await this.runDrawingRuleTrial(context, scope, input)
      }
      if (actionKey === 'publish_super_bom_version') return success('超级 BOM 版本已发布', await this.service.publish(scope, inputString(input, 'versionId', true)!, inputNumber(input, 'expectedRevision')))
      if (actionKey === 'delete_super_bom_draft') return success('超级 BOM 草稿已删除', await this.service.deleteDraft(scope, inputString(input, 'versionId', true)!, inputNumber(input, 'expectedRevision')))
      return failure('不支持的超级 BOM 操作')
    } catch (error) { return failure(error) }
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_SUPER_BOM_VIEW_KEY || !['inspect_super_bom_package', 'import_super_bom_package', 'upload_super_bom_drawing_source'].includes(actionKey)) return failure('不支持的超级 BOM 文件操作')
    const input = request.input as Record<string, unknown> | undefined
    try {
      if (actionKey === 'upload_super_bom_drawing_source') {
        return await this.uploadDrawingSource(context, file, input)
      }
      if (actionKey === 'inspect_super_bom_package') {
        return { ...success('导入包完整性校验通过', await this.imports.inspect(file.buffer)), refresh: false }
      }
      const data = await this.imports.apply(scopeFromContext(context), file.buffer, {
        targetVersionId: inputString(input, 'targetVersionId'),
        familyCode: inputString(input, 'familyCode'),
        familyName: inputString(input, 'familyName'),
        version: inputString(input, 'version'),
        expectedRevision: inputNumber(input, 'expectedRevision')
      })
      return success('超级 BOM 数据已导入', data)
    } catch (error) { return failure(error) }
  }

  async resolveViewFile(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    request: XpertViewFileAccessRequest
  ): Promise<XpertViewFileResource> {
    assertMasterDataManage()

    if (viewKey !== BOM_SUPER_BOM_VIEW_KEY) throw new Error('超级 BOM 文件访问请求无效')
    const filePath = request.fileKey.trim()
    const templateDownload = request.purpose === 'download' && filePath.startsWith(`${SUPER_BOM_EXPORT_FOLDER}/`)
    const drawingPreview = request.purpose === 'preview' && filePath.startsWith(`${SUPER_BOM_DRAWING_FOLDER}/`)
    if ((!templateDownload && !drawingPreview) || filePath.includes('..')) throw new Error('超级 BOM 文件访问请求无效')
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const resolved = await workspaceFiles.resolveFile(workspaceReference(context, filePath, filePath.slice(filePath.lastIndexOf('/') + 1), templateDownload ? PACKAGE_MIME_TYPE : undefined))
    const fileName = resolved.name || filePath.slice(filePath.lastIndexOf('/') + 1)
    const mimeType = templateDownload ? PACKAGE_MIME_TYPE : drawingMimeType(fileName, resolved.mimeType)
    if (drawingPreview && !DRAWING_MIME_TYPES.has(mimeType)) throw new Error('图纸资料类型不支持预览')
    return {
      reference: workspaceReference(context, filePath, fileName, mimeType, resolved.size),
      fileName,
      mimeType,
      ...(typeof resolved.size === 'number' ? { size: resolved.size } : {})
    }
  }

  async getRemoteComponentEntry(_context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    assertMasterDataManage()

    if (viewKey !== BOM_SUPER_BOM_VIEW_KEY || component.entry !== BOM_SUPER_BOM_REMOTE_ENTRY_KEY) return { html: 'Unsupported component', contentType: 'text/html; charset=utf-8' }
    return loadRemoteComponent(BOM_SUPER_BOM_REMOTE_ENTRY_KEY, 'Super BOM')
  }

  private async exportTemplate(
    context: XpertResolvedViewHostContext,
    scope: ReturnType<typeof scopeFromContext>,
    versionId: string
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const created = await this.imports.exportPackage(scope, versionId)
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.hostId,
      isolateByUser: false,
      buffer: created.buffer,
      originalName: created.fileName,
      mimeType: PACKAGE_MIME_TYPE,
      size: created.buffer.length,
      folder: SUPER_BOM_EXPORT_FOLDER
    })
    return {
      ...success('当前超级 BOM 版本已导出'),
      refresh: false,
      data: {
        file: {
          id: uploaded.filePath,
          fileKey: uploaded.filePath,
          targetId: versionId ?? 'blank-template',
          name: created.fileName,
          mimeType: uploaded.mimeType,
          size: uploaded.size ?? created.buffer.length
        }
      }
    }
  }

  private async uploadDrawingSource(
    context: XpertResolvedViewHostContext,
    file: XpertViewFileActionFile,
    input: Record<string, unknown> | undefined
  ): Promise<XpertViewActionResult> {
    if (!file.buffer.length) throw new Error('图纸文件为空')
    if (file.buffer.length > DRAWING_FILE_MAX_BYTES) throw new Error('图纸文件不能超过 25 MB')
    const fileName = normalizeUploadedFileName(file.originalname) || '汽车驱动电机图纸.png'
    const mimeType = drawingMimeType(fileName, file.mimetype)
    if (!mimeType) throw new Error('仅支持 PNG、JPG、WebP、GIF 或 PDF 文件')
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const source = inputString(input, 'source') === 'clipboard' ? 'clipboard' : 'upload'
    const versionId = inputString(input, 'versionId', true)!
    const featureKey = inputString(input, 'featureKey', true)!
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.hostId,
      isolateByUser: false,
      buffer: file.buffer,
      originalName: fileName,
      mimeType,
      size: file.buffer.length,
      folder: SUPER_BOM_DRAWING_FOLDER,
      metadata: { versionId, featureKey, source }
    })
    return {
      ...success('图纸资料已上传'),
      refresh: false,
      data: {
        file: {
          id: uploaded.filePath,
          fileKey: uploaded.filePath,
          targetId: versionId,
          name: fileName,
          mimeType,
          size: uploaded.size ?? file.buffer.length,
          source
        }
      }
    }
  }

  private async runDrawingRuleTrial(
    context: XpertResolvedViewHostContext,
    scope: ReturnType<typeof scopeFromContext>,
    input: Record<string, unknown> | undefined
  ): Promise<XpertViewActionResult> {
    const operation = inputString(input, 'operation') ?? 'start'
    if (operation === 'history') return this.drawingRuleTrialHistory(context, scope, input)
    if (operation === 'status') return this.drawingRuleTrialStatus(context, scope, input)
    if (operation !== 'start') throw new Error('图纸规则试运行操作无效')

    const versionId = inputString(input, 'versionId', true)!
    const featureKey = inputString(input, 'featureKey', true)!
    const sourceFile = inputObject(input, 'sourceFile')
    const rule = inputObject(input, 'rule')
    const fileKey = requiredDrawingTrialText(sourceFile, 'fileKey', '图纸文件标识', 1_000)
    if (!fileKey.startsWith(`${SUPER_BOM_DRAWING_FOLDER}/`) || fileKey.includes('..')) throw new Error('图纸文件引用无效')
    const fileName = requiredDrawingTrialText(sourceFile, 'name', '图纸文件名称', 500)
    const suppliedMimeType = requiredDrawingTrialText(sourceFile, 'mimeType', '图纸文件类型', 100)
    const mimeType = drawingMimeType(fileName, suppliedMimeType)
    if (!mimeType || !DRAWING_MIME_TYPES.has(mimeType)) throw new Error('图纸文件类型不支持识别')
    const locator = drawingTrialLocator(rule)

    await this.service.getVersion(scope, versionId)
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask) throw new Error('当前平台未提供图纸识别任务能力')
    const reference = workspaceReference(context, fileKey, fileName, mimeType)
    const resolved = await workspaceFiles.resolveFile(reference)
    const understood = await workspaceFiles.understandFile({
      ...reference,
      originalName: fileName,
      mimeType,
      size: resolved.size,
      purpose: 'workspace',
      parseMode: 'deep',
      runInline: false,
      conversationId: null,
      threadId: null,
      metadata: { workflow: 'super-bom-drawing-rule-trial', versionId, featureKey }
    })
    const trialId = randomUUID()
    await this.drawingTrialExecutions?.recordQueued({
      trialId,
      versionId,
      featureKey,
      sourceFileKey: fileKey,
      sourceFileName: fileName,
      xpertId: context.hostId,
      scope
    })
    let task
    try {
      task = await assistantTask.startTask({
        xpertId: context.hostId,
        clientMessageId: `super-bom-drawing-rule-trial:${trialId}`,
        prompt: drawingRuleTrialPrompt(trialId, featureKey, fileName, locator),
        files: [{
          id: understood.id,
          fileId: understood.fileId,
          fileAssetId: understood.fileAssetId,
          storageFileId: understood.storageFileId,
          originalName: fileName,
          mimeType,
          size: resolved.size
        }],
        context: { superBomDrawingRuleTrial: { trialId, versionId, featureKey, readOnly: true } }
      })
    } catch (error) {
      await this.drawingTrialExecutions?.update(scope, trialId, {
        status: 'failed',
        errorMessage: error instanceof Error ? error.message : '图纸识别任务启动失败'
      })
      throw error
    }
    const execution = await this.drawingTrialExecutions?.updateTask({ trialId, scope, task })
    if (task.status === 'failed' || task.status === 'interrupted') {
      throw new Error(task.errorMessage || '图纸识别任务启动失败')
    }
    return {
      ...success('图纸规则试运行已启动'),
      refresh: false,
      data: {
        trialId,
        status: task.status,
        task: compactAssistantTask(task),
        ...(execution ? { execution } : {})
      }
    }
  }

  private async drawingRuleTrialStatus(
    context: XpertResolvedViewHostContext,
    scope: ReturnType<typeof scopeFromContext>,
    input: Record<string, unknown> | undefined
  ): Promise<XpertViewActionResult> {
    const trialId = inputString(input, 'trialId', true)!
    if (!UUID_PATTERN.test(trialId)) throw new Error('图纸规则试运行标识无效')
    const result = await this.readDrawingTrialResult(context, trialId)
    if (result) {
      const execution = await this.drawingTrialExecutions?.update(scope, trialId, {
        status: 'succeeded',
        resultStatus: drawingTrialResultStatus(result),
        message: optionalTrialText(result, 'message', 10_000),
        errorMessage: null
      })
      return {
        ...success('图纸规则试运行已完成', { ...result, ...(execution ? { execution } : {}) }),
        refresh: false
      }
    }

    const persisted = await this.drawingTrialExecutions?.find(scope, trialId)
    const taskInput = persisted ?? inputObject(input, 'task')
    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask?.getTaskStatus) throw new Error('当前平台无法查询图纸识别任务状态')
    const status = await assistantTask.getTaskStatus({
      xpertId: context.hostId,
      taskId: optionalTrialText(taskInput, 'taskId', 500),
      executionId: optionalTrialText(taskInput, 'executionId', 500),
      conversationId: optionalTrialText(taskInput, 'conversationId', 500),
      threadId: optionalTrialText(taskInput, 'threadId', 500)
    })
    if (!status) throw new Error('图纸识别任务不存在或不可访问')
    const execution = await this.drawingTrialExecutions?.updateTask({ trialId, scope, task: status })
    if (status.status === 'failed' || status.status === 'interrupted') {
      throw new Error(status.errorMessage || '图纸识别任务未完成')
    }
    if (status.status === 'succeeded') {
      const errorMessage = DRAWING_TRIAL_MISSING_RESULT_MESSAGE
      if (drawingTrialResultGraceExpired(execution)) {
        await this.drawingTrialExecutions?.update(scope, trialId, { resultStatus: 'failed', errorMessage })
        throw new Error(errorMessage)
      }
      return {
        ...success('图纸识别任务已完成，正在同步试运行结果'),
        refresh: false,
        data: { trialId, status: status.status, task: compactAssistantTask(status), ...(execution ? { execution } : {}) }
      }
    }
    return {
      ...success('图纸规则试运行进行中'),
      refresh: false,
      data: { trialId, status: status.status, task: compactAssistantTask(status), ...(execution ? { execution } : {}) }
    }
  }

  private async drawingRuleTrialHistory(
    context: XpertResolvedViewHostContext,
    scope: ReturnType<typeof scopeFromContext>,
    input: Record<string, unknown> | undefined
  ): Promise<XpertViewActionResult> {
    const versionId = inputString(input, 'versionId', true)!
    const featureKey = inputString(input, 'featureKey', true)!
    await this.service.getVersion(scope, versionId)
    const history = await this.drawingTrialExecutions?.list({ versionId, featureKey, scope, limit: 12 }) ?? []
    const executions = await Promise.all(history.map((execution) => this.synchronizeDrawingTrialExecution(context, scope, execution)))
    return {
      ...success('已读取图纸规则试运行记录', { executions }),
      refresh: false
    }
  }

  private async synchronizeDrawingTrialExecution(
    context: XpertResolvedViewHostContext,
    scope: ReturnType<typeof scopeFromContext>,
    execution: SuperBomDrawingTrialExecutionView
  ): Promise<SuperBomDrawingTrialExecutionView> {
    if (!execution.resultStatus || execution.errorMessage === DRAWING_TRIAL_MISSING_RESULT_MESSAGE) {
      try {
        const result = await this.readDrawingTrialResult(context, execution.trialId)
        if (result) {
          return await this.drawingTrialExecutions?.update(scope, execution.trialId, {
            status: 'succeeded',
            resultStatus: drawingTrialResultStatus(result),
            message: optionalTrialText(result, 'message', 10_000),
            errorMessage: null
          }) ?? execution
        }
      } catch (error) {
        return await this.drawingTrialExecutions?.update(scope, execution.trialId, {
          resultStatus: 'failed',
          errorMessage: error instanceof Error ? error.message : '试运行结果不可读'
        }) ?? execution
      }
    }
    if (execution.status === 'succeeded' && !execution.resultStatus) {
      if (!drawingTrialResultGraceExpired(execution)) return execution
      return await this.drawingTrialExecutions?.update(scope, execution.trialId, {
        resultStatus: 'failed',
        errorMessage: DRAWING_TRIAL_MISSING_RESULT_MESSAGE
      }) ?? execution
    }
    if (!['queued', 'running', 'unknown'].includes(execution.status)) return execution

    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask?.getTaskStatus) return execution
    try {
      const task = await assistantTask.getTaskStatus({
        xpertId: context.hostId,
        taskId: execution.taskId ?? undefined,
        executionId: execution.executionId ?? undefined,
        conversationId: execution.conversationId ?? undefined,
        threadId: execution.threadId ?? undefined
      })
      if (!task) return execution
      return await this.drawingTrialExecutions?.updateTask({
        trialId: execution.trialId,
        scope,
        task,
        errorMessage: task.errorMessage
      }) ?? execution
    } catch {
      return execution
    }
  }

  private async readDrawingTrialResult(
    context: XpertResolvedViewHostContext,
    trialId: string
  ): Promise<Record<string, unknown> | undefined> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const resultPath = `${SUPER_BOM_DRAWING_TRIAL_FOLDER}/${trialId}.json`
    try {
      const resultFile = await workspaceFiles.readBuffer(workspaceReference(context, resultPath, `${trialId}.json`, 'application/json'))
      const result = JSON.parse(resultFile.buffer.toString('utf8')) as unknown
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('图纸识别任务返回了无效结果')
      return result as Record<string, unknown>
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof Error && error.message === '图纸识别任务返回了无效结果') throw error
      return undefined
    }
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function drawingTrialLocator(rule: Record<string, unknown>) {
  const measurement = requiredDrawingTrialText(rule, 'measurement', '读取方式', 32)
  if (!['radius', 'diameter', 'length', 'angle'].includes(measurement)) throw new Error('读取方式无效')
  const expectedValue = rule['expectedValue']
  if (expectedValue !== undefined && (typeof expectedValue !== 'number' || !Number.isFinite(expectedValue))) throw new Error('预期结果必须是数字')
  return {
    scope: requiredDrawingTrialText(rule, 'scope', '图纸范围', 1_000),
    reference: requiredDrawingTrialText(rule, 'reference', '定位参照', 1_000),
    target: requiredDrawingTrialText(rule, 'target', '目标位置', 2_000),
    measurement,
    unit: requiredDrawingTrialText(rule, 'unit', '单位', 32),
    ...(typeof expectedValue === 'number' ? { expectedValue } : {})
  }
}

function drawingTrialResultStatus(result: Record<string, unknown>) {
  const status = optionalTrialText(result, 'status', 32)
  if (status === 'matched' || status === 'ambiguous' || status === 'not_found' || status === 'failed') return status
  throw new Error('图纸识别任务返回了无效结果')
}

function drawingTrialResultGraceExpired(execution?: SuperBomDrawingTrialExecutionView) {
  if (!execution?.completedAt) return false
  const completedAt = Date.parse(execution.completedAt)
  return Number.isFinite(completedAt) && Date.now() - completedAt >= DRAWING_TRIAL_RESULT_GRACE_MS
}

function drawingRuleTrialPrompt(
  trialId: string,
  featureKey: string,
  fileName: string,
  locator: ReturnType<typeof drawingTrialLocator>
) {
  const expected = locator.expectedValue === undefined
    ? '未提供。'
    : `${locator.expectedValue} ${locator.unit}。它只用于识别完成后的比对，禁止把它当成图纸识别结果。`
  return `执行一次只读的超级 BOM 图纸取值规则试运行。请直接检查随任务附带的原始文件“${fileName}”，不得修改超级 BOM、产品特征或规则。

产品特征：${featureKey}
图纸范围：${locator.scope}
定位参照：${locator.reference}
目标位置：${locator.target}
读取方式：${locator.measurement}
目标单位：${locator.unit}
用户预期值：${expected}

查看原图要求：
- PNG、JPEG 或 WebP 图片必须先对当前附件的 workspace 路径调用 view_image，再根据实际可见图形和标注定位；不得用 parsed_file_search、parsed_file_read 或 parsed_file_preview 代替看图，也不得因为附件没有文本块或语义索引就判定失败。
- PDF 必须先调用 parsed_file_page_images 获取相关页的完整页面 workspacePath，再调用 view_image 查看实际页面；分页转换只负责生成可查看页面，不能作为尺寸识别证据。
- 如果当前任务没有提供 view_image，必须返回 failed 并明确说明缺少图像查看能力；禁止只根据文件名、解析状态、OCR 摘要或常识猜测结果。

识别要求：
1. 必须先按“图纸范围 → 定位参照 → 目标位置”在图中独立定位，再读取尺寸；不要只做全文 OCR 关键词匹配。
2. 如果图纸标注的是直径而规则要求半径（或相反），可以换算，但必须在 derivation 中写清原标注和换算。
3. 只有目标唯一且有可复核证据时才返回 matched；存在多个可能目标时返回 ambiguous；图中没有足够信息时返回 not_found；文件不可读时返回 failed。
4. evidence 至少说明页码（如适用）、图中位置、观察到的标注以及为什么它对应目标。不要虚构像素坐标或不存在的标注。
5. 完成后必须从当前实际提供的工具中调用且只调用一个图纸试运行完成工具，trialId 使用 ${trialId}。兼容名称仅为 bom_lifecycle_complete_drawing_rule_trial 或 super_bom_complete_drawing_rule_trial；选择当前工具列表中存在的那个，不要调用未提供的名称，也不要只用自然语言回复。`
}

function compactAssistantTask(task: {
  status: string
  taskId?: string
  executionId?: string
  conversationId?: string
  threadId?: string
}) {
  return {
    status: task.status,
    ...(task.taskId ? { taskId: task.taskId } : {}),
    ...(task.executionId ? { executionId: task.executionId } : {}),
    ...(task.conversationId ? { conversationId: task.conversationId } : {}),
    ...(task.threadId ? { threadId: task.threadId } : {})
  }
}

function requiredDrawingTrialText(input: Record<string, unknown>, key: string, label: string, maxLength: number) {
  const value = optionalTrialText(input, key, maxLength)
  if (!value) throw new Error(`${label}不能为空`)
  return value
}

function optionalTrialText(input: Record<string, unknown>, key: string, maxLength: number) {
  const value = input[key]
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new Error(`${key} 必须是文本`)
  const normalized = value.trim()
  if (!normalized) return undefined
  if (normalized.length > maxLength) throw new Error(`${key} 内容过长`)
  return normalized
}

function workspaceReference(
  context: XpertResolvedViewHostContext,
  filePath: string,
  fileName: string,
  mimeType?: string,
  size?: number
): WorkspacePortableFileReference {
  return {
    source: 'platform.workspace.files',
    filePath,
    workspacePath: filePath,
    tenantId: context.tenantId,
    userId: context.userId,
    catalog: 'xperts',
    scopeId: context.hostId,
    xpertId: context.hostId,
    isolateByUser: false,
    originalName: fileName,
    name: fileName,
    mimeType: mimeType ?? null,
    size: size ?? null
  }
}

function drawingMimeType(fileName: string, mimeType?: string) {
  const normalized = mimeType?.trim().toLowerCase() ?? ''
  if (DRAWING_MIME_TYPES.has(normalized)) return normalized
  const lowerName = fileName.toLowerCase()
  if (lowerName.endsWith('.png')) return 'image/png'
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg'
  if (lowerName.endsWith('.webp')) return 'image/webp'
  if (lowerName.endsWith('.gif')) return 'image/gif'
  if (lowerName.endsWith('.pdf')) return 'application/pdf'
  return ''
}
