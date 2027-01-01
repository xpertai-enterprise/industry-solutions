import { Injectable, Inject, Optional } from '@nestjs/common'
import { readFile } from 'fs/promises'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'module'
import { dirname, extname, join } from 'path'
import { fileURLToPath } from 'url'
import * as XLSX from 'xlsx'
import type {
  I18nObject,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewQuery
} from '@xpert-ai/contracts'
import {
  IXpertViewExtensionProvider,
  renderRemoteReactIframeHtml,
  ViewExtensionProvider,
  XpertViewFileActionFile,
  type XpertViewProviderRuntime
} from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_SLOT,
  PURCHASE_ICON,
  PURCHASE_PROJECT_TYPE_KEY,
  PURCHASE_QUOTE_COMPARISON_FEATURE,
  PURCHASE_QUOTE_COMPARISON_PLUGIN_NAME,
  PURCHASE_QUOTE_COMPARISON_PROVIDER_KEY,
  PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY,
  PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
} from './constants.js'
import { ProcurementQuoteComparisonService } from './purchase-quote-comparison.service.js'
import { ProcurementErpRuntimeService } from './purchase-erp-runtime.service.js'
import { ProcurementPipelineLaunchService } from './purchase-pipeline-launch.service.js'
import {
  humanDecisionInputSchema,
  ProjectProvisioningRuntimeCapability,
  ProjectAccessRuntimeCapability,
  WorkbenchDecisionCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type RuntimeCapabilityReader,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { followUpInput } from './quote-follow-up.js'
import type { ProcurementDocumentExtractionStatus, ProcurementDocumentRole, ProcurementScope } from './types.js'
import { purchaseWorkbenchCatalog } from './purchase-workbench.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const requireFromHere = createRequire(__filename)
const text = (en_US: string, zh_Hans: string): I18nObject => ({ en_US, zh_Hans })
const MAX_EXTRACTED_CONTENT_LENGTH = 60000
const TOOL_NAMES = [
  'purchase_follow_up',
  'purchase_save_requirement',
  'purchase_save_supplier_quote',
  'purchase_save_item_matches',
  'purchase_save_risk_items',
  'purchase_finalize_recommendation',
  'purchase_report_parse_failure'
]

@Injectable()
@ViewExtensionProvider(PURCHASE_QUOTE_COMPARISON_PROVIDER_KEY)
export class ProcurementQuoteComparisonViewProvider implements IXpertViewExtensionProvider {
  constructor(private readonly service: ProcurementQuoteComparisonService,
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities?: RuntimeCapabilityRegistry,
    @Optional() private readonly erpRuntime?: ProcurementErpRuntimeService,
    @Optional() private readonly pipelineLaunch?: ProcurementPipelineLaunchService
  ) {}

  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent'
  }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!isSupportedSlot(context, slot)) {
      return []
    }

    return [
      {
        key: PURCHASE_QUOTE_COMPARISON_VIEW_KEY,
        title: text('Purchase Workbench', '采购工作台'),
        description: text(
          'Create purchase comparison cases, upload requirement and supplier quote documents, and review AI comparison results.',
          '创建采购比价项目，上传采购需求和供应商报价，审核 AI 横向比价结果。'
        ),
        icon: {
          type: 'font',
          value: 'ri-scales-3-line'
        },
        hostType: context.hostType,
        slot,
        order: 30,
        refreshable: true,
        activation: {
          requiredFeatures: [PURCHASE_QUOTE_COMPARISON_FEATURE]
        },
        workbench: {
          openMode: 'auto',
          menu: {
            enabled: true,
            label: text('Purchase Workbench', '采购工作台'),
            order: 30,
            icon: {
              type: 'svg',
              value: PURCHASE_ICON,
              alt: 'Purchase Workbench'
            }
          }
        },
        source: {
          provider: PURCHASE_QUOTE_COMPARISON_PROVIDER_KEY,
          plugin: PURCHASE_QUOTE_COMPARISON_PLUGIN_NAME
        },
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: {
            isolation: 'iframe',
            entry: PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY
          },
          dataSource: {
            mode: 'platform'
          }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsSelection: true,
            supportsParameters: true,
            defaultPageSize: 20
          },
          cache: {
            enabled: false
          }
        },
        hostEvents: {
          subscriptions: [
            {
              key: 'purchase-tool-completed',
              event: 'assistant.tool.completed',
              filter: {
                sources: ['chatkit'],
                toolNames: TOOL_NAMES
              },
              action: {
                type: 'refresh-and-forward',
                debounceMs: 1000
              }
            }
          ]
        },
        clientCommands: [
          {
            key: 'assistant.chat.send_message',
            label: text('Send to Assistant Chat', '发送到 Assistant 对话')
          },
          {
            key: 'workbench.navigation.open',
            label: text('Open Project Pipeline', '打开项目流水线')
          },
          {
            key: 'workbench.project.create_from_app',
            label: text('Create Purchase Project', '新建采购项目')
          }
        ],
        actions: [
          {
            key: 'confirm_quote_series', label: text('Confirm quote series', '确认报价系列'), placement: 'row', actionType: 'invoke'
          },
          {
            key: 'set_delay_decisions', label: text('Buyer decisions', '采购人决定'), placement: 'row', actionType: 'invoke'
          },
          {
            key: 'submit_delay_decision', label: text('Submit decision', '提交决定'), placement: 'row', actionType: 'invoke'
          },
          {
            key: 'change_follow_up',
            label: text('Manage follow-up', '管理跟进'),
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'refresh',
            label: text('Refresh', '刷新'),
            icon: 'ri-refresh-line',
            placement: 'toolbar',
            actionType: 'refresh'
          },
          {
            key: 'create_comparison_case',
            label: text('New Procurement Project', '新建采购项目'),
            icon: 'ri-add-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'create_case_from_requirement_file',
            label: text('Upload Requirement to Create Project', '上传采购需求单创建项目'),
            icon: 'ri-upload-cloud-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            transport: 'file'
          },
          {
            key: 'upload_requirement_file',
            label: text('Upload Requirement', '上传采购需求单'),
            icon: 'ri-upload-cloud-2-line',
            actionType: 'invoke',
            transport: 'file'
          },
          {
            key: 'upload_supplier_quote_file',
            label: text('Upload Supplier Quote', '上传供应商报价单'),
            icon: 'ri-upload-cloud-2-line',
            actionType: 'invoke',
            transport: 'file'
          },
          {
            key: 'start_requirement_parse',
            label: text('Parse Requirement', '解析采购需求'),
            icon: 'ri-file-search-line',
            actionType: 'invoke'
          },
          {
            key: 'start_supplier_quote_parse_batch',
            label: text('Parse Quote Batch', '批量解析报价单'),
            icon: 'ri-stack-line',
            actionType: 'invoke'
          },
          {
            key: 'one_click_parse_all',
            label: text('Parse All', '一键解析全部'),
            icon: 'ri-flashlight-line',
            actionType: 'invoke'
          },
          {
            key: 'generate_comparison_result',
            label: text('Generate Comparison', '生成比价结果'),
            icon: 'ri-scales-3-line',
            actionType: 'invoke'
          },
          {
            key: 'initiate_finance_handoff',
            label: text('Initiate Finance handoff', '发起财务交接'),
            icon: 'ri-arrow-right-line',
            actionType: 'invoke'
          },
          {
            key: 'delete_comparison_case',
            label: text('Delete Procurement Project', '删除采购项目'),
            icon: 'ri-delete-bin-line',
            actionType: 'invoke'
          },
          {
            key: 'mark_parse_message_dispatched',
            label: text('Mark Parse Message Dispatched', '标记解析消息已派发'),
            actionType: 'invoke'
          },
          {
            key: 'update_manual_fields',
            label: text('Update Manual Fields', '更新人工修正字段'),
            icon: 'ri-edit-line',
            actionType: 'invoke'
          }
        ]
      }
    ]
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    if (viewKey !== PURCHASE_QUOTE_COMPARISON_VIEW_KEY || component.entry !== PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY) {
      return {
        html: '<!doctype html><html><body>Unsupported remote component entry.</body></html>',
        contentType: 'text/html; charset=utf-8'
      }
    }

    const readRemoteAsset = async (name: string) => {
      const sourcePath = join(__dirname, 'remote-components', PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY, name)
      try {
        return await readFile(sourcePath, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        return readFile(
          join(__dirname, '..', '..', 'dist', 'lib', 'remote-components', PURCHASE_QUOTE_COMPARISON_REMOTE_ENTRY_KEY, name),
          'utf8'
        )
      }
    }
    const appScript = await readRemoteAsset('app.js')
    const [controls, sharedCss, purchaseCss] = await Promise.all(
      ['follow-up.js', 'follow-up.css', 'app.css'].map((name) => readRemoteAsset(name))
    )
    const react = await readPackageFile('react', 'umd/react.production.min.js')
    const reactDom = await readPackageFile('react-dom', 'umd/react-dom.production.min.js')

    return {
      html: renderRemoteReactIframeHtml({
        title: 'Purchase & Procurement',
        lang: 'zh-Hans',
        reactUmd: react,
        reactDomUmd: reactDom,
        appCss: `${sharedCss}\n${purchaseCss}`,
        appScript: controls + '\n' + appScript
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery,
    runtime?: XpertViewProviderRuntime
  ): Promise<XpertViewDataResult> {
    if (viewKey !== PURCHASE_QUOTE_COMPARISON_VIEW_KEY) {
      return {}
    }

    const scope = scopeFromContext(context)
    const data = await this.service.getWorkbenchData(scope, {
      caseId: getStringParameter(query.parameters, 'caseId') ?? query.selectionId,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize
    })
    const caseId = getStringParameter(query.parameters, 'caseId') ?? query.selectionId
    const workbench = purchaseWorkbenchCatalog()
    const existingMeta = (data as { meta?: Record<string, unknown> }).meta ?? {}
    // The host creates a scoped capability registry for every View request.
    // Using it here preserves the current user's Project membership and avoids
    // falling back to the generic current-project label when the global plugin
    // registry has no request caller chain.
    const projectOptions = await readPurchaseProjects(context, scope, runtime?.capabilities ?? this.capabilities)
    if (!this.erpRuntime || !caseId) {
      return {
        ...data,
        meta: {
          ...existingMeta,
          workbench,
          projectId: scope.projectId ?? null,
          projectOptions
        }
      } as XpertViewDataResult
    }
    return {
      ...data,
      meta: {
        ...existingMeta,
        workbench,
        projectId: scope.projectId ?? null,
        projectOptions,
        erp: await this.erpRuntime.readWorkbenchStatus(scope, caseId)
      }
    } as XpertViewDataResult
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey !== PURCHASE_QUOTE_COMPARISON_VIEW_KEY) {
      return failure('Unsupported view', '不支持的视图')
    }

    try {
      const scope = scopeFromContext(context)

      if (actionKey === 'confirm_quote_series') {
        const { caseId, documentId, requestId, seriesId } = z.object({
          caseId: z.string().uuid(), documentId: z.string().uuid(), requestId: z.string().uuid(), seriesId: z.string().uuid()
        }).strict().parse(request.input)
        await this.service.confirmQuoteSeries(scope, caseId, documentId, requestId, seriesId)
        return success('Quote revision saved', '报价修订已保存')
      }
      if (actionKey === 'set_delay_decisions') {
        const enabled = z.boolean().parse(request.input?.enabled)
        await this.service.setDelayDecisions(scope, requireCaseId(request), enabled)
        return success('Buyer decision settings saved', '已更新采购人决定设置')
      }
      if (actionKey === 'submit_delay_decision') {
        const { caseId, ...command } = request.input ?? {}
        const decisions = this.capabilities?.get(WorkbenchDecisionCapability)
        if (!decisions) return failure('Decision service unavailable', '决定服务暂不可用')
        const result = await decisions.submit('purchase.quote', requireCaseId(request),
          humanDecisionInputSchema.parse(command))
        const messages = {
          recorded: success('Decision recorded','已记录决定'), already_recorded: success('Already recorded','此前已记录相同决定'),
          stale: failure('Quote changed. Confirm the current revision.','报价已更新，请重新确认当前修订。'),
          closed: failure('Request closed','此请求已关闭'), forbidden: failure('Access denied','无权处理此事项'),
          conflicting_choice: failure('A different choice was already submitted','已提交其他决定')
        }
        return { ...messages[result.status], data: result, refresh: true }
      }
      if (actionKey === 'change_follow_up') {
        const input = followUpInput.parse({ ...request.input, caseId: requireCaseId(request) })
        await this.service.followUp(scope, input)
        return success('Follow-up updated', '跟进已更新')
      }
      if (actionKey === 'refresh') {
        return success('Procurement view refreshed', '采购比价视图已刷新')
      }

      if (actionKey === 'create_comparison_case') {
        const xpertId = getActionXpertId(context, request.input)
        const title = requireStringInput(request.input, 'title', 'Project title is required.')
        const purchaseNo = requireStringInput(request.input, 'purchaseNo', 'Purchase number is required.')
        const projectId = scopeFromContext(context).projectId ?? randomUUID()
        const projectScope = scopeFromContext(context)
        if (!projectScope.projectId) {
          if (!xpertId) return failure('Procurement Xpert is required.', '采购 Assistant 未就绪，无法创建项目')
          const provisioning = this.capabilities?.get(ProjectProvisioningRuntimeCapability)
          if (!provisioning) return failure('Project provisioning is unavailable', 'Xpert 项目创建能力暂不可用')
          await provisioning.ensure({
            projectId,
            xpertId,
            projectType: {
              applicationKey: PURCHASE_QUOTE_COMPARISON_PLUGIN_NAME + ':purchase',
              projectTypeKey: 'procurement-case'
            },
            name: title,
            status: 'active'
          })
          projectScope.projectId = projectId
        }
        const result = await this.service.createComparisonCase(projectScope, {
          title,
          purchaseNo,
          applicant: getStringInput(request.input, 'applicant'),
          department: getStringInput(request.input, 'department'),
          budgetAmount: getStringInput(request.input, 'budgetAmount'),
          expectedDeliveryDate: getStringInput(request.input, 'expectedDeliveryDate'),
          description: getStringInput(request.input, 'description'),
          xpertId,
          agentKey: getStringInput(request.input, 'agentKey')
        })
        return {
          ...success('Procurement project created', '采购项目已创建'),
          data: { ...result, projectId }
        }
      }

      if (actionKey === 'start_requirement_parse') {
        const result = await this.service.prepareRequirementParseChatMessage(scope, {
          caseId: requireCaseId(request),
          xpertId: requireActionXpertId(context, request.input),
          agentKey: getStringInput(request.input, 'agentKey')
        })
        return {
          ...success('Requirement parsing started', '采购需求解析已启动'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'start_supplier_quote_parse_batch') {
        const result = await this.service.prepareSupplierQuoteParseMessages(scope, {
          caseId: requireCaseId(request),
          xpertId: requireActionXpertId(context, request.input),
          agentKey: getStringInput(request.input, 'agentKey'),
          maxConcurrency: getNumberInput(request.input, 'maxConcurrency')
        })
        return {
          ...success('Supplier quote parsing started', '供应商报价批量解析已启动'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'one_click_parse_all') {
        const parseInput = {
          caseId: requireCaseId(request),
          xpertId: requireActionXpertId(context, request.input),
          agentKey: getStringInput(request.input, 'agentKey'),
          maxConcurrency: getNumberInput(request.input, 'maxConcurrency')
        }
        const requirementCommand = await this.service.prepareRequirementParseChatMessage(scope, parseInput)
        const quoteBatch = await this.service.prepareSupplierQuoteParseMessages(scope, parseInput)
        return {
          ...success('Procurement parsing started', '采购材料解析已启动'),
          data: {
            messages: [requirementCommand, ...quoteBatch.messages],
            requirementCommand,
            quoteBatch
          },
          refresh: false
        }
      }

      if (actionKey === 'generate_comparison_result') {
        const caseId = requireCaseId(request)
        return {
          ...success('Comparison request prepared', '比价生成请求已准备'),
          data: {
            caseId,
            commandKey: 'assistant.chat.send_message',
            payload: {
              text: buildComparisonPrompt(caseId)
            },
            role: 'comparison'
          },
          refresh: false
        }
      }

      if (actionKey === 'initiate_finance_handoff') {
        if (!this.pipelineLaunch) return failure('Project Pipeline is unavailable', '项目流水线暂不可用')
        const result = await this.pipelineLaunch.initiateFinanceHandoff(scope, requireCaseId(request))
        return {
          ...success('Finance handoff initiated', '已发起采购到财务交接'),
          data: result,
          refresh: true
        }
      }

      if (actionKey === 'delete_comparison_case') {
        const caseId = requireCaseId(request)
        const result = await this.service.deleteComparisonCase(scope, caseId)
        return {
          ...success('Procurement project deleted', '采购项目已删除'),
          data: result
        }
      }

      if (actionKey === 'mark_parse_message_dispatched') {
        const result = await this.service.markParseMessageDispatched(scope, {
          caseId: requireCaseId(request),
          parseJobId: requireStringInput(request.input, 'parseJobId', 'Parse job id is required.'),
          clientMessageId: getStringInput(request.input, 'clientMessageId'),
          conversationId: getStringInput(request.input, 'conversationId'),
          threadId: getStringInput(request.input, 'threadId')
        })
        return {
          ...success('Parse message dispatched', '解析消息已派发'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'update_manual_fields') {
        const caseId = requireCaseId(request)
        const result = await this.service.saveRequirementExtraction(scope, {
          caseId,
          project: {
            title: getStringInput(request.input, 'title'),
            purchaseNo: getStringInput(request.input, 'purchaseNo'),
            applicant: getStringInput(request.input, 'applicant'),
            department: getStringInput(request.input, 'department'),
            budgetAmount: getStringInput(request.input, 'budgetAmount'),
            expectedDeliveryDate: getStringInput(request.input, 'expectedDeliveryDate'),
            description: getStringInput(request.input, 'description')
          },
          items: []
        })
        return {
          ...success('Manual fields updated', '人工修正字段已更新'),
          data: result
        }
      }

      return failure('Unsupported action', '不支持的操作')
    } catch (error) {
      const message = getActionErrorMessage(error, 'Action failed')
      return {
        success: false,
        message: text(message, message)
      }
    }
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    if (viewKey !== PURCHASE_QUOTE_COMPARISON_VIEW_KEY) {
      return failure('Unsupported view', '不支持的视图')
    }

    try {
      if (actionKey === 'create_case_from_requirement_file') {
        const fileName = getFileDisplayName(file, request.input, 'uploaded-requirement')
        const fileHandle = readPlatformFileHandle(file)
        const extractedContent = hasPlatformFileHandle(fileHandle) ? {} : extractViewActionFileContent(file, fileName)
        const result = await this.service.createCaseFromRequirementDocument(scopeFromContext(context), {
          name: fileName,
          fileAssetId: getStringInput(request.input, 'fileAssetId') ?? fileHandle.fileAssetId,
          fileId: getStringInput(request.input, 'fileId') ?? fileHandle.fileId,
          storageFileId: getStringInput(request.input, 'storageFileId') ?? fileHandle.storageFileId,
          mimeType: file.mimetype ?? getStringInput(request.input, 'mimeType'),
          size: file.size,
          extractedContent: extractedContent.extractedContent,
          extractionStatus: extractedContent.extractionStatus,
          extractionErrorMessage: extractedContent.extractionErrorMessage,
          xpertId: getActionXpertId(context, request.input),
          agentKey: getStringInput(request.input, 'agentKey')
        })

        return {
          ...success('Procurement project created from requirement', '已根据采购需求单创建项目'),
          data: result
        }
      }

      const role = actionKey === 'upload_requirement_file' ? 'requirement' : actionKey === 'upload_supplier_quote_file' ? 'supplier_quote' : null
      if (!role) {
        return failure('Unsupported file action', '不支持的文件操作')
      }

      const fileName = getFileDisplayName(file, request.input, 'uploaded-document')
      const fileHandle = readPlatformFileHandle(file)
      const extractedContent = hasPlatformFileHandle(fileHandle) ? {} : extractViewActionFileContent(file, fileName)
      const result = await this.service.registerSourceDocument(scopeFromContext(context), {
        caseId: requireCaseId(request),
        role,
        supplierName: getStringInput(request.input, 'supplierName'),
        name: fileName,
        fileAssetId: getStringInput(request.input, 'fileAssetId') ?? fileHandle.fileAssetId,
        fileId: getStringInput(request.input, 'fileId') ?? fileHandle.fileId,
        storageFileId: getStringInput(request.input, 'storageFileId') ?? fileHandle.storageFileId,
        mimeType: file.mimetype ?? getStringInput(request.input, 'mimeType'),
        size: file.size,
        extractedContent: extractedContent.extractedContent,
        extractionStatus: extractedContent.extractionStatus,
        extractionErrorMessage: extractedContent.extractionErrorMessage
      })

      return {
        ...success('Source document uploaded', '来源文件已登记'),
        data: result
      }
    } catch (error) {
      const message = getActionErrorMessage(error, 'File action failed')
      return {
        success: false,
        message: text(message, message)
      }
    }
  }
}

async function readPackageFile(packageName: string, relativePath: string) {
  const packageRoot = dirname(requireFromHere.resolve(`${packageName}/package.json`))
  return readFile(join(packageRoot, relativePath), 'utf8')
}

function isSupportedSlot(context: XpertResolvedViewHostContext, slot: string) {
  return context.hostType === 'agent' && slot === AGENT_WORKBENCH_SLOT
}

function scopeFromContext(context: XpertResolvedViewHostContext): ProcurementScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId ?? null,
    workspaceId: context.workspaceId ?? null,
    projectId: projectIdFromContext(context),
    assistantId: context.hostType === 'agent' ? context.hostId : undefined,
    userId: context.userId
  }
}

/**
 * Project workbench Views can be resolved through the platform's restricted
 * visitor path. That path intentionally omits runtimeScope from the plugin
 * context and exposes the authorized project through hostState instead.
 */
function projectIdFromContext(context: XpertResolvedViewHostContext) {
  const runtimeProjectId = context.runtimeScope?.projectId
  if (runtimeProjectId) return runtimeProjectId
  const hostProjectId = (context.hostState as { publicProjectId?: unknown } | undefined)?.publicProjectId
  return typeof hostProjectId === 'string' && hostProjectId.trim() ? hostProjectId : null
}

async function readPurchaseProjects(
  context: XpertResolvedViewHostContext,
  scope: ProcurementScope,
  capabilities?: RuntimeCapabilityReader
) {
  const currentProject = context.runtimeScope?.project as ({
    id: string
    name: string
    status?: string | null
    applicationKey?: string
    projectTypeKey?: string
  } | null | undefined)
  const purchaseApplicationKey = `${PURCHASE_QUOTE_COMPARISON_PLUGIN_NAME}:purchase`
  const isPurchaseProject = (project: { applicationKey?: unknown; projectTypeKey?: unknown } | null | undefined) =>
    project?.applicationKey === purchaseApplicationKey && project?.projectTypeKey === PURCHASE_PROJECT_TYPE_KEY
  const currentProjectId = projectIdFromContext(context)
  const hostState = context.hostState as {
    publicProjectName?: unknown
    publicProjectOptions?: unknown
  } | undefined
  const hostProjectName = typeof hostState?.publicProjectName === 'string' && hostState.publicProjectName.trim()
    ? hostState.publicProjectName.trim()
    : undefined
  const fallback = currentProjectId && isPurchaseProject(currentProject)
    ? [{
        id: currentProjectId,
        name: currentProject?.name ?? hostProjectName ?? (context.hostSnapshot as { name?: string } | undefined)?.name ?? '当前 Xpert 项目'
      }]
    : []
  const hostProjects = Array.isArray(hostState?.publicProjectOptions)
    ? hostState.publicProjectOptions
        .filter((project): project is {
          id: string
          name?: unknown
          applicationKey?: unknown
          projectTypeKey?: unknown
        } => {
          if (!project || typeof project !== 'object') return false
          const item = project as Record<string, unknown>
          return typeof item.id === 'string' && item.id.trim().length > 0
        })
        .map((project) => ({
          id: project.id,
          name: typeof project.name === 'string' && project.name.trim() ? project.name.trim() : project.id,
          applicationKey: typeof project.applicationKey === 'string' ? project.applicationKey : undefined,
          projectTypeKey: typeof project.projectTypeKey === 'string' ? project.projectTypeKey : undefined
        }))
    : []
  const hostCompatible = hostProjects
    .filter((project) =>
      isPurchaseProject(project)
    )
    .map(({ id, name }) => ({ id, name }))
  const hostCurrent = hostProjects.find((project) => project.id === currentProjectId && isPurchaseProject(project))
  const hostFallback = currentProjectId && hostCurrent
    ? [{ id: hostCurrent.id, name: hostCurrent.name }]
    : fallback
  const hostOptions = hostFallback.length
    ? [hostFallback[0], ...hostCompatible.filter((project) => project.id !== hostFallback[0].id)]
    : hostCompatible
  const access = capabilities?.get(ProjectAccessRuntimeCapability)
  if (!access || context.hostType !== 'agent') return hostOptions

  try {
    const actor = {
      tenantId: context.tenantId,
      organizationId: context.organizationId ?? null,
      userId: context.userId
    }
    // Match ChatKit's Project selector semantics. The host resolves this as a
    // read-only directory of Projects available to the current user, and the
    // App narrows the result to its own project type below.
    const projects = await access.listReadable({ actor })
    let current = projects.find((project) => project.projectId === scope.projectId && isPurchaseProject(project))
    if (!current && scope.projectId) {
      // Keep a selected Project visible when the directory response did not
      // include it. This remains a Project Access check.
      const selected = (await access.listReadable({
        actor,
        projectIds: [scope.projectId]
      }))[0]
      if (selected && isPurchaseProject(selected)) current = selected
    }
    const currentOption = current
      ? { id: current.projectId, name: current.name ?? current.projectId }
      : fallback[0]
    const compatible = projects
      .filter((project) =>
        isPurchaseProject(project)
      )
      .map((project) => ({ id: project.projectId, name: project.name ?? project.projectId }))
    return currentOption
      ? [currentOption, ...compatible.filter((project) => project.id !== currentOption.id)]
      : compatible
  } catch {
    // Restricted Workbench contexts use the host-provided public directory. A
    // standard host still gets the current context when the optional directory
    // capability is unavailable.
    return hostOptions
  }
}

function getActionXpertId(context: XpertResolvedViewHostContext, input: XpertViewActionRequest['input']) {
  return getStringInput(input, 'xpertId') ?? (context.hostType === 'agent' ? context.hostId : undefined)
}

function requireActionXpertId(context: XpertResolvedViewHostContext, input: XpertViewActionRequest['input']) {
  return requireString(getActionXpertId(context, input), 'Procurement Xpert is required.')
}

function success(en_US: string, zh_Hans: string): XpertViewActionResult {
  return {
    success: true,
    message: text(en_US, zh_Hans),
    refresh: true
  }
}

function failure(en_US: string, zh_Hans: string): XpertViewActionResult {
  return {
    success: false,
    message: text(en_US, zh_Hans)
  }
}

function requireCaseId(request: XpertViewActionRequest) {
  return (
    getStringInput(request.input, 'caseId') ??
    getStringParameter(request.parameters, 'caseId') ??
    requireString(request.targetId, 'Procurement case id is required.')
  )
}

function requireStringInput(input: XpertViewActionRequest['input'], key: string, message: string) {
  return requireString(getStringInput(input, key), message)
}

function requireString(value: string | undefined, message: string) {
  const normalized = value?.trim()
  if (!normalized) {
    throw new Error(message)
  }
  return normalized
}

function getStringInput(input: XpertViewActionRequest['input'], key: string) {
  const value = input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getFileDisplayName(
  file: XpertViewFileActionFile,
  input: XpertViewActionRequest['input'],
  fallback: string
) {
  return repairUtf8Mojibake(getStringInput(input, 'name') ?? file.originalname ?? fallback)
}

function readPlatformFileHandle(file: XpertViewFileActionFile) {
  const fileAssetId = readFileStringProperty(file, 'fileAssetId')
  const fileId = readFileStringProperty(file, 'fileId')
  const storageFileId = readFileStringProperty(file, 'storageFileId')
  return {
    fileAssetId,
    fileId,
    storageFileId
  }
}

function readFileStringProperty(
  file: XpertViewFileActionFile,
  key: 'fileAssetId' | 'fileId' | 'storageFileId'
) {
  if (key === 'fileAssetId' && 'fileAssetId' in file && typeof file.fileAssetId === 'string') {
    return normalizeOptionalString(file.fileAssetId)
  }
  if (key === 'fileId' && 'fileId' in file && typeof file.fileId === 'string') {
    return normalizeOptionalString(file.fileId)
  }
  if (key === 'storageFileId' && 'storageFileId' in file && typeof file.storageFileId === 'string') {
    return normalizeOptionalString(file.storageFileId)
  }
  return undefined
}

function hasPlatformFileHandle(fileHandle: ReturnType<typeof readPlatformFileHandle>) {
  return Boolean(fileHandle.fileAssetId || fileHandle.fileId || fileHandle.storageFileId)
}

function extractViewActionFileContent(
  file: XpertViewFileActionFile,
  fileName: string
): {
  extractedContent?: string
  extractionStatus?: ProcurementDocumentExtractionStatus
  extractionErrorMessage?: string
} {
  const extension = extname(fileName).toLowerCase()
  const mimeType = normalizeOptionalString(file.mimetype)?.toLowerCase() ?? ''

  try {
    if (isSpreadsheetFile(extension, mimeType)) {
      return normalizeExtractedContent(extractSpreadsheetText(file.buffer), 'Spreadsheet file contains no readable content.')
    }

    if (isTextFile(extension, mimeType)) {
      return normalizeExtractedContent(file.buffer.toString('utf8'), 'Text file contains no readable content.')
    }

    return {
      extractionStatus: 'unsupported',
      extractionErrorMessage: 'Unsupported file type for plugin text extraction.'
    }
  } catch (error) {
    return {
      extractionStatus: 'failed',
      extractionErrorMessage: getActionErrorMessage(error, 'Failed to extract uploaded file content.')
    }
  }
}

function isSpreadsheetFile(extension: string, mimeType: string) {
  return (
    extension === '.xlsx' ||
    extension === '.xls' ||
    mimeType.includes('spreadsheet') ||
    mimeType.includes('ms-excel')
  )
}

function isTextFile(extension: string, mimeType: string) {
  return (
    extension === '.csv' ||
    extension === '.tsv' ||
    extension === '.txt' ||
    extension === '.md' ||
    mimeType.startsWith('text/')
  )
}

function extractSpreadsheetText(buffer: Buffer) {
  const workbook: XLSX.WorkBook = XLSX.read(buffer, {
    type: 'buffer',
    cellDates: true,
    cellNF: false,
    codepage: 65001
  })

  return workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) {
      return ''
    }

    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: false
    })
    const tableText = rows
      .map((row) => row.map(formatExtractedCell).join('\t').trim())
      .filter((row) => row.length > 0)
      .join('\n')

    return tableText ? `【工作表：${sheetName}】\n${tableText}` : ''
  })
    .filter((section) => section.length > 0)
    .join('\n\n')
}

function formatExtractedCell(value: unknown) {
  if (value == null) {
    return ''
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10)
  }
  if (typeof value === 'string') {
    return value.trim()
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return String(value)
}

function normalizeExtractedContent(content: string, emptyMessage: string) {
  const normalized = content.trim()
  if (!normalized) {
    return {
      extractionStatus: 'failed' as const,
      extractionErrorMessage: emptyMessage
    }
  }

  return {
    extractedContent:
      normalized.length > MAX_EXTRACTED_CONTENT_LENGTH
        ? `${normalized.slice(0, MAX_EXTRACTED_CONTENT_LENGTH)}\n...内容过长，已截断。`
        : normalized,
    extractionStatus: 'extracted' as const
  }
}

function normalizeOptionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function repairUtf8Mojibake(value: string) {
  if (!looksLikeUtf8Mojibake(value)) {
    return value
  }

  const repaired = Buffer.from(value, 'latin1').toString('utf8')
  return repaired.includes('\uFFFD') ? value : repaired
}

function looksLikeUtf8Mojibake(value: string) {
  return /[ÃÂ][\x80-\xBF]?|[äåæçèéêëìíîïðñòóôõöøùúûüýþ][\x80-\xBF]/i.test(value)
}

function getNumberInput(input: XpertViewActionRequest['input'], key: string) {
  const value = input?.[key]
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function getStringParameter(
  parameters: XpertViewQuery['parameters'] | XpertViewActionRequest['parameters'] | undefined,
  key: string
) {
  const value = parameters?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getActionErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) {
    return error.message
  }
  return fallback
}

function buildComparisonPrompt(caseId: string) {
  return [
    `Please generate the purchase comparison result for caseId ${caseId}.`,
    'Use saved requirement items and supplier quotes.',
    'Call purchase_save_item_matches, purchase_save_risk_items, and purchase_finalize_recommendation.',
    'Explain why the recommended supplier is selected, including non-price risks and delivery or warranty factors.'
  ].join('\n')
}
