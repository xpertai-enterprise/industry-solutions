jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  KnowledgebaseRuntimeCapability: { key: 'platform.knowledgebase' },
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
jest.mock('./middleware-policy', () => ({ documentMiddlewarePolicy: jest.fn() }))
jest.mock('./document-evidence.service', () => ({ DocumentEvidenceService: class {} }))
jest.mock('./document-bom.store', () => ({ DocumentBomStore: class {} }))
jest.mock('../../agent/core/define-agent-tool', () => ({ defineAgentTool: (handler: unknown, fields: { name: string }) => ({ ...fields, handler }) }))

import { ToolMessage } from '@langchain/core/messages'
import { DocumentEvidenceMiddleware } from './document-evidence.middleware'
import { documentMiddlewarePolicy } from './middleware-policy'
import { DOCUMENT_EVIDENCE_AGENT } from './evidence-groups'

it.each([true, false])('keeps raw KB access blocked for document evidence; delegated=%s', async delegated => {
  ;(documentMiddlewarePolicy as jest.Mock).mockResolvedValueOnce(delegated ? { caseId: 'case-auto', nodeKey: 'product-features' } : null)
  const get = jest.fn(async () => ({ id: 'kb-source', description: '[xpert-managed:bom_lifecycle_four_layer;workspace:workspace-auto;key:source]' }))
  const context = { agentKey: DOCUMENT_EVIDENCE_AGENT, workspaceId: 'workspace-auto', runtime: { capabilities: { get: () => ({ get }) } } }
  const middleware = await new DocumentEvidenceMiddleware({ dataSource: {} } as never, {} as never).createMiddleware({}, context as never)
  const raw = ['retriever-', 'knowledge-filter-options-', 'knowledge-graph-explorer-'].map(kind => ({ name: `${kind}kb-source` }))
  const handler = jest.fn(async request => request)
  await middleware.wrapModelCall!({ tools: raw, messages: [] } as never, handler as never)
  expect(handler.mock.calls[0][0].tools).toEqual([])
  for (const { name } of raw) {
    const invoke = jest.fn()
    const result = await middleware.wrapToolCall!({ toolCall: { id: 'raw-auto', name, args: {} }, state: {} } as never, invoke as never) as ToolMessage
    expect(JSON.parse(String(result.content)).code).toBe('managed_knowledge_requires_governed_tool')
    expect(invoke).not.toHaveBeenCalled()
  }
})
