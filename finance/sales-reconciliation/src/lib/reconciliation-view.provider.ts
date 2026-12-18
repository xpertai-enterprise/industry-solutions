import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type {
  I18nObject,
  IconDefinition,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewFileAccessRequest,
  XpertViewQuery,
  XpertViewScalar
} from '@xpert-ai/contracts'
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  type IXpertViewExtensionProvider,
  renderRemoteReactIframeHtml,
  ViewExtensionProvider,
  WORKSPACE_FILES_SOURCE,
  WorkspaceFilesRuntimeCapability,
  type WorkspacePortableFileReference,
  type XpertViewFileActionFile,
  type XpertViewFileResource,
  XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  MAX_IMPORT_FILE_BYTES,
  SALES_RECONCILIATION_FEATURE,
  SALES_RECONCILIATION_ICON,
  SALES_RECONCILIATION_PLUGIN_NAME,
  SALES_RECONCILIATION_PROVIDER_KEY,
  SALES_RECONCILIATION_REMOTE_ENTRY,
  SALES_RECONCILIATION_VIEW_KEY,
  XLSX_MIME_TYPE
} from './constants'
import { normalizeUploadedFileName } from './file-names'
import { SalesReconciliationQueueService } from './reconciliation-queue.service'
import { ReconciliationProjectService } from './reconciliation-project.service'
import { SalesReconciliationService } from './reconciliation.service'
import type { InvoiceDraftChange, ReconciliationScope, ReviewDecision, SourceRole } from './types'

const requireFromHere = createRequire(__filename)
const ACTION_KEYS = new Set([
  'refresh',
  'create_batch',
  'open_project',
  'create_revision',
  'validate_sources',
  'start_run',
  'save_invoice_drafts',
  'submit_exception_review',
  'upsert_rule',
  'set_rule_status',
  'seal_batch',
  'export_batch'
])
const VIEW_ICON = {
  type: 'svg',
  value: SALES_RECONCILIATION_ICON,
  alt: 'Sales reconciliation'
} satisfies IconDefinition

