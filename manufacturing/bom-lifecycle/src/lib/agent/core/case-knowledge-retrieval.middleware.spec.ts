jest.mock('../../document-bom/runtime/middleware-policy', () => ({ documentMiddlewarePolicy: jest.fn(async () => null) }))
jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  KnowledgebaseRuntimeCapability: { key: 'platform.knowledgebase' },
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

jest.mock('./define-agent-tool', () => ({
  defineAgentTool: (handler: unknown, fields: Record<string, unknown>) => ({ ...fields, handler })
}))

import {
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES
} from '../../constants'
import { CaseKnowledgeRetrievalMiddleware } from './case-knowledge-retrieval.middleware'

describe('CaseKnowledgeRetrievalMiddleware', () => {
  const caseId = '11111111-1111-4111-8111-111111111111'

  async function create() {
    const service = { search: jest.fn(async () => ({ scope: 'selected_documents', hitCount: 1 })) }
    const runtime = { search: jest.fn() }
    const context = {
      tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1',
      runtime: { capabilities: { get: jest.fn(() => runtime) } }
    }
    const strategy = new CaseKnowledgeRetrievalMiddleware(service as never)
    const middleware = await strategy.createMiddleware({}, context as never)
    const tool = middleware.tools?.[0] as unknown as {
      name: string
      schema: { safeParse: (value: unknown) => { success: boolean } }
      handler: (input: unknown, config: unknown) => Promise<string>
      metadata?: Record<string, unknown>
    }
    return { strategy, middleware, tool, service, runtime }
  }

  it('exposes one read-only retrieval tool with no agent-planning or tool-call wrapper', async () => {
    const { strategy, middleware, tool } = await create()

    expect(strategy.meta.features).toEqual([
      BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
      BOM_CASE_DOCUMENTS_FEATURE
    ])
    expect(strategy.meta.icon).toEqual(expect.objectContaining({ type: 'svg' }))
    expect(middleware.tools?.map((item) => item.name)).toEqual(BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES)
    expect(middleware.beforeAgent).toBeUndefined()
    expect(middleware.wrapModelCall).toBeUndefined()
    expect(middleware.wrapToolCall).toBeUndefined()
    expect(tool.schema.safeParse({ query: 'rated voltage' }).success).toBe(true)
    expect(tool.schema.safeParse({ query: 'x', caseId }).success).toBe(false)
    expect(tool.metadata).toEqual(expect.objectContaining({
      toolName: expect.objectContaining({ en_US: expect.any(String), zh_Hans: expect.any(String) })
    }))
  })

  it('resolves current Case and selected documents from runtime context before calling the service', async () => {
    const { tool, service, runtime } = await create()

    const result = await tool.handler({ query: 'Compare two documents', topK: 6 }, {
      configurable: {
        context: {
          bomLifecycleFlow: { currentCase: { caseId } },
          knowledgebase_workbench: { knowledgebaseId: 'kb-source', documentIds: ['doc-inquiry', 'doc-agreement'] }
        },
        runtimeState: {
          bomLifecycle: { caseId, knowledgeDocumentIds: ['doc-agreement', 'doc-inquiry'] }
        }
      }
    })

    expect(service.search).toHaveBeenCalledWith({
      caseId,
      query: 'Compare two documents',
      k: 6,
      selectedKnowledgebaseId: 'kb-source',
      selectedDocumentIds: ['doc-agreement', 'doc-inquiry'],
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
    }, runtime)
    expect(JSON.parse(result)).toEqual({ scope: 'selected_documents', hitCount: 1 })
  })

  it('fails closed when runtime Case selections conflict', async () => {
    const { tool, service } = await create()

    await expect(tool.handler({ query: 'Search Case documents', topK: 4 }, {
      configurable: {
        context: { bomLifecycleFlow: { currentCase: { caseId } } },
        runtimeState: { bomLifecycle: { caseId: '22222222-2222-4222-8222-222222222222' } }
      }
    })).rejects.toMatchObject({ code: 'case_context_conflict' })
    expect(service.search).not.toHaveBeenCalled()
  })

  it('requires a server-visible active Case context', async () => {
    const { tool, service } = await create()

    await expect(tool.handler({ query: 'Search Case documents', topK: 4 }, { configurable: {} }))
      .rejects.toMatchObject({ code: 'no_active_case_context' })
    expect(service.search).not.toHaveBeenCalled()
  })
})
