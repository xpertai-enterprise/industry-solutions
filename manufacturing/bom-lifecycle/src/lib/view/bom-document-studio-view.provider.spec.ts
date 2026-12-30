jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => Object.freeze({ id }), ViewExtensionProvider: () => (target: unknown) => target, renderRemoteReactIframeHtml: jest.fn(), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))

import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { BomDocumentStudioViewProvider, documentBomPreviewCatalog, documentViewActor } from './bom-document-studio-view.provider'
import { DOCUMENT_BOM_BLUEPRINTS, DOCUMENT_BOM_STUDIO_FEATURE } from '../document-bom/blueprints'
import { studioSnapshotSchema } from '../document-bom/contracts'
import { DomainRuleViolation } from '../domain/errors'
import { DocumentQueryService } from '../document-bom/runtime/document-query.service'
import type { DocumentRuntimeService } from '../document-bom/runtime/document-runtime.service'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSourcePreviewEngines, SOURCE_PREVIEW_ENGINE_MARKER } from './master-data-view.helpers'
import type { LifecycleQueryService } from '../application/core/lifecycle-query.service'
import { DOCUMENT_INTAKE_MIDDLEWARE } from '../document-bom/runtime/capability-contracts'
import { PUBLIC_STUDIO_TABLE } from '../document-bom/runtime/public-studio-contract'
import { publicFeatureValues } from '../document-bom/runtime/public-studio'
import { supportsShowcaseViewHost } from './public-visitor-context'

const context: XpertResolvedViewHostContext = { tenantId: 'preview-tenant', organizationId: 'preview-org', userId: 'preview-user', hostType: 'agent', hostId: 'preview-assistant', slots: [], capabilities: { features: [DOCUMENT_BOM_STUDIO_FEATURE] } }

describe('workbench-only Assistant projects', () => {
  const caseId = '10000000-0000-4000-8000-000000000001'
  const viewKey = DOCUMENT_BOM_BLUEPRINTS[0].viewKey
  const visitor = { ...context, hostState: { restricted: true, publicProjectId: 'p', publicWorkbenchOnly: true } }

  function setup() {
    const query = { assertRead: jest.fn(), publicStudio: jest.fn().mockResolvedValue({ products: [] }), sourceText: jest.fn() }
    const selected = { id: caseId, caseNo: 'C1', title: 'Motor', viewKey, customerCode: 'internal', flowTemplateKey: 'contract', flowTemplateVersion: 1 }
    const projects = { selection: jest.fn().mockResolvedValue({ projectId: 'p', case: selected, status: 'ready' }) }
    const provider = new BomDocumentStudioViewProvider(undefined, undefined, query as never, undefined, undefined, undefined, projects as never)
    return { provider, query, projects }
  }

  it('exposes one read-only studio while withholding other BOM views, commands and files', async () => {
    const { provider } = setup()
    expect(supportsShowcaseViewHost(visitor)).toBe(false)
    expect(provider.supports(visitor)).toBe(true)
    expect(provider.supports({ ...visitor, hostState: { restricted: true, publicWorkbenchOnly: true } })).toBe(false)
    const views = provider.getViewManifests(visitor, 'agent.workbench.main')
    expect(views).toHaveLength(1)
    expect(views[0]).toMatchObject({ key: viewKey, actions: [], access: { publicVisitor: 'allow' } })
    expect(views[0].fileAccess).toBeUndefined()
    expect(views[0].clientCommands).toBeUndefined()
    for (const action of ['load_source_preview_engines', 'export_result', 'lock_bom', 'create_case']) {
      await expect(provider.executeViewAction(visitor, viewKey, action, { input: {} })).resolves.toMatchObject({ success: false })
    }
    await expect(provider.resolveViewFile(visitor, viewKey, { purpose: 'preview', targetId: caseId, fileKey: 'contract' })).rejects.toThrow()
  })

  it('derives the Case from the current project on each read and never falls back to a catalog, source or preview', async () => {
    const { provider, query, projects } = setup()
    const selection = await provider.getViewData(visitor, viewKey, { parameters: { table: 'case_project' } })
    expect(selection).toMatchObject({ item: { publicWorkbenchOnly: true, readOnly: true, case: { id: caseId } } })
    expect(JSON.stringify(selection)).not.toContain('customerCode')
    const parameters = { table: PUBLIC_STUDIO_TABLE }
    await expect(provider.getViewData(visitor, viewKey, { selectionId: caseId, parameters })).resolves.toMatchObject({ meta: { readOnly: true } })
    expect(query.publicStudio).toHaveBeenCalledWith(expect.objectContaining({ readOnly: true }), 'contract', caseId, { page: 1, bomPage: 1 })
    for (const request of [{}, { selectionId: 'preview-contract-1' }, { selectionId: 'other', parameters },
      { selectionId: caseId, parameters: { table: 'studio_source_text' } }, { selectionId: caseId, parameters: { table: 'pbom_reference_options' } }]) {
      await expect(provider.getViewData(visitor, viewKey, request)).rejects.toThrow()
    }
    projects.selection.mockResolvedValueOnce({ projectId: 'p', status: 'unlinked', case: null })
    await expect(provider.getViewData(visitor, viewKey, { selectionId: caseId, parameters })).rejects.toThrow()
    expect(query.publicStudio).toHaveBeenCalledTimes(1)
    expect(query.sourceText).not.toHaveBeenCalled()
  })

  it('only projects named engineering scalars and never includes evidence, raw extractions or source IDs', () => {
    const definitions = { model: { featureDefinitions: [{ key: 'voltage', name: '额定电压', unit: 'V', notes: 'private' }] } }
    expect(publicFeatureValues(definitions, { observations: [
      { featureKey: 'voltage', value: 380, evidence: [{ sourceId: 'private' }], extraction: 'private' },
      { featureKey: 'voltage', value: { raw: 'private' } }, { featureKey: 'customer', value: 'private' }
    ] })).toEqual([{ name: '额定电压', value: 380, unit: 'V' }])
    expect(publicFeatureValues(undefined, {})).toEqual([])
  })
})

