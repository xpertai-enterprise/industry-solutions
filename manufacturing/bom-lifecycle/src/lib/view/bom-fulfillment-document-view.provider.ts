import { CONTRACT_PACKAGE_ICON as CONTRACT_ICON } from '../ui/module-icons'
import { PRODUCTION_RELEASE_ICON as PRODUCTION_ICON } from '../ui/module-icons'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type { IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema, XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult, XpertViewFileAccessRequest, XpertViewQuery } from '@xpert-ai/contracts'
import { AgentMiddlewareRuntimeCapabilityRegistry, ViewExtensionProvider, WorkspaceFilesRuntimeCapability, type IXpertViewExtensionProvider, type WorkspacePortableFileReference, type XpertViewFileResource, type XpertViewProviderRuntime, XPERT_RUNTIME_CAPABILITIES_TOKEN } from '@xpert-ai/plugin-sdk'
import { FulfillmentDocumentService, type FulfillmentDocumentKind } from '../application/nodes/contract-production-technical-notice/fulfillment-document.service'
import { FulfillmentLifecycleService } from '../application/nodes/contract-production-technical-notice/fulfillment-lifecycle.service'
import { LifecycleQueryService } from '../application/core/lifecycle-query.service'
import {
  AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_CONTRACT_REMOTE_ENTRY_KEY, BOM_CONTRACT_VIEW_KEY, BOM_CONTRACT_VIEW_PROVIDER_KEY,
  BOM_FULFILLMENT_FEATURE, BOM_LIFECYCLE_PLUGIN_NAME, BOM_PRODUCTION_REMOTE_ENTRY_KEY, BOM_PRODUCTION_VIEW_KEY
} from '../constants'
import type { JsonObject } from '../domain/types'
import { failure, inputNumber, inputObject, inputString, loadRemoteComponent, parameter, scopeFromContext, success } from './master-data-view.helpers'
import { CaseProjectService } from '../application/core/case-project/case-project.service'
import { hasViewFeatureOrProjectHost, isReadOnlyViewContext, PROJECT_CONTENT_SLOT, supportsShowcaseViewHost } from './public-visitor-context'

const EXPORT_FOLDER = 'exports/fulfillment-documents'
const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const VIEW_CONFIG = {
  [BOM_CONTRACT_VIEW_KEY]: { entry: BOM_CONTRACT_REMOTE_ENTRY_KEY, kind: 'contract' as const, title: '合同包工作台', en: 'Contract Package Workbench', icon: CONTRACT_ICON, order: 37 },
  [BOM_PRODUCTION_VIEW_KEY]: { entry: BOM_PRODUCTION_REMOTE_ENTRY_KEY, kind: 'production' as const, title: '报产工作台', en: 'Production Release Workbench', icon: PRODUCTION_ICON, order: 38 }
}

