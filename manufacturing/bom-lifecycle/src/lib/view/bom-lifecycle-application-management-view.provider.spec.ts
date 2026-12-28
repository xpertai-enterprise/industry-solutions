jest.mock('@xpert-ai/plugin-sdk', () => ({
  RequestContext: { currentUserId: () => 'admin-auto', currentTenantId: () => 'tenant-auto', getOrganizationId: () => 'org-auto', hasPermission: jest.fn(() => true) },
  ViewExtensionProvider: () => (target: unknown) => target,
  KnowledgebaseRuntimeCapability: { key: 'platform.knowledgebase' },
  KnowledgebaseProvisioningRuntimeCapability: { key: 'platform.knowledgebase.provisioning' },
  EvolutionBaselineRuntimeCapability: { key: 'platform.agent-evolution.baselines' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>Application Management</body></html>')
}))

import { ForbiddenException } from '@nestjs/common'
import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import { FourLayerKnowledgeService } from '../application/capabilities/knowledge/four-layer-knowledge.service'
import { FeatureEvaluationModelService } from '../document-bom/evolution/feature-evaluation-model.service'
import { BomRuleAdminService } from '../evolution/bom-rule-admin.service'
import {
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY,
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES
} from '../constants'
import { BomLifecycleApplicationManagementViewProvider } from './bom-lifecycle-application-management-view.provider'

describe('BomLifecycleApplicationManagementViewProvider', () => {
  const caseId = '11111111-1111-4111-8111-111111111111'
  const context = {
    hostType: 'agent', hostId: 'assistant-1', tenantId: 'tenant-1', organizationId: 'org-1', workspaceId: 'workspace-1', userId: 'user-1',
    hostState: { agent: { key: 'Agent_LifecycleOrchestrator', middlewareProviders: [BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME], connections: [{ type: 'knowledgebase', id: 'kb-source' }] } }
  } as never

  const createProvider = () => {
    const fourLayer = {
      getStatus: jest.fn(async () => ({ state: 'ready', layers: [] })),
      initialize: jest.fn(async () => ({ state: 'ready', layers: [] }))
    }
    const scope = {
      listCaseScopes: jest.fn(async () => ({ items: [{ id: caseId, caseNo: 'CASE-001', status: 'active' }], total: 1, page: 1, pageSize: 20 })),
      listCustomerFolders: jest.fn(async () => []),
      listCaseDocuments: jest.fn(async () => ({ knowledgebaseId: 'kb-source', folder: { folderPath: 'customers/CUST-001/cases/CASE-001' }, documents: [], total: 0, page: 1, pageSize: 20 })),
      listCustomerSharedDocuments: jest.fn(async () => ({ knowledgebaseId: 'kb-source', folder: { folderPath: 'customers/CUST-001/shared' }, documents: [], total: 0, page: 1, pageSize: 20 })),
      ensureCaseScope: jest.fn(async () => ({ caseId, status: 'active' })),
      validateCaseScope: jest.fn(async () => ({ caseId, status: 'active' }))
    }
    const intake = {
      uploadAndRegister: jest.fn(async () => ({ documentId: 'doc-1', receipt: { caseId, revision: 2 } })),
      moveAndRegister: jest.fn(async () => ({ moved: { document: { id: 'doc-1' } }, receipt: { caseId, revision: 2 } }))
    }
    const ocrIntegrations = {
      listBaiduOcrConnections: jest.fn(async () => [{ id: '22222222-2222-4222-8222-222222222222', name: 'Baidu OCR Production', provider: 'baidu-ocr' }])
    }
    const operations = { retryProcessing: jest.fn(async () => ({ documentId: 'doc-1', status: 'processing', progress: 0 })) }
    const rules = { inspect: jest.fn(async () => []), ensureMissing: jest.fn(async () => []), publish: jest.fn(async () => ({ revision: 1 })) }
    const evaluationModels = {
      inspect: jest.fn(async () => ({ current: { copilotId: '25d2c170-4980-41b3-9022-0736c0d27e32', model: 'qwen3.6-plus' }, copilots: [{ id: '25d2c170-4980-41b3-9022-0736c0d27e32', name: 'Organization primary', role: 'primary', defaultModel: 'qwen3.6-plus', models: ['qwen3.6-plus'] }] })),
      save: jest.fn(async (scope: { organizationId: string }, input: { copilotId: string; model: string }) => input)
    }
    return { provider: new BomLifecycleApplicationManagementViewProvider(fourLayer as never, scope as never, intake as never, ocrIntegrations as never, operations as never, rules as never, evaluationModels as never), fourLayer, scope, intake, ocrIntegrations, operations, rules, evaluationModels }
  }

  it('publishes an independent fixed Agent view with file upload transport', () => {
    const { provider } = createProvider()
    const [manifest] = provider.getViewManifests(context, 'agent.workbench.fixed')
    expect(manifest).toMatchObject({
      key: 'bom_lifecycle_knowledge_governance',
      activation: { requiredFeatures: [BOM_KNOWLEDGE_GOVERNANCE_FEATURE] },
      source: { provider: 'bom_lifecycle_knowledge_governance_provider' },
      view: { type: 'remote_component', component: { entry: 'bom-lifecycle-knowledge-governance' } },
      workbench: { fixed: true, menu: { enabled: true } }
    })
    expect(manifest.clientCommands).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: WORKBENCH_NAVIGATION_OPEN_COMMAND })
    ]))
    expect(manifest.actions?.find((action) => action.key === 'upload_source_document')?.transport).toBe('file')
    expect(manifest.actions?.find((action) => action.key === 'save_feature_evaluation_model')?.actionType).toBe('invoke')
    expect(manifest.hostEvents?.subscriptions?.[0]?.filter?.toolNames).toEqual(BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES)
  })

  it('uses the host organization for rule inspection and validates rule publication inputs', async () => {
    const { provider, rules } = createProvider()
    await provider.getViewData(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, { parameters: { table: 'rule_baselines' } })
    expect(rules.inspect).toHaveBeenCalledWith(expect.objectContaining({ tenantId: context.tenantId, organizationId: context.organizationId }))
    expect(rules.ensureMissing).not.toHaveBeenCalled()
    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, 'publish_rule_baseline', {
      input: { targetId: 'unrelated.rules', mode: 'initialize', expectedRevision: 0, expectedHash: 'a'.repeat(64), reason: 'Automotive setup' }
    })
    expect(result.success).toBe(false)
    expect(rules.publish).not.toHaveBeenCalled()
  })

  it('keeps knowledge_setup read-only on getViewData and initializes only through executeViewAction', async () => {
    const { provider, fourLayer } = createProvider()
    await provider.getViewData(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, { parameters: { table: 'knowledge_setup' } })
    expect(fourLayer.getStatus).toHaveBeenCalledWith('workspace-1', ['kb-source'], [BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME])
    expect(fourLayer.initialize).not.toHaveBeenCalled()

    const action = await provider.executeViewAction(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, 'initialize_four_layers', {})
    expect(action.success).toBe(true)
    expect(fourLayer.initialize).toHaveBeenCalledWith({
      workspaceId: 'workspace-1',
      xpertId: 'assistant-1',
      agentKey: 'Agent_LifecycleOrchestrator',
      connectedKnowledgebaseIds: ['kb-source'],
      middlewareProviders: [BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME]
    })
  })

  it('succeeds on knowledge_setup, rule_baselines and feature_evaluation_model under View capability isolation', async () => {
    const inspect = jest.fn(async ({ targetId }: { targetId: string }) => ({
      targetId,
      canManage: true,
      status: 'missing',
      preview: { hash: 'a'.repeat(64), contentJson: '{}', ready: true, issues: [] },
      current: null
    }))
    const listKnowledgebases = jest.fn(async () => [])
    const readOnlyCapabilities = {
      require: jest.fn((capability: { key: string }) => {
        if (capability.key === 'platform.knowledgebase') return { list: listKnowledgebases }
        if (capability.key === 'platform.agent-evolution.baselines') return { inspect, publish: undefined }
        throw new ForbiddenException(`Capability ${capability.key} is not bound for ReadData`)
      })
    }
    const copilotId = '25d2c170-4980-41b3-9022-0736c0d27e32'
    const providerId = '45d2c170-4980-41b3-9022-0736c0d27e34'
    const modelRepo = {
      findOne: jest.fn(async () => null),
      create: jest.fn((value: unknown) => value),
      save: jest.fn(async (value: unknown) => value)
    }
    const evalDataSource = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM copilot_role_default')) return []
        if (sql.includes('AND c.role = \'primary\'')) return []
        if (sql.includes('FROM copilot c') && sql.includes('LEFT JOIN copilot_model default_model')) {
          return [{ id: copilotId, name: 'Org LLM', role: 'secondary', defaultModel: 'qwen3.6-plus', providerId, providerOptions: null }]
        }
        if (sql.includes('FROM copilot_model m')) return [{ copilotId, model: 'qwen3.6-plus' }]
        return []
      }),
      getRepository: jest.fn(() => modelRepo)
    }
    const forbiddenPluginContext = {
      resolve: jest.fn(() => {
        throw new ForbiddenException('middlewareViewLease(plugin) forbids XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN in View callbacks')
      })
    }
    const provider = new BomLifecycleApplicationManagementViewProvider(
      new FourLayerKnowledgeService(readOnlyCapabilities as never),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      new BomRuleAdminService(readOnlyCapabilities as never),
      new FeatureEvaluationModelService(evalDataSource as never, forbiddenPluginContext as never)
    )

    const knowledgeResult = await provider.getViewData(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, {
      parameters: { table: 'knowledge_setup', pageKey: BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY }
    })
    expect(knowledgeResult.item).toMatchObject({
      state: 'not_initialized',
      connectionGuardReady: true,
      provisionedCount: 0,
      connectedCount: 0
    })
    expect(listKnowledgebases).toHaveBeenCalledWith({ workspaceId: 'workspace-1', limit: 500 })

    const rulesResult = await provider.getViewData(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, {
      parameters: { table: 'rule_baselines', pageKey: BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY }
    })
    const items = (rulesResult.items ?? []) as Array<{ status: string; initializationError?: string }>
    expect(items).toHaveLength(4)
    expect(items.every((item) => item.status === 'missing' && !item.initializationError)).toBe(true)
    expect(inspect).toHaveBeenCalledTimes(4)

    const evalResult = await provider.getViewData(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, {
      parameters: { table: 'feature_evaluation_model', pageKey: BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY }
    })
    expect(evalResult.item).toEqual({
      current: null,
      source: 'unconfigured',
      copilots: [{ id: copilotId, name: 'Org LLM', role: 'secondary', defaultModel: 'qwen3.6-plus', models: ['qwen3.6-plus'] }]
    })

    const saved = await provider.executeViewAction(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, 'save_feature_evaluation_model', {
      input: { copilotId, model: 'qwen3.6-plus' }
    })
    expect(saved).toMatchObject({ success: true, data: { copilotId, model: 'qwen3.6-plus' } })
    expect(forbiddenPluginContext.resolve).not.toHaveBeenCalled()
  })

  it('only exposes safe Baidu OCR connection metadata to the remote view', async () => {
    const { provider } = createProvider()
    const result = await provider.getViewData(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, {
      parameters: { table: 'processor_connections' }
    })
    expect(result).toMatchObject({
      items: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Baidu OCR Production', provider: 'baidu-ocr' }],
      total: 1
    })
  })

  it('initializes an isolated Case folder scope through the shared application service', async () => {
    const { provider, scope } = createProvider()
    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, 'ensure_case_scope', { input: { caseId } })
    expect(result.success).toBe(true)
    expect(scope.ensureCaseScope).toHaveBeenCalledWith(expect.objectContaining({
      workspaceId: 'workspace-1', xpertId: 'assistant-1', agentKey: 'Agent_LifecycleOrchestrator',
      caseId, connectedKnowledgebaseIds: ['kb-source'],
      scope: expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' })
    }))
  })

  it('uploads, processes and registers a Case document through one application service', async () => {
    const { provider, intake } = createProvider()
    const result = await provider.executeViewFileAction(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, 'upload_source_document', {
      input: { caseId, expectedRevision: 1, targetScope: 'customer_shared', sourceType: 'technical_agreement', processor: 'baidu-paddleocr-vl', transformerIntegration: '22222222-2222-4222-8222-222222222222', changeSummary: 'Upload agreement', idempotencyKey: 'upload-agreement-1' }
    }, { buffer: Buffer.from('pdf'), originalname: 'agreement.pdf', mimetype: 'application/pdf' })
    expect(result).toMatchObject({ success: true, data: { documentId: 'doc-1' } })
    expect(intake.uploadAndRegister).toHaveBeenCalledWith(expect.objectContaining({
      caseId, targetScope: 'customer_shared', processor: 'baidu-paddleocr-vl', transformerIntegration: '22222222-2222-4222-8222-222222222222', file: expect.objectContaining({ originalname: 'agreement.pdf' })
    }))
  })

  it('saves the organization feature evaluation model from Application Management', async () => {
    const { provider, evaluationModels } = createProvider()
    const result = await provider.getViewData(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, { parameters: { table: 'feature_evaluation_model' } })
    expect(result.item).toMatchObject({ current: { model: 'qwen3.6-plus' } })
    const saved = await provider.executeViewAction(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, 'save_feature_evaluation_model', {
      input: { copilotId: '25d2c170-4980-41b3-9022-0736c0d27e32', model: 'qwen3.6-flash' }
    })
    expect(saved.success).toBe(true)
    expect(evaluationModels.save).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: context.tenantId, organizationId: context.organizationId }),
      { copilotId: '25d2c170-4980-41b3-9022-0736c0d27e32', model: 'qwen3.6-flash' }
    )
  })

  it('exposes an administrator retry without bypassing Case document scope', async () => {
    const { provider, operations } = createProvider()
    const result = await provider.executeViewAction(context, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, 'retry_document_processing', {
      input: { caseId, knowledgebaseId: '22222222-2222-4222-8222-222222222222', documentId: 'doc-1' }
    })
    expect(result.success).toBe(true)
    expect(operations.retryProcessing).toHaveBeenCalledWith(expect.objectContaining({ caseId, documentId: 'doc-1' }))
  })
})