it('reads the product matching status only after checking selected Case access', async () => {
  const caseId = '10000000-0000-4000-8000-000000000001', productLineId = '20000000-0000-4000-8000-000000000001'
  const query = { assertRead: jest.fn(), assertStudioCase: jest.fn(async () => undefined) }
  const runtime = { referenceMatchStatus: jest.fn(async () => ({ status: 'failed', featuresId: 'features-1', message: '汽车电机参考资料缺失' })) }
  const provider = new BomDocumentStudioViewProvider(undefined, runtime as unknown as DocumentRuntimeService, query as unknown as DocumentQueryService)
  const liveContext = { ...context, hostState: { agent: { key: 'Agent_BomEngineer' } } }
  const request = { selectionId: caseId, parameters: { table: 'reference_match_status', productLineId } }
  await expect(provider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, request)).resolves.toMatchObject({
    item: { status: 'failed', featuresId: 'features-1', message: '汽车电机参考资料缺失' }
  })
  expect(query.assertStudioCase).toHaveBeenCalledWith(expect.anything(), 'contract', caseId)
  expect(runtime.referenceMatchStatus).toHaveBeenCalledWith(expect.anything(), caseId, productLineId)
  runtime.referenceMatchStatus.mockClear()
  query.assertStudioCase.mockRejectedValueOnce(new Error('Case access denied'))
  await expect(provider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, request)).rejects.toThrow('Case access denied')
  expect(runtime.referenceMatchStatus).not.toHaveBeenCalled()
})

