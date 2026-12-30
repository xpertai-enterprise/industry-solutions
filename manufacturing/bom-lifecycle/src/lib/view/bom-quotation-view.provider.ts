import { QUOTATION_ICON as ICON } from '../ui/module-icons'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type { IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema, XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult, XpertViewFileAccessRequest, XpertViewQuery } from '@xpert-ai/contracts'
import { AgentMiddlewareRuntimeCapabilityRegistry, ViewExtensionProvider, WorkspaceFilesRuntimeCapability, type IXpertViewExtensionProvider, type XpertViewFileResource, type XpertViewProviderRuntime, XPERT_RUNTIME_CAPABILITIES_TOKEN } from '@xpert-ai/plugin-sdk'
import { CommercialLifecycleService } from '../application/nodes/quotation/commercial-lifecycle.service'
import { LifecycleQueryService } from '../application/core/lifecycle-query.service'
import { MaterialPriceService } from '../application/nodes/quotation/material-price.service'
import { QuotationExcelService, type QuotationExcelModel } from '../application/nodes/quotation/quotation-excel.service'
import { AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_COMMERCIAL_FEATURE, BOM_LIFECYCLE_PLUGIN_NAME, BOM_QUOTATION_REMOTE_ENTRY_KEY, BOM_QUOTATION_VIEW_KEY, BOM_QUOTATION_VIEW_PROVIDER_KEY } from '../constants'
import { failure, inputNumber, inputObject, inputString, loadRemoteComponent, parameter, scopeFromContext, success, viewWorkspaceFileReference, viewWorkspaceFileScope } from './master-data-view.helpers'
import { CaseProjectService } from '../application/core/case-project/case-project.service'
import { assertPanel, publicEntry, publicManifests } from './public-workbench'
import { hasViewFeatureOrProjectHost, isPublicWorkbenchOnly, isReadOnlyViewContext, PROJECT_CONTENT_SLOT, supportsShowcaseViewHost } from './public-visitor-context'

const EXPORT_FOLDER = 'exports/quotations'
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'


