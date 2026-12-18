import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { ForbiddenException, Inject, Injectable, Optional } from '@nestjs/common'
import type {
  IconDefinition,
  JsonSchemaObjectType,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewFileAccessDefinition,
  XpertViewFileAccessRequest,
  XpertViewQuery,
  XpertViewScalar
} from '@xpert-ai/contracts'
import {
  ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
  ASSISTANT_CONTEXT_SET_COMMAND,
  WORKBENCH_FILE_OPEN_COMMAND,
  WORKBENCH_NAVIGATION_OPEN_COMMAND
} from '@xpert-ai/contracts'
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  KnowledgebaseRuntimeCapability,
  type IXpertViewExtensionProvider,
  renderRemoteReactIframeHtml,
  ViewExtensionProvider,
  WorkspaceFilesRuntimeCapability,
  type WorkspacePortableFileReference,
  type XpertViewFileActionFile,
  type XpertViewFileResource,
  XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_PRICE_REVIEW_TOOL_NAMES,
  BOM_QUICK_QUOTATION_PROVIDER_KEY,
  BOM_QUICK_QUOTATION_REMOTE_ENTRY_KEY,
  BOM_QUICK_QUOTATION_VIEW_KEY,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_TOOL_NAMES,
  BOM_SUPER_BOM_LIBRARY_REMOTE_ENTRY_KEY,
  BOM_SUPER_BOM_LIBRARY_VIEW_KEY
} from '../constants'
import type {
  ConfigurationFactSourceType,
  ConfigurationFactStatus,
  QuickCostingAssumptions,
  QuickQuotationEvidenceReference,
  QuickQuotationFactValue,
  QuickQuotationScope,
  QuickQuotationSourceDocumentType,
  QuickQuoteFeatureConfirmationPolicy,
  QuickQuoteFeatureMatchMode,
  QuickQuoteFeatureMissingPolicy,
  QuickQuoteFeatureSourceKind,
  SuperBomFeatureValueType,
  SuperBomNodeType,
  SuperBomRuleAction,
  SuperBomRuleActionPayload,
  SuperBomRuleCondition
} from './quick-quotation.types'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { QuickQuotationExcelService } from './quick-quotation-excel.service'
import {
  localizeQuickQuotationFamilyDescription,
  quickQuotationActionMessage,
  quickQuotationErrorDetail,
  quickQuotationText,
  quickQuotationWorkspaceFileOwnerError
} from './quick-quotation-i18n'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import { QuickQuotationOntologyService } from './quick-quotation-ontology.service'
import { QuickQuotationSourceUploadService } from './quick-quotation-source-upload.service'
import { QuickQuotationSourceExtractionQueueService } from './quick-quotation-source-extraction-queue.service'
import { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import { SuperBomService, type SuperBomVersionModelInput } from './super-bom.service'
import { requireId } from '../material-ontology/master/canonical-material.service'
import { QuickQuotePriceReviewService } from './quick-quote-price-review.service'
import { QuotationPriceMatchService } from './quotation-price-match.service'
import {
  QUICK_QUOTATION_ACTION_KEYS,
  SUPER_BOM_LIBRARY_ACTION_KEYS,
  failure,
  getInputBoolean,
  getInputNumber,
  getInputString,
  getStringParameter,
  localizedErrorDetail,
  parseFactValue,
  parseProductConfiguration,
  parseSourceDocumentType,
  parseStringArray,
  parseSuperBomModel,
  parseTechnicalLine,
  quickQuotationActions,
  readCostingInput,
  readFactInput,
  readPackageFile,
  remoteView,
  requireInputString,
  requireStringParameter,
  safeError,
  scopeFromContext,
  success,
  superBomLibraryActions,
  tableResult,
  unsupportedEntry
} from './quick-quotation-view.helpers'

const requireFromHere = createRequire(__filename)
const text = quickQuotationText

const QUICK_QUOTATION_EXPORT_FOLDER = 'exports/quick-quotation'
const SUPER_BOM_EXPORT_FOLDER = 'exports/super-bom'
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const QUICK_QUOTATION_FILE_ACCESS: XpertViewFileAccessDefinition = {
  purposes: ['preview', 'download']
}
const DOWNLOAD_FILE_ACCESS: XpertViewFileAccessDefinition = {
  purposes: ['download']
}

const VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 3h16v18H4z"/><path d="M8 7h8M8 11h3M8 15h8M14 10v4M12 12h4"/></svg>',
  alt: 'Quick Quotation'
} satisfies IconDefinition