@Injectable()
@ViewExtensionProvider(BOM_CONTRACT_VIEW_PROVIDER_KEY)
export class BomFulfillmentDocumentViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly fulfillment: FulfillmentLifecycleService,
    private readonly documents: FulfillmentDocumentService,
    private readonly query: LifecycleQueryService,
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional() private readonly caseProjects?: CaseProjectService
  ) {}

  supports(context: XpertResolvedViewHostContext) { return supportsShowcaseViewHost(context) }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    const isProjectSlot = slot === PROJECT_CONTENT_SLOT
    if (isProjectSlot ? context.hostType !== 'project' : (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT)) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return Object.entries(VIEW_CONFIG).map(([key, config]) => ({
      key, title: { en_US: config.en, zh_Hans: config.title },
      description: description(config.kind), icon: config.icon, hostType: isProjectSlot ? 'project' : 'agent', slot, order: isProjectSlot ? config.order : fixed ? config.order : config.order - 10,
      refreshable: true,
      access: { publicVisitor: 'allow' },
      ...(!isProjectSlot ? {
        activation: { requiredFeatures: [BOM_FULFILLMENT_FEATURE] },
        ...(fixed ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: config.en, zh_Hans: config.title }, order: config.order, icon: config.icon } } } : {}),
        fileAccess: { purposes: ['preview', 'download'] as ('preview' | 'download')[] }
      } : {}),
      source: { provider: BOM_CONTRACT_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: config.entry }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, supportsSearch: true, supportsSelection: true, supportsParameters: true, defaultPageSize: 100 }, cache: { enabled: false } },
      actions: actions(config.kind)
    }))
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    const _capabilities = runtime?.capabilities ?? this.runtimeCapabilities
    void _capabilities
    if (!configFor(viewKey)) return {}
    if (!hasViewFeatureOrProjectHost(context, BOM_FULFILLMENT_FEATURE)) return { meta: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [BOM_FULFILLMENT_FEATURE] } }
    const scope = scopeFromContext(context)
    const readOnly = isReadOnlyViewContext(context)
    const table = parameter(query, 'table') ?? 'cases'
    if (table === 'workbench') {
      const caseId = parameter(query, 'caseId') ?? query.selectionId
      if (readOnly && caseId) {
        if (!this.caseProjects) throw new Error('case_project_mismatch')
        await this.caseProjects.assertCaseReadableInContext(context, caseId)
      }
      const item = caseId ? await this.fulfillment.getWorkbench(caseId, scope) : null
      const safeItem = readOnly && item
        ? { ...item, gates: { canPrepareContract: false, canConfirmContractSigned: false, canPrepareProduction: false, canConfirmProductionAccepted: false } }
        : item
      return { item: safeItem, meta: { table, readOnly } }
    }
    const availableCaseIds = this.caseProjects
      ? await this.caseProjects.availableCaseIdsForContext(context)
      : readOnly ? [] : undefined
    const result = await this.query.listCases(scope, Math.max(1, query.page ?? 1), Math.min(100, Math.max(1, query.pageSize ?? 50)), query.search, availableCaseIds)
    return { ...result, meta: { table, readOnly } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    const config = configFor(viewKey)
    if (!config) return failure('不支持的受控文档 View')
    if (isReadOnlyViewContext(context)) return failure('当前为只读模式，不可执行履约修改或导出操作')
    if (!hasViewFeatureOrProjectHost(context, BOM_FULFILLMENT_FEATURE)) return featureFailure(BOM_FULFILLMENT_FEATURE)
    const input = request.input as Record<string, unknown> | undefined
    const scope = scopeFromContext(context)
    if (!actions(config.kind)?.some((action) => action.key === actionKey)) return failure('不支持的受控文档操作')
    try {
      if (actionKey === 'refresh') return success(`${config.title}已刷新`)
      if (actionKey === 'prepare_contract') return success('合同包已生成', await this.fulfillment.prepareContract({ ...mutation(input, scope), quotationId: inputString(input, 'quotationId', true)!, contractSnapshot: inputObject(input, 'contractSnapshot') as JsonObject }))
      if (actionKey === 'update_contract_draft') return success('合同包已自动保存', await this.fulfillment.updateContractDraft({ ...upsert(input, scope), contractId: inputString(input, 'contractId', true)!, contractSnapshot: inputObject(input, 'contractSnapshot') as JsonObject }))
      if (actionKey === 'confirm_contract_signed') return success('合同签署回执已登记', await this.fulfillment.confirmContractSigned({ ...mutation(input, scope), contractId: inputString(input, 'contractId', true)!, externalContractId: inputString(input, 'externalContractId', true)!, signedAt: new Date(inputString(input, 'signedAt', true)!) }))
      if (actionKey === 'prepare_production') return success('报产单已生成', await this.fulfillment.prepareProduction({ ...mutation(input, scope), contractId: inputString(input, 'contractId', true)!, technicalBomId: inputString(input, 'technicalBomId', true)!, releaseSnapshot: inputObject(input, 'releaseSnapshot') as JsonObject }))
      if (actionKey === 'update_production_draft') return success('报产单已自动保存', await this.fulfillment.updateProductionDraft({ ...upsert(input, scope), productionReleaseId: inputString(input, 'productionReleaseId', true)!, releaseSnapshot: inputObject(input, 'releaseSnapshot') as JsonObject }))
      if (actionKey === 'confirm_production_accepted') return success('ERP/MES 报产回执已登记', await this.fulfillment.confirmProductionAccepted({ ...mutation(input, scope), productionReleaseId: inputString(input, 'productionReleaseId', true)!, externalProductionId: inputString(input, 'externalProductionId', true)! }))
      if (actionKey === 'export_document') return this.exportDocument(context, config.kind, inputString(input, 'caseId', true)!)
      return failure('不支持的受控文档操作')
    } catch (error) { return failure(error) }
  }

  async resolveViewFile(context: XpertResolvedViewHostContext, viewKey: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    if (!configFor(viewKey) || !['preview', 'download'].includes(request.purpose)) throw new Error('受控文档文件访问请求无效')
    if (!hasFeature(context, BOM_FULFILLMENT_FEATURE)) throw new Error('view_feature_not_available')
    const filePath = request.fileKey.trim()
    if (!filePath.startsWith(`${EXPORT_FOLDER}/`) || filePath.includes('..')) throw new Error('受控文档文件路径无效')
    const fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
    const reference = workspaceReference(context, filePath, fileName)
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const resolved = await workspaceFiles.resolveFile(reference)
    return { reference: { ...reference, size: resolved.size ?? reference.size ?? null }, fileName, mimeType: DOCX_MIME_TYPE, ...(typeof resolved.size === 'number' ? { size: resolved.size } : {}) }
  }

  async getRemoteComponentEntry(_context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    const config = configFor(viewKey)
    if (!config || component.entry !== config.entry) return { html: 'Unsupported component', contentType: 'text/html; charset=utf-8' }
    return loadRemoteComponent(config.entry, config.en)
  }

  private async exportDocument(context: XpertResolvedViewHostContext, kind: FulfillmentDocumentKind, caseId: string): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const data = await this.fulfillment.getWorkbench(caseId, scopeFromContext(context))
    const created = await this.documents.export(kind, data)
    const uploaded = await workspaceFiles.uploadBuffer({ tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', xpertId: context.hostId, isolateByUser: false, buffer: created.buffer, originalName: created.fileName, mimeType: created.mimeType, size: created.buffer.length, folder: EXPORT_FOLDER })
    return { ...success('受控 DOCX 文档已生成'), refresh: false, data: { file: { id: uploaded.filePath, fileKey: uploaded.filePath, name: created.fileName, mimeType: uploaded.mimeType, size: uploaded.size ?? created.buffer.length } } }
  }
}