@Injectable()
@ViewExtensionProvider(SALES_RECONCILIATION_PROVIDER_KEY)
export class SalesReconciliationViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly reconciliation: SalesReconciliationService,
    private readonly queue: SalesReconciliationQueueService,
    private readonly projects: ReconciliationProjectService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}

  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent'
  }

  getViewManifests(
    _context: XpertResolvedViewHostContext,
    slot: string
  ): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: SALES_RECONCILIATION_VIEW_KEY,
      title: text('Sales Reconciliation', '销售对账'),
      description: text(
        'Import SAP, Golden Tax and master data; reconcile, review exceptions, govern rules and export auditable results.',
        '导入 SAP、金税及主数据，完成自动对账、异常复核、规则治理与可审计结果导出。'
      ),
      icon: VIEW_ICON,
      hostType: 'agent',
      slot,
      order: fixed ? 12 : 8,
      refreshable: true,
      activation: { requiredFeatures: [SALES_RECONCILIATION_FEATURE] },
      source: {
        provider: SALES_RECONCILIATION_PROVIDER_KEY,
        plugin: SALES_RECONCILIATION_PLUGIN_NAME
      },
      dataSource: {
        mode: 'platform',
        querySchema: {
          supportsSelection: true,
          supportsPagination: true,
          supportsSearch: true,
          supportsParameters: true,
          defaultPageSize: 25
        },
        cache: { enabled: false }
      },
      ...(fixed ? {
        workbench: {
          fixed: true,
          menu: {
            enabled: true,
            label: text('Sales Reconciliation', '销售对账'),
            order: 12,
            icon: VIEW_ICON
          }
        }
      } : {}),
      clientCommands: [{ key: WORKBENCH_NAVIGATION_OPEN_COMMAND, label: text('Open execution conversation', '打开执行对话') }],
      fileAccess: { purposes: ['download'] },
      view: remoteView(),
      actions: viewActions()
    }]
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    if (viewKey !== SALES_RECONCILIATION_VIEW_KEY || component.entry !== SALES_RECONCILIATION_REMOTE_ENTRY) {
      throw new Error('Unsupported sales reconciliation Remote Component')
    }
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(join(__dirname, 'remote-components', 'sales-reconciliation', 'app.js'), 'utf8'),
      readFile(join(__dirname, 'remote-components', 'sales-reconciliation', 'app.css'), 'utf8'),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])
    return {
      html: renderRemoteReactIframeHtml({
        title: 'Sales Reconciliation',
        lang: 'zh-CN',
        reactUmd: react,
        reactDomUmd: reactDom,
        appCss,
        appScript
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery
  ): Promise<XpertViewDataResult> {
    if (viewKey !== SALES_RECONCILIATION_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    const table = stringParameter(query.parameters, 'table') ?? 'batches'
    const request = {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: stringParameter(query.parameters, 'status'),
      customerCode: stringParameter(query.parameters, 'customerCode'),
      severity: stringParameter(query.parameters, 'severity')
    }
    if (table === 'batches') {
      const result = await this.reconciliation.listBatches(scope, request)
      return { ...tableResult(table, result), meta: { tableKey: table, table: { key: table, ...result }, projectId: scope.projectId ?? null } }
    }
    if (table === 'rules') return tableResult(table, await this.reconciliation.listRules(scope, request))
    const batchId = requiredParameter(query.parameters, 'batchId')
    if (table === 'overview') {
      const item = await this.reconciliation.getOverview(scope, batchId)
      return { item, summary: item.totals, meta: { tableKey: table, detail: item } }
    }
    if (table === 'invoices') return tableResult(table, await this.reconciliation.listInvoices(scope, batchId, request))
    if (table === 'customers') {
      return tableResult(table, await this.reconciliation.listCustomerSummaries(scope, batchId, request))
    }
    if (table === 'exceptions') {
      return tableResult(table, await this.reconciliation.listExceptions(scope, batchId, request))
    }
    if (table === 'runs') return tableResult(table, await this.reconciliation.listRuns(scope, batchId, request))
    return {}
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey !== SALES_RECONCILIATION_VIEW_KEY || !ACTION_KEYS.has(actionKey)) {
      return failure('Unsupported sales reconciliation action')
    }
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'refresh') return success('Sales reconciliation refreshed')
      if (actionKey === 'open_project') {
        const project = await this.projects.openBatch(scope, requiredInputString(request, 'batchId'))
        return { ...success('Sales reconciliation project ready'), data: { workspaceProjectId: project.workspaceProjectId } }
      }
      if (actionKey === 'create_batch') {
        const data = await this.reconciliation.createBatch({ ...scope, projectId: null }, {
          companyCode: requiredInputString(request, 'companyCode'),
          companyName: requiredInputString(request, 'companyName'),
          fiscalYear: requiredInputInteger(request, 'fiscalYear'),
          period: requiredInputInteger(request, 'period')
        })
        return { ...success('Reconciliation batch created'), data: { ...data, ...await this.projects.describeBatch(scope, data) } }
      }
      if (actionKey === 'create_revision') {
        const data = await this.reconciliation.createRevision(scope, requiredInputString(request, 'batchId'))
        return { ...success('Reconciliation revision created'), data }
      }
      if (actionKey === 'validate_sources') {
        const data = await this.reconciliation.validateSources(scope, requiredInputString(request, 'batchId'))
        return { ...success('Sources validated'), data }
      }
      if (actionKey === 'start_run') {
        const data = await this.queue.start(scope, requiredInputString(request, 'batchId'))
        return { ...success('Reconciliation queued'), data }
      }
      if (actionKey === 'save_invoice_drafts') {
        const data = await this.reconciliation.saveInvoiceDrafts(
          scope,
          requiredInputString(request, 'batchId'),
          invoiceChanges(request.input?.['changes']),
          requiredInputString(request, 'changeSummary')
        )
        return { ...success('Invoice drafts saved'), data }
      }
      if (actionKey === 'submit_exception_review') {
        const data = await this.reconciliation.submitExceptionReview(
          scope,
          requiredInputString(request, 'batchId'),
          requiredInputString(request, 'exceptionId'),
          {
            decision: reviewDecision(request.input?.['decision']),
            ownerId: inputString(request, 'ownerId'),
            reviewNote: requiredInputString(request, 'reviewNote'),
            changeSummary: requiredInputString(request, 'changeSummary')
          }
        )
        return { ...success('Exception review submitted'), data }
      }
      if (actionKey === 'upsert_rule') {
        const data = await this.reconciliation.upsertRule(scope, {
          ruleCode: requiredInputString(request, 'ruleCode'),
          name: requiredInputString(request, 'name'),
          ruleType: ruleType(request.input?.['ruleType']),
          status: ruleStatus(request.input?.['status']),
          priority: requiredInputInteger(request, 'priority'),
          effectiveFrom: inputString(request, 'effectiveFrom'),
          effectiveTo: inputString(request, 'effectiveTo'),
          conditionJson: inputObject(request, 'conditionJson'),
          actionJson: inputObject(request, 'actionJson'),
          description: inputString(request, 'description'),
          changeSummary: requiredInputString(request, 'changeSummary')
        })
        return { ...success('Rule version saved'), data }
      }
      if (actionKey === 'set_rule_status') {
        const status = request.input?.['status']
        if (status !== 'active' && status !== 'paused') throw new Error('Rule status is invalid')
        const data = await this.reconciliation.setRuleStatus(
          scope,
          requiredInputString(request, 'ruleId'),
          status,
          requiredInputString(request, 'changeSummary')
        )
        return { ...success('Rule status version saved'), data }
      }
      if (actionKey === 'seal_batch') {
        const data = await this.reconciliation.sealBatch(
          scope,
          requiredInputString(request, 'batchId'),
          requiredInputString(request, 'changeSummary')
        )
        return { ...success('Reconciliation batch sealed'), data }
      }
      if (actionKey === 'export_batch') return this.exportBatch(context, scope, request)
      return failure('Unsupported sales reconciliation action')
    } catch (error) {
      return failure('Sales reconciliation action failed', safeError(error))
    }
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    if (viewKey !== SALES_RECONCILIATION_VIEW_KEY || actionKey !== 'upload_source') {
      return failure('Unsupported sales reconciliation file action')
    }
    try {
      if (!file.buffer.length || file.buffer.length > MAX_IMPORT_FILE_BYTES) {
        throw new Error('Workbook must be between 1 byte and 15 MB')
      }
      const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
      if (!workspaceFiles) throw new Error('Workspace Files capability is not available')
      const scope = scopeFromContext(context)
      const batchId = requiredInputString(request, 'batchId')
      const batch = await this.reconciliation.getBatch(scope, batchId)
      const project = await this.projects.assertBatch(scope, batch, 'edit')
      if (!project || batch.status === 'sealed') throw new Error('请先选择可编辑的销售对账项目修订。')
      const originalName = normalizeUploadedFileName(file.originalname || 'source.xlsx')
      const mimeType = file.mimetype || XLSX_MIME_TYPE
      const uploaded = await workspaceFiles.uploadBuffer({
        tenantId: context.tenantId,
        userId: context.userId,
        catalog: 'projects',
        xpertId: context.hostId,
        scopeId: project.workspaceProjectId,
        projectId: project.workspaceProjectId,
        organizationId: context.organizationId,
        buffer: file.buffer,
        originalName,
        mimeType,
        size: file.buffer.length,
        folder: `files/sales-reconciliation/sources/${batchId}`
      })
      const reference: WorkspacePortableFileReference = {
        source: WORKSPACE_FILES_SOURCE,
        tenantId: context.tenantId,
        userId: context.userId,
        catalog: 'projects',
        scopeId: project.workspaceProjectId,
        projectId: project.workspaceProjectId,
        xpertId: context.hostId,
        organizationId: context.organizationId,
        filePath: uploaded.filePath,
        workspacePath: uploaded.workspacePath,
        originalName,
        name: uploaded.name,
        mimeType,
        size: file.buffer.length
      }
      const understood = await workspaceFiles.understandFile({ ...reference, purpose: 'workspace', parseMode: 'auto', runInline: false, metadata: { batchId, businessProjectId: project.id } })
      const data = await this.reconciliation.importSource(scope, {
        fileAssetId: understood.fileAssetId,
        batchId: requiredInputString(request, 'batchId'),
        role: sourceRole(request.input?.['role']),
        buffer: file.buffer,
        originalName,
        mimeType,
        fileReference: reference,
        actorId: context.userId
      })
      return { ...success('Source workbook imported'), data }
    } catch (error) {
      return failure('Source import failed', safeError(error))
    }
  }

  async resolveViewFile(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    request: XpertViewFileAccessRequest
  ): Promise<XpertViewFileResource> {
    if (viewKey !== SALES_RECONCILIATION_VIEW_KEY || request.purpose !== 'download') {
      throw new Error('Sales reconciliation file request is invalid')
    }
    const artifact = await this.reconciliation.getExport(scopeFromContext(context), request.fileKey)
    return {
      reference: artifact.fileReference,
      fileName: artifact.fileName,
      mimeType: artifact.mimeType,
      size: artifact.size
    }
  }

  private async exportBatch(
    context: XpertResolvedViewHostContext,
    scope: ReconciliationScope,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files capability is not available')
    const batchId = requiredInputString(request, 'batchId')
    const project = await this.projects.assertBatch(scope, await this.reconciliation.getBatch(scope, batchId), 'edit')
    if (!project) throw new Error('请先关联销售对账项目。')
    const created = await this.reconciliation.buildExport(scope, batchId, {
      details: inputBoolean(request, 'details'),
      customers: inputBoolean(request, 'customers'),
      exceptions: inputBoolean(request, 'exceptions'),
      audit: inputBoolean(request, 'audit')
    })
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'projects',
      xpertId: context.hostId,
      scopeId: project.workspaceProjectId,
        projectId: project.workspaceProjectId,
      organizationId: context.organizationId,
      buffer: created.buffer,
      originalName: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      size: created.buffer.length,
      folder: `files/sales-reconciliation/exports/${batchId}`
    })
    const reference: WorkspacePortableFileReference = {
      source: WORKSPACE_FILES_SOURCE,
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'projects',
      scopeId: project.workspaceProjectId,
        projectId: project.workspaceProjectId,
      xpertId: context.hostId,
      organizationId: context.organizationId,
      filePath: uploaded.filePath,
      workspacePath: uploaded.workspacePath,
      originalName: created.fileName,
      name: uploaded.name,
      mimeType: XLSX_MIME_TYPE,
      size: created.buffer.length
    }
    const artifact = await this.reconciliation.saveExportReference(scope, batchId, {
      runId: inputString(request, 'runId'),
      fileName: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      size: created.buffer.length,
      reference
    })
    return {
      ...success('Reconciliation workbook exported'),
      refresh: false,
      data: {
        exportId: artifact.id,
        file: {
          id: artifact.id,
          fileKey: artifact.id,
          targetId: batchId,
          name: artifact.fileName,
          mimeType: artifact.mimeType,
          size: artifact.size
        }
      }
    }
  }
}

