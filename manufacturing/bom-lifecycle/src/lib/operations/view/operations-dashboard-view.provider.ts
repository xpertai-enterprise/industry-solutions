import { OPERATIONS_ANALYTICS_ICON as ICON } from '../../ui/module-icons'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type { IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema, XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult, XpertViewFileAccessRequest, XpertViewQuery } from '@xpert-ai/contracts'
import { AgentMiddlewareRuntimeCapabilityRegistry, ViewExtensionProvider, WorkspaceFilesRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type IXpertViewExtensionProvider, type WorkspacePortableFileReference, type XpertViewFileResource, type XpertViewProviderRuntime } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import { AGENT_WORKBENCH_FIXED_SLOT, BOM_LIFECYCLE_PLUGIN_NAME, BOM_OPERATIONS_ANALYTICS_FEATURE, BOM_OPERATIONS_DASHBOARD_REMOTE_ENTRY_KEY, BOM_OPERATIONS_DASHBOARD_VIEW_KEY, BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY } from '../../constants'
import { loadRemoteComponent } from '../../view/master-data-view.helpers'
import { CaseOperationsService } from '../application/case-operations.service'
import { OperationsProjectionService } from '../application/operations-projection.service'
import { operationFailure, operationSuccess, operationsScope, parameterString, supportsOperationsHost } from './operations-view.helpers'

const CSV_MIME = 'text/csv; charset=utf-8'
const EXPORT_FOLDER = 'exports/operations-dashboard'
const filtersSchema = z.object({
  from: z.string().datetime(), to: z.string().datetime(), caseType: z.enum(['sales_inquiry', 'bom']).optional(),
  templateKey: z.string().trim().max(120).optional(), customerCode: z.string().trim().max(120).optional(),
  productFamily: z.string().trim().max(160).optional(), priority: z.enum(['low', 'normal', 'high', 'critical']).optional(),
  queue: z.string().trim().max(160).optional()
}).strict()

