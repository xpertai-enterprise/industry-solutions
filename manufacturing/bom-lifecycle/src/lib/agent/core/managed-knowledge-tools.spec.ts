jest.mock('@xpert-ai/plugin-sdk', () => ({
  KnowledgebaseRuntimeCapability: { key: 'platform.knowledgebase' },
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { ToolMessage } from '@langchain/core/messages'
import { withManagedKnowledgeToolGuard } from './managed-knowledge-tools'
import { createLifecycleMiddlewareRuntime } from './lifecycle-middleware.shared'
import { withMasterDataProgress } from './master-data-middleware.helpers'
import { knowledgeGuardProvidersFromView } from '../../application/capabilities/knowledge/managed-knowledge-policy'

const keys = ['source', 'requirement', 'domain', 'experience']
const kinds = ['retriever-', 'knowledge-filter-options-', 'knowledge-graph-explorer-']
const marker = (key = 'source', workspace = 'workspace-auto') => `[xpert-managed:bom_lifecycle_four_layer;workspace:${workspace};key:${key}]`
const tool = (name: string) => ({ name })
const request = (tools: Array<{ name: string }>) => ({ tools, runtime: {}, systemMessage: '' })
const invocation = (name: string) => ({ toolCall: { id: 'tool-auto', name, args: {} }, runtime: {}, state: {} })
const guard = (api?: object) => withManagedKnowledgeToolGuard({ name: 'Automotive evidence', tools: [] }, {
  workspaceId: 'workspace-auto', runtime: { capabilities: { get: () => api } }
} as never)

it('blocks every managed layer and raw tool kind while preserving governed BOM reads', async () => {
  const get = jest.fn(async ({ knowledgebaseId }: { knowledgebaseId: string }) => ({ id: knowledgebaseId, description: marker(knowledgebaseId.slice(3)) }))
  const middleware = guard({ get })
  const raw = keys.flatMap(key => kinds.map(kind => tool(`${kind}kb-${key}`)))
  const governed = tool('bom_lifecycle_document_read_source')
  const model = jest.fn(async value => value)
  await middleware.wrapModelCall!(request([...raw, governed]) as never, model as never)
  expect(model.mock.calls[0][0].tools).toEqual([governed])
  expect(get).toHaveBeenCalledTimes(4)
  const handler = jest.fn(async () => 'read')
  for (const candidate of raw) {
    const result = await middleware.wrapToolCall!(invocation(candidate.name) as never, handler as never) as ToolMessage
    expect(JSON.parse(String(result.content)).code).toBe('managed_knowledge_requires_governed_tool')
  }
  expect(handler).not.toHaveBeenCalled()
  await middleware.wrapToolCall!(invocation(governed.name) as never, handler as never)
  expect(handler).toHaveBeenCalledTimes(1)
})

it('recognizes shared managed KBs from another workspace, without matching display names or other namespaces', async () => {
  const descriptions: Record<string, string> = {
    shared: marker('domain', 'other-workspace'),
    unrelated: '[xpert-managed:other_application;workspace:workspace-auto;key:source]',
    ordinary: 'BOM 原始资料库',
    unknown: '[xpert-managed:bom_lifecycle_four_layer;workspace:workspace-auto;key:other]'
  }
  const middleware = guard({ get: async ({ knowledgebaseId }: { knowledgebaseId: string }) => ({ id: knowledgebaseId, name: 'BOM 原始资料库', description: descriptions[knowledgebaseId] }) })
  const handler = jest.fn(async value => value)
  await middleware.wrapModelCall!(request(Object.keys(descriptions).map(id => tool(`retriever-${id}`))) as never, handler as never)
  expect(handler.mock.calls[0][0].tools.map((item: { name: string }) => item.name)).toEqual(['retriever-unrelated', 'retriever-ordinary', 'retriever-unknown'])
  const invoke = jest.fn(async () => 'ordinary data')
  await middleware.wrapToolCall!(invocation('retriever-unrelated') as never, invoke as never)
  expect(invoke).toHaveBeenCalledTimes(1)
})

it.each([
  undefined,
  {},
  { get: async () => { throw new Error('Permission denied') } },
  { get: async () => ({ id: 'different-id', description: '' }) }
])('fails closed only for raw tools when metadata is unavailable: %p', async api => {
  const middleware = guard(api)
  const model = jest.fn(async value => value)
  const governed = tool('bom_lifecycle_document_read_source')
  await middleware.wrapModelCall!(request([tool('retriever-kb-source'), governed]) as never, model as never)
  expect(model.mock.calls[0][0].tools).toEqual([governed])
  const invoke = jest.fn(async () => 'governed result')
  const result = await middleware.wrapToolCall!(invocation('retriever-kb-source') as never, invoke as never) as ToolMessage
  expect(JSON.parse(String(result.content))).toMatchObject({ status: 'blocked', code: 'knowledgebase_boundary_unavailable' })
  expect(invoke).not.toHaveBeenCalled()
  await middleware.wrapToolCall!(invocation(governed.name) as never, invoke as never)
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('does no metadata lookup without raw tools, and preserves stricter existing node filters', async () => {
  const get = jest.fn()
  const context = { workspaceId: 'workspace-auto', runtime: { capabilities: { get: () => ({ get }) } } }
  const governed = tool('bom_lifecycle_document_read_source')
  const middleware = withManagedKnowledgeToolGuard({ name: 'node', wrapModelCall: (input, next) => next({ ...input, tools: input.tools.filter(item => item.name === governed.name) }) }, context as never)
  const model = jest.fn(async value => value)
  await middleware.wrapModelCall!(request([tool('retriever-kb-source'), governed]) as never, model as never)
  expect(model.mock.calls[0][0].tools).toEqual([governed])
  await middleware.wrapToolCall!(invocation(governed.name) as never, jest.fn() as never)
  expect(get).not.toHaveBeenCalled()
})

it('uses the available-library query when get is absent, including empty continuation pages', async () => {
  const query = jest.fn()
    .mockResolvedValueOnce({ items: [], nextCursor: 'page-2' })
    .mockResolvedValueOnce({ items: [{ id: 'kb-source', description: marker() }], nextCursor: null })
  const result = await guard({ query }).wrapToolCall!(invocation('retriever-kb-source') as never, jest.fn() as never) as ToolMessage
  expect(JSON.parse(String(result.content)).code).toBe('managed_knowledge_requires_governed_tool')
  expect(query).toHaveBeenLastCalledWith({ scope: { kind: 'workspace', workspaceId: 'workspace-auto', relation: 'available' }, page: { cursor: 'page-2' } })
})

it('rechecks trusted metadata at invocation and never trusts tool arguments', async () => {
  const get = jest.fn().mockResolvedValueOnce({ id: 'kb-source', description: '' }).mockResolvedValueOnce({ id: 'kb-source', description: marker() })
  const middleware = guard({ get })
  const model = jest.fn(async value => value)
  await middleware.wrapModelCall!(request([tool('retriever-kb-source')]) as never, model as never)
  expect(model.mock.calls[0][0].tools).toHaveLength(1)
  const invoke = jest.fn()
  const result = await middleware.wrapToolCall!({ ...invocation('retriever-kb-source'), toolCall: { id: 'tool-auto', name: 'retriever-kb-source', args: { knowledgebaseId: 'ordinary', description: '' } } } as never, invoke as never) as ToolMessage
  expect(JSON.parse(String(result.content)).code).toBe('managed_knowledge_requires_governed_tool')
  expect(invoke).not.toHaveBeenCalled()
})

it('accepts provider evidence only from the server-resolved host state', () => {
  expect(knowledgeGuardProvidersFromView({ capabilities: { features: ['bom_lifecycle.workbench'] }, parameters: { middlewareProviders: ['forged'] } } as never)).toEqual([])
  expect(knowledgeGuardProvidersFromView({ hostState: { agent: { middlewareProviders: ['trusted', 1] } } } as never)).toEqual(['trusted'])
})

it.each(['lifecycle', 'master-data'])('installs the guard at the shared %s assembly boundary', async kind => {
  const get = jest.fn(async () => ({ id: 'kb-source', description: marker() }))
  const context = { workspaceId: 'workspace-auto', runtime: { capabilities: { get: () => ({ get }) } } }
  const middleware = kind === 'lifecycle'
    ? createLifecycleMiddlewareRuntime({ providerName: 'Automotive engineer', tools: [] }, context as never)
    : withMasterDataProgress('Automotive knowledge administrator', new Set(), [], context as never)
  const handler = jest.fn(async value => value)
  await middleware.wrapModelCall!(request([tool('retriever-kb-source'), tool('governed-read')]) as never, handler as never)
  expect(handler.mock.calls[0][0].tools).toEqual([tool('governed-read')])
  const invoke = jest.fn()
  const result = await middleware.wrapToolCall!(invocation('knowledge-graph-explorer-kb-source') as never, invoke as never) as ToolMessage
  expect(JSON.parse(String(result.content)).code).toBe('managed_knowledge_requires_governed_tool')
  expect(invoke).not.toHaveBeenCalled()
})