function remoteView(): XpertExtensionViewManifest['view'] {
  return {
    type: 'remote_component',
    runtime: 'react',
    protocolVersion: 1,
    component: { isolation: 'iframe', entry: SALES_RECONCILIATION_REMOTE_ENTRY },
    dataSource: { mode: 'platform' }
  }
}

function viewActions(): XpertExtensionViewManifest['actions'] {
  return [
    action('refresh', 'Refresh', '刷新'),
    action('open_project', 'Open Project', '打开对账项目'),
    action('create_batch', 'Create Batch', '新建批次'),
    { ...action('upload_source', 'Import Source', '导入源文件'), transport: 'file' },
    action('create_revision', 'Create Revision', '创建修订'),
    action('validate_sources', 'Validate Sources', '校验源文件'),
    action('start_run', 'Run Reconciliation', '执行对账'),
    action('save_invoice_drafts', 'Save Invoice Drafts', '保存发票草稿'),
    action('submit_exception_review', 'Submit Review', '提交复核'),
    action('upsert_rule', 'Save Rule Version', '保存规则版本'),
    action('set_rule_status', 'Set Rule Status', '设置规则状态'),
    action('seal_batch', 'Seal Batch', '封账'),
    action('export_batch', 'Export Workbook', '导出工作簿')
  ]
}

