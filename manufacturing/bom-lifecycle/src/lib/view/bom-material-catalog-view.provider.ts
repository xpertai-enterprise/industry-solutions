import { assertMasterDataManage, canManageMasterData } from '../application/core/master-data-access'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type { XpertExtensionViewManifest, XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewQuery, XpertViewFileAccessRequest } from '@xpert-ai/contracts'
import { AgentMiddlewareRuntimeCapabilityRegistry, ViewExtensionProvider, WorkspaceFilesRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type IXpertViewExtensionProvider, type XpertViewFileActionFile, type XpertViewFileResource, type XpertViewProviderRuntime } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_LIFECYCLE_PLUGIN_NAME, BOM_MATERIAL_CATALOG_FEATURE, BOM_MATERIAL_CATALOG_VIEW_KEY as KEY, BOM_MATERIAL_CATALOG_VIEW_PROVIDER_KEY as PROVIDER, BOM_MATERIAL_CATALOG_REMOTE_ENTRY_KEY as ENTRY } from '../constants'
import { MATERIAL_PRICE_ICON } from '../ui/module-icons'
import { MaterialCatalogService } from '../application/capabilities/master-data/material-catalog.service'
import { materialCatalogTemplate } from '../application/capabilities/master-data/material-catalog-workbook'
import { catalogDeclarationSchema } from '../domain/material-catalog'
import { failure, success, parameter, scopeFromContext, loadRemoteComponent } from './master-data-view.helpers'

const folder = 'exports/material-catalog'
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
@Injectable()
@ViewExtensionProvider(PROVIDER)
export class BomMaterialCatalogViewProvider implements IXpertViewExtensionProvider {
  constructor(readonly catalog: MaterialCatalogService, @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) readonly capabilities?: AgentMiddlewareRuntimeCapabilityRegistry) {}
  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' }
  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!canManageMasterData()) return []

    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    return [{ key: KEY, title: { en_US: 'Material Catalog', zh_Hans: '物料主数据' }, icon: MATERIAL_PRICE_ICON, hostType: 'agent', slot, order: 34,
      activation: { requiredFeatures: [BOM_MATERIAL_CATALOG_FEATURE] }, refreshable: true,
      ...(slot === AGENT_WORKBENCH_FIXED_SLOT ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Material Catalog', zh_Hans: '物料主数据' }, order: 34, icon: MATERIAL_PRICE_ICON } } } : {}),
      source: { provider: PROVIDER, plugin: BOM_LIFECYCLE_PLUGIN_NAME }, fileAccess: { purposes: ['download'] },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: ENTRY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, supportsSearch: true, supportsParameters: true, defaultPageSize: 50 }, cache: { enabled: false } },
      actions: [{ key: 'download_catalog_template', label: { en_US: 'Template', zh_Hans: '下载模板' }, actionType: 'invoke' },
        { key: 'import_catalog', label: { en_US: 'Import preview', zh_Hans: '导入预览' }, actionType: 'invoke', transport: 'file' },
        { key: 'update_catalog_settings', label: { en_US: 'Edit settings', zh_Hans: '修改设置' }, actionType: 'invoke' },
        { key: 'publish_catalog', label: { en_US: 'Publish', zh_Hans: '发布目录' }, actionType: 'invoke' }] }]
  }
  private assertAccess(context: XpertResolvedViewHostContext, key: string) {
    if (key !== KEY || !context.organizationId || !context.userId || !context.capabilities?.features?.includes(BOM_MATERIAL_CATALOG_FEATURE)) throw new Error('catalog_access_denied')
  }
  async getViewData(context: XpertResolvedViewHostContext, key: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime) {
    assertMasterDataManage()
    const _capabilities = runtime?.capabilities ?? this.capabilities
    void _capabilities

    this.assertAccess(context, key)
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 50)), offset = (Math.max(1, query.page ?? 1) - 1) * pageSize
    const snapshotId = parameter(query, 'snapshotId')
    return snapshotId ? this.catalog.items(scopeFromContext(context), z.string().uuid().parse(snapshotId), offset, pageSize, query.search) : this.catalog.list(scopeFromContext(context), offset, pageSize)
  }
  async executeViewAction(context: XpertResolvedViewHostContext, key: string, action: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    try {
      this.assertAccess(context, key)
      if (action === 'update_catalog_settings') return success('目录设置已保存 / Catalog settings saved', await this.catalog.updateSettings(scopeFromContext(context), z.object({ snapshotId: z.string().uuid(), expectedRevision: z.number().int().positive(), declaration: catalogDeclarationSchema }).strict().parse(request.input)))
      if (action === 'publish_catalog') return success('目录已发布 / Catalog published', await this.catalog.publish(scopeFromContext(context), z.object({ snapshotId: z.string().uuid(), expectedRevision: z.number().int().positive() }).strict().parse(request.input)))
      if (action === 'download_catalog_template') {
        const files = this.capabilities?.get(WorkspaceFilesRuntimeCapability)
        if (!files) throw new Error('workspace_files_unavailable')
        const buffer = materialCatalogTemplate()
        const uploaded = await files.uploadBuffer({ tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', xpertId: context.hostId, isolateByUser: false, buffer, originalName: 'material-catalog.xlsx', mimeType: mime, size: buffer.length, folder })
        return success('模板已生成 / Template ready', { fileKey: uploaded.filePath })
      }
      return failure('catalog_action_unknown')
    } catch (error) { return failure(error) }
  }
  async executeViewFileAction(context: XpertResolvedViewHostContext, key: string, action: string, request: XpertViewActionRequest, file: XpertViewFileActionFile) {
    assertMasterDataManage()

    try { this.assertAccess(context, key); if (action !== 'import_catalog') throw new Error('catalog_action_unknown')
      return success('草稿已生成，请检查预览 / Draft ready for review', await this.catalog.importWorkbook(scopeFromContext(context), file, catalogDeclarationSchema.parse(request.input)))
    } catch (error) { return failure(error) }
  }
  async resolveViewFile(context: XpertResolvedViewHostContext, key: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    assertMasterDataManage()

    this.assertAccess(context, key)
    if (request.purpose !== 'download' || !request.fileKey.startsWith(`${folder}/`) || request.fileKey.includes('..')) throw new Error('catalog_file_denied')
    const files = this.capabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!files) throw new Error('workspace_files_unavailable')
    const reference = { source: 'platform.workspace.files' as const, filePath: request.fileKey, workspacePath: request.fileKey, tenantId: context.tenantId, userId: context.userId, catalog: 'xperts' as const, scopeId: context.hostId, xpertId: context.hostId, isolateByUser: false, originalName: 'material-catalog.xlsx', name: 'material-catalog.xlsx', mimeType: mime }
    const resolved = await files.resolveFile(reference)
    return { reference, fileName: 'material-catalog.xlsx', mimeType: mime, ...(typeof resolved.size === 'number' ? { size: resolved.size } : {}) }
  }
  async getRemoteComponentEntry(context: XpertResolvedViewHostContext, key: string) {
    assertMasterDataManage()
 this.assertAccess(context, key); return loadRemoteComponent(ENTRY, 'Material Catalog') }
}