function hasFeature(context: XpertResolvedViewHostContext, featureKey: string) { return context.capabilities?.features?.includes(featureKey) === true }
function featureFailure(featureKey: string): XpertViewActionResult { return { success: false, message: { en_US: 'The Fulfillment capability is not available.', zh_Hans: '当前 Assistant 未挂载合同履约能力。' }, data: { errorCode: 'view_feature_not_available', requiredFeatureKeys: [featureKey] } } }

function actions(kind: FulfillmentDocumentKind): XpertExtensionViewManifest['actions'] {
  const common = [{ key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh' as const, placement: 'toolbar' as const }, { key: 'export_document', label: { en_US: 'Export DOCX', zh_Hans: '导出 DOCX' }, actionType: 'invoke' as const, placement: 'toolbar' as const }]
  if (kind === 'contract') return [...common, { key: 'prepare_contract', label: { en_US: 'Prepare contract', zh_Hans: '生成合同包' }, actionType: 'invoke' }, { key: 'update_contract_draft', label: { en_US: 'Save contract draft', zh_Hans: '保存合同包草稿' }, actionType: 'invoke' }, { key: 'confirm_contract_signed', label: { en_US: 'Confirm signed', zh_Hans: '登记签署回执' }, actionType: 'invoke' }]
  if (kind === 'production') return [...common, { key: 'prepare_production', label: { en_US: 'Prepare release', zh_Hans: '生成报产单' }, actionType: 'invoke' }, { key: 'update_production_draft', label: { en_US: 'Save production draft', zh_Hans: '保存报产单草稿' }, actionType: 'invoke' }, { key: 'confirm_production_accepted', label: { en_US: 'Confirm accepted', zh_Hans: '登记 ERP/MES 回执' }, actionType: 'invoke' }]
  return common
}
function description(kind: FulfillmentDocumentKind) { if (kind === 'contract') return { en_US: 'Prepare, export and manually confirm a governed contract package.', zh_Hans: '从锁定报价生成、导出并人工确认签署受控合同包。' }; return { en_US: 'Prepare production release documents and register ERP/MES receipts.', zh_Hans: '从已签合同和技术 BOM 生成报产单并登记 ERP/MES 回执。' } }
function configFor(viewKey: string) { return VIEW_CONFIG[viewKey as keyof typeof VIEW_CONFIG] }
function mutation(input: Record<string, unknown> | undefined, scope: ReturnType<typeof scopeFromContext>) { const expectedRevision = inputNumber(input, 'expectedRevision'); if (!Number.isInteger(expectedRevision) || (expectedRevision ?? 0) < 1) throw new Error('expectedRevision 必须是正整数'); return { caseId: inputString(input, 'caseId', true)!, expectedRevision: expectedRevision!, changeSummary: inputString(input, 'changeSummary', true)!, idempotencyKey: inputString(input, 'idempotencyKey', true)!, scope } }
function upsert(input: Record<string, unknown> | undefined, scope: ReturnType<typeof scopeFromContext>) { return { caseId: inputString(input, 'caseId', true)!, changeSummary: inputString(input, 'changeSummary', true)!, idempotencyKey: inputString(input, 'idempotencyKey', true)!, scope } }
function workspaceReference(context: XpertResolvedViewHostContext, filePath: string, fileName: string): WorkspacePortableFileReference { return { source: 'platform.workspace.files', filePath, workspacePath: filePath, tenantId: context.tenantId, userId: context.userId, catalog: 'xperts', scopeId: context.hostId, xpertId: context.hostId, isolateByUser: false, originalName: fileName, name: fileName, mimeType: DOCX_MIME_TYPE } }
