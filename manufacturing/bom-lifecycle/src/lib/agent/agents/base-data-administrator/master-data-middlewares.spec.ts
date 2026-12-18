jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  KnowledgebaseDocumentsRuntimeCapability: { key: 'platform.knowledgebase.documents' },
  KnowledgebaseRuntimeCapability: { key: 'platform.knowledgebase' },
  WorkspaceFilesRuntimeCapability: { key: 'platform.workspace.files' },
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'XPERT_PLUGIN_CONFIG_RESOLVER',
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

jest.mock('@langchain/core/callbacks/dispatch', () => ({ dispatchCustomEvent: jest.fn(async () => undefined) }))
jest.mock('../../core/define-agent-tool', () => ({ defineAgentTool: (handler: unknown, fields: unknown) => ({ ...(fields as object), handler }) }))

import { WorkspaceFilesRuntimeCapability, type IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import {
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES,
  BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES,
  BOM_MATERIAL_PRICE_FEATURE,
  BOM_MATERIAL_PRICE_MUTATION_TOOL_NAMES,
  BOM_MATERIAL_PRICE_TOOL_NAMES,
  BOM_ONTOLOGY_SYNC_FEATURE,
  BOM_ONTOLOGY_SYNC_MUTATION_TOOL_NAMES,
  BOM_ONTOLOGY_SYNC_TOOL_NAMES,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES,
  BOM_PBOM_LIBRARY_TOOL_NAMES,
  BOM_SUPER_BOM_FEATURE,
  BOM_SUPER_BOM_MUTATION_TOOL_NAMES,
  BOM_SUPER_BOM_TOOL_NAMES
} from '../../../constants'
import { KnowledgeGovernanceMiddleware } from './knowledge-governance.middleware'
import { MaterialPriceMiddleware } from './material-price.middleware'
import { OntologySyncMiddleware } from './ontology-sync.middleware'
import { PbomLibraryMiddleware } from './pbom-library.middleware'
import { SuperBomMiddleware } from './super-bom.middleware'

type ToolDescriptor = {
  name: string
  schema: { safeParse(value: unknown): { success: boolean }; shape?: Record<string, unknown> }
  metadata?: {
    toolName?: { en_US?: string; zh_Hans?: string }
    toolIcon?: unknown
    middlewareIcon?: unknown
  }
  handler?: (input: unknown) => Promise<unknown>
}

const ontologyEnabledResolver = { resolve: () => ({ ontologySystemEnabled: true }) }
const ontologyDisabledResolver = { resolve: () => ({ ontologySystemEnabled: false }) }

describe('composable master-data middlewares', () => {
  const context = {
    tenantId: 'tenant-a', organizationId: 'organization-a', workspaceId: 'workspace-a',
    xpertId: 'xpert-a', agentKey: 'Agent_BaseDataAdministrator', knowledgebaseIds: []
  } as unknown as IAgentMiddlewareContext
  const middlewares = [
    new KnowledgeGovernanceMiddleware({} as never, {} as never),
    new OntologySyncMiddleware({} as never, ontologyEnabledResolver as never),
    new SuperBomMiddleware({} as never, {} as never, {} as never),
    new PbomLibraryMiddleware({} as never, {} as never, {} as never),
    new MaterialPriceMiddleware({} as never)
  ]

  it('exposes no ontology sync tools when the ontology system switch is disabled', () => {
    const enabled = new OntologySyncMiddleware({} as never, ontologyEnabledResolver as never)
      .createMiddleware(undefined, context).tools as ToolDescriptor[]
    const disabled = new OntologySyncMiddleware({} as never, ontologyDisabledResolver as never).createMiddleware(undefined, context)
    expect(enabled.map((tool) => tool.name)).toEqual(['ontology_sync_get_status', 'ontology_sync_publish_definition'])
    expect(disabled.tools).toEqual([])
  })

  it('declares one dedicated View Feature and the stable tool list for every package', () => {
    const expected = [
      [BOM_KNOWLEDGE_GOVERNANCE_FEATURE, BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES],
      [BOM_ONTOLOGY_SYNC_FEATURE, BOM_ONTOLOGY_SYNC_TOOL_NAMES],
      [BOM_SUPER_BOM_FEATURE, BOM_SUPER_BOM_TOOL_NAMES],
      [BOM_PBOM_LIBRARY_FEATURE, BOM_PBOM_LIBRARY_TOOL_NAMES],
      [BOM_MATERIAL_PRICE_FEATURE, BOM_MATERIAL_PRICE_TOOL_NAMES]
    ] as const
    const allNames: string[] = []
    middlewares.forEach((middleware, index) => {
      const tools = middleware.createMiddleware(undefined, context).tools as ToolDescriptor[]
      expect(middleware.meta.features).toEqual([expected[index][0]])
      expect(middleware.meta.icon).toEqual(expect.objectContaining({ type: 'svg' }))
      expect(tools.map((tool) => tool.name)).toEqual(expected[index][1])
      for (const tool of tools) {
        expect(tool.metadata?.toolName?.en_US).toEqual(expect.any(String))
        expect(tool.metadata?.toolName?.zh_Hans).toEqual(expect.any(String))
        expect(tool.metadata?.toolIcon).toBeUndefined()
        expect(tool.metadata?.middlewareIcon).toBeUndefined()
      }
      allNames.push(...tools.map((tool) => tool.name))
    })
    expect(new Set(allNames).size).toBe(allNames.length)
  })

  it('requires changeSummary only on master-data mutation tools', () => {
    const mutationNames = [
      BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES,
      BOM_ONTOLOGY_SYNC_MUTATION_TOOL_NAMES,
      BOM_SUPER_BOM_MUTATION_TOOL_NAMES,
      BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES,
      BOM_MATERIAL_PRICE_MUTATION_TOOL_NAMES
    ] as const

    middlewares.forEach((middleware, index) => {
      const tools = middleware.createMiddleware(undefined, context).tools as ToolDescriptor[]
      for (const name of mutationNames[index]) {
        const tool = tools.find((item) => item.name === name)
        if (name === 'pbom_library_begin_document_import') expect(tool?.schema.shape).toHaveProperty('authorization')
        else if (name === 'pbom_library_prepare_import_target') expect(tool?.schema.shape).toHaveProperty('evidence')
        else if (['pbom_library_write_import_nodes', 'pbom_library_write_import_features', 'pbom_library_finalize_document_import'].includes(name)) {
          expect(tool?.schema.shape).toHaveProperty('draft')
          expect(tool?.schema.shape).not.toHaveProperty('expectedRevision')
          expect(tool?.schema.shape).not.toHaveProperty('idempotencyKey')
        } else expect(tool?.schema.shape).toHaveProperty('changeSummary')
      }
    })
  })

  it.each([
    [0, 'knowledge_governance_initialize', { confirmed: false, changeSummary: '初始化四层知识库' }],
    [1, 'ontology_sync_publish_definition', { confirmed: false, confirmOverwrite: false, changeSummary: '同步本体定义' }],
    [2, 'super_bom_publish_version', { versionId: '11111111-1111-4111-8111-111111111111', expectedRevision: 1, confirmed: false, changeSummary: '发布超级 BOM' }],
    [2, 'super_bom_delete_draft', { versionId: '11111111-1111-4111-8111-111111111111', expectedRevision: 1, confirmed: false, changeSummary: '删除超级 BOM 草稿' }],
    [3, 'pbom_library_set_status', { rootId: '11111111-1111-4111-8111-111111111111', status: 'inactive', confirmed: false, changeSummary: '停用 PBOM' }],
    [4, 'material_price_set_table_status', { priceListId: '11111111-1111-4111-8111-111111111111', status: 'inactive', confirmed: false, changeSummary: '停用价格表' }]
  ])('rejects unconfirmed high-impact operation %s/%s', (middlewareIndex, toolName, input) => {
    const tools = middlewares[middlewareIndex as number].createMiddleware(undefined, context).tools as ToolDescriptor[]
    const tool = tools.find((item) => item.name === toolName)
    expect(tool?.schema.safeParse(input).success).toBe(false)
    expect(tool?.schema.safeParse({ ...input, confirmed: true }).success).toBe(true)
  })

  it('returns pending PBOM candidates without indexing them as confirmed facts', async () => {
    const submitExtraction = jest.fn(async () => ({ id: 'run-1', status: 'succeeded', resultRootId: 'result-1', extractedCount: 2, summary: 'Two evidence-backed features saved' }))
    const getStatus = jest.fn(async () => { throw new Error('knowledge unavailable') })
    const middleware = new PbomLibraryMiddleware({ submitExtraction } as never, {} as never, { getStatus } as never)
    const tools = middleware.createMiddleware(undefined, context).tools as ToolDescriptor[]
    const submit = tools.find(tool => tool.name === 'pbom_library_submit_extraction')
    const result = await submit?.handler?.({ runId: 'run-1', features: [], summary: 'Saved', confirmed: true, changeSummary: 'Save extracted PBOM facts' })
    expect(JSON.parse(String(result))).toMatchObject({ status: 'succeeded', extractedCount: 2, resultRootId: 'result-1', reviewRequired: true })
    expect(submitExtraction).toHaveBeenCalledTimes(1)
    expect(getStatus).not.toHaveBeenCalled()
  })

  it('records an evidence-backed drawing trial result in the scoped Xpert workspace', async () => {
    const uploadBuffer = jest.fn(async () => ({ filePath: 'runtime/super-bom/drawing-rule-trials/trial.json' }))
    const trialContext = {
      ...context,
      runtime: { capabilities: { get: (capability: unknown) => capability === WorkspaceFilesRuntimeCapability ? { uploadBuffer } : undefined } }
    } as unknown as IAgentMiddlewareContext
    const middleware = new SuperBomMiddleware({} as never, {} as never, {} as never)
    const tools = middleware.createMiddleware(undefined, trialContext).tools as ToolDescriptor[]
    const complete = tools.find((tool) => tool.name === 'super_bom_complete_drawing_rule_trial')
    await complete?.handler?.({
      trialId: '11111111-1111-4111-8111-111111111111', status: 'matched', confidence: 'high',
      candidate: { value: 82.5, unit: 'mm', sourceMeasurement: 'diameter', derivation: 'Ø165 ÷ 2' },
      alternatives: [], evidence: [{ page: 1, location: '驱动端外圆', observedText: 'Ø165', rationale: '尺寸引线连接目标圆' }],
      message: '已找到唯一候选。'
    })

    expect(uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({
      folder: 'runtime/super-bom/drawing-rule-trials',
      fileName: '11111111-1111-4111-8111-111111111111.json',
      metadata: { workflow: 'super-bom-drawing-rule-trial', trialId: '11111111-1111-4111-8111-111111111111' }
    }))
    const payload = JSON.parse((uploadBuffer.mock.calls[0][0] as { buffer: Buffer }).buffer.toString('utf8'))
    expect(payload).toMatchObject({ status: 'matched', candidate: { value: 82.5 }, evidence: [{ observedText: 'Ø165' }] })
  })
})