function action(key: string, en: string, zh: string) {
  return {
    key,
    label: text(en, zh),
    placement: 'toolbar' as const,
    actionType: key === 'refresh' ? 'refresh' as const : 'invoke' as const,
    inputSchema: { type: 'object' as const, properties: {} }
  }
}

function tableResult(
  key: string,
  result: { items: object[]; total: number; page: number; pageSize: number }
): XpertViewDataResult {
  return {
    items: result.items,
    total: result.total,
    summary: { tableKey: key },
    meta: { tableKey: key, table: { key, ...result } }
  }
}

function scopeFromContext(context: XpertResolvedViewHostContext): ReconciliationScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId,
    userId: context.userId,
    xpertId: context.hostId,
    projectId: context.runtimeScope?.projectId
  }
}

function text(en_US: string, zh_Hans: string): I18nObject {
  return { en_US, zh_Hans }
}

function stringParameter(
  parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined,
  key: string
) {
  const value = parameters?.[key]
  const scalar = Array.isArray(value) ? value[0] : value
  return typeof scalar === 'string' && scalar.trim() ? scalar.trim() : undefined
}

function requiredParameter(
  parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined,
  key: string
) {
  const value = stringParameter(parameters, key)
  if (!value) throw new Error(`${key} is required`)
  return value
}

