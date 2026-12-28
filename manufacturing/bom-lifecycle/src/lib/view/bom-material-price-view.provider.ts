import { assertMasterDataManage, canManageMasterData } from '../application/core/master-data-access'
import { MATERIAL_PRICE_ICON as ICON } from '../ui/module-icons'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type { IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema, XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult, XpertViewFileAccessRequest, XpertViewQuery } from '@xpert-ai/contracts'
import { AgentMiddlewareRuntimeCapabilityRegistry, ViewExtensionProvider, WorkspaceFilesRuntimeCapability, type IXpertViewExtensionProvider, type WorkspacePortableFileReference, type XpertViewFileActionFile, type XpertViewFileResource, type XpertViewProviderRuntime, XPERT_RUNTIME_CAPABILITIES_TOKEN } from '@xpert-ai/plugin-sdk'
import { MaterialPriceService } from '../application/nodes/quotation/material-price.service'
import { AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_LIFECYCLE_PLUGIN_NAME, BOM_MATERIAL_PRICE_FEATURE, BOM_MATERIAL_PRICE_MUTATION_TOOL_NAMES, BOM_MATERIAL_PRICE_REMOTE_ENTRY_KEY, BOM_MATERIAL_PRICE_VIEW_KEY, BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY } from '../constants'
import { failure, inputString, loadRemoteComponent, parameter, scopeFromContext, success } from './master-data-view.helpers'
import { toolCompletedHostEvents } from './tool-completed-host-events'

const EXPORT_FOLDER = 'exports/material-prices'
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'


