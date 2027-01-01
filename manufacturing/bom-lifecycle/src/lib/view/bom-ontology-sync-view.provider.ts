import { assertMasterDataManage, canManageMasterData } from '../application/core/master-data-access'
import { ONTOLOGY_SYNC_ICON as ICON } from '../ui/module-icons'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type {
  IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult, XpertViewQuery
} from '@xpert-ai/contracts'
import { ViewExtensionProvider, type IPluginConfigResolver, type IXpertViewExtensionProvider, type XpertViewProviderRuntime, PLUGIN_CONFIG_RESOLVER_TOKEN } from '@xpert-ai/plugin-sdk'
import { BomOntologySyncService } from '../application/capabilities/master-data/bom-ontology-sync.service'
import { buildBomOntologyTemplate } from '../domain/bom-ontology'
import { resolveOntologySystemEnabled } from '../bom-lifecycle.config'
import {
  AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_ONTOLOGY_SYNC_FEATURE, BOM_ONTOLOGY_SYNC_MUTATION_TOOL_NAMES, BOM_ONTOLOGY_SYNC_REMOTE_ENTRY_KEY,
  BOM_ONTOLOGY_SYNC_VIEW_KEY, BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY
} from '../constants'
import {
  failure, inputBoolean, inputString, loadRemoteComponent, scopeFromContext, success
} from './master-data-view.helpers'
import { toolCompletedHostEvents } from './tool-completed-host-events'



@Injectable()
@ViewExtensionProvider(BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY)
export class BomOntologySyncViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly service: BomOntologySyncService,
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly configResolver?: IPluginConfigResolver
  ) {}

  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!canManageMasterData()) return []

    if (!resolveOntologySystemEnabled(this.configResolver, scopeFromContext(context))) return []
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_ONTOLOGY_SYNC_VIEW_KEY,
      title: { en_US: 'BOM Ontology Sync', zh_Hans: 'BOM 本体同步' },
      description: { en_US: 'Publish the code-owned BOM ontology definition to Data-Xpert.', zh_Hans: '将代码内受控的 BOM 本体定义校验并发布到 Data-Xpert。' },
      icon: ICON, hostType: 'agent', slot, order: fixed ? 31 : 21, refreshable: true,
      activation: { requiredFeatures: [BOM_ONTOLOGY_SYNC_FEATURE] },
      ...(fixed ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Ontology Sync', zh_Hans: '本体同步' }, order: 31, icon: ICON } } } : {}),
      source: { provider: BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_ONTOLOGY_SYNC_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: false, supportsSearch: false, supportsParameters: true }, cache: { enabled: false } },
      hostEvents: toolCompletedHostEvents('ontology-sync', BOM_ONTOLOGY_SYNC_MUTATION_TOOL_NAMES),
      actions: [
        { key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar', icon: 'ri-refresh-line' },
        { key: 'sync_bom_ontology_definition', label: { en_US: 'Import to Data-Xpert', zh_Hans: '导入到 Data-Xpert' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-database-2-line' },
        { key: 'export_bom_ontology_template', label: { en_US: 'Download ontology template', zh_Hans: '下载本体模板' }, actionType: 'invoke', placement: 'toolbar', icon: 'ri-file-code-line' }
      ],
      clientCommands: [{
        key: 'workbench.file.download',
        label: { en_US: 'Download file', zh_Hans: '下载文件' },
        description: { en_US: 'Download a generated text artifact.', zh_Hans: '下载生成的文本制品。' }
      }]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, _query: XpertViewQuery, _runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_ONTOLOGY_SYNC_VIEW_KEY) return {}
    if (!resolveOntologySystemEnabled(this.configResolver, scopeFromContext(context))) {
      return { meta: { errorCode: 'data_xpert_disabled' } }
    }
    const item = await this.service.getWorkbench(scopeFromContext(context))
    return { item, summary: item.counts, meta: { table: 'ontology_sync' } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_ONTOLOGY_SYNC_VIEW_KEY) return failure('不支持的 View')
    if (!resolveOntologySystemEnabled(this.configResolver, scopeFromContext(context))) return failure('本体系统开关已关闭（ontologySystemEnabled=false）')
    try {
      if (actionKey === 'refresh') return success('BOM 本体状态已刷新')
      if (actionKey === 'export_bom_ontology_template') {
        const format = inputString(request.input as Record<string, unknown> | undefined, 'format') ?? 'rdfxml'
        if (format !== 'rdfxml' && format !== 'turtle') throw new Error('本体模板格式必须是 rdfxml 或 turtle')
        return success('BOM 本体模板已生成', {
          artifact: buildBomOntologyTemplate(format)
        })
      }
      if (actionKey === 'sync_bom_ontology_definition' || actionKey === 'sync_ontology_to_data_xpert') {
        const data = await this.service.synchronize(scopeFromContext(context), {
          confirmOverwrite: inputBoolean(request.input as Record<string, unknown> | undefined, 'confirmOverwrite')
        })
        return success(data.run.status === 'configuration_required' ? '同步程序已就绪，请先配置 Data-Xpert API' : 'BOM 本体已同步到 Data-Xpert', data)
      }
      return failure('不支持的本体操作')
    } catch (error) { return failure(error) }
  }

  async getRemoteComponentEntry(context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    assertMasterDataManage()

    if (viewKey !== BOM_ONTOLOGY_SYNC_VIEW_KEY || component.entry !== BOM_ONTOLOGY_SYNC_REMOTE_ENTRY_KEY) return { html: 'Unsupported component', contentType: 'text/html; charset=utf-8' }
    if (!resolveOntologySystemEnabled(this.configResolver, scopeFromContext(context))) {
      return { html: 'Ontology system disabled', contentType: 'text/html; charset=utf-8' }
    }
    return loadRemoteComponent(BOM_ONTOLOGY_SYNC_REMOTE_ENTRY_KEY, 'BOM Ontology Sync')
  }
}
