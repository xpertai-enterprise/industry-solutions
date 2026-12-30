import { knowledgeGuardProvidersFromView } from '../application/capabilities/knowledge/managed-knowledge-policy'
import { adoptAndAnalyze } from '../document-bom/runtime/adopt-and-analyze'
import { CaseProjectService } from '../application/core/case-project/case-project.service'
import { hasViewFeatureOrProjectHost, isReadOnlyViewContext, isPublicWorkbenchOnly, isRestrictedVisitorContext, PROJECT_CONTENT_SLOT, supportsShowcaseViewHost } from './public-visitor-context'
import { PUBLIC_STUDIO_TABLE } from '../document-bom/runtime/public-studio-contract'
import { CASE_PROJECT_TABLE, OPEN_CASE_PROJECT_ACTION, openCaseProjectSchema } from '../domain/case-project'
import { toolCompletedHostEvents } from './tool-completed-host-events'
import { comparisonQuerySchema } from '../document-bom/comparison-contracts'
import { DOCUMENT_STUDIO_ICONS } from '../ui/module-icons'
import { DocumentExecutionService } from '../document-bom/runtime/document-execution.service'
import { FeatureExtractionBatchService, featureExtractionBatchStartSchema } from '../document-bom/runtime/feature-extraction-batch.service'
import { z } from 'zod/v3'
import { DocumentRuntimeService } from '../document-bom/runtime/document-runtime.service'
import { assertDocumentAuthority } from '../document-bom/runtime/document-bom.store'
import { DocumentQueryService } from '../document-bom/runtime/document-query.service'
import { DocumentSourceService } from '../document-bom/runtime/document-source.service'
import { CaseKnowledgeScopeService } from '../application/nodes/source-package/case-knowledge-scope.service'
import { LifecycleQueryService } from '../application/core/lifecycle-query.service'
import { DOCUMENT_ACTION_SCHEMAS, isDocumentActionKey } from '../document-bom/runtime/actions'
import type { DocumentActor } from '../document-bom/runtime/contracts'
import { DomainRuleViolation } from '../domain/errors'
import { BadRequestException, Injectable, Optional } from '@nestjs/common'
import type { XpertExtensionViewManifest, XpertViewFileAccessRequest, XpertViewActionRequest,  XpertResolvedViewHostContext, XpertViewQuery, XpertViewActionResult, XpertRemoteComponentViewSchema } from '@xpert-ai/contracts'
import { type XpertViewFileResource, type XpertViewFileActionFile, ViewExtensionProvider, type IXpertViewExtensionProvider, type XpertViewProviderRuntime } from '@xpert-ai/plugin-sdk'
import { DOCUMENT_BOM_BLUEPRINTS, DOCUMENT_BOM_STUDIO_FEATURE, DOCUMENT_BOM_STUDIO_PROVIDER, documentFlowTemplatePresentation, documentStudioKinds } from '../document-bom/blueprints'
import { createDocumentBomPreview, previewCaseId } from '../document-bom/preview'
import { pipelineReturnFocusSchema } from '../domain/pipeline-return-focus'
import { studioLocationSchema } from '../document-bom/contracts'
import { resolveStudioLocation } from '../document-bom/navigation'
import { AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_LIFECYCLE_PLUGIN_NAME } from '../constants'
import { loadRemoteComponent, readSourcePreviewEngines, scopeFromContext } from './master-data-view.helpers'

export function documentBomPreviewCatalog(context: XpertResolvedViewHostContext) {
  if (!context.capabilities?.features?.includes(DOCUMENT_BOM_STUDIO_FEATURE)) return { meta: { errorCode: 'view_feature_not_available' } }
  return { items: DOCUMENT_BOM_BLUEPRINTS.map((blueprint) => ({ ...blueprint, ...documentFlowTemplatePresentation(blueprint), caseId: previewCaseId(blueprint.kind) })), total: DOCUMENT_BOM_BLUEPRINTS.length, meta: { mode: 'preview' } }
}

const studioEntrySchema = z.union([studioLocationSchema, studioLocationSchema.extend(pipelineReturnFocusSchema.shape)])

