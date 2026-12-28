import { CASE_OPERATIONS_ICON as ICON } from '../../ui/module-icons'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type {
  IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema, XpertResolvedViewHostContext,
  XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult, XpertViewFileAccessRequest, XpertViewQuery
} from '@xpert-ai/contracts'
import {
  AgentMiddlewareRuntimeCapabilityRegistry, ViewExtensionProvider, WorkspaceFilesRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type IXpertViewExtensionProvider, type WorkspacePortableFileReference, type XpertViewFileResource, type XpertViewProviderRuntime
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import {
  AGENT_WORKBENCH_FIXED_SLOT, BOM_CASE_OPERATIONS_FEATURE, BOM_CASE_OPERATIONS_REMOTE_ENTRY_KEY, BOM_CASE_OPERATIONS_VIEW_KEY,
  BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY, BOM_LIFECYCLE_PLUGIN_NAME
} from '../../constants'
import { loadRemoteComponent } from '../../view/master-data-view.helpers'
import { CaseOperationsService } from '../application/case-operations.service'
import { OperationsProjectionService } from '../application/operations-projection.service'
import { operationFailure, operationSuccess, operationsScope, parameterBoolean, parameterString, supportsOperationsHost } from './operations-view.helpers'

const CSV_MIME = 'text/csv; charset=utf-8'
const EXPORT_FOLDER = 'exports/case-operations'
const mutation = { caseId: z.string().uuid(), expectedRevision: z.number().int().positive(), idempotencyKey: z.string().trim().min(8).max(128), changeSummary: z.string().trim().min(3).max(1000), reason: z.string().trim().min(3).max(2000).optional() }
const updateSchema = z.object({ ...mutation, priority: z.enum(['low', 'normal', 'high', 'critical']).optional(), tags: z.array(z.string().trim().min(1).max(80)).max(30).optional(), operationsSummary: z.string().trim().max(4000).optional(), promisedCompletionAt: z.string().datetime().nullable().optional(), responsibleAssistantQueue: z.string().trim().max(160).nullable().optional() }).strict()
const stateSchema = z.object(mutation).strict()
const takeoverSchema = z.object({ ...mutation, laneKey: z.string().trim().min(1).max(160), assistantQueue: z.string().trim().min(1).max(160) }).strict()
const laneSchema = z.object({ ...mutation, laneKey: z.string().trim().min(1).max(160) }).strict()
const externalSchema = z.object({ ...mutation, nodeKey: z.string().trim().min(1).max(160), evidence: z.record(z.string().max(80), z.union([z.string().max(20_000), z.number(), z.boolean(), z.null()])) }).strict()
const retrySchema = z.object({ ...mutation, executionId: z.string().uuid() }).strict()
const bulkSchema = z.object({ items: z.array(z.object({ caseId: z.string().uuid(), expectedRevision: z.number().int().positive() }).strict()).min(1).max(100), priority: z.enum(['low', 'normal', 'high', 'critical']).optional(), tags: z.array(z.string().trim().min(1).max(80)).max(30).optional(), responsibleAssistantQueue: z.string().trim().max(160).optional(), idempotencyKey: z.string().trim().min(8).max(128), changeSummary: z.string().trim().min(3).max(1000) }).strict()
const exportSchema = z.object({ search: z.string().trim().max(240).optional(), caseType: z.enum(['sales_inquiry', 'bom']).optional(), templateKey: z.string().trim().max(120).optional(), operationalStatus: z.enum(['active', 'paused', 'cancelled', 'completed', 'archived']).optional(), priority: z.enum(['low', 'normal', 'high', 'critical']).optional(), laneKey: z.string().trim().max(160).optional(), queue: z.string().trim().max(160).optional(), sla: z.enum(['due_soon', 'overdue']).optional(), blocked: z.boolean().optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional() }).strict()

@Injectable()
@ViewExtensionProvider(BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY)
export class CaseOperationsViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly operations: CaseOperationsService,
    private readonly projection: OperationsProjectionService,
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}

  supports(context: XpertResolvedViewHostContext) { return supportsOperationsHost(context, BOM_LIFECYCLE_AGENT_KEYS.caseOperationsManager, BOM_CASE_OPERATIONS_FEATURE) }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_FIXED_SLOT || !this.supports(context)) return []
    return [{
      key: BOM_CASE_OPERATIONS_VIEW_KEY,
      title: { en_US: 'Case Operations', zh_Hans: 'Case 运营管理' },
      description: { en_US: 'Govern all organization Cases, SLA, queues, alerts and audit.', zh_Hans: '以表格管理组织内全部 Case、SLA、责任队列、告警与审计。' },
      icon: ICON, hostType: 'agent', slot, order: 4, refreshable: true,
      activation: { requiredFeatures: [BOM_CASE_OPERATIONS_FEATURE] },
      workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Case Operations', zh_Hans: 'Case 运营管理' }, order: 4, icon: ICON } },
      fileAccess: { purposes: ['download'] },
      source: { provider: BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_CASE_OPERATIONS_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, supportsSearch: true, supportsSort: true, supportsFilter: true, supportsSelection: true, supportsParameters: true, defaultPageSize: 50 }, cache: { enabled: false }, polling: { enabled: false } },
      actions: [
        { key: 'refresh_operations_projection', label: { en_US: 'Refresh projection', zh_Hans: '刷新运营投影' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'update_case_operations', label: { en_US: 'Update Case operations', zh_Hans: '更新 Case 运营信息' }, actionType: 'invoke', placement: 'row' },
        { key: 'bulk_update_case_operations', label: { en_US: 'Bulk update', zh_Hans: '批量更新' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'pause_case_operations', label: { en_US: 'Pause', zh_Hans: '暂停' }, actionType: 'invoke', placement: 'row' },
        { key: 'resume_case_operations', label: { en_US: 'Resume', zh_Hans: '恢复' }, actionType: 'invoke', placement: 'row' },
        { key: 'cancel_case_operations', label: { en_US: 'Cancel', zh_Hans: '取消' }, actionType: 'invoke', placement: 'row' },
        { key: 'archive_case_operations', label: { en_US: 'Archive', zh_Hans: '归档' }, actionType: 'invoke', placement: 'row' },
        { key: 'take_over_case_lane', label: { en_US: 'Take over lane', zh_Hans: '接管泳道' }, actionType: 'invoke', placement: 'row' },
        { key: 'return_case_lane', label: { en_US: 'Return lane', zh_Hans: '归还泳道' }, actionType: 'invoke', placement: 'row' },
        { key: 'record_external_completion', label: { en_US: 'Record external completion', zh_Hans: '登记外部完成' }, actionType: 'invoke', placement: 'row' },
        { key: 'retry_case_agent_execution', label: { en_US: 'Retry Agent execution', zh_Hans: '重试 Agent 执行' }, actionType: 'invoke', placement: 'row' },
        { key: 'export_case_operations_csv', label: { en_US: 'Export CSV', zh_Hans: '导出 CSV' }, actionType: 'invoke', placement: 'toolbar' }
      ]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    const _capabilities = runtime?.capabilities ?? this.runtimeCapabilities
    void _capabilities
    this.assertAccess(context, viewKey)
    const scope = operationsScope(context)
    const table = parameterString(query.parameters?.['table']) ?? 'cases'
    if (table === 'detail') return { item: await this.operations.detail(scope, parameterString(query.parameters?.['caseId']) ?? '') }
    if (table === 'alerts') { const items = await this.operations.alerts(scope); return { items, total: items.length } }
    if (table === 'projection') return { item: await this.projection.status(scope) }
    const result = await this.operations.list(scope, {
      page: query.page ?? 1, pageSize: query.pageSize ?? 50, search: query.search,
      caseType: parameterString(query.parameters?.['caseType']), templateKey: parameterString(query.parameters?.['templateKey']),
      operationalStatus: parameterString(query.parameters?.['operationalStatus']), priority: parameterString(query.parameters?.['priority']),
      laneKey: parameterString(query.parameters?.['laneKey']), queue: parameterString(query.parameters?.['queue']), sla: parameterString(query.parameters?.['sla']),
      blocked: parameterBoolean(query.parameters?.['blocked']), from: parameterString(query.parameters?.['from']), to: parameterString(query.parameters?.['to']),
      sortBy: query.sortBy, sortDirection: query.sortDirection
    })
    return { items: result.items, total: result.total, meta: { page: result.page, pageSize: result.pageSize, projection: result.projection } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    try {
      this.assertAccess(context, viewKey)
      const scope = operationsScope(context)
      const input = request.input
      if (actionKey === 'refresh_operations_projection') return operationSuccess('运营投影已刷新', await this.projection.refresh(scope))
      if (actionKey === 'update_case_operations') {
        const parsed = updateSchema.parse(input)
        return operationSuccess('Case 运营信息已更新', await this.operations.update({ ...parsed, promisedCompletionAt: nullableString(parsed.promisedCompletionAt), responsibleAssistantQueue: nullableString(parsed.responsibleAssistantQueue), scope }))
      }
      if (actionKey === 'bulk_update_case_operations') return operationSuccess('批量运营信息已更新', await this.operations.bulkUpdate(scope, bulkSchema.parse(input)))
      if (actionKey === 'pause_case_operations') return operationSuccess('Case 已暂停', await this.operations.pause({ ...stateSchema.parse(input), scope }))
      if (actionKey === 'resume_case_operations') return operationSuccess('Case 已恢复', await this.operations.resume({ ...stateSchema.parse(input), scope }))
      if (actionKey === 'cancel_case_operations') return operationSuccess('Case 已取消，领域制品已保留', await this.operations.cancel({ ...stateSchema.parse(input), scope }))
      if (actionKey === 'archive_case_operations') return operationSuccess('Case 已归档', await this.operations.archive({ ...stateSchema.parse(input), scope }))
      if (actionKey === 'take_over_case_lane') return operationSuccess('泳道已接管', await this.operations.takeOverLane({ ...takeoverSchema.parse(input), scope }))
      if (actionKey === 'return_case_lane') return operationSuccess('泳道已归还默认队列', await this.operations.returnLane({ ...laneSchema.parse(input), scope }))
      if (actionKey === 'record_external_completion') return operationSuccess('外部完成声明已进入业务核验', await this.operations.recordExternalCompletion({ ...externalSchema.parse(input), scope }))
      if (actionKey === 'retry_case_agent_execution') return operationSuccess('重试请求已记录，请查看执行状态', await this.operations.retryAgentExecution({ ...retrySchema.parse(input), scope }))
      if (actionKey === 'export_case_operations_csv') return this.exportCsv(context, exportSchema.parse(input))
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
    if (component.entry !== BOM_CASE_OPERATIONS_REMOTE_ENTRY_KEY) throw new Error('operations_action_not_available')
    return loadRemoteComponent(BOM_CASE_OPERATIONS_REMOTE_ENTRY_KEY, 'Case Operations')
  }

  private assertAccess(context: XpertResolvedViewHostContext, viewKey: string) {
    if (viewKey !== BOM_CASE_OPERATIONS_VIEW_KEY || !this.supports(context)) throw new Error('operations_action_not_available')
  }

  private async exportCsv(context: XpertResolvedViewHostContext, input: z.infer<typeof exportSchema>) {
    const files = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!files) throw new Error('operations_action_not_available')
    const result = await this.operations.list(operationsScope(context), { ...input, page: 1, pageSize: 10_000 })
    const buffer = Buffer.from(`\uFEFF${this.operations.toCsv(result.items)}`, 'utf8')
    const fileName = `case-operations-${new Date().toISOString().slice(0, 10)}.csv`
    const uploaded = await files.uploadBuffer({ tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', xpertId: context.hostId, isolateByUser: false, buffer, originalName: fileName, mimeType: CSV_MIME, size: buffer.length, folder: EXPORT_FOLDER })
    return { ...operationSuccess('CSV 已生成'), refresh: false, data: { file: { id: uploaded.filePath, fileKey: uploaded.filePath, name: fileName, mimeType: uploaded.mimeType, size: uploaded.size ?? buffer.length } } }
  }
}

function nullableString(value: string | null | undefined) { return value === null ? '' : value }
function workspaceReference(context: XpertResolvedViewHostContext, filePath: string, fileName: string): WorkspacePortableFileReference { return { source: 'platform.workspace.files', filePath, workspacePath: filePath, tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', scopeId: context.hostId, xpertId: context.hostId, isolateByUser: false, originalName: fileName, name: fileName, mimeType: CSV_MIME } }