@Injectable()
@ViewExtensionProvider(BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY)
export class BomMaterialPriceViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly prices: MaterialPriceService,
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}

  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' }

  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!canManageMasterData()) return []

    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_MATERIAL_PRICE_VIEW_KEY,
      title: { en_US: 'Material Price Lists', zh_Hans: '物料价格表' },
      description: { en_US: 'Govern imported, simulated and future external material prices used by costing.', zh_Hans: '治理成本核算使用的导入、模拟及未来外部同步物料价格。' },
      icon: ICON, hostType: 'agent', slot, order: fixed ? 35 : 25, refreshable: true,
      activation: { requiredFeatures: [BOM_MATERIAL_PRICE_FEATURE] },
      ...(fixed ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Material Prices', zh_Hans: '物料价格表' }, order: 35, icon: ICON } } } : {}),
      fileAccess: { purposes: ['download'] },
      source: { provider: BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_MATERIAL_PRICE_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, supportsSearch: true, supportsSelection: true, supportsParameters: true, defaultPageSize: 50 }, cache: { enabled: false } },
      hostEvents: toolCompletedHostEvents('material-price', BOM_MATERIAL_PRICE_MUTATION_TOOL_NAMES),
      actions: [
        { key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar' },
        { key: 'download_price_template', label: { en_US: 'Download template', zh_Hans: '下载模板' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'import_price_workbook', label: { en_US: 'Import workbook', zh_Hans: '上传价格表' }, actionType: 'invoke', transport: 'file' },
        { key: 'generate_simulated_prices', label: { en_US: 'Generate simulated prices', zh_Hans: '生成模拟价格' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'set_price_list_status', label: { en_US: 'Set status', zh_Hans: '设置状态' }, actionType: 'invoke', placement: 'row' }
      ]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    const _capabilities = runtime?.capabilities ?? this.runtimeCapabilities
    void _capabilities
    assertMasterDataManage()

    if (viewKey !== BOM_MATERIAL_PRICE_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    const table = parameter(query, 'table') ?? 'lists'
    const page = Math.max(1, query.page ?? 1)
    const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 50))
    if (table === 'entries') {
      const result = await this.prices.listPriceEntries(scope, { page, pageSize, priceListId: parameter(query, 'priceListId'), search: query.search, status: parameter(query, 'status') })
      return { items: result.items, total: result.total, meta: { table, page, pageSize } }
    }
    const result = await this.prices.listPriceLists(scope, { page, pageSize, search: query.search, status: parameter(query, 'status') })
    return { items: result.items, total: result.total, meta: { table, page, pageSize } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_MATERIAL_PRICE_VIEW_KEY) return failure('不支持的 View')
    const input = request.input as Record<string, unknown> | undefined
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'refresh') return success('物料价格表已刷新')
      if (actionKey === 'download_price_template') return this.exportTemplate(context)
      if (actionKey === 'generate_simulated_prices') return success('模拟物料价格表已生成', await this.prices.createSimulatedPriceList(scope, { name: inputString(input, 'name'), currency: inputString(input, 'currency') }))
      if (actionKey === 'set_price_list_status') {
        const status = inputString(input, 'status', true)
        if (status !== 'active' && status !== 'inactive') throw new Error('价格表状态无效')
        return success('物料价格表状态已更新', await this.prices.setStatus(scope, inputString(input, 'priceListId', true)!, status))
      }
      return failure('不支持的物料价格操作')
    } catch (error) { return failure(error) }
  }

  async executeViewFileAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest, file: XpertViewFileActionFile): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_MATERIAL_PRICE_VIEW_KEY || actionKey !== 'import_price_workbook') return failure('不支持的物料价格文件操作')
    const input = request.input as Record<string, unknown> | undefined
    try { return success('物料价格工作簿已导入', await this.prices.importWorkbook(scopeFromContext(context), file, { name: inputString(input, 'name'), currency: inputString(input, 'currency') })) }
    catch (error) { return failure(error) }
  }

  async resolveViewFile(context: XpertResolvedViewHostContext, viewKey: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    assertMasterDataManage()

    if (viewKey !== BOM_MATERIAL_PRICE_VIEW_KEY || request.purpose !== 'download') throw new Error('物料价格文件访问请求无效')
    const filePath = request.fileKey.trim()
    if (!filePath.startsWith(`${EXPORT_FOLDER}/`) || filePath.includes('..')) throw new Error('物料价格模板文件路径无效')
    const fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
    const reference = workspaceReference(context, filePath, fileName)
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const resolved = await workspaceFiles.resolveFile(reference)
    return { reference: { ...reference, size: resolved.size ?? reference.size ?? null }, fileName, mimeType: XLSX_MIME_TYPE, ...(typeof resolved.size === 'number' ? { size: resolved.size } : {}) }
  }

  async getRemoteComponentEntry(_context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    assertMasterDataManage()

    if (viewKey !== BOM_MATERIAL_PRICE_VIEW_KEY || component.entry !== BOM_MATERIAL_PRICE_REMOTE_ENTRY_KEY) return { html: 'Unsupported component', contentType: 'text/html; charset=utf-8' }
    return loadRemoteComponent(BOM_MATERIAL_PRICE_REMOTE_ENTRY_KEY, 'Material Price Lists')
  }

  private async exportTemplate(context: XpertResolvedViewHostContext): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const created = this.prices.createTemplate(context.locale)
    const uploaded = await workspaceFiles.uploadBuffer({ tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', xpertId: context.hostId, isolateByUser: false, buffer: created.buffer, originalName: created.fileName, mimeType: XLSX_MIME_TYPE, size: created.buffer.length, folder: EXPORT_FOLDER })
    return { ...success('物料价格导入模板已生成'), refresh: false, data: { file: { id: uploaded.filePath, fileKey: uploaded.filePath, name: created.fileName, mimeType: uploaded.mimeType, size: uploaded.size ?? created.buffer.length } } }
  }
}

function workspaceReference(context: XpertResolvedViewHostContext, filePath: string, fileName: string): WorkspacePortableFileReference { return { source: 'platform.workspace.files', filePath, workspacePath: filePath, tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', scopeId: context.hostId, xpertId: context.hostId, isolateByUser: false, originalName: fileName, name: fileName, mimeType: XLSX_MIME_TYPE } }