it('restores graph knowledge scope only from host-owned Agent connections', () => {
  const actor = documentViewActor({ ...context, workspaceId: 'workspace', hostState: { agent: { key: 'Agent_BomEngineer', connections: [{ type: 'knowledgebase', id: 'domain' }, { type: 'toolset', id: 'toolset' }] } } })
  expect(actor.componentKnowledge).toEqual({ workspaceId: 'workspace', knowledgebaseIds: ['domain'] })
  expect(actor.scope.xpertId).toBe(context.hostId)
})
describe('Document BOM preview provider', () => {
  it('distinguishes both preview templates while retaining the shared workbench title', () => {
    const catalog = documentBomPreviewCatalog(context)
    expect(catalog.items?.map(item => [item.templateKey, item.title.zh_Hans])).toEqual([
      ['contract_document_to_bom', '合同资料转 BOM'],
      ['sales_order_to_bom', '销售订单转 BOM']
    ])
    const provider = new BomDocumentStudioViewProvider()
    expect(provider.getViewManifests(context, 'agent.workbench.fixed')[0].title).toEqual(DOCUMENT_BOM_BLUEPRINTS[0].title)
    expect(DOCUMENT_BOM_BLUEPRINTS[0].title.zh_Hans).toBe('合同/订单BOM工作台')
  })

  it('serves the first screen without waiting for source refresh, execution refresh or the full Case', async () => {
    const queryService = { assertRead: jest.fn(), bootstrap: jest.fn(async () => ({ case: { id: 'case-1' } })), get: jest.fn() }
    const sources = { refresh: jest.fn() }
    const executions = { refresh: jest.fn() }
    const liveProvider = new BomDocumentStudioViewProvider(executions as never, undefined, queryService as never, sources as never)
    const response = await liveProvider.getViewData({ ...context, hostState: { agent: { key: 'Agent_BomEngineer' } } }, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, { selectionId: 'case-1', parameters: { table: 'studio_bootstrap' } })
    expect(response).toMatchObject({ bootstrap: { case: { id: 'case-1' } }, meta: { tableKey: 'studio_bootstrap' } })
    expect(queryService.assertRead).toHaveBeenCalled()
    expect(queryService.bootstrap).toHaveBeenCalledWith(expect.anything(), 'contract', 'case-1', 1)
    expect(queryService.get).not.toHaveBeenCalled()
    expect(sources.refresh).not.toHaveBeenCalled()
    expect(executions.refresh).not.toHaveBeenCalled()
  })
  const provider = new BomDocumentStudioViewProvider()
  it('shows one contract/order entry and keeps the legacy order route available', () => {
    const manifests = provider.getViewManifests(context, 'agent.workbench.fixed')
    expect(manifests.map((item) => item.key)).toEqual(DOCUMENT_BOM_BLUEPRINTS.filter((item) => item.kind !== 'sales_order').map((item) => item.viewKey))
    expect(manifests.map(view => view.key)).toEqual(['bom_lifecycle_contract_bom_studio'])
    expect(provider.getViewManifests(context, 'agent.workbench.main').map(view => view.key)).not.toContain('bom_lifecycle_technical_notice_bom_studio')
    expect(manifests[0].title?.zh_Hans).toBe('合同/订单BOM工作台')
    const legacy = provider.getViewManifests(context, 'agent.workbench.main').find((item) => item.key === DOCUMENT_BOM_BLUEPRINTS[1].viewKey)
    expect(legacy?.workbench).toMatchObject({ fixed: false, menu: { enabled: false } })
    for (const manifest of manifests) {
      expect(manifest.activation?.requiredFeatures).toEqual([DOCUMENT_BOM_STUDIO_FEATURE])
      expect(manifest.actions?.map((item) => item.key)).toEqual(expect.arrayContaining(['upload_source', 'approve_change_plan', 'lock_bom', 'run_document_node']))
      expect(manifest.clientCommands?.map((item) => item.key)).toContain('workbench.navigation.open')
    }
    expect(provider.getViewManifests(context, 'other.slot')).toEqual([])
  })
  it.each(['agent.workbench.fixed', 'agent.workbench.main'])('allows the paginated product scope request in %s', (slot) => {
    for (const manifest of provider.getViewManifests(context, slot)) {
      expect(manifest.dataSource?.querySchema).toMatchObject({
        supportsPagination: true, defaultPageSize: 20, supportsSelection: true, supportsParameters: true
      })
    }
  })
  it.each(DOCUMENT_BOM_BLUEPRINTS)('validates selection for $kind and denies business execution', async (blueprint) => {
    const response = await provider.getViewData(context, blueprint.viewKey, { parameters: { productLineId: 'product-003', nodeKey: 'product-features' } })
    expect(response.meta).toMatchObject({ mode: 'preview', location: { productLineId: 'product-003', tab: 'features' } })
    expect('item' in response && studioSnapshotSchema.safeParse(response.item).success).toBe(true)
    expect(await provider.getViewData(context, blueprint.viewKey, { selectionId: 'real-case' })).toMatchObject({ meta: { errorCode: 'preview_case_not_found' } })
    expect(await provider.getViewData(context, blueprint.viewKey, { parameters: { tab: 'invalid' } })).toMatchObject({ meta: { errorCode: 'studio_query_invalid' } })
    expect(await provider.executeViewAction(context, blueprint.viewKey, 'lock_bom', { input: {} })).toMatchObject({ success: false, data: { errorCode: 'not_implemented' } })
  })
  it('checks feature access on reads, catalog and actions', async () => {
    const denied = { ...context, capabilities: { features: [] } }
    expect(documentBomPreviewCatalog(denied)).toMatchObject({ meta: { errorCode: 'view_feature_not_available' } })
    expect(await provider.getViewData(denied, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {})).toMatchObject({ meta: { errorCode: 'view_feature_not_available' } })
    expect(await provider.executeViewAction(denied, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, 'lock_bom', { input: {} })).toMatchObject({ success: false, data: { errorCode: 'view_feature_not_available' } })
  })
  it('serves customer options for the case dialog from lifecycle case history', async () => {
    const lifecycleQuery = { listCustomerProjectOptions: jest.fn(async () => [{ value: '示例电机客户', label: '示例电机客户', caseCount: 2, hasKnowledgeFolder: true, lastUsedAt: '2026-09-14T00:00:00.000Z', source: 'knowledge_governance' }]) }
    const queryService = { assertRead: jest.fn() }
    const liveContext = { ...context, hostState: { agent: { key: 'Agent_BomEngineer' } } }
    const liveProvider = new BomDocumentStudioViewProvider(
      undefined, undefined, queryService as unknown as DocumentQueryService, undefined, undefined, lifecycleQuery as unknown as LifecycleQueryService
    )
    const response = await liveProvider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, { parameters: { table: 'customer_options' } })
    expect(response).toMatchObject({ item: { customerProjectCodes: [{ value: '示例电机客户', caseCount: 2, hasKnowledgeFolder: true }] }, meta: { tableKey: 'customer_options' } })
    const unavailableProvider = new BomDocumentStudioViewProvider(
      undefined, undefined, queryService as unknown as DocumentQueryService
    )
    expect(await unavailableProvider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, { parameters: { table: 'customer_options' } })).toMatchObject({ item: { customerProjectCodes: [] }, meta: { errorCode: 'customer_options_unavailable' } })
  })
  it('reopens the studio step instead of failing when a deep link points at a reset product', async () => {
    const caseId = '0173aeb3-2b1a-4dff-b50e-cd5fa8813efb'
    const staleProductLineId = 'a19c8b97-59a8-4ec7-a19d-bad8ae385289'
    const executions = { refresh: jest.fn(async () => []) }
    const sources = { refresh: jest.fn(async () => undefined) }
    const queryService = { assertRead: jest.fn(), assertStudioCase: jest.fn(), get: jest.fn(), studioStep: jest.fn(async () => ({ item: { case: { id: caseId } }, runtime: { products: [] } })) }
    const liveContext = { ...context, hostState: { agent: { key: 'Agent_InquiryEngineer' } } }
    const liveProvider = new BomDocumentStudioViewProvider(
      executions as never, undefined, queryService as unknown as DocumentQueryService, sources as never
    )
    const response = await liveProvider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, { selectionId: caseId, parameters: { productLineId: staleProductLineId, tab: 'products' } })
    expect(response).toMatchObject({ item: { case: { id: caseId } }, runtime: { products: [] } })
    const parameters = { nodeKey: 'document-intake', tab: 'sources', pipelineProjectId: staleProductLineId, pipelineCaseId: caseId,
      pipelineInstanceId: staleProductLineId, pipelineRoundId: staleProductLineId, pipelineNodeId: staleProductLineId }
    const open = (extra = {}) => liveProvider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey,
      { selectionId: caseId, parameters: { ...parameters, ...extra } })
    await expect(open()).resolves.toMatchObject({ item: { case: { id: caseId } } })
    await expect(open({ pipelineNodeId: 'invalid' })).rejects.toThrow('studio_query_invalid')
    await expect(open({ pipelineCaseId: staleProductLineId })).rejects.toThrow('studio_query_invalid')
    await expect(open({ unexpected: true })).rejects.toThrow('studio_query_invalid')
    expect(sources.refresh).toHaveBeenCalledTimes(2)
    expect(queryService.get).not.toHaveBeenCalled()
    expect(queryService.studioStep).toHaveBeenCalledWith(expect.anything(), 'contract', caseId, expect.objectContaining({ tab: 'products', productLineId: staleProductLineId, page: 1 }))
    expect(executions.refresh).toHaveBeenCalled()
    sources.refresh.mockClear()
    queryService.assertStudioCase.mockRejectedValueOnce(new Error('Case access denied'))
    await expect(open()).rejects.toThrow('Case access denied')
    expect(sources.refresh).not.toHaveBeenCalled()
  })
  it('strips host pageKey before strict studio location parsing', async () => {
    const caseId = '0173aeb3-2b1a-4dff-b50e-cd5fa8813efb'
    const executions = { refresh: jest.fn(async () => []) }
    const sources = { refresh: jest.fn(async () => undefined) }
    const queryService = {
      assertRead: jest.fn(),
      assertStudioCase: jest.fn(async () => undefined),
      studioStep: jest.fn(async () => ({ item: { case: { id: caseId } }, runtime: { products: [] } }))
    }
    const liveContext = { ...context, hostState: { agent: { key: 'Agent_BomEngineer' } } }
    const liveProvider = new BomDocumentStudioViewProvider(
      executions as never, undefined, queryService as unknown as DocumentQueryService, sources as never
    )
    const response = await liveProvider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
      selectionId: caseId,
      parameters: { pageKey: 'bom_lifecycle_contract_bom_studio', tab: 'features' }
    })
    expect(response).toMatchObject({ item: { case: { id: caseId } }, runtime: { products: [] }, executions: [] })
    expect(queryService.studioStep).toHaveBeenCalledWith(expect.anything(), 'contract', caseId, {
      productLineId: undefined,
      tab: 'features',
      page: 1
    })
  })
  it('reads current knowledge processing status without refreshing source text or assembling the Case', async () => {
    const caseId = '0173aeb3-2b1a-4dff-b50e-cd5fa8813efb'
    const executions = { refresh: jest.fn(async () => [{ id: 'execution-1', status: 'running' }]) }
    const processMessage = '404 Unsupported embedding model'
    const sources = { refresh: jest.fn(), processingStatus: jest.fn(async () => [{ id: 'source-1', status: 'failed', processMessage }]) }
    const queryService = { assertRead: jest.fn(), get: jest.fn(), studioStatus: jest.fn(async () => ({ products: [{ id: 'product-1', phase: 'features_draft', revision: 2 }], sources: [{ id: 'source-1', status: 'processing' }], productIntake: null })) }
    const liveContext = { ...context, hostState: { agent: { key: 'Agent_InquiryEngineer' } } }
    const liveProvider = new BomDocumentStudioViewProvider(executions as never, undefined, queryService as unknown as DocumentQueryService, sources as never)
    const response = await liveProvider.getViewData(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, { selectionId: caseId, parameters: { table: 'studio_status' } })
    expect(queryService.studioStatus).toHaveBeenCalledWith(expect.objectContaining({ agentKey: 'Agent_InquiryEngineer' }), 'contract', caseId, undefined)
    expect(executions.refresh).toHaveBeenCalled()
    expect(queryService.get).not.toHaveBeenCalled()
    expect(sources.refresh).not.toHaveBeenCalled()
    expect(sources.processingStatus).toHaveBeenCalledWith(expect.objectContaining({ agentKey: 'Agent_InquiryEngineer' }), caseId)
    expect(response).toMatchObject({ sources: [{ id: 'source-1', status: 'failed', processMessage }], meta: { tableKey: 'studio_status' }, executions: [{ id: 'execution-1', status: 'running' }] })
  })
  it('initializes Case knowledge folders before resolving source processing options', async () => {
    const caseId = '66af04e3-1336-4dbe-9894-8cb8447ecf15'
    const knowledge = { ensureCaseScope: jest.fn(async () => ({ status: 'active' })) }
    const sources = {
      processingOptions: jest.fn(async () => {
        expect(knowledge.ensureCaseScope).toHaveBeenCalled()
        return { processor: 'default', parserConfig: { secret: true }, fileType: 'pdf', defaultProcessor: 'default', integrationRequired: false, providers: [], integrations: [] }
      })
    }
    const queryService = { assertRead: jest.fn(), get: jest.fn(), assertStudioCase: jest.fn(async () => undefined) }
    const liveContext = { ...context, workspaceId: 'workspace-1', hostState: { agent: { key: 'Agent_InquiryEngineer', middlewareProviders: [DOCUMENT_INTAKE_MIDDLEWARE], connections: [{ type: 'knowledgebase', id: 'kb-source' }] } } }
    const liveProvider = new BomDocumentStudioViewProvider(undefined, { execute: jest.fn() } as never, queryService as unknown as DocumentQueryService, sources as never, knowledge as never)
    const result = await liveProvider.executeViewAction(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, 'get_source_processing_options', { input: { caseId, fileName: '合同.pdf' } })
    expect(knowledge.ensureCaseScope).toHaveBeenCalledWith(expect.objectContaining({
      caseId, workspaceId: 'workspace-1', xpertId: context.hostId, agentKey: 'Agent_InquiryEngineer', connectedKnowledgebaseIds: ['kb-source'], middlewareProviders: [DOCUMENT_INTAKE_MIDDLEWARE]
    }))
    expect(result).toMatchObject({ success: true, data: { options: { processor: 'default', fileType: 'pdf' } } })
    expect((result.data as { options: { parserConfig?: unknown } }).options.parserConfig).toBeUndefined()
  })
  it.each(['contract', 'sales_order'])('initializes Case knowledge folders after creating a %s Case', async kind => {
    const caseId = '66af04e3-1336-4dbe-9894-8cb8447ecf15'
    const knowledge = { ensureCaseScope: jest.fn(async () => ({ status: 'active' })) }
    const runtime = { execute: jest.fn(async () => ({ caseId, revision: 1, caseRevision: 1, status: 'created', blockers: [] })) }
    const queryService = { assertRead: jest.fn(), get: jest.fn() }
    const liveContext = { ...context, workspaceId: 'workspace-1', hostState: { agent: { key: 'Agent_InquiryEngineer', connections: [{ type: 'knowledgebase', id: 'kb-source' }] } } }
    const liveProvider = new BomDocumentStudioViewProvider(undefined, runtime as never, queryService as unknown as DocumentQueryService, undefined, knowledge as never)
    const result = await liveProvider.executeViewAction(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, 'create_case', {
      input: { kind, caseNo: 'CASE-test', title: '测试BOM', customerCode: 'test', operationId: 'op-create-1' }
    })
    expect(runtime.execute).toHaveBeenCalled()
    expect(knowledge.ensureCaseScope).toHaveBeenCalledWith(expect.objectContaining({ caseId, workspaceId: 'workspace-1' }))
    expect(result).toMatchObject({ success: true, data: { receipt: { caseId } } })
  })
  it('refuses notice creation through a current or retired Studio before any business write', async () => {
    const runtime = { execute: jest.fn() }
    const provider = new BomDocumentStudioViewProvider(undefined, runtime as never, { assertRead: jest.fn() } as never)
    const request = { input: { kind: 'technical_notice', caseNo: 'AUTO-01', title: '汽车电机', customerCode: 'AUTO', operationId: 'notice-create' } }
    for (const viewKey of [DOCUMENT_BOM_BLUEPRINTS[0].viewKey, 'bom_lifecycle_technical_notice_bom_studio']) {
      expect((await provider.executeViewAction(context, viewKey, 'create_case', request)).success).toBe(false)
    }
    expect(runtime.execute).not.toHaveBeenCalled()
  })
  it('initializes Case knowledge folders before uploading a source file', async () => {
    const caseId = '66af04e3-1336-4dbe-9894-8cb8447ecf15'
    const knowledge = { ensureCaseScope: jest.fn(async () => ({ status: 'active' })) }
    const sources = {
      upload: jest.fn(async () => {
        expect(knowledge.ensureCaseScope).toHaveBeenCalled()
        return { artifactId: 'source-1', status: 'source_processing' }
      })
    }
    const queryService = { assertRead: jest.fn(), get: jest.fn(), assertStudioCase: jest.fn(async () => undefined) }
    const liveContext = { ...context, workspaceId: 'workspace-1', hostState: { agent: { key: 'Agent_InquiryEngineer', connections: [{ type: 'knowledgebase', id: 'kb-source' }] } } }
    const liveProvider = new BomDocumentStudioViewProvider(undefined, undefined, queryService as unknown as DocumentQueryService, sources as never, knowledge as never)
    const result = await liveProvider.executeViewFileAction(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, 'upload_source', {
      input: { caseId, expectedRevision: 1, operationId: 'op-upload-1', sourceType: 'contract' }
    }, { buffer: Buffer.from('pdf'), originalname: '合同.pdf', mimetype: 'application/pdf' })
    expect(knowledge.ensureCaseScope).toHaveBeenCalledWith(expect.objectContaining({ caseId }))
    expect(queryService.assertStudioCase).toHaveBeenCalledWith(expect.anything(), 'contract', caseId)
    expect(queryService.get).not.toHaveBeenCalled()
    expect(result).toMatchObject({ success: true, data: { receipt: { artifactId: 'source-1' } } })
  })
  it.each(['generate_bom_draft', 'lock_bom', 'run_document_node'] as const)('checks %s without rebuilding the studio snapshot', async (actionKey) => {
    const caseId = '66af04e3-1336-4dbe-9894-8cb8447ecf15'
    const runtime = { execute: jest.fn(async () => ({ caseId, revision: 4, caseRevision: 4, status: 'bom_draft', blockers: [] })) }
    const executions = { startFromWorkbench: jest.fn(async () => ({ operation: { id: 'operation-1', state: 'queued' } })) }
    const queryService = { assertRead: jest.fn(), get: jest.fn(), assertStudioCase: jest.fn(async () => undefined) }
    const liveContext = { ...context, hostState: { agent: { key: 'Agent_BomEngineer' } } }
    const liveProvider = new BomDocumentStudioViewProvider(executions as never, runtime as never, queryService as unknown as DocumentQueryService)
    const input = actionKey === 'lock_bom'
      ? { caseId, productLineId: '018ff56a-7745-4943-9d45-e13da21ed7c4', expectedRevision: 3, operationId: 'op-lock-0001', bomArtifactId: '11111111-1111-4111-8111-111111111111', validationId: '22222222-2222-4222-8222-222222222222' }
      : actionKey === 'generate_bom_draft'
        ? { caseId, productLineId: '018ff56a-7745-4943-9d45-e13da21ed7c4', expectedRevision: 3, operationId: 'op-draft-001' }
        : { caseId, nodeKey: 'product-bom-draft' }
    const result = await liveProvider.executeViewAction(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, actionKey, { input })
    expect(queryService.assertStudioCase).toHaveBeenCalledWith(expect.objectContaining({ agentKey: 'Agent_BomEngineer' }), 'contract', caseId)
    expect(queryService.get).not.toHaveBeenCalled()
    expect(result.success).toBe(true)
  })
  it('checks the Case before saving a plan difference without rebuilding the studio', async () => {
    const caseId = '66af04e3-1336-4dbe-9894-8cb8447ecf15'
    const runtime = { execute: jest.fn(async () => ({ caseId, revision: 4, caseRevision: 4, status: 'blocked', blockers: [] })) }
    const queryService = { assertRead: jest.fn(), get: jest.fn(), assertStudioCase: jest.fn(async () => undefined) }
    const liveContext = { ...context, hostState: { agent: { key: 'Agent_BomEngineer' } } }
    const liveProvider = new BomDocumentStudioViewProvider(undefined, runtime as never, queryService as unknown as DocumentQueryService)
    const review = { featureKey: 'cool_method', matchId: '11111111-1111-4111-8111-111111111111', featuresId: '22222222-2222-4222-8222-222222222222', reference: { mode: 'unknown' }, change: { mode: 'root_attribute' }, reason: '跑通流程' }
    const result = await liveProvider.executeViewAction(liveContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, 'review_plan_difference', {
      input: { caseId, productLineId: '018ff56a-7745-4943-9d45-e13da21ed7c4', expectedRevision: 3, operationId: 'op-review-01', review }
    })
    expect(queryService.assertStudioCase).toHaveBeenCalledWith(expect.objectContaining({ agentKey: 'Agent_BomEngineer' }), 'contract', caseId)
    expect(queryService.get).not.toHaveBeenCalled()
    expect(runtime.execute).toHaveBeenCalledWith(expect.objectContaining({ agentKey: 'Agent_BomEngineer' }), 'review_plan_difference', expect.objectContaining({ caseId, review }))
    expect(result).toMatchObject({ success: true, data: { receipt: { caseId, revision: 4 } } })
  })
  it('reads the separate preview bundle for a studio entry', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'preview-engines-'))
    const script = `window.${SOURCE_PREVIEW_ENGINE_MARKER} = {}`
    await writeFile(join(directory, 'preview.js'), script)
    await writeFile(join(directory, 'preview.css'), '.preview{}')
    await expect(readSourcePreviewEngines('bom-contract-bom-studio', directory)).resolves.toEqual({ script, css: '.preview{}' })
    await rm(directory, { recursive: true })
  })

  it('publishes publicVisitor read-only manifests on non-sales_order blueprints and allows only preview engine reads', async () => {
    const projectContext: XpertResolvedViewHostContext = {
      hostType: 'project',
      hostId: 'project-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'visitor-1',
      slots: ['project.content']
    }
    const projectManifests = provider.getViewManifests(projectContext, 'project.content')
    expect(projectManifests.map((item) => item.key)).toEqual(
      DOCUMENT_BOM_BLUEPRINTS.filter((item) => item.kind !== 'sales_order').map((item) => item.viewKey)
    )
    for (const manifest of projectManifests) {
      expect(manifest.access).toEqual({ publicVisitor: 'allow' })
      expect(manifest.activation).toBeUndefined()
      expect(manifest.workbench).toBeUndefined()
      expect(manifest.fileAccess).toBeUndefined()
      expect(manifest.hostEvents).toBeUndefined()
      const previewAction = manifest.actions?.find((action) => action.key === 'load_source_preview_engines')
      expect(previewAction).toMatchObject({ requiredHostAccess: 'read', access: { publicVisitor: 'allow' } })
      const mutatingAction = manifest.actions?.find((action) => action.key === 'lock_bom')
      expect(mutatingAction?.access).toBeUndefined()
    }

    const legacyAgentManifest = provider.getViewManifests(context, 'agent.workbench.main')
      .find((item) => item.key === DOCUMENT_BOM_BLUEPRINTS[1].viewKey)
    expect(legacyAgentManifest?.access).toBeUndefined()
  })

  it('skips DB refresh, checks Case scope, and blocks mutations in read-only visitor mode', async () => {
    const caseId = '0173aeb3-2b1a-4dff-b50e-cd5fa8813efb'
    const executions = { refresh: jest.fn() }
    const sources = { refresh: jest.fn(), processingStatus: jest.fn() }
    const queryService = {
      assertRead: jest.fn(),
      assertStudioCase: jest.fn(async () => undefined),
      studioStep: jest.fn(async () => ({ item: { case: { id: caseId } }, runtime: { permissions: [], products: [] } })),
      studioStatus: jest.fn(async () => ({ products: [], sources: [], productIntake: null }))
    }
    const caseProjects = {
      availableCaseIdsForContext: jest.fn(async () => [caseId]),
      assertCaseReadableInContext: jest.fn(async (_ctx: unknown, id: string) => {
        if (id !== caseId) throw new Error('case_project_mismatch')
      })
    }
    const liveProvider = new BomDocumentStudioViewProvider(
      executions as never,
      undefined,
      queryService as unknown as DocumentQueryService,
      sources as never,
      undefined,
      undefined,
      caseProjects as never
    )
    const visitorContext: XpertResolvedViewHostContext = {
      hostType: 'project',
      hostId: 'project-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'visitor-1',
      slots: ['project.content']
    }

    const step = await liveProvider.getViewData(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
      selectionId: caseId,
      parameters: { tab: 'sources' }
    })
    expect(step).toMatchObject({ item: { case: { id: caseId } }, runtime: { permissions: [] } })
    expect(sources.refresh).not.toHaveBeenCalled()
    expect(executions.refresh).not.toHaveBeenCalled()
    expect(caseProjects.assertCaseReadableInContext).toHaveBeenCalledWith(visitorContext, caseId)

    const status = await liveProvider.getViewData(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
      selectionId: caseId,
      parameters: { table: 'studio_status' }
    })
    expect(status).toMatchObject({ meta: { tableKey: 'studio_status' } })
    expect(sources.processingStatus).not.toHaveBeenCalled()
    expect(executions.refresh).not.toHaveBeenCalled()

    await expect(liveProvider.getViewData(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
      selectionId: '99999999-9999-4999-8999-999999999999',
      parameters: { tab: 'sources' }
    })).rejects.toThrow('case_project_mismatch')

    const customers = await liveProvider.getViewData(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
      parameters: { table: 'customer_options' }
    })
    expect(customers).toMatchObject({ item: { customerProjectCodes: [] }, meta: { tableKey: 'customer_options' } })

    const deniedAction = await liveProvider.executeViewAction(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, 'lock_bom', { input: {} })
    expect(deniedAction).toMatchObject({ success: false, data: { errorCode: 'document_view_readonly' } })
    const deniedUpload = await liveProvider.executeViewFileAction(
      visitorContext,
      DOCUMENT_BOM_BLUEPRINTS[0].viewKey,
      'upload_source',
      { input: {} },
      { buffer: Buffer.from('pdf'), originalname: 'a.pdf', mimetype: 'application/pdf' }
    )
    expect(deniedUpload).toMatchObject({ success: false, data: { errorCode: 'document_view_readonly' } })
  })

  it('returns empty-state meta.permissions matching role authority and empties them for public read-only visitors', async () => {
    const queryService = { assertRead: jest.fn(), catalog: jest.fn(async () => []) }
    const caseProjects = { availableCaseIdsForContext: jest.fn(async () => []) }
    const liveProvider = new BomDocumentStudioViewProvider(
      undefined,
      undefined,
      queryService as unknown as DocumentQueryService,
      undefined,
      undefined,
      undefined,
      caseProjects as never
    )

    const orchestrator = await liveProvider.getViewData(
      {
        ...context,
        capabilities: { features: [DOCUMENT_BOM_STUDIO_FEATURE, 'bom_lifecycle.document_intake', 'bom_lifecycle.document_engineering'] },
        hostState: { agent: { key: 'Agent_LifecycleOrchestrator' } }
      },
      DOCUMENT_BOM_BLUEPRINTS[0].viewKey,
      {}
    )
    expect((orchestrator.meta as { permissions?: string[] })?.permissions).toEqual(expect.arrayContaining(['create_case', 'lock_bom']))

    const inquiry = await liveProvider.getViewData(
      {
        ...context,
        capabilities: { features: [DOCUMENT_BOM_STUDIO_FEATURE, 'bom_lifecycle.document_intake'] },
        hostState: { agent: { key: 'Agent_InquiryEngineer' } }
      },
      DOCUMENT_BOM_BLUEPRINTS[0].viewKey,
      {}
    )
    expect((inquiry.meta as { permissions?: string[] })?.permissions).toEqual(expect.arrayContaining(['create_case', 'upload_source']))

    const bomEngineer = await liveProvider.getViewData(
      {
        ...context,
        capabilities: { features: [DOCUMENT_BOM_STUDIO_FEATURE, 'bom_lifecycle.document_engineering'] },
        hostState: { agent: { key: 'Agent_BomEngineer' } }
      },
      DOCUMENT_BOM_BLUEPRINTS[0].viewKey,
      {}
    )
    expect((bomEngineer.meta as { permissions?: string[] })?.permissions).toEqual(expect.arrayContaining(['lock_bom']))
    expect((bomEngineer.meta as { permissions?: string[] })?.permissions).not.toContain('create_case')

    const visitor = await liveProvider.getViewData(
      {
        hostType: 'project',
        hostId: 'project-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'visitor-1',
        slots: ['project.content']
      },
      DOCUMENT_BOM_BLUEPRINTS[0].viewKey,
      {}
    )
    expect(visitor.meta).toEqual({ mode: 'live', readOnly: true, permissions: [] })
  })

  it('authorizes the actual Case of a component_search artifact and blocks cross-Case searchId or file probing', async () => {
    const authorizedCaseId = '0173aeb3-2b1a-4dff-b50e-cd5fa8813efb'
    const otherCaseId = '99999999-9999-4999-8999-999999999999'
    const authorizedSearchId = '11111111-1111-4111-8111-111111111111'
    const otherSearchId = '22222222-2222-4222-8222-222222222222'

    const makeSearchPayload = (id: string, materialNo: string, name: string) => ({
      request: { featureKeys: ['power'], search: 'motor', constraints: [], additionalConstraints: [], limit: 10 },
      matchId: '33333333-3333-4333-8333-333333333333',
      featuresId: '44444444-4444-4444-8444-444444444444',
      requirements: {},
      candidates: [{
        id,
        materialNo,
        name,
        unit: 'EA',
        source: 'material_master',
        attributes: {},
        checks: [],
        status: 'compatible'
      }],
      catalogStatus: 'available',
      truncated: false,
      searchedAt: '2026-12-28T00:00:00.000Z'
    })

    const artifacts = new Map([
      [authorizedSearchId, { id: authorizedSearchId, caseId: authorizedCaseId, kind: 'component_search', payload: makeSearchPayload('cand-ok', 'M-OK', 'Authorized Motor') }],
      [otherSearchId, { id: otherSearchId, caseId: otherCaseId, kind: 'component_search', payload: makeSearchPayload('cand-secret', 'M-SECRET', 'Cross-Case Secret') }]
    ])

    const store = {
      dataSource: {
        manager: {
          getRepository: () => ({
            findOneBy: jest.fn(async (where: { id?: string }) => (where.id ? artifacts.get(where.id) ?? null : null))
          })
        }
      },
      requireCase: jest.fn(async (_manager: unknown, caseId: string) => ({
        caseEntity: { id: caseId },
        documentCase: { caseId, kind: 'contract' }
      }))
    }
    const realQueryService = new DocumentQueryService(store as never, {} as never, {} as never)
    jest.spyOn(realQueryService, 'assertStudioCase').mockResolvedValue(undefined as never)

    const caseProjects = {
      availableCaseIdsForContext: jest.fn(async () => [authorizedCaseId]),
      assertCaseReadableInContext: jest.fn(async (_ctx: unknown, id: string) => {
        if (id !== authorizedCaseId) throw new DomainRuleViolation('case_project_mismatch', '当前公开项目未关联此 Case。')
      })
    }
    const sources = {
      originalFile: jest.fn(async () => ({ fileName: 'secret.pdf', mimeType: 'application/pdf', reference: {} }))
    }

    const liveProvider = new BomDocumentStudioViewProvider(
      undefined,
      undefined,
      realQueryService,
      sources as never,
      undefined,
      undefined,
      caseProjects as never
    )

    const visitorContext: XpertResolvedViewHostContext = {
      hostType: 'project',
      hostId: 'project-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'visitor-1',
      slots: ['project.content']
    }

    await expect(
      liveProvider.getViewData(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
        parameters: { table: 'component_candidates', searchId: otherSearchId }
      })
    ).rejects.toMatchObject({ code: 'case_project_mismatch' })

    await expect(
      liveProvider.getViewData(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
        selectionId: authorizedCaseId,
        parameters: { table: 'component_candidates', searchId: otherSearchId }
      })
    ).rejects.toMatchObject({ code: 'case_project_mismatch' })

    await expect(
      liveProvider.getViewData(
        {
          ...context,
          capabilities: { features: [DOCUMENT_BOM_STUDIO_FEATURE] },
          hostState: { agent: { key: 'Agent_BomEngineer' } }
        },
        DOCUMENT_BOM_BLUEPRINTS[0].viewKey,
        {
          selectionId: authorizedCaseId,
          parameters: { table: 'component_candidates', searchId: otherSearchId }
        }
      )
    ).rejects.toMatchObject({ code: 'case_project_mismatch' })

    const allowedCandidates = await liveProvider.getViewData(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
      parameters: { table: 'component_candidates', searchId: authorizedSearchId }
    })
    expect(allowedCandidates).toMatchObject({ total: 1 })

    await expect(
      liveProvider.resolveViewFile(visitorContext, DOCUMENT_BOM_BLUEPRINTS[0].viewKey, {
        targetId: otherCaseId,
        fileKey: '77777777-7777-4777-8777-777777777777',
        purpose: 'preview'
      })
    ).rejects.toMatchObject({ code: 'case_project_mismatch' })
    expect(sources.originalFile).not.toHaveBeenCalled()
  })
})