function inputString(request: XpertViewActionRequest, key: string) {
  const value = request.input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function requiredInputString(request: XpertViewActionRequest, key: string) {
  const value = inputString(request, key)
  if (!value) throw new Error(`${key} is required`)
  return value
}

function requiredInputInteger(request: XpertViewActionRequest, key: string) {
  const value = request.input?.[key]
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`${key} must be an integer`)
  return value
}

function inputBoolean(request: XpertViewActionRequest, key: string) {
  const value = request.input?.[key]
  return typeof value === 'boolean' ? value : undefined
}

function inputObject(request: XpertViewActionRequest, key: string): Record<string, unknown> {
  const value = request.input?.[key]
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${key} must be an object`)
  return value as Record<string, unknown>
}

function sourceRole(value: unknown): SourceRole {
  if (value === 'golden_tax' || value === 'sap_invoice' || value === 'customer_master' || value === 'material_master') {
    return value
  }
  throw new Error('Source role is invalid')
}

function reviewDecision(value: unknown): ReviewDecision {
  if (value === 'supplement' || value === 'carryover' || value === 'adjustment') return value
  throw new Error('Review decision is invalid')
}

function ruleType(value: unknown): 'matching' | 'enrichment' | 'exception' {
  if (value === 'matching' || value === 'enrichment' || value === 'exception') return value
  throw new Error('Rule type is invalid')
}

function ruleStatus(value: unknown): 'active' | 'paused' | 'draft' {
  if (value === 'active' || value === 'paused' || value === 'draft') return value
  throw new Error('Rule status is invalid')
}

function invoiceChanges(value: unknown): InvoiceDraftChange[] {
  if (!Array.isArray(value) || !value.length || value.length > 200) throw new Error('changes must contain 1 to 200 rows')
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invoice change is invalid')
    const record = item as Record<string, unknown>
    if (typeof record['id'] !== 'string' || typeof record['baseRevision'] !== 'number') {
      throw new Error('Invoice change id and baseRevision are required')
    }
    return {
      id: record['id'],
      baseRevision: record['baseRevision'],
      materialGroup: optionalRecordString(record, 'materialGroup'),
      invoiceUser: optionalRecordString(record, 'invoiceUser'),
      incomeType: optionalRecordString(record, 'incomeType')
    }
  })
}

function optionalRecordString(record: Record<string, unknown>, key: string) {
  return typeof record[key] === 'string' ? record[key].trim() : undefined
}

function success(message: string): XpertViewActionResult {
  return { success: true, refresh: true, message: text(message, message) }
}

function failure(message: string, detail?: string): XpertViewActionResult {
  const value = detail ? `${message}: ${detail}` : message
  return { success: false, refresh: false, message: text(value, value) }
}

function safeError(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function readPackageFile(packageName: string, file: string) {
  const packageJson = requireFromHere.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJson), file), 'utf8')
}