@Injectable()
@ViewExtensionProvider(BOM_QUICK_QUOTATION_PROVIDER_KEY)
export class QuickQuotationViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly superBomService: SuperBomService,
    private readonly projectService: QuickQuotationProjectService,
    private readonly costingService: QuickQuotationCostingService,
    private readonly ontologyService: QuickQuotationOntologyService,
    private readonly excelService: QuickQuotationExcelService,
    private readonly sourceUploadService: QuickQuotationSourceUploadService,
    private readonly sourceExtractionQueueService: QuickQuotationSourceExtractionQueueService,
    private readonly sourceMaterialBridge: QuickQuotationSourceMaterialBridgeService,
    private readonly priceMatchService: QuotationPriceMatchService,
    private readonly priceReviewService: QuickQuotePriceReviewService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}

  supports(context: XpertResolvedViewHostContext): boolean {
    return context.hostType === 'agent'
  }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    const common = {
      icon: VIEW_ICON,
      hostType: 'agent' as const,
      slot,
      refreshable: true,
      activation: { requiredFeatures: [BOM_QUICK_QUOTATION_FEATURE] },
      source: {
        provider: BOM_QUICK_QUOTATION_PROVIDER_KEY,
        plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
      },
      dataSource: {
        mode: 'platform' as const,
        querySchema: {
          supportsPagination: true,
          supportsSearch: true,
          supportsParameters: true,
          defaultPageSize: 25
        },
        cache: { enabled: false }
      }
    }
    return [
      {
        ...common,
        key: BOM_QUICK_QUOTATION_VIEW_KEY,
        title: text('Quick Quotation', '快速报价'),
        description: text(
          'Configure products from a versioned Super BOM, review the technical BOM, calculate cost and issue quotations.',
          '基于版本化超级 BOM 完成产品配置、技术 BOM 审核、成本计算与报价。'
        ),
        order: fixed ? 25 : 15,
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Quick Quotation', '快速报价'),
                  order: 25,
                  icon: VIEW_ICON
                }
              }
            }
          : {}),
        fileAccess: QUICK_QUOTATION_FILE_ACCESS,
        view: remoteView(BOM_QUICK_QUOTATION_REMOTE_ENTRY_KEY),
        hostEvents: {
          subscriptions: [
            {
              key: 'quick-quotation-price-review-tool-completed',
              event: 'assistant.tool.completed',
              filter: {
                sources: ['chatkit'],
                toolNames: [...BOM_QUICK_QUOTATION_PRICE_REVIEW_TOOL_NAMES]
              },
              action: { type: 'forward', debounceMs: 800 }
            }
          ]
        },
        clientCommands: [
          {
            key: ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
            label: text('Send to Assistant Chat', '发送到助手对话')
          },
          {
            key: ASSISTANT_CONTEXT_SET_COMMAND,
            label: text('Set Assistant Context', '设置助手上下文')
          },
          {
            key: WORKBENCH_FILE_OPEN_COMMAND,
            label: text('Open Workspace File', '打开工作区文件')
          },
          {
            key: WORKBENCH_NAVIGATION_OPEN_COMMAND,
            label: text('Open Assistant Conversation', '打开助手会话')
          }
        ],
        actions: quickQuotationActions()
      },
      {
        ...common,
        activation: { requiredFeatures: [BOM_SUPER_BOM_LIBRARY_FEATURE] },
        key: BOM_SUPER_BOM_LIBRARY_VIEW_KEY,
        title: text('Super BOM Library', '超级 BOM 库'),
        description: text(
          'Maintain ERP-style product families, versioned Features, BOM nodes and configuration rules.',
          '以 ERP 方式维护产品族、版本化 Features、BOM 节点与配置规则。'
        ),
        order: fixed ? 24 : 14,
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Super BOM Library', '超级 BOM 库'),
                  order: 24,
                  icon: VIEW_ICON
                }
              }
            }
          : {}),
        fileAccess: DOWNLOAD_FILE_ACCESS,
        view: remoteView(BOM_SUPER_BOM_LIBRARY_REMOTE_ENTRY_KEY),
        hostEvents: {
          subscriptions: [
            {
              key: 'super-bom-library-tool-completed',
              event: 'assistant.tool.completed',
              filter: {
                sources: ['chatkit'],
                toolNames: [...BOM_SUPER_BOM_LIBRARY_TOOL_NAMES]
              },
              action: { type: 'forward', debounceMs: 800 }
            }
          ]
        },
        actions: superBomLibraryActions()
      }
    ]
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    const entry =
      viewKey === BOM_QUICK_QUOTATION_VIEW_KEY && component.entry === BOM_QUICK_QUOTATION_REMOTE_ENTRY_KEY
        ? {
            key: BOM_QUICK_QUOTATION_REMOTE_ENTRY_KEY,
            title: 'Quick Quotation'
          }
        : viewKey === BOM_SUPER_BOM_LIBRARY_VIEW_KEY && component.entry === BOM_SUPER_BOM_LIBRARY_REMOTE_ENTRY_KEY
          ? {
              key: BOM_SUPER_BOM_LIBRARY_REMOTE_ENTRY_KEY,
              title: 'Super BOM Library'
            }
          : undefined
    if (!entry) {
      return unsupportedEntry()
    }
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(join(__dirname, '..', 'remote-components', entry.key, 'app.js'), 'utf8'),
      readFile(join(__dirname, '..', 'remote-components', entry.key, 'app.css'), 'utf8'),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])
    return {
      html: renderRemoteReactIframeHtml({
        title: entry.title,
        lang: 'en-US',
        reactUmd: react,
        reactDomUmd: reactDom,
        appCss,
        appScript
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  async resolveViewFile(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    request: XpertViewFileAccessRequest
  ): Promise<XpertViewFileResource> {
    const scope = scopeFromContext(context)
    let reference: WorkspacePortableFileReference
    let fileName: string
    let mimeType: string

    if (viewKey === BOM_QUICK_QUOTATION_VIEW_KEY && request.purpose === 'preview' && request.targetId) {
      const source = await this.projectService.getSourceFileReference(scope, request.targetId, request.fileKey)
      reference = scopeWorkspaceReference(source.file, context)
      fileName = source.name || reference.originalName || reference.name || 'source-document'
      mimeType = reference.mimeType || 'application/octet-stream'
    } else if (viewKey === BOM_QUICK_QUOTATION_VIEW_KEY && request.purpose === 'download' && request.targetId) {
      const project = await this.projectService.getProject(scope, request.targetId)
      const filePath = requireQuickQuotationExportPath(request.fileKey, project.projectNo)
      fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
      mimeType = XLSX_MIME_TYPE
      reference = xpertWorkspaceReference(context, filePath, fileName, mimeType)
    } else if (viewKey === BOM_SUPER_BOM_LIBRARY_VIEW_KEY && request.purpose === 'download' && request.targetId) {
      await this.superBomService.getVersionModel(scope, request.targetId)
      const filePath = requireWorkspacePathPrefix(request.fileKey, SUPER_BOM_EXPORT_FOLDER)
      fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
      mimeType = XLSX_MIME_TYPE
      reference = xpertWorkspaceReference(context, filePath, fileName, mimeType)
    } else {
      throw new Error('Quick quotation file access request is invalid')
    }

    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const resolved = await workspaceFiles.resolveFile(reference)

    return {
      reference: {
        ...reference,
        size: resolved.size ?? reference.size ?? null
      },
      fileName,
      mimeType,
      ...(typeof resolved.size === 'number' ? { size: resolved.size } : {})
    }
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery
  ): Promise<XpertViewDataResult> {
    if (viewKey !== BOM_QUICK_QUOTATION_VIEW_KEY && viewKey !== BOM_SUPER_BOM_LIBRARY_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    const superBomLibraryView = viewKey === BOM_SUPER_BOM_LIBRARY_VIEW_KEY
    const table =
      getStringParameter(query.parameters, 'table') ?? (superBomLibraryView ? 'super_bom_library' : 'projects')
    if (superBomLibraryView && table !== 'super_bom_library' && table !== 'super_bom_version') return {}
    if (!superBomLibraryView && (table === 'super_bom_library' || table === 'super_bom_version')) return {}
    if (table === 'families') {
      const items = (await this.superBomService.listFamilies(scope)).map((item) =>
        localizeSuperBomFamily(item, context.locale)
      )
      return tableResult(table, items, items.length, 1, Math.max(items.length, 1))
    }
    if (table === 'super_bom_library') {
      const items = (await this.superBomService.listLibrary(scope)).map((item) =>
        localizeSuperBomFamily(item, context.locale)
      )
      return tableResult(table, items, items.length, 1, Math.max(items.length, 1))
    }
    if (table === 'super_bom_version') {
      const sourceDetail = await this.superBomService.getVersionModel(
        scope,
        requireStringParameter(query.parameters, 'versionId')
      )
      const detail = {
        ...sourceDetail,
        family: localizeSuperBomFamily(sourceDetail.family, context.locale)
      }
      return {
        item: detail,
        summary: { tableKey: table },
        meta: { tableKey: table, detail }
      }
    }
    if (table === 'project_detail') {
      const project = await this.projectService.getProject(scope, requireStringParameter(query.parameters, 'projectId'))
      const [costing, quotation, priceReviews] = await Promise.all([
        project.currentCostingRevisionId
          ? this.costingService.getCostingRevision(scope, project.currentCostingRevisionId, true)
          : Promise.resolve(undefined),
        project.currentQuotationRevisionId
          ? this.costingService.getQuotationRevision(scope, project.currentQuotationRevisionId)
          : Promise.resolve(undefined),
        this.priceReviewService.listProjectReviews(scope, requireId(project.id, 'quick quotation project'))
      ])
      const detail = { ...project, costing, quotation, priceReviews }
      return {
        item: detail,
        summary: { tableKey: table },
        meta: { tableKey: table, detail }
      }
    }
    if (table === 'technical_bom') {
      const detail = await this.projectService.getTechnicalRevision(
        scope,
        requireStringParameter(query.parameters, 'technicalRevisionId'),
        true
      )
      return {
        item: detail,
        summary: { tableKey: table },
        meta: { tableKey: table, detail }
      }
    }
    if (table === 'costing') {
      const detail = await this.costingService.getCostingRevision(
        scope,
        requireStringParameter(query.parameters, 'costingRevisionId'),
        true
      )
      return {
        item: detail,
        summary: { tableKey: table },
        meta: { tableKey: table, detail }
      }
    }
    if (table === 'quotation') {
      const detail = await this.costingService.getQuotationRevision(
        scope,
        requireStringParameter(query.parameters, 'quotationId')
      )
      return {
        item: detail,
        summary: { tableKey: table },
        meta: { tableKey: table, detail }
      }
    }
    const [result, families] = await Promise.all([
      this.projectService.listProjects(scope, {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: getStringParameter(query.parameters, 'status')
      }),
      this.superBomService.listFamilies(scope)
    ])
    return {
      ...tableResult('projects', result.items, result.total, result.page, result.pageSize),
      meta: {
        tableKey: 'projects',
        table: {
          key: 'projects',
          items: result.items,
          total: result.total,
          page: result.page,
          pageSize: result.pageSize
        },
        families
      }
    }
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey !== BOM_QUICK_QUOTATION_VIEW_KEY && viewKey !== BOM_SUPER_BOM_LIBRARY_VIEW_KEY) {
      return failure('Unsupported quick quotation view')
    }
    const allowedActions =
      viewKey === BOM_SUPER_BOM_LIBRARY_VIEW_KEY ? SUPER_BOM_LIBRARY_ACTION_KEYS : QUICK_QUOTATION_ACTION_KEYS
    if (!allowedActions.has(actionKey)) return failure('Unsupported quick quotation action')
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'refresh') {
        return success(
          viewKey === BOM_SUPER_BOM_LIBRARY_VIEW_KEY ? 'Super BOM library refreshed' : 'Quick quotation refreshed'
        )
      }
      if (actionKey === 'download_super_bom_template') {
        return this.exportSuperBomTemplate(
          context,
          scope,
          requireInputString(request, 'versionId'),
          getInputString(request, 'locale') ?? context.locale
        )
      }
      if (actionKey === 'create_super_bom_family') {
        const data = await this.superBomService.createFamily(scope, {
          code: requireInputString(request, 'familyCode'),
          name: requireInputString(request, 'familyName'),
          description: getInputString(request, 'description')
        })
        return { ...success('Super BOM family created'), data }
      }
      if (actionKey === 'create_super_bom_draft') {
        const data = await this.superBomService.createDraftVersion(scope, {
          familyId: requireInputString(request, 'familyId'),
          version: requireInputString(request, 'version'),
          baseVersionId: getInputString(request, 'baseVersionId'),
          changeSummary: getInputString(request, 'changeSummary')
        })
        return { ...success('Super BOM draft created'), data }
      }
      if (actionKey === 'update_super_bom_family') {
        const data = await this.superBomService.updateFamily(scope, requireInputString(request, 'familyId'), {
          name: requireInputString(request, 'familyName'),
          description: getInputString(request, 'description')
        })
        return { ...success('Super BOM family updated'), data }
      }
      if (actionKey === 'set_super_bom_family_status') {
        const status = requireInputString(request, 'familyStatus')
        if (status !== 'active' && status !== 'inactive') throw new Error('Super BOM family status is invalid')
        const data = await this.superBomService.setFamilyStatus(scope, requireInputString(request, 'familyId'), status)
        return {
          ...success(status === 'active' ? 'Super BOM family activated' : 'Super BOM family archived'),
          data
        }
      }
      if (actionKey === 'save_super_bom_model') {
        const data = await this.superBomService.replaceVersionModel(
          scope,
          requireInputString(request, 'versionId'),
          parseSuperBomModel(requireInputString(request, 'modelJson'))
        )
        return { ...success('Super BOM model saved'), data }
      }
      if (actionKey === 'publish_super_bom_version') {
        const data = await this.superBomService.publishVersion(scope, requireInputString(request, 'versionId'))
        return { ...success('Super BOM version published'), data }
      }
      if (actionKey === 'delete_super_bom_draft') {
        const data = await this.superBomService.deleteDraftVersion(scope, requireInputString(request, 'versionId'))
        return { ...success('Super BOM draft deleted'), data }
      }
      if (actionKey === 'create_quick_quotation_project') {
        const data = await this.projectService.createProject(scope, {
          name: requireInputString(request, 'projectName'),
          customerName: getInputString(request, 'customerName'),
          familyId: requireInputString(request, 'familyId'),
          superBomVersionId: getInputString(request, 'versionId'),
          quantity: getInputNumber(request, 'quantity')
        })
        return { ...success('Quick quotation project created'), data }
      }
      if (actionKey === 'copy_quick_quotation_project') {
        const customerName = request.input?.['customerName']
        const data = await this.projectService.copyProject(scope, requireInputString(request, 'sourceProjectId'), {
          name: requireInputString(request, 'projectName'),
          customerName: typeof customerName === 'string' ? customerName : undefined,
          quantity: getInputNumber(request, 'quantity')
        })
        return { ...success('Quick quotation project copied'), data }
      }
      if (actionKey === 'create_quick_quotation_project_revision') {
        const data = await this.projectService.createProjectRevision(scope, requireInputString(request, 'projectId'))
        return { ...success('Quick quotation project revision created'), data }
      }
      if (actionKey === 'upsert_configuration_fact') {
        const data = await this.projectService.upsertFact(
          scope,
          requireInputString(request, 'projectId'),
          readFactInput(request)
        )
        return { ...success('Configuration fact saved'), data }
      }
      if (actionKey === 'review_configuration_fact') {
        const decision = requireInputString(request, 'reviewDecision')
        if (decision !== 'accept' && decision !== 'reject' && decision !== 'override') {
          throw new Error('Configuration fact review decision is invalid')
        }
        const data = await this.projectService.reviewConfigurationFact(
          scope,
          requireInputString(request, 'projectId'),
          requireInputString(request, 'factId'),
          {
            decision,
            value: decision === 'override' ? parseFactValue(requireInputString(request, 'valueJson')) : undefined,
            expectedRevision: getInputNumber(request, 'expectedRevision')
          }
        )
        return { ...success('Configuration fact reviewed'), data }
      }
      if (actionKey === 'review_configuration_facts') {
        const data = await this.projectService.acceptConfigurationFacts(
          scope,
          requireInputString(request, 'projectId'),
          parseStringArray(requireInputString(request, 'factIdsJson'), 'factIdsJson')
        )
        return { ...success('Configuration facts accepted'), data }
      }
      if (actionKey === 'save_product_configuration') {
        const data = await this.projectService.saveProductConfiguration(
          scope,
          requireInputString(request, 'projectId'),
          parseProductConfiguration(requireInputString(request, 'configurationJson')),
          getInputNumber(request, 'expectedRevision')
        )
        return { ...success('Product configuration saved'), data }
      }
      if (actionKey === 'link_quick_quotation_drawing') {
        const data = await this.projectService.linkDrawing(
          scope,
          requireInputString(request, 'projectId'),
          requireInputString(request, 'drawingDocumentId')
        )
        return { ...success('Drawing linked and facts imported'), data }
      }
      if (actionKey === 'sync_quick_quotation_source_material_features') {
        const data = await this.sourceMaterialBridge.syncMappedFacts(
          scope,
          requireInputString(request, 'sourceId'),
          requireInputString(request, 'projectId')
        )
        return {
          ...success('Validated material characteristics synchronized as review candidates'),
          data
        }
      }
      if (actionKey === 'resolve_quick_quotation_source_file') {
        return this.resolveSourceFile(
          scope,
          requireInputString(request, 'projectId'),
          requireInputString(request, 'sourceId')
        )
      }
      if (actionKey === 'stop_quick_quotation_source_extraction') {
        const data = await this.sourceExtractionQueueService.stopSourceExtraction(
          scope,
          requireInputString(request, 'projectId'),
          requireInputString(request, 'sourceId')
        )
        return {
          ...success('Quick quotation source extraction stopped'),
          data
        }
      }
      if (actionKey === 'restart_quick_quotation_source_extraction') {
        const data = await this.sourceExtractionQueueService.restartSourceExtraction(
          scope,
          requireInputString(request, 'projectId'),
          requireInputString(request, 'sourceId'),
          context.hostId
        )
        return {
          ...success('Quick quotation source extraction restarted'),
          data
        }
      }
      if (actionKey === 'match_standard_pbom_candidates') {
        const data = await this.projectService.matchPbomCandidates(scope, requireInputString(request, 'projectId'), {
          knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
        })
        return { ...success('Standard PBOM candidates matched'), data }
      }
      if (actionKey === 'select_standard_pbom_candidate') {
        const data = await this.projectService.selectPbomCandidate(scope, requireInputString(request, 'projectId'), {
          matchId: getInputString(request, 'matchId'),
          candidateKey: requireInputString(request, 'candidateKey')
        })
        return { ...success('Standard PBOM candidate selected'), data }
      }
      if (actionKey === 'generate_technical_bom') {
        const data = await this.projectService.generateTechnicalBom(scope, requireInputString(request, 'projectId'))
        return { ...success('Technical BOM generated'), data }
      }
      if (actionKey === 'add_technical_bom_line') {
        const data = await this.projectService.addTechnicalLine(
          scope,
          requireInputString(request, 'technicalRevisionId'),
          parseTechnicalLine(requireInputString(request, 'lineJson'), false)
        )
        return { ...success('Technical BOM line saved'), data }
      }
      if (actionKey === 'update_technical_bom_line') {
        const data = await this.projectService.updateTechnicalLine(
          scope,
          requireInputString(request, 'technicalRevisionId'),
          requireInputString(request, 'lineId'),
          parseTechnicalLine(requireInputString(request, 'lineJson'), true)
        )
        return { ...success('Technical BOM line saved'), data }
      }
      if (actionKey === 'delete_technical_bom_line') {
        const data = await this.projectService.deleteTechnicalLine(
          scope,
          requireInputString(request, 'technicalRevisionId'),
          requireInputString(request, 'lineId'),
          {
            expectedRevision: getInputNumber(request, 'expectedRevision'),
            comment: getInputString(request, 'comment')
          }
        )
        return { ...success('Technical BOM line deleted'), data }
      }
      if (actionKey === 'reorder_technical_bom_lines') {
        const data = await this.projectService.reorderTechnicalLines(
          scope,
          requireInputString(request, 'technicalRevisionId'),
          parseStringArray(requireInputString(request, 'lineOrderJson'), 'lineOrderJson')
        )
        return { ...success('Technical BOM lines reordered'), data }
      }
      if (actionKey === 'create_technical_bom_adjustment_revision') {
        const data = await this.projectService.createTechnicalBomAdjustmentRevision(
          scope,
          requireInputString(request, 'projectId'),
          requireInputString(request, 'sourceRevisionId')
        )
        return {
          ...success('Technical BOM adjustment revision created'),
          data
        }
      }
      if (actionKey === 'validate_technical_bom') {
        const data = await this.projectService.validateTechnicalBom(
          scope,
          requireInputString(request, 'technicalRevisionId')
        )
        return { ...success('Technical BOM validated'), data }
      }
      if (actionKey === 'lock_technical_bom') {
        const data = await this.projectService.lockTechnicalBom(
          scope,
          requireInputString(request, 'technicalRevisionId')
        )
        return { ...success('Technical BOM locked'), data }
      }
      if (actionKey === 'preview_costing_revision') {
        const data = await this.costingService.previewCostingRevision(
          scope,
          requireInputString(request, 'projectId'),
          readCostingInput(request)
        )
        return { ...success('Costing prices previewed'), data }
      }
      if (actionKey === 'start_material_price_match') {
        const projectId = requireInputString(request, 'projectId')
        const technicalBomLineId = requireInputString(request, 'lineId')
        const project = await this.projectService.getProject(scope, projectId)
        const line = project.technicalBom?.lines?.find((item) => item.id === technicalBomLineId)
        if (!line) throw new Error('Technical BOM material line was not found in the current project revision')
        const data = await this.priceMatchService.startPriceMatch(scope, {
          id: technicalBomLineId,
          materialNo: line.materialNo,
          description: line.description,
          specification: line.specification,
          quantity: line.quantity * project.quantity,
          unit: line.unit
        }, {
          projectId,
          currency: (getInputString(request, 'currency') ?? 'CNY').toLocaleUpperCase()
        })
        return { ...success(data.status === 'exact' ? 'Canonical material matched exactly' : 'Similar material candidates prepared for review'), data }
      }
      if (actionKey === 'confirm_material_price_analogy') {
        const baseRevision = getInputNumber(request, 'baseRevision')
        if (!Number.isInteger(baseRevision) || !baseRevision || baseRevision < 1) throw new Error('A positive match-run base revision is required')
        const data = await this.priceReviewService.confirmPriceAnalogy(scope, {
          matchRunId: requireInputString(request, 'matchRunId'),
          candidateMaterialId: requireInputString(request, 'candidateMaterialId'),
          priceConditionId: requireInputString(request, 'priceConditionId'),
          baseRevision,
          adjustmentRate: getInputNumber(request, 'adjustmentRate') ?? 0,
          comment: requireInputString(request, 'comment'),
          confirmationMode: getInputString(request, 'confirmationMode') === 'manual' ? 'manual' : 'agent_assisted'
        })
        const costing = await this.costingService.refreshCurrentCostingRevision(scope, data.projectId)
        return {
          ...success('Similar-material price analogy confirmed'),
          data: {
            priceDecisionId: data.id,
            status: data.status,
            relationType: data.relationType,
            adjustmentRate: data.adjustmentRate,
            finalUnitPrice: data.finalUnitPrice,
            revision: data.revision,
            costing
          }
        }
      }
      if (actionKey === 'create_costing_revision') {
        const data = await this.costingService.createCostingRevision(
          scope,
          requireInputString(request, 'projectId'),
          readCostingInput(request)
        )
        return { ...success('Costing revision created'), data }
      }
      if (actionKey === 'lock_costing_revision') {
        const costing = await this.costingService.lockCostingRevision(
          scope,
          requireInputString(request, 'costingRevisionId')
        )
        await this.ontologyService.publish(scope, costing.projectId)
        const quotation = await this.costingService.createQuotationRevision(
          scope,
          costing.projectId
        )
        return {
          ...success('Costing revision locked and quotation revision created'),
          data: { costing, quotation }
        }
      }
      if (actionKey === 'create_quotation_revision') {
        const projectId = requireInputString(request, 'projectId')
        await this.ontologyService.publish(scope, projectId)
        const data = await this.costingService.createQuotationRevision(
          scope,
          projectId,
          {
            validDays: getInputNumber(request, 'validDays'),
            customerName: getInputString(request, 'customerName')
          }
        )
        return { ...success('Quotation revision created'), data }
      }
      if (actionKey === 'lock_quotation_revision') {
        const data = await this.costingService.lockQuotationRevision(scope, requireInputString(request, 'quotationId'))
        return { ...success('Quotation revision locked'), data }
      }
      if (actionKey === 'publish_quick_quotation_ontology') {
        const data = await this.ontologyService.publish(
          scope,
          requireInputString(request, 'projectId'),
          getInputString(request, 'resourceId')
        )
        return {
          ...success(`Quick quotation ontology published to resource '${data.resourceId}'`),
          data
        }
      }
      if (actionKey === 'export_quick_quotation_excel') {
        return this.exportProjectWorkbook(
          context,
          scope,
          requireInputString(request, 'projectId'),
          getInputString(request, 'locale') ?? context.locale
        )
      }
      return failure('Unsupported quick quotation action')
    } catch (error) {
      return {
        success: false,
        message: quickQuotationErrorDetail(error),
        data: {
          error: safeError(error),
          errorMessage: localizedErrorDetail(error, context.locale)
        }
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
    const superBomImport = viewKey === BOM_SUPER_BOM_LIBRARY_VIEW_KEY && actionKey === 'import_super_bom_workbook'
    const sourceUpload = viewKey === BOM_QUICK_QUOTATION_VIEW_KEY && actionKey === 'upload_quick_quotation_source'
    if (!superBomImport && !sourceUpload) {
      return failure('Unsupported quick quotation action')
    }
    try {
      if (sourceUpload) {
        const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
        if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
        const data = await this.sourceUploadService.upload(
          workspaceFiles,
          {
            tenantId: context.tenantId,
            organizationId: context.organizationId ?? undefined,
            userId: context.userId,
            workspaceId: context.workspaceId ?? undefined,
            xpertId: context.hostId
          },
          requireInputString(request, 'projectId'),
          parseSourceDocumentType(requireInputString(request, 'sourceDocumentType')),
          file
        )
        return { ...success('Quick quotation source uploaded'), data }
      }
      const data = await this.excelService.importSuperBomWorkbook(
        scopeFromContext(context),
        { buffer: file.buffer, originalname: file.originalname },
        {
          targetVersionId: getInputString(request, 'targetVersionId'),
          familyCode: getInputString(request, 'familyCode'),
          familyName: getInputString(request, 'familyName'),
          version: getInputString(request, 'version'),
          changeSummary: getInputString(request, 'changeSummary'),
          publish: getInputBoolean(request, 'publish'),
          expectedRevision: getInputNumber(request, 'expectedRevision'),
          locale: context.locale
        }
      )
      return { ...success('Super BOM workbook imported'), data }
    } catch (error) {
      return {
        success: false,
        message: quickQuotationErrorDetail(error),
        data: {
          error: safeError(error),
          errorMessage: localizedErrorDetail(error, context.locale)
        }
      }
    }
  }

  private async exportProjectWorkbook(
    context: XpertResolvedViewHostContext,
    scope: QuickQuotationScope,
    projectId: string,
    locale?: string
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const created = await this.excelService.exportProjectWorkbook(scope, projectId, locale)
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.hostId,
      isolateByUser: false,
      buffer: created.buffer,
      originalName: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      size: created.buffer.length,
      folder: QUICK_QUOTATION_EXPORT_FOLDER
    })
    return {
      ...success('Quick quotation workbook exported'),
      refresh: false,
      data: {
        projectId,
        file: {
          id: uploaded.filePath,
          fileKey: uploaded.filePath,
          name: created.fileName,
          mimeType: uploaded.mimeType,
          size: uploaded.size ?? created.buffer.length
        }
      }
    }
  }

  private async resolveSourceFile(
    scope: QuickQuotationScope,
    projectId: string,
    sourceId: string
  ): Promise<XpertViewActionResult> {
    const source = await this.projectService.getSourceFileReference(scope, projectId, sourceId)
    return {
      ...success('Quick quotation source file resolved'),
      refresh: false,
      data: {
        sourceId,
        projectId,
        file: {
          id: sourceId,
          fileKey: sourceId,
          targetId: projectId,
          name: source.name || source.file.originalName || source.file.name,
          mimeType: source.file.mimeType,
          size: source.file.size
        }
      }
    }
  }

  private async exportSuperBomTemplate(
    context: XpertResolvedViewHostContext,
    scope: QuickQuotationScope,
    versionId: string,
    locale?: string
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const created = await this.excelService.exportSuperBomTemplate(scope, versionId, locale)
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.hostId,
      isolateByUser: false,
      buffer: created.buffer,
      originalName: created.fileName,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: created.buffer.length,
      folder: SUPER_BOM_EXPORT_FOLDER
    })
    return {
      ...success('Super BOM import template exported'),
      refresh: false,
      data: {
        versionId,
        file: {
          id: uploaded.filePath,
          fileKey: uploaded.filePath,
          targetId: versionId,
          name: created.fileName,
          mimeType: uploaded.mimeType,
          size: uploaded.size ?? created.buffer.length
        }
      }
    }
  }
}