/** Three entry manifests share one scoped application service and one Studio. */
@Injectable()
@ViewExtensionProvider(DOCUMENT_BOM_STUDIO_PROVIDER)
export class BomDocumentStudioViewProvider implements IXpertViewExtensionProvider {
  private readonly previewEngines = new Map<string, { script: string; css: string }>()
  constructor(@Optional() private readonly executions?: DocumentExecutionService, @Optional() private readonly runtime?: DocumentRuntimeService, @Optional() private readonly queryService?: DocumentQueryService, @Optional() private readonly sources?: DocumentSourceService, @Optional() private readonly knowledge?: CaseKnowledgeScopeService, @Optional() private readonly lifecycleQuery?: LifecycleQueryService, @Optional() private readonly caseProjects?: CaseProjectService, @Optional() private readonly featureBatches?: FeatureExtractionBatchService) {}

  supports(context: XpertResolvedViewHostContext) { return supportsShowcaseViewHost(context, { publicSummary: true }) }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    const isProjectSlot = slot === PROJECT_CONTENT_SLOT
    if (isProjectSlot ? context.hostType !== 'project' : (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT)) return []
    const blueprints = DOCUMENT_BOM_BLUEPRINTS.filter((blueprint) => (isProjectSlot ? blueprint.kind !== 'sales_order' : (slot !== AGENT_WORKBENCH_FIXED_SLOT || blueprint.kind !== 'sales_order')))
    if (isPublicWorkbenchOnly(context)) {
      if (!this.supports(context)) return []
      return blueprints.filter(blueprint => blueprint.kind === 'contract').map(blueprint => ({
        key: blueprint.viewKey, title: blueprint.title, icon: DOCUMENT_STUDIO_ICONS[blueprint.kind],
        description: { zh_Hans: '只读浏览当前项目的产品明细、成品特征和技术 BOM。', en_US: 'View this project’s products, specifications and technical BOM.' },
        hostType: 'agent', slot, order: 42, refreshable: true, access: { publicVisitor: 'allow' },
        activation: { requiredFeatures: [DOCUMENT_BOM_STUDIO_FEATURE] },
        workbench: { fixed: true, openMode: 'auto', menu: { enabled: true, label: blueprint.title, icon: DOCUMENT_STUDIO_ICONS[blueprint.kind] } },
        source: { provider: DOCUMENT_BOM_STUDIO_PROVIDER, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
        view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: blueprint.entry }, dataSource: { mode: 'platform' } },
        dataSource: { mode: 'platform', querySchema: { supportsPagination: true, defaultPageSize: 20, supportsSelection: true, supportsParameters: true }, cache: { enabled: false } },
        actions: []
      }))
    }
    return blueprints.map((blueprint, index) => ({
      key: blueprint.viewKey, title: blueprint.title, description: { en_US: 'Identify products from documents, match BOMs, review changes and lock per-product results.', zh_Hans: '从文档识别产品，匹配 BOM、审核变更并锁定逐产品结果。' },
      icon: DOCUMENT_STUDIO_ICONS[blueprint.kind],
      hostType: isProjectSlot ? 'project' : 'agent', slot, order: 42 + index, refreshable: true,
      ...(blueprint.kind !== 'sales_order' ? { access: { publicVisitor: 'allow' as const } } : {}),
      ...(!isProjectSlot ? {
        activation: { requiredFeatures: [DOCUMENT_BOM_STUDIO_FEATURE] },
        hostEvents: toolCompletedHostEvents('document-products', ['bom_lifecycle_document_save_product_rows', 'bom_lifecycle_upsert_case_products', 'bom_lifecycle_upsert_case_product']),
        fileAccess: { purposes: ['preview', 'download'] as ('preview' | 'download')[] },
        ...(slot === AGENT_WORKBENCH_FIXED_SLOT ? { workbench: { fixed: true, menu: { enabled: true, label: blueprint.title, icon: DOCUMENT_STUDIO_ICONS[blueprint.kind], order: 42 + index } } } : {}),
        ...(blueprint.kind === 'sales_order' ? { workbench: { fixed: false, menu: { enabled: false } } } : {})
      } : {}),
      source: { provider: DOCUMENT_BOM_STUDIO_PROVIDER, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: blueprint.entry }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: true, defaultPageSize: 20, supportsSelection: true, supportsParameters: true }, cache: { enabled: false } },
      clientCommands: [{ key: 'workbench.navigation.open', label: { en_US: 'Open Studio step', zh_Hans: '打开工作台步骤' } }, { key: 'assistant.context.set', label: { en_US: 'Set preview context', zh_Hans: '设置预览上下文' } }], actions: [...Object.keys(DOCUMENT_ACTION_SCHEMAS), OPEN_CASE_PROJECT_ACTION, 'ensure_case_scope', 'get_source_processing_options', 'run_document_node', 'adopt_feature_model_and_analyze', 'cancel_product_intake', 'extract_all_features', 'cancel_feature_batch', 'export_result', 'load_source_preview_engines'].map((key) => ({ key, label: { en_US: key, zh_Hans: key }, actionType: 'invoke' as const, placement: 'toolbar' as const, ...(key === 'upload_source' ? { transport: 'file' as const } : {}), ...(key === 'load_source_preview_engines' ? { requiredHostAccess: 'read' as const, access: { publicVisitor: 'allow' as const } } : {}) }))
    }))
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, _runtime?: XpertViewProviderRuntime) {
    if (!hasViewFeatureOrProjectHost(context, DOCUMENT_BOM_STUDIO_FEATURE)) return { meta: { errorCode: 'view_feature_not_available' } }
    const blueprint = DOCUMENT_BOM_BLUEPRINTS.find((item) => item.viewKey === viewKey)
    if (!blueprint) return { meta: { errorCode: 'studio_view_not_found' } }
    if (isPublicWorkbenchOnly(context)) {
      if (!this.supports(context) || !this.caseProjects || !this.queryService || blueprint.kind !== 'contract') {
        throw new BadRequestException('public_studio_unavailable')
      }
      const actor = documentViewActor(context)
      this.queryService.assertRead(actor)
      const selection = await this.caseProjects.selection(context)
      const table = query.parameters?.['table']
      if (query.selectionId && query.selectionId !== selection.case?.id) throw new BadRequestException('case_project_mismatch')
      if (table === CASE_PROJECT_TABLE) {
        const selected = selection.case
        const summary = selected ? { id: selected.id, caseNo: selected.caseNo, title: selected.title, viewKey: selected.viewKey,
          flowTemplateKey: selected.flowTemplateKey, flowTemplateVersion: selected.flowTemplateVersion } : null
        return { item: { projectId: selection.projectId, projectName: selection.projectName, case: summary,
          status: selection.status, readOnly: true, publicWorkbenchOnly: true } }
      }
      if (table !== PUBLIC_STUDIO_TABLE || !selection.case || selection.status !== 'ready' || selection.case.viewKey !== viewKey) {
        throw new BadRequestException('public_studio_unavailable')
      }
      const page = z.number().int().min(1).max(100000)
      const data = await this.queryService.publicStudio(actor, blueprint.kind, selection.case.id, {
        page: page.parse(query.page ?? 1), bomPage: page.parse(query.parameters?.['bomPage'] ?? 1),
        productLineId: z.string().uuid().optional().parse(query.parameters?.['productLineId'])
      })
      return { item: data, meta: { readOnly: true, tableKey: PUBLIC_STUDIO_TABLE } }
    }
    if (this.queryService && !query.selectionId?.startsWith('preview-')) {
      const actor = documentViewActor(context)
      this.queryService.assertRead(actor)
      if (query.parameters?.['table'] === CASE_PROJECT_TABLE) {
        if (!this.caseProjects) throw new DomainRuleViolation('case_project_mismatch', '当前公开项目未关联此 Case。')
        return { item: await this.caseProjects.selection(context) }
      }
      if (query.selectionId) {
        await this.assertReadableCaseInViewContext(context, actor, query.selectionId)
      }
      if (query.parameters?.['table'] === 'feature_batch_status') {
        const caseId = z.string().uuid().parse(query.selectionId)
        await this.queryService.assertStudioCase(actor, blueprint.kind, caseId)
        if (!this.featureBatches) throw new DomainRuleViolation('feature_batch_unavailable', 'Feature extraction is unavailable')
        return { item: await this.featureBatches.status(actor, caseId, Number(query.parameters?.['page'] ?? 1)) }
      }
      if (query.parameters?.['table'] === 'reference_match_status') {
        const caseId = z.string().uuid().parse(query.selectionId)
        const productLineId = z.string().uuid().parse(query.parameters['productLineId'])
        await this.queryService.assertStudioCase(actor, blueprint.kind, caseId)
        if (!this.runtime) throw new DomainRuleViolation('reference_match_unavailable', 'Reference matching is unavailable')
        return { item: await this.runtime.referenceMatchStatus(actor, caseId, productLineId) }
      }
      if (query.parameters?.['table'] === 'candidate_comparison' || query.parameters?.['table'] === 'candidate_structure') {
        const input = comparisonQuerySchema.parse({ caseId: query.selectionId, productLineId: query.parameters['productLineId'], mode: query.parameters['mode'], searchId: query.parameters['searchId'] })
        return { item: await this.queryService.comparison(actor, blueprint.kind, input, z.number().int().min(1).max(100000).parse(query.page ?? 1),
          query.parameters['table'] === 'candidate_structure' ? z.string().min(1).max(200).parse(query.parameters['candidateId']) : undefined) }
      }
      if (query.parameters?.['table'] === 'component_candidates') {
        const expectedCaseId = query.selectionId ? z.string().uuid().parse(query.selectionId) : undefined
        return this.queryService.componentCandidates(
          actor,
          blueprint.kind,
          z.string().uuid().parse(query.parameters['searchId']),
          z.number().int().min(1).max(100000).parse(query.page ?? 1),
          {
            expectedCaseId,
            authorizeCase: (caseId) => this.assertReadableCaseInViewContext(context, actor, caseId)
          }
        )
      }
      if (query.parameters?.['table'] === 'customer_options') {
        if (actor.readOnly) return { item: { customerProjectCodes: [] }, meta: { tableKey: 'customer_options', readOnly: true } }
        if (!this.lifecycleQuery) return { item: { customerProjectCodes: [] }, meta: { tableKey: 'customer_options', errorCode: 'customer_options_unavailable' } }
        return { item: { customerProjectCodes: await this.lifecycleQuery.listCustomerProjectOptions(actor.scope) }, meta: { tableKey: 'customer_options' } }
      }
      if (!query.selectionId) {
        const availableCaseIds = actor.readOnly ? (this.caseProjects ? await this.caseProjects.availableCaseIdsForContext(context) : []) : undefined
        const permissions = actor.readOnly
          ? []
          : Object.keys(DOCUMENT_ACTION_SCHEMAS).filter((key) => {
              try {
                assertDocumentAuthority(actor, key)
                return true
              } catch {
                return false
              }
            })
        return {
          meta: { mode: 'live', permissions, ...(actor.readOnly ? { readOnly: true } : {}) },
          catalog: await this.queryService.catalog(actor, blueprint.kind, undefined, availableCaseIds)
        }
      }
      if (query.parameters?.['table'] === 'pbom_reference_options') {
        return { items: await this.queryService.pbomReferences(actor, blueprint.kind, z.string().uuid().parse(query.selectionId), {
          search: query.search?.slice(0, 80), itemNumber: z.string().max(160).optional().parse(query.parameters['itemNumber']),
          productLineId: z.string().uuid().optional().parse(query.parameters['productLineId'])
        }) }
      }
      if (query.parameters?.['table'] === 'studio_bootstrap' || query.parameters?.['table'] === 'studio_products') {
        return { bootstrap: await this.queryService.bootstrap(actor, blueprint.kind, query.selectionId, z.number().int().min(1).max(100000).parse(query.page ?? 1)), meta: { tableKey: 'studio_bootstrap' } }
      }
      if (query.parameters?.['table'] === 'studio_contexts') return this.queryService.contextsPage(actor, blueprint.kind, query.selectionId, z.number().int().min(1).max(100000).parse(query.page ?? 1), query.search ?? '')
      if (query.parameters?.['table'] === 'studio_source_text') return { item: await this.queryService.sourceText(actor, blueprint.kind, query.selectionId, {
        sourceId: z.string().uuid().parse(query.parameters['sourceId']), revision: z.string().min(1).max(256).parse(query.parameters['revision']),
        chunkId: z.string().max(500).optional().parse(query.parameters['chunkId']), search: query.search?.slice(0, 200), page: z.number().int().min(1).max(100000).parse(query.page ?? 1)
      }) }
      if (query.parameters?.['table'] === 'studio_bom_tree') return { item: await this.queryService.treePage(actor, blueprint.kind, query.selectionId, {
        productLineId: z.string().uuid().parse(query.parameters['productLineId']), artifactId: z.string().uuid().parse(query.parameters['artifactId']), planArtifactId: z.string().uuid().optional().parse(query.parameters['planArtifactId']),
        parentKey: z.string().max(500).optional().parse(query.parameters['parentKey']), search: query.search?.slice(0, 200), page: z.number().int().min(1).max(100000).parse(query.page ?? 1)
      }) }
      if (query.parameters?.['table'] === 'product_scope') {
        const page = z.number().int().min(1).max(100000).parse(query.page ?? 1)
        return { item: await this.queryService.productScope(actor, blueprint.kind, query.selectionId, page), meta: { tableKey: 'product_scope' } }
      }
      if (query.parameters?.['table'] === 'studio_status') {
        const status = await this.queryService.studioStatus(actor, blueprint.kind, query.selectionId, z.string().uuid().optional().parse(query.parameters['productLineId']))
        if (actor.readOnly) return { ...status, executions: [], meta: { tableKey: 'studio_status', readOnly: true } }
        const sources = await this.sources!.processingStatus(actor, query.selectionId)
        return { ...status, sources, executions: await this.executions!.refresh(actor, query.selectionId), meta: { tableKey: 'studio_status' } }
      }
      const { table: _table, pageKey: _pageKey, ...parameters } = query.parameters ?? {}
      const location = studioEntrySchema.safeParse({ ...parameters, caseId: query.selectionId })
      if (!location.success || ('pipelineCaseId' in location.data && location.data.pipelineCaseId !== query.selectionId)) {
        throw new BadRequestException('studio_query_invalid')
      }
      await this.queryService.assertStudioCase(actor, blueprint.kind, query.selectionId)
      if (!actor.readOnly) await this.sources!.refresh(actor, query.selectionId)
      const state = await this.queryService.studioStep(actor, blueprint.kind, query.selectionId, {
        productLineId: location.data.productLineId, tab: blueprint.tasks.find(task => task.nodeKey === location.data.nodeKey)?.tab ?? location.data.tab,
        page: z.number().int().min(1).max(100000).parse(query.page ?? 1)
      })
      if (actor.readOnly) return { ...state, executions: [], meta: { readOnly: true } }
      return { ...state, executions: await this.executions!.refresh(actor, query.selectionId) }
    }
    const previewKind = blueprint.kind !== 'technical_notice' && query.selectionId?.startsWith('preview-sales_order-') ? 'sales_order' : blueprint.kind
    const snapshot = createDocumentBomPreview(previewKind)
    const parsed = studioLocationSchema.safeParse({
      caseId: query.selectionId ?? query.parameters?.['caseId'] ?? snapshot.case.id,
      productLineId: query.parameters?.['productLineId'] ?? undefined,
      nodeKey: query.parameters?.['nodeKey'] ?? undefined,
      tab: query.parameters?.['tab'] ?? undefined
    })
    if (!parsed.success) return { meta: { errorCode: 'studio_query_invalid' } }
    try {
      return { item: snapshot, meta: { mode: 'preview', location: resolveStudioLocation(snapshot, parsed.data) } }
    } catch (error) {
      return { meta: { errorCode: error instanceof Error ? error.message : 'studio_query_invalid' } }
    }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    try {
      if (!hasViewFeatureOrProjectHost(context, DOCUMENT_BOM_STUDIO_FEATURE)) throw new DomainRuleViolation('view_feature_not_available', 'Document Studio feature is unavailable')
      const blueprint = DOCUMENT_BOM_BLUEPRINTS.find((item) => item.viewKey === viewKey)
      if (!blueprint) throw new DomainRuleViolation('not_implemented', '当前为结构预览，业务动作尚未接入。')
      if (isPublicWorkbenchOnly(context)) throw new DomainRuleViolation('document_view_readonly', '当前为只读模式。')
      if (actionKey === 'load_source_preview_engines') {
        const cached = this.previewEngines.get(blueprint.entry)
        const engines = cached ?? await readSourcePreviewEngines(blueprint.entry)
        if (!cached) this.previewEngines.set(blueprint.entry, engines)
        return { success: true, data: engines }
      }
      if (isReadOnlyViewContext(context)) throw new DomainRuleViolation('document_view_readonly', '当前为只读模式，不可执行修改操作。')
      if (!this.runtime || !this.queryService) throw new DomainRuleViolation('not_implemented', '当前为结构预览，业务动作尚未接入。')
      const actor = documentViewActor(context)
      this.queryService.assertRead(actor)
      if (actionKey === OPEN_CASE_PROJECT_ACTION) return { success: true, refresh: false, data: await this.caseProjects!.open(context, openCaseProjectSchema.parse(request.input).caseId) }
      const actionCaseId = z.object({ caseId: z.string().uuid().optional() }).passthrough().parse(request.input ?? {}).caseId
      if (actionCaseId && this.caseProjects) await this.caseProjects.assertSelectedCase(context, actionCaseId)
      if (actionKey === 'extract_all_features' || actionKey === 'cancel_feature_batch') {
        if (!this.featureBatches) throw new DomainRuleViolation('feature_batch_unavailable', 'Feature extraction is unavailable')
        const input = actionKey === 'extract_all_features' ? featureExtractionBatchStartSchema.parse(request.input) : z.object({ caseId: z.string().uuid() }).strict().parse(request.input)
        await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
        return { success: true, data: { batch: actionKey === 'extract_all_features' ? await this.featureBatches.start(actor, input) : await this.featureBatches.cancel(actor, input.caseId) } }
      }
      if (actionKey === 'get_source_processing_options') {
        const input = z.object({ caseId: z.string().uuid(), fileName: z.string().trim().min(1).max(500), processor: z.string().trim().min(1).max(200).optional(), transformerIntegration: z.string().uuid().optional() }).strict().parse(request.input)
        await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
        await this.ensureCaseKnowledgeScope(context, actor, input.caseId)
        const { parserConfig: _serverOnly, ...options } = await this.sources!.processingOptions(actor, input)
        return { success: true, data: { options } }
      }
      if (actionKey === 'export_result') {
        const input = z.object({ caseId: z.string().uuid(), productLineId: z.string().uuid().optional() }).strict().parse(request.input)
        const result = await this.queryService.exportResult(actor, blueprint.kind, input.caseId, input.productLineId)
        return { success: true, data: { fileName: `${result.case.caseNo}${input.productLineId ? `-${input.productLineId}` : ''}-BOM-result.json`, content: JSON.stringify(result, null, 2) } }
      }
      if (actionKey === 'adopt_feature_model_and_analyze') {
        const { pipelineRoundId, ...input } = DOCUMENT_ACTION_SCHEMAS.adopt_feature_model.extend({ pipelineRoundId: z.string().uuid().optional() }).parse(request.input)
        await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
        return { success: true, data: await adoptAndAnalyze(this.runtime, this.executions!, actor, input, pipelineRoundId) }
      }
      if (actionKey === 'run_document_node') {
        const { pipelineRoundId, ...input } = z.object({ caseId: z.string().uuid(), pipelineRoundId: z.string().uuid().optional() }).passthrough().parse(request.input)
        await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
        return { success: true, data: await this.executions!.startFromWorkbench(actor, input, pipelineRoundId) }
      }
      if (actionKey === 'cancel_product_intake') {
        const input = z.object({ caseId: z.string().uuid() }).passthrough().parse(request.input)
        await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
        return { success: true, data: await this.executions!.cancelIntake(actor, input.caseId) }
      }
      if (actionKey === 'ensure_case_scope') {
        const input = z.object({ caseId: z.string().uuid() }).strict().parse(request.input)
        await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
        await this.ensureCaseKnowledgeScope(context, actor, input.caseId)
        return { success: true, data: { ready: true } }
      }
      if (!isDocumentActionKey(actionKey)) throw new Error('Unknown Document Studio action')
      const input = DOCUMENT_ACTION_SCHEMAS[actionKey].parse(request.input)
      if ('caseId' in input) await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
      if ('kind' in input && !documentStudioKinds(blueprint.kind).includes(input.kind)) throw new Error('Studio document kind mismatch')
      const receipt = await this.runtime.execute(actor, actionKey, input)
      if (actionKey === 'create_case') await this.ensureCaseKnowledgeScope(context, actor, z.object({ caseId: z.string().uuid() }).parse(receipt).caseId)
      return { success: true, data: { receipt } }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Document Studio action failed'
      return { success: false, message: { en_US: message, zh_Hans: message }, data: { errorCode: error instanceof DomainRuleViolation ? error.code : 'invalid_document_action', ...(error instanceof DomainRuleViolation && error.targets.length ? { targets: error.targets } : {}) } }
    }
  }

  async executeViewFileAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest, file: XpertViewFileActionFile): Promise<XpertViewActionResult> {
    try {
      if (isReadOnlyViewContext(context)) throw new DomainRuleViolation('document_view_readonly', '当前为只读模式，不可上传文件。')
      const blueprint = DOCUMENT_BOM_BLUEPRINTS.find((item) => item.viewKey === viewKey)
      if (!blueprint || actionKey !== 'upload_source' || !this.sources || !this.queryService) throw new Error('Source upload unavailable')
      const actor = documentViewActor(context)
      const input = DOCUMENT_ACTION_SCHEMAS.upload_source.parse(request.input)
      await this.caseProjects?.assertSelectedCase(context, input.caseId)
      await this.queryService.assertStudioCase(actor, blueprint.kind, input.caseId)
      await this.ensureCaseKnowledgeScope(context, actor, input.caseId)
      return { success: true, data: { receipt: await this.sources.upload(actor, input, file) } }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Source upload failed'
      return { success: false, message: { en_US: message, zh_Hans: message }, data: { errorCode: error instanceof DomainRuleViolation ? error.code : 'invalid_document_upload' } }
    }
  }

  async getRemoteComponentEntry(context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']) {
    const blueprint = DOCUMENT_BOM_BLUEPRINTS.find((item) => item.viewKey === viewKey && item.entry === component.entry)
    if (!blueprint || !hasViewFeatureOrProjectHost(context, DOCUMENT_BOM_STUDIO_FEATURE)) throw new Error('view_feature_not_available')
    return loadRemoteComponent(blueprint.entry, blueprint.title.en_US)
  }

  async resolveViewFile(context: XpertResolvedViewHostContext, viewKey: string, request: XpertViewFileAccessRequest): Promise<XpertViewFileResource> {
    if (isPublicWorkbenchOnly(context)) throw new DomainRuleViolation('source_file_unavailable', '当前为只读展示，原文件不公开。')
    const blueprint = DOCUMENT_BOM_BLUEPRINTS.find((item) => item.viewKey === viewKey)
    if (!blueprint || !this.queryService || !this.sources || !['preview', 'download'].includes(request.purpose)) throw new DomainRuleViolation('source_preview_unavailable', '来源预览不可用')
    const actor = documentViewActor(context)
    const caseId = z.string().uuid().parse(request.targetId)
    await this.assertReadableCaseInViewContext(context, actor, caseId)
    await this.queryService.assertStudioCase(actor, blueprint.kind, caseId)
    try { return await this.sources.originalFile(actor, caseId, request.fileKey) }
    catch (error) { if (error instanceof DomainRuleViolation) throw new BadRequestException({ message: error.message, code: error.code }); throw error }
  }

  private async assertReadableCaseInViewContext(context: XpertResolvedViewHostContext, actor: DocumentActor, caseId: string): Promise<void> {
    if (!actor.readOnly) return
    if (!this.caseProjects) throw new DomainRuleViolation('case_project_mismatch', '当前公开项目未关联此 Case。')
    await this.caseProjects.assertCaseReadableInContext(context, caseId)
    if (!isRestrictedVisitorContext(context) && context.hostType !== 'project' && context.runtimeScope?.projectId) {
      await this.caseProjects.assertSelectedCase(context, caseId)
    }
  }

  private async ensureCaseKnowledgeScope(context: XpertResolvedViewHostContext, actor: DocumentActor, caseId: string) {
    if (!context.workspaceId) throw new Error('Assistant workspace is required')
    await this.knowledge!.ensureCaseScope({
      caseId, scope: actor.scope, workspaceId: context.workspaceId, xpertId: context.hostId, agentKey: actor.agentKey,
      connectedKnowledgebaseIds: actor.componentKnowledge?.knowledgebaseIds ?? [], middlewareProviders: knowledgeGuardProvidersFromView(context)
    })
  }
}

export function documentViewActor(context: XpertResolvedViewHostContext): DocumentActor {
  if (isReadOnlyViewContext(context)) {
    return {
      scope: scopeFromContext(context),
      agentKey: 'Agent_LifecycleOrchestrator',
      features: [...new Set([...(context.capabilities?.features ?? []), 'bom_lifecycle.workbench', DOCUMENT_BOM_STUDIO_FEATURE])],
      surface: 'view',
      readOnly: true
    }
  }
  const agent = z.object({ key: z.string(), connections: z.array(z.object({ type: z.string(), id: z.string().optional() }).passthrough()).default([]) }).passthrough().parse(context.hostState?.['agent'])
  return { scope: scopeFromContext(context), agentKey: agent.key, features: context.capabilities?.features ?? [], surface: 'view',
    componentKnowledge: { workspaceId: context.workspaceId ?? undefined, knowledgebaseIds: [...new Set(agent.connections.flatMap(c => c.type === 'knowledgebase' && c.id ? [c.id] : []))] } }
}