@Injectable()
@ViewExtensionProvider(BOM_QUOTATION_VIEW_PROVIDER_KEY)
export class BomQuotationViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly commercial: CommercialLifecycleService,
    private readonly query: LifecycleQueryService,
    private readonly prices: MaterialPriceService,
    private readonly excel: QuotationExcelService,
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional() private readonly caseProjects?: CaseProjectService
  ) {}

  supports(context: XpertResolvedViewHostContext) { return supportsShowcaseViewHost(context, { publicSummary: true }) }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (isPublicWorkbenchOnly(context)) return publicManifests(context, slot, 'quotation')
    const isProjectSlot = slot === PROJECT_CONTENT_SLOT
    if (isProjectSlot ? context.hostType !== 'project' : (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT)) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_QUOTATION_VIEW_KEY,
      title: { en_US: 'Costing & Quotation Workbench', zh_Hans: '成本与报价工作台' },
      description: { en_US: 'Create a full BOM cost analysis and customer product quotation from a locked Technical BOM.', zh_Hans: '从锁定技术 BOM 生成完整成本分析表和客户产品报价单。' },
      icon: ICON, hostType: isProjectSlot ? 'project' : 'agent', slot, order: isProjectSlot ? 36 : fixed ? 36 : 26, refreshable: true,
      access: { publicVisitor: 'allow' },
      ...(!isProjectSlot ? {
        activation: { requiredFeatures: [BOM_COMMERCIAL_FEATURE] },
        ...(fixed ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Costing & Quotation', zh_Hans: '成本报价' }, order: 36, icon: ICON } } } : {}),
        fileAccess: { purposes: ['download'] as ['download'] }
      } : {}),
      source: { provider: BOM_QUOTATION_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_QUOTATION_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, supportsSearch: true, supportsSelection: true, supportsParameters: true, defaultPageSize: 100 }, cache: { enabled: false } },
      actions: [
        { key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar' },
        { key: 'create_costing_revision', label: { en_US: 'Create costing', zh_Hans: '自动核价' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'validate_costing_revision', label: { en_US: 'Validate costing', zh_Hans: '校验成本' }, actionType: 'invoke' },
        { key: 'lock_costing_revision', label: { en_US: 'Lock costing', zh_Hans: '锁定成本' }, actionType: 'invoke' },
        { key: 'create_quotation_revision', label: { en_US: 'Create quotation', zh_Hans: '生成报价版本' }, actionType: 'invoke' },
        { key: 'lock_quotation_revision', label: { en_US: 'Lock quotation', zh_Hans: '锁定报价' }, actionType: 'invoke' },
        { key: 'export_quotation_excel', label: { en_US: 'Export Excel', zh_Hans: '导出 Excel 报价单' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'test_quotation_system', label: { en_US: 'Test integration', zh_Hans: '测试报价系统' }, actionType: 'invoke' },
        { key: 'submit_quotation_system', label: { en_US: 'Submit quotation', zh_Hans: '提交报价系统' }, actionType: 'invoke' }
      ]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    const _capabilities = runtime?.capabilities ?? this.runtimeCapabilities
    void _capabilities
    if (isPublicWorkbenchOnly(context)) assertPanel(context, viewKey, 'quotation')
    if (viewKey !== BOM_QUOTATION_VIEW_KEY) return {}
    if (!hasViewFeatureOrProjectHost(context, BOM_COMMERCIAL_FEATURE)) return { meta: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_COMMERCIAL_FEATURE] } }
    const scope = scopeFromContext(context)
    const readOnly = isReadOnlyViewContext(context)
    const table = parameter(query, 'table') ?? 'cases'
    if (table === 'workbench') {
      const caseId = parameter(query, 'caseId') ?? query.selectionId
      if (readOnly && caseId) {
        if (!this.caseProjects) throw new Error('case_project_mismatch')
        await this.caseProjects.assertCaseReadableInContext(context, caseId)
      }
      const item = caseId ? await this.commercial.getWorkbench(caseId, scope, query.page ?? 1, query.pageSize ?? 100) : null
      const safeItem = readOnly && item
        ? { ...item, gates: { canCreateCosting: false, canValidateCosting: false, canLockCosting: false, canCreateQuotation: false, canLockQuotation: false } }
        : item
      return { item: safeItem, meta: { table, readOnly } }
    }
    if (table === 'price_lists') {
      if (readOnly) return { items: [], total: 0, meta: { table, readOnly: true } }
      const result = await this.prices.listPriceLists(scope, { page: 1, pageSize: 100, status: 'active' })
      return { items: result.items, total: result.total, meta: { table } }
    }
    const availableCaseIds = this.caseProjects
      ? await this.caseProjects.availableCaseIdsForContext(context)
      : readOnly ? [] : undefined
    const result = await this.query.listCases(scope, Math.max(1, query.page ?? 1), Math.min(100, Math.max(1, query.pageSize ?? 50)), query.search, availableCaseIds)
    return { ...result, meta: { table, readOnly } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    if (viewKey !== BOM_QUOTATION_VIEW_KEY) return failure('不支持的 View')
    if (isReadOnlyViewContext(context)) return failure('当前为只读模式，不可执行报价修改或导出操作')
    if (!hasViewFeatureOrProjectHost(context, BOM_COMMERCIAL_FEATURE)) return featureFailure(BOM_COMMERCIAL_FEATURE)
    const input = request.input as Record<string, unknown> | undefined
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'refresh') return success('成本与报价工作台已刷新')
      if (actionKey === 'create_costing_revision') return success('成本修订已生成', await this.commercial.createCostingRevision({
        caseId: inputString(input, 'caseId', true)!, expectedRevision: requireInteger(input, 'expectedRevision'),
        changeSummary: inputString(input, 'changeSummary', true)!, idempotencyKey: inputString(input, 'idempotencyKey', true)!, scope,
        priceListId: inputString(input, 'priceListId'), currency: inputString(input, 'currency', true)!, assumptions: readAssumptions(input)
      }))
      if (actionKey === 'validate_costing_revision' || actionKey === 'lock_costing_revision') {
        const command = mutation(input, scope, { costingRevisionId: inputString(input, 'costingRevisionId', true)! })
        return success(actionKey === 'validate_costing_revision' ? '成本修订已通过校验' : '成本修订已锁定', actionKey === 'validate_costing_revision' ? await this.commercial.validateCosting(command) : await this.commercial.lockCosting(command))
      }
      if (actionKey === 'create_quotation_revision') return success('客户报价版本已生成', await this.commercial.createQuotationFromCosting({
        ...mutation(input, scope, { costingRevisionId: inputString(input, 'costingRevisionId', true)! }),
        customerName: inputString(input, 'customerName'), validDays: inputNumber(input, 'validDays'), taxRate: inputNumber(input, 'taxRate')
      }))
      if (actionKey === 'lock_quotation_revision') return success('报价版本已锁定', await this.commercial.lockQuotation(mutation(input, scope, { quotationId: inputString(input, 'quotationId', true)! })))
      if (actionKey === 'export_quotation_excel') return this.exportQuotation(context, inputString(input, 'caseId', true)!)
      if (actionKey === 'test_quotation_system') return { ...success('报价系统连接检查已完成', await this.commercial.testPricingSystem(scope)), refresh: false }
      if (actionKey === 'submit_quotation_system') return { ...success('报价系统操作已完成', await this.commercial.submitQuotationToPricingSystem(inputString(input, 'caseId', true)!, inputString(input, 'quotationId', true)!, scope)), refresh: false }
      return failure('不支持的报价操作')
    } catch (error) { return failure(error) }
  }

  async resolveViewFile(context: XpertResolvedViewHostContext, viewKey: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    if (isPublicWorkbenchOnly(context)) throw new Error('公开项目不提供原文件。')
    if (viewKey !== BOM_QUOTATION_VIEW_KEY || request.purpose !== 'download') throw new Error('报价文件访问请求无效')
    if (!hasFeature(context, BOM_COMMERCIAL_FEATURE)) throw new Error('view_feature_not_available')
    const filePath = request.fileKey.trim()
    if (!filePath.startsWith(`${EXPORT_FOLDER}/`) || filePath.includes('..')) throw new Error('报价文件路径无效')
    const fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const reference = viewWorkspaceFileReference(context, { filePath, fileName, mimeType: XLSX_MIME_TYPE }, workspaceFiles)
    const resolved = await workspaceFiles.resolveFile(reference)
    return { reference: { ...reference, size: resolved.size ?? reference.size ?? null }, fileName, mimeType: XLSX_MIME_TYPE, ...(typeof resolved.size === 'number' ? { size: resolved.size } : {}) }
  }

  async getRemoteComponentEntry(context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    if (isPublicWorkbenchOnly(context)) return publicEntry(context, viewKey, 'quotation', component)
    if (viewKey !== BOM_QUOTATION_VIEW_KEY || component.entry !== BOM_QUOTATION_REMOTE_ENTRY_KEY) return { html: 'Unsupported component', contentType: 'text/html; charset=utf-8' }
    return loadRemoteComponent(BOM_QUOTATION_REMOTE_ENTRY_KEY, 'Quotation Workbench')
  }

  private async exportQuotation(context: XpertResolvedViewHostContext, caseId: string): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const data = await this.commercial.getWorkbench(caseId, scopeFromContext(context))
    if (!data.quotation || !data.costing) throw new Error('请先生成并锁定成本修订，再生成客户报价版本')
    const created = await this.excel.export({
      caseNo: data.case.caseNo, projectName: data.case.title, customerName: data.quotation.customerName, customerCode: data.case.customerCode,
      technicalBomRevision: data.technicalBom?.revision ?? 0,
      quotationNo: data.quotation.quotationNo, revision: data.quotation.revision, status: data.quotation.status, currency: data.quotation.currency,
      validUntil: data.quotation.validUntil, subtotalAmount: data.quotation.subtotalAmount ?? 0, taxRate: data.quotation.taxRate,
      taxAmount: data.quotation.taxAmount ?? 0, totalAmount: data.quotation.totalAmount ?? 0, lines: data.quotation.lines,
      costing: {
        revision: data.costing.revision, status: data.costing.status, lockedAt: data.costing.lockedAt,
        materialCost: data.costing.materialCost, scrapCost: data.costing.scrapCost, manufacturingCost: data.costing.manufacturingCost,
        salesCost: data.costing.salesCost, totalCost: data.costing.totalCost, targetGrossMarginRate: data.costing.targetGrossMarginRate,
        assumptions: data.costing.assumptions, lines: data.costing.analysisLines
      }
    } satisfies QuotationExcelModel, context.locale)
    const uploaded = await workspaceFiles.uploadBuffer({ ...viewWorkspaceFileScope(context, workspaceFiles), buffer: created.buffer, originalName: created.fileName, mimeType: XLSX_MIME_TYPE, size: created.buffer.length, folder: EXPORT_FOLDER })
    return { ...success('Excel 报价单已生成'), refresh: false, data: { file: { id: uploaded.filePath, fileKey: uploaded.filePath, name: created.fileName, mimeType: uploaded.mimeType, size: uploaded.size ?? created.buffer.length } } }
  }
}

function hasFeature(context: XpertResolvedViewHostContext, featureKey: string) { return context.capabilities?.features?.includes(featureKey) === true }
function featureFailure(featureKey: string): XpertViewActionResult { return { success: false, message: { en_US: 'The Commercial capability is not available.', zh_Hans: '当前 Assistant 未挂载商务报价能力。' }, data: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [featureKey] } } }

function mutation<T extends Record<string, string>>(input: Record<string, unknown> | undefined, scope: ReturnType<typeof scopeFromContext>, extra: T) { return { caseId: inputString(input, 'caseId', true)!, expectedRevision: requireInteger(input, 'expectedRevision'), changeSummary: inputString(input, 'changeSummary', true)!, idempotencyKey: inputString(input, 'idempotencyKey', true)!, scope, ...extra } }
function requireInteger(input: Record<string, unknown> | undefined, key: string) { const value = inputNumber(input, key); if (!Number.isInteger(value) || (value ?? 0) < 1) throw new Error(`${key} 必须是正整数`); return value! }
function readAssumptions(input: Record<string, unknown> | undefined) { const raw = input?.['assumptions']; if (raw === undefined) return undefined; const object = inputObject(input, 'assumptions'); return Object.fromEntries(Object.entries(object).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))) }