function requireQuickQuotationExportPath(fileKey: string, projectNo: string): string {
  const normalizedKey = fileKey.trim()
  const allowedPaths = [
    `${QUICK_QUOTATION_EXPORT_FOLDER}/${projectNo}-快速报价.xlsx`,
    `${QUICK_QUOTATION_EXPORT_FOLDER}/${projectNo}-quick-quotation.xlsx`
  ]
  if (!allowedPaths.includes(normalizedKey)) {
    throw new Error('Quick quotation export file is not available for this project')
  }
  return normalizedKey
}

function requireWorkspacePathPrefix(fileKey: string, folder: string): string {
  const normalizedKey = fileKey.trim()
  if (!normalizedKey.startsWith(`${folder}/`) || normalizedKey.includes('..')) {
    throw new Error('Workspace export file is not available for this view')
  }
  return normalizedKey
}

function xpertWorkspaceReference(
  context: XpertResolvedViewHostContext,
  filePath: string,
  fileName: string,
  mimeType: string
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
    mimeType
  }
}

function scopeWorkspaceReference(
  reference: WorkspacePortableFileReference,
  context: XpertResolvedViewHostContext
): WorkspacePortableFileReference {
  if (reference.source !== 'platform.workspace.files') {
    throw new Error('Workspace file reference source is invalid')
  }
  if (reference.tenantId && reference.tenantId !== context.tenantId) {
    throw new Error('Workspace file belongs to another tenant')
  }
  if (reference.catalog && reference.catalog !== 'xperts') {
    throw new Error('Workspace file catalog is not available for this view')
  }
  if (reference.isolateByUser === true) {
    throw new Error('User-isolated Workspace file is not available for this view')
  }
  if (
    (reference.xpertId && reference.xpertId !== context.hostId) ||
    (reference.scopeId && reference.scopeId !== context.hostId)
  ) {
    throw new ForbiddenException(quickQuotationWorkspaceFileOwnerError(context.locale))
  }
  return {
    ...reference,
    tenantId: context.tenantId,
    userId: context.userId,
    catalog: 'xperts',
    scopeId: context.hostId,
    xpertId: context.hostId,
    isolateByUser: false
  }
}

function localizeSuperBomFamily<T extends { description?: string }>(family: T, locale?: string): T {
  return {
    ...family,
    description: localizeQuickQuotationFamilyDescription(family.description, locale)
  }
}