@Injectable()
@ViewExtensionProvider(BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY)
export class OperationsDashboardViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly operations: CaseOperationsService,
    private readonly projection: OperationsProjectionService,
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}
  supports(context: XpertResolvedViewHostContext) { return supportsOperationsHost(context, BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst, BOM_OPERATIONS_ANALYTICS_FEATURE) }
  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_FIXED_SLOT || !this.supports(context)) return []
    return [{
      key: BOM_OPERATIONS_DASHBOARD_VIEW_KEY,
      title: { en_US: 'Operations Dashboard', zh_Hans: '流程运营驾驶舱' },
      description: { en_US: 'Read-only balanced operations metrics and governed Case drilldowns.', zh_Hans: '只读的平衡运营指标、口径解释与 Case 下钻。' },
      icon: ICON, hostType: 'agent', slot, order: 5, refreshable: true,
      activation: { requiredFeatures: [BOM_OPERATIONS_ANALYTICS_FEATURE] },
      workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Operations Dashboard', zh_Hans: '运营驾驶舱' }, order: 5, icon: ICON } },
      fileAccess: { purposes: ['download'] },
      source: { provider: BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_OPERATIONS_DASHBOARD_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, supportsSearch: true, supportsFilter: true, supportsParameters: true, defaultPageSize: 50 }, cache: { enabled: false }, polling: { enabled: false } },
      actions: [
        { key: 'refresh_operations_projection', label: { en_US: 'Refresh data', zh_Hans: '刷新数据' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'export_case_operations_csv', label: { en_US: 'Export filtered Cases', zh_Hans: '导出当前筛选 Case' }, actionType: 'invoke', placement: 'toolbar' }
      ]
    }]
  }
  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    const _capabilities = runtime?.capabilities ?? this.runtimeCapabilities
    void _capabilities
    this.assertAccess(context, viewKey)
    const scope = operationsScope(context)
    const table = parameterString(query.parameters?.['table']) ?? 'dashboard'
    const to = parameterString(query.parameters?.['to']) ?? new Date().toISOString()
    const from = parameterString(query.parameters?.['from']) ?? new Date(new Date(to).getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
    const filters = {
      from, to, caseType: parameterString(query.parameters?.['caseType']), templateKey: parameterString(query.parameters?.['templateKey']),
      customerCode: parameterString(query.parameters?.['customerCode']), productFamily: parameterString(query.parameters?.['productFamily']),
      priority: parameterString(query.parameters?.['priority']), queue: parameterString(query.parameters?.['queue'])
    }
    if (table === 'drilldown') {
      const metricKey = parameterString(query.parameters?.['metricKey'])
      const result = await this.operations.list(scope, {
        ...filters, page: query.page ?? 1, pageSize: query.pageSize ?? 50, search: query.search,
        operationalStatus: ['active', 'paused', 'completed'].includes(metricKey ?? '') ? metricKey : undefined,
        blocked: metricKey === 'blocked' ? true : undefined,
        sla: metricKey === 'due_soon' || metricKey === 'overdue' ? metricKey : undefined
      })
      return { items: result.items, total: result.total, meta: { projection: result.projection } }
    }
    return { item: await this.operations.dashboard(scope, { ...filters, page: 1, pageSize: 10_000 }) }
  }
  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    try {
      this.assertAccess(context, viewKey)
      if (actionKey === 'refresh_operations_projection') return operationSuccess('运营指标已刷新', await this.projection.refresh(operationsScope(context)))
      if (actionKey === 'export_case_operations_csv') return this.exportCsv(context, filtersSchema.parse(request.input))
      throw new Error('operations_action_not_available')
    } catch (error) { return operationFailure(error) }
  }
  async resolveViewFile(context: XpertResolvedViewHostContext, viewKey: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    this.assertAccess(context, viewKey)
    if (request.purpose !== 'download' || !request.fileKey.startsWith(`${EXPORT_FOLDER}/`) || request.fileKey.includes('..')) throw new Error('operations_action_not_available')
    const fileName = request.fileKey.slice(request.fileKey.lastIndexOf('/') + 1)
    const reference = workspaceReference(context, request.fileKey, fileName)
    const files = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!files) throw new Error('operations_action_not_available')
    const resolved = await files.resolveFile(reference)
    return { reference: { ...reference, size: resolved.size ?? null }, fileName, mimeType: CSV_MIME, ...(typeof resolved.size === 'number' ? { size: resolved.size } : {}) }
  }
  async getRemoteComponentEntry(context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    this.assertAccess(context, viewKey)
    if (component.entry !== BOM_OPERATIONS_DASHBOARD_REMOTE_ENTRY_KEY) throw new Error('operations_action_not_available')
    return loadRemoteComponent(BOM_OPERATIONS_DASHBOARD_REMOTE_ENTRY_KEY, 'Operations Dashboard')
  }
  private assertAccess(context: XpertResolvedViewHostContext, viewKey: string) { if (viewKey !== BOM_OPERATIONS_DASHBOARD_VIEW_KEY || !this.supports(context)) throw new Error('operations_action_not_available') }
  private async exportCsv(context: XpertResolvedViewHostContext, input: z.infer<typeof filtersSchema>) {
    const files = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!files) throw new Error('operations_action_not_available')
    const result = await this.operations.list(operationsScope(context), { ...input, page: 1, pageSize: 10_000 })
    const buffer = Buffer.from(`\uFEFF${this.operations.toCsv(result.items)}`, 'utf8')
    const fileName = `operations-dashboard-${new Date().toISOString().slice(0, 10)}.csv`
    const uploaded = await files.uploadBuffer({ tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', xpertId: context.hostId, isolateByUser: false, buffer, originalName: fileName, mimeType: CSV_MIME, size: buffer.length, folder: EXPORT_FOLDER })
    return { ...operationSuccess('CSV 已生成'), refresh: false, data: { file: { id: uploaded.filePath, fileKey: uploaded.filePath, name: fileName, mimeType: uploaded.mimeType, size: uploaded.size ?? buffer.length } } }
  }
}

function workspaceReference(context: XpertResolvedViewHostContext, filePath: string, fileName: string): WorkspacePortableFileReference { return { source: 'platform.workspace.files', filePath, workspacePath: filePath, tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', scopeId: context.hostId, xpertId: context.hostId, isolateByUser: false, originalName: fileName, name: fileName, mimeType: CSV_MIME } }
