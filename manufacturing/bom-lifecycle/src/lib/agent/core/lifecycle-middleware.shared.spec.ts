jest.mock('@xpert-ai/plugin-sdk', () => ({
  RequestContext: {
    currentTenantId: jest.fn(),
    getOrganizationId: jest.fn()
  },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { ToolMessage } from '@langchain/core/messages'
import { createLifecycleMiddlewareRuntime } from './lifecycle-middleware.shared'
import { BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES } from '../../constants'
import { DOCUMENT_CONFLICT_RESEARCH_TOOLS } from '../../document-bom/runtime/capability-contracts'
import { flowNodeAgentToolNames } from '../../application/flow/flow-node-agent-tool-policy'

describe('lifecycle middleware flow-node boundary', () => {
  it('exposes only reads without a node and rejects a direct write invocation', async () => {
    const middleware = createLifecycleMiddlewareRuntime({ providerName: 'document', tools: [], requireNodeForWrites: true })
    const read = { name: 'bom_lifecycle_document_context' }
    const write = { name: 'bom_lifecycle_upsert_case_product' }
    const delegate = { name: 'document-evidence-specialist' }
    const handler = jest.fn(async request => request)
    await middleware.wrapModelCall!({ runtime: {}, tools: [read, write, delegate], systemMessage: '' } as never, handler as never)
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ tools: [read] }))
    const invoke = jest.fn()
    const result = await middleware.wrapToolCall!({ runtime: {}, state: {}, toolCall: { id: 'direct', name: write.name, args: {} } } as never, invoke as never)
    expect(String((result as ToolMessage).content)).toContain('flow_action_not_available')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('keeps the persisted product and node when navigation or runtime context changes', async () => {
    const scope = { caseId: '11111111-1111-4111-8111-111111111111', productLineId: '22222222-2222-4222-8222-222222222222',
      nodeKey: 'product-features', operationId: 'features-auto', workflowName: undefined,
      allowedAgentToolNames: ['bom_lifecycle_document_put_feature'] }
    const middleware = createLifecycleMiddlewareRuntime({ providerName: 'document', tools: [],
      authoritativeDocumentExecution: scope, requireNodeForWrites: true,
      progressToolNames: new Set(['bom_lifecycle_document_put_feature']) })
    const runtime = { context: { nodeKey: 'product-bom-lock', allowedAgentToolNames: ['bom_lifecycle_document_validate_bom'],
      documentBomExecution: { ...scope, productLineId: '33333333-3333-4333-8333-333333333333' } } }
    const handler = jest.fn(async request => request)
    await middleware.wrapModelCall!({ runtime, tools: [{ name: 'bom_lifecycle_document_put_feature' }, { name: 'bom_lifecycle_document_validate_bom' }], systemMessage: '' } as never, handler as never)
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ tools: [{ name: 'bom_lifecycle_document_put_feature' }] }))
    const invoke = jest.fn()
    const result = await middleware.wrapToolCall!({ runtime, state: {}, toolCall: { id: 'wrong-product', name: 'bom_lifecycle_document_put_feature',
      args: { caseId: scope.caseId, productLineId: '33333333-3333-4333-8333-333333333333' } } } as never, invoke as never)
    expect(String((result as ToolMessage).content)).toContain('document_execution_scope_mismatch')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('denies retired notice tools even if an old context lists them', async () => {
    const middleware = createLifecycleMiddlewareRuntime({ providerName: 'document', tools: [] })
    const name = 'bom_lifecycle_notice_compile_plan'
    const handler = jest.fn()
    await middleware.wrapToolCall!({ runtime: { context: { allowedAgentToolNames: [name] } }, state: {}, toolCall: { name, args: {} } } as never, handler as never)
    expect(handler).not.toHaveBeenCalled()
  })

  it('cannot use a supplied allowlist to turn an ordinary chat into a write task', async () => {
    const middleware = createLifecycleMiddlewareRuntime({ providerName: 'document', tools: [], requireNodeForWrites: true, fallbackAgentToolNames: null })
    const name = 'bom_lifecycle_upsert_case_product'
    const handler = jest.fn()
    await middleware.wrapToolCall!({ runtime: { context: { nodeKey: 'document-products', allowedAgentToolNames: [name] } }, state: {}, toolCall: { name, args: {} } } as never, handler as never)
    expect(handler).not.toHaveBeenCalled()
  })

  it('keeps bom_lifecycle_submit_sop_work visible and callable during native SOP steps even when DocumentMiddleware sets fallbackAgentToolNames=null', async () => {
    const middleware = createLifecycleMiddlewareRuntime({
      providerName: 'document',
      tools: [],
      requireNodeForWrites: true,
      fallbackAgentToolNames: null
    })
    const longOperationId = `sop-op-${'a'.repeat(135)}`
    const sopRuntime = {
      context: {
        sopKey: 'contract_to_bom',
        nodeKey: 'intake_sources',
        stageKey: 'source_intake',
        operationId: longOperationId,
        requiredTool: 'bom_lifecycle_submit_sop_work'
      }
    }
    const readTool = { name: 'bom_lifecycle_document_context' }
    const sopTool = { name: 'bom_lifecycle_submit_sop_work' }
    const docWriteTool = { name: 'bom_lifecycle_upsert_case_product' }
    const modelHandler = jest.fn(async (req) => req)
    await middleware.wrapModelCall!(
      { runtime: sopRuntime, tools: [readTool, sopTool, docWriteTool], systemMessage: '' } as never,
      modelHandler as never
    )
    expect(modelHandler).toHaveBeenCalledWith(
      expect.objectContaining({ tools: [readTool, sopTool] })
    )

    const toolHandler = jest.fn(async (req) => req)
    await middleware.wrapToolCall!(
      {
        runtime: sopRuntime,
        state: {},
        toolCall: { id: 'sop-1', name: 'bom_lifecycle_submit_sop_work', args: { operationId: longOperationId, summary: ' Intake verified ' } }
      } as never,
      toolHandler as never
    )
    expect(toolHandler).toHaveBeenCalledTimes(1)

    const blockedHandler = jest.fn()
    const blocked = await middleware.wrapToolCall!(
      {
        runtime: sopRuntime,
        state: {},
        toolCall: { id: 'doc-write-1', name: 'bom_lifecycle_upsert_case_product', args: {} }
      } as never,
      blockedHandler as never
    )
    expect(String((blocked as ToolMessage).content)).toContain('flow_action_not_available')
    expect(blockedHandler).not.toHaveBeenCalled()
  })
  it.each(['caseId', 'baselineId', 'runId', 'targetId'])('rejects a changed %s in baseline evidence delegation', async field => {
    const middleware = createLifecycleMiddlewareRuntime({ providerName: 'test-provider', tools: [] })
    const context = { caseId: '11111111-1111-4111-8111-111111111111', baselineId: '22222222-2222-4222-8222-222222222222',
      extractionRunId: '33333333-3333-4333-8333-333333333333', nodeKey: 'requirement-baseline',
      allowedAgentToolNames: flowNodeAgentToolNames('requirement-baseline') }
    const args = { caseId: context.caseId, baselineId: context.baselineId, runId: context.extractionRunId,
      [field]: '44444444-4444-4444-8444-444444444444' }
    const handler = jest.fn()
    const result = await middleware.wrapToolCall!({ runtime: { context }, state: {},
      toolCall: { id: 'evidence-call', name: 'requirement-evidence-specialist', args } } as never, handler as never)
    expect(String((result as ToolMessage).content)).toContain('requirement_execution_scope_mismatch')
    expect(handler).not.toHaveBeenCalled()
  })
  it('keeps only the declared evidence delegate through the complete node tool filter', async () => {
    const middleware = createLifecycleMiddlewareRuntime({ providerName: 'test-provider', tools: [] })
    const context = { caseId: '11111111-1111-4111-8111-111111111111', baselineId: '22222222-2222-4222-8222-222222222222',
      extractionRunId: '33333333-3333-4333-8333-333333333333', nodeKey: 'requirement-baseline',
      allowedAgentToolNames: flowNodeAgentToolNames('requirement-baseline') }
    const handler = jest.fn(async request => request)
    await middleware.wrapModelCall!({ runtime: { context }, systemMessage: '', tools: [
      { name: 'requirement-evidence-specialist' }, { name: 'document-evidence-specialist' }, { name: 'unrelated-assistant' }
    ] } as never, handler as never)
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ tools: [{ name: 'requirement-evidence-specialist' }] }))
    const args = { caseId: context.caseId, baselineId: context.baselineId, runId: context.extractionRunId, targetRequirementKeys: ['rated_power'] }
    const invoke = jest.fn(async request => request)
    await middleware.wrapToolCall!({ runtime: { context }, state: {},
      toolCall: { id: 'evidence-call', name: 'requirement-evidence-specialist', args } } as never, invoke as never)
    expect(invoke).toHaveBeenCalledWith(expect.objectContaining({ toolCall: expect.objectContaining({ args }) }))
  })
  it('hides tools outside the trusted flow-node allowlist from the model', async () => {
    const middleware = createLifecycleMiddlewareRuntime({
      providerName: 'test-provider',
      tools: []
    })
    const handler = jest.fn(async (request) => request)
    const request = {
      runtime: { context: { nodeKey: 'pbom-selection', allowedAgentToolNames: ['allowed_tool'] } },
      tools: [{ name: 'allowed_tool' }, { name: 'retired_tool' }],
      systemMessage: ''
    }

    await middleware.wrapModelCall!(request as never, handler as never)

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ tools: [{ name: 'allowed_tool' }] }))
  })

  it('rejects a direct tool call outside the trusted flow-node allowlist', async () => {
    const middleware = createLifecycleMiddlewareRuntime({
      providerName: 'test-provider',
      tools: []
    })
    const handler = jest.fn()
    const result = await middleware.wrapToolCall!({
      runtime: { configurable: { context: { nodeKey: 'technical-bom-draft', allowedAgentToolNames: ['allowed_tool'] } } },
      state: {},
      toolCall: { id: 'call-1', name: 'retired_tool', args: {} }
    } as never, handler as never)

    expect(result).toBeInstanceOf(ToolMessage)
    expect(String((result as ToolMessage).content)).toContain('flow_action_not_available')
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('feature draft execution scope', () => {
  const execution = {
    caseId: '11111111-1111-4111-8111-111111111111',
    productLineId: '22222222-2222-4222-8222-222222222222',
    nodeKey: 'feature-model-draft',
    operationId: '33333333-3333-4333-8333-333333333333'
  }
  const foreignId = '44444444-4444-4444-8444-444444444444'
  const middleware = () => createLifecycleMiddlewareRuntime({ providerName: 'test-provider', tools: [] })
  const request = (name: string, args: Record<string, unknown>, task: unknown = execution) => ({
    runtime: { context: { documentBomExecution: task, allowedAgentToolNames: [...BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES, 'bom_lifecycle_document_put_feature'] } },
    state: {}, toolCall: { id: 'draft-call', name, args }
  })

  it.each(BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES)('accepts the bound gap without adding fields outside the %s schema across middleware wrappers', async (name) => {
    const input = { gapId: execution.operationId }
    const handler = jest.fn(async () => 'persisted')
    const otherMiddleware = middleware()
    const result = await middleware().wrapToolCall!(request(name, input) as never,
      ((call: never) => otherMiddleware.wrapToolCall!(call, handler as never)) as never)
    expect(result).toBe('persisted')
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ toolCall: expect.objectContaining({ args: input }) }))
  })

  it.each(BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES)('blocks another gap for %s even inside the same product', async (name) => {
    const handler = jest.fn()
    const result = await middleware().wrapToolCall!(request(name, { gapId: foreignId }) as never, handler as never)
    expect(String((result as ToolMessage).content)).toContain('document_execution_scope_mismatch')
    expect(handler).not.toHaveBeenCalled()
  })

  it.each([
    undefined,
    { ...execution, nodeKey: 'product-features' },
    { ...execution, productLineId: undefined },
    { ...execution, operationId: undefined }
  ])('rejects absent or invalid draft execution context: %j', async (task) => {
    const handler = jest.fn()
    const call = request(BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES[0], { gapId: execution.operationId })
    call.runtime.context.documentBomExecution = task
    const result = await middleware().wrapToolCall!(call as never, handler as never)
    expect(String((result as ToolMessage).content)).toContain('document_execution_scope_mismatch')
    expect(handler).not.toHaveBeenCalled()
  })

  it.each(['caseId', 'productLineId'])('rejects an explicit conflicting %s on a draft call', async (key) => {
    const handler = jest.fn()
    await middleware().wrapToolCall!(request(BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES[1], { gapId: execution.operationId, [key]: foreignId }) as never, handler as never)
    expect(handler).not.toHaveBeenCalled()
  })

  it('still requires matching Case and product ids on ordinary document mutations', async () => {
    const handler = jest.fn()
    const scoped = createLifecycleMiddlewareRuntime({ providerName: 'test-provider', tools: [], progressToolNames: new Set(['bom_lifecycle_document_put_feature']) })
    for (const args of [{ caseId: foreignId }, { caseId: execution.caseId, productLineId: foreignId }]) {
      await scoped.wrapToolCall!(request('bom_lifecycle_document_put_feature', args) as never, handler as never)
    }
    expect(handler).not.toHaveBeenCalled()
    await scoped.wrapToolCall!(request('bom_lifecycle_document_put_feature', { caseId: execution.caseId, productLineId: execution.productLineId }) as never, handler as never)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('resolves a server-managed Case id from the trusted execution when the schema omits it', async () => {
    const handler = jest.fn(async () => 'saved')
    const scoped = createLifecycleMiddlewareRuntime({ providerName: 'test-provider', tools: [], progressToolNames: new Set() })
    const task = { caseId: execution.caseId, nodeKey: 'document-products', operationId: 'intake-1' }
    const call = (args: Record<string, unknown>) => {
      const saved = request('bom_lifecycle_document_save_product_rows', args, task)
      saved.runtime.context.allowedAgentToolNames = [...saved.runtime.context.allowedAgentToolNames, 'bom_lifecycle_document_save_product_rows']
      return saved
    }
    // Row intake args carry no Case id on purpose; the server binds the execution context.
    await scoped.wrapToolCall!(call({ batchRef: 'batch-2', rowIds: ['row-41'] }) as never, handler as never)
    expect(handler).toHaveBeenCalledTimes(1)
    // An explicit foreign Case id stays rejected.
    const blocked = await scoped.wrapToolCall!(call({ caseId: foreignId, batchRef: 'batch-2', rowIds: ['row-41'] }) as never, handler as never)
    expect(String((blocked as ToolMessage).content)).toContain('document_execution_scope_mismatch')
    expect(handler).toHaveBeenCalledTimes(1)
  })
})

describe('conflict investigation tool scope', () => {
  const execution = { caseId: '11111111-1111-4111-8111-111111111111', productLineId: '22222222-2222-4222-8222-222222222222', operationId: 'investigation-task', nodeKey: 'product-feature-conflict', featureKey: 'connector' }
  const names = [...DOCUMENT_CONFLICT_RESEARCH_TOOLS, 'knowledge_document_view_images']
  const request = (name: string, task: unknown = execution) => ({ runtime: { context: { documentBomExecution: task, allowedAgentToolNames: names } }, state: {}, toolCall: { id: 'research-call', name, args: name === 'knowledge_document_view_images' ? { filePaths: ['governed/image.png'] } : { groupId: '33333333-3333-4333-8333-333333333333' } } })
  it.each(names)('preserves the native %s arguments through every shared wrapper', async name => {
    const first = createLifecycleMiddlewareRuntime({ providerName: 'first', tools: [] })
    const second = createLifecycleMiddlewareRuntime({ providerName: 'second', tools: [] })
    const handler = jest.fn(async () => 'research result')
    const call = request(name)
    expect(await first.wrapToolCall!(call as never, ((next: never) => second.wrapToolCall!(next, handler as never)) as never)).toBe('research result')
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ toolCall: expect.objectContaining({ args: call.toolCall.args }) }))
  })
  it.each([undefined, { ...execution, nodeKey: 'product-features' }, { ...execution, featureKey: undefined }, { ...execution, productLineId: undefined }])('rejects research outside a selected conflict task: %j', async task => {
    const middleware = createLifecycleMiddlewareRuntime({ providerName: 'test', tools: [] })
    const call = request(DOCUMENT_CONFLICT_RESEARCH_TOOLS[0])
    call.runtime.context.documentBomExecution = task
    const handler = jest.fn()
    const result = await middleware.wrapToolCall!(call as never, handler as never)
    expect(String((result as ToolMessage).content)).toContain('document_execution_scope_mismatch')
    expect(handler).not.toHaveBeenCalled()
  })
})

describe.each([{ featureKey: 'connector_count' }, { gapId: '44444444-4444-4444-8444-444444444444' }])('selected investigation across shared middleware: %j', target => {
  const execution = { caseId: '11111111-1111-4111-8111-111111111111', productLineId: '22222222-2222-4222-8222-222222222222', operationId: 'investigate-traction-motor', nodeKey: 'product-feature-investigation', ...target }
  const make = () => createLifecycleMiddlewareRuntime({ providerName: 'test', tools: [] })
  it.each(['bom_lifecycle_document_conflict_search', 'bom_lifecycle_document_conflict_read', 'bom_lifecycle_document_conflict_visual', 'knowledge_document_view_images', 'bom_lifecycle_document_submit_feature_investigation'])('accepts scoped %s without adding Case ids', async name => {
    const args = name === 'knowledge_document_view_images' ? { filePaths: ['governed/traction-motor.png'] } : { groupId: '33333333-3333-4333-8333-333333333333' }
    const call = { runtime: { context: { documentBomExecution: execution } }, state: {}, toolCall: { id: 'single-feature-call', name, args } }
    const handler = jest.fn(async () => 'report operation')
    expect(await make().wrapToolCall!(call as never, ((next: never) => make().wrapToolCall!(next, handler as never)) as never)).toBe('report operation')
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ toolCall: expect.objectContaining({ args }) }))
  })
  it.each(['document-evidence-specialist', 'bom_lifecycle_document_put_feature', 'bom_lifecycle_document_save_conflict_research'])('blocks %s even if the top-level allowlist is absent', async name => {
    const handler = jest.fn()
    const result = await make().wrapToolCall!({ runtime: { context: { documentBomExecution: execution } }, state: {}, toolCall: { id: 'forbidden-call', name, args: { caseId: execution.caseId, productLineId: execution.productLineId } } } as never, handler as never)
    expect(String((result as ToolMessage).content)).toContain('flow_action_not_available')
    expect(handler).not.toHaveBeenCalled()
  })
  it('hides extraction delegation when only the selected investigation context is present', async () => {
    const handler = jest.fn(async request => request)
    await make().wrapModelCall!({ runtime: { context: { documentBomExecution: execution } }, tools: [{ name: 'document-evidence-specialist' }, { name: 'bom_lifecycle_document_conflict_search' }], systemMessage: '' } as never, handler as never)
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ tools: [{ name: 'bom_lifecycle_document_conflict_search' }] }))
  })
})
