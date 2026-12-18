jest.mock('@langchain/core/callbacks/dispatch', () => ({ dispatchCustomEvent: jest.fn(async () => undefined) }))
import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { AIMessage, ToolMessage } from '@langchain/core/messages'
import { FakeListChatModel } from '@langchain/core/utils/testing'
import { tool } from '@langchain/core/tools'
import { z } from 'zod/v3'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import { documentToolFailureGuard } from './document-tool-failures'
import { DomainRuleViolation } from '../../domain/errors'
import { createLifecycleMiddlewareRuntime } from '../../agent/core/lifecycle-middleware.shared'
const testTool = tool(async () => 'saved', { name: 'bom_lifecycle_upsert_case_product', description: 'Save automotive product', schema: z.object({ caseId: z.string().uuid(), quote: z.string(), productLineId: z.string().uuid().optional() }).strict(), verboseParsingErrors: true })
type Request = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]
const request = (quote: string, callId: string): Request => ({ toolCall: { name: testTool.name, id: callId, args: { caseId: '10000000-0000-4000-8000-000000000001', quote } }, tool: testTool, state: { messages: [] }, runtime: { context: {} } })
it('retains partial batch success but limits repeated batches with no saved members', async () => {
  const batch = tool(async () => '', { name: 'bom_lifecycle_document_put_features', description: 'Batch automotive feature results', schema: z.object({}) })
  const guard = documentToolFailureGuard([batch])
  const req = { ...request('', 'batch-call'), tool: batch, toolCall: { name: batch.name, id: 'batch-call', args: {} } }
  const partial = new ToolMessage({ tool_call_id: 'batch-call', content: JSON.stringify({ status: 'feature_batch_partial', featureBatch: { items: [{ index: 0, status: 'saved' }, { index: 1, status: 'failed', code: 'source_evidence_mismatch' }] } }) })
  expect(await guard(req, async () => partial)).toEqual(partial)
  for (let i = 0; i < 3; i++) {
    const failed = await guard(req, async () => new ToolMessage({ tool_call_id: 'batch-call', content: JSON.stringify({ status: 'feature_batch_failed', featureBatch: { items: [{ index: 0, status: 'failed', code: 'source_evidence_mismatch' }] } }) }))
    expect(failed.status).toBe('error')
  }
  expect(guard.terminalMessage()).toBeDefined()
})
it('preserves domain error codes and suppresses repeated invalid evidence even with a new call ID', async () => {
  const run = documentToolFailureGuard([testTool])
  const handler = jest.fn(async () => { throw new DomainRuleViolation('source_evidence_mismatch', 'Quote must match the source') })
  const first = await run(request('reconstructed automotive table', 'operation-1'), handler)
  expect(first).toMatchObject({ status: 'error' })
  expect(first.content).toContain('source_evidence_mismatch')
  const duplicate = await run(request('reconstructed automotive table', 'operation-2'), handler)
  expect(duplicate.content).toContain('repeated_invalid_tool_input')
  expect(handler).toHaveBeenCalledTimes(1)
  const corrected = await run(request('| AUTO-MOTOR-001 | 2 SET |', 'operation-3'), async () => new ToolMessage({ content: 'saved', tool_call_id: 'call-1' }))
  expect(corrected.content).toBe('saved')
})
it('returns actionable schema field errors for invalid product placeholders without executing', async () => {
  const input = request('汽车驱动电机', 'operation-1'); input.toolCall.args.productLineId = 'CASE_MANIFEST'
  const handler = jest.fn()
  const result = await documentToolFailureGuard([testTool])(input, handler)
  expect(result).toMatchObject({ status: 'error' })
  expect(result.content).toContain('productLineId')
  expect(result.content).toContain('invalid_tool_input')
  expect(handler).not.toHaveBeenCalled()
})
it('allows the same business write after a transient revision conflict and context refresh', async () => {
  const run = documentToolFailureGuard([testTool])
  const first = await run(request('汽车驱动电机', 'operation-1'), async () => { throw new DomainRuleViolation('document_revision_conflict', 'Concurrent edit') })
  expect(first.content).toContain('document_revision_conflict')
  const retry = await run(request('汽车驱动电机', 'operation-1'), async () => new ToolMessage({ content: 'saved after context refresh', tool_call_id: 'call-1' }))
  expect(retry.content).toBe('saved after context refresh')
})

it('does not cache operation identity conflicts as invalid business data', async () => {
  const run = documentToolFailureGuard([testTool])
  const first = await run(request('汽车驱动电机', 'operation-1'), async () => { throw new DomainRuleViolation('operation_id_conflict', 'This operation id was already used for different input') })
  expect(first.content).toContain('new tool call')
  const retry = await run(request('汽车驱动电机', 'operation-2'), async () => new ToolMessage({ content: 'saved', tool_call_id: 'call-2' }))
  expect(retry.content).toBe('saved')
})

it('ends the model turn after three failed writes, including interleaved context reads', async () => {
  const contextTool = tool(async () => 'context', { name: 'bom_lifecycle_document_context', description: 'Read automotive context', schema: z.object({}) })
  const onDocumentExecutionEnd = jest.fn(async () => undefined)
  const runtime = createLifecycleMiddlewareRuntime({ onDocumentExecutionEnd, providerName: 'document-test', tools: [testTool, contextTool], documentToolErrors: true, progressToolNames: new Set([testTool.name]) })
  const handler = jest.fn(async () => { throw new DomainRuleViolation('operation_id_conflict', 'Conflicting runtime call') })
  for (let index = 0; index < 3; index++) {
    await runtime.wrapToolCall!(request('汽车驱动电机', `operation-${index}`), handler)
    await runtime.wrapToolCall!({ ...request('', ''), tool: contextTool, toolCall: { name: contextTool.name, id: `read-${index}`, args: {} } }, async () => new ToolMessage({ content: 'context refreshed', tool_call_id: `read-${index}` }))
  }
  const modelHandler = jest.fn(async () => new AIMessage('must not run'))
  const modelRequest: Parameters<NonNullable<AgentMiddleware['wrapModelCall']>>[0] = { model: new FakeListChatModel({ responses: [] }), messages: [], state: { messages: [] }, runtime: { context: {} }, tools: [testTool] }
  const final = await runtime.wrapModelCall!(modelRequest, modelHandler)
  expect(onDocumentExecutionEnd).toHaveBeenCalledWith(expect.objectContaining({ code: 'operation_id_conflict' }))
  expect(final.content).toContain('needs_attention')
  expect(final.content).toContain('operation_id_conflict')
  expect(final.tool_calls ?? []).toEqual([])
  expect(modelHandler).not.toHaveBeenCalled()
  await runtime.wrapToolCall!(request('corrected product', 'operation-4'), handler)
  expect(handler).toHaveBeenCalledTimes(3)
})

it('resets the failed-write budget after a successful write', async () => {
  const guard = documentToolFailureGuard([testTool])
  const fail = async () => { throw new DomainRuleViolation('document_revision_conflict', 'Concurrent edit') }
  for (let index = 0; index < 2; index++) await guard(request('汽车驱动电机', 'operation-1'), fail)
  await guard(request('汽车驱动电机', 'operation-2'), async () => new ToolMessage({ content: 'saved', tool_call_id: 'call-2' }))
  await guard(request('汽车驱动电机', 'operation-3'), fail)
  expect(guard.terminalMessage()).toBeUndefined()
})

it('allows correction of an unexpected operationId argument instead of replaying its schema error', async () => {
  const guard = documentToolFailureGuard([testTool])
  const stale = request('汽车驱动电机', 'call-1'); stale.toolCall.args.operationId = 'obsolete-model-field'
  const handler = jest.fn(async () => new ToolMessage({ content: 'saved', tool_call_id: 'call-2' }))
  expect((await guard(stale, handler)).content).toContain('invalid_tool_input')
  expect((await guard(request('汽车驱动电机', 'call-2'), handler)).content).toBe('saved')
  expect(handler).toHaveBeenCalledTimes(1)
})

it('does not treat a new progress summary as a repair of invalid business evidence', async () => {
  const summaryTool = tool(async () => 'saved', { name: testTool.name, description: 'Save automotive product', schema: testTool.schema.extend({ changeSummary: z.string() }) })
  const guard = documentToolFailureGuard([summaryTool])
  const input = request('not in source', 'call-1')
  input.toolCall.args.changeSummary = '保存汽车产品来源'
  const handler = jest.fn(async () => { throw new DomainRuleViolation('source_evidence_mismatch', 'Evidence does not match') })
  await guard(input, handler)
  input.toolCall.args.changeSummary = '重新保存汽车产品来源'
  const repeated = await guard(input, handler)
  expect(repeated.content).toContain('repeated_invalid_tool_input')
  expect(handler).toHaveBeenCalledTimes(1)
})

it('returns the specific conflict condition and recovery instead of an opaque retry hint', async () => {
  const guard = documentToolFailureGuard([testTool])
  const result = await guard(request('expanded table row', 'call-1'), async () => {
    throw new DomainRuleViolation('conflict_analysis_unsupported', 'signals[0].quoteContains: 未匹配已绑定证据。可用证据片段：["汽车绕组：带 PTC 测温"]')
  })
  expect(result.content).toContain('signals[0].quoteContains')
  expect(result.content).toContain('document_save_conflict_research')
  expect(result.content).toContain('do not retype old summaries or fabricate scope')
  expect(result.content).toContain('outcome=undecidable')
})

it('finishes a failed planning read with an error event and its actual end time', async () => {
  jest.mocked(dispatchCustomEvent).mockClear()
  const plan = tool(async () => '', { name: 'bom_lifecycle_document_plan_evidence', description: 'Plan automotive evidence', schema: z.object({}) })
  const runtime = createLifecycleMiddlewareRuntime({ providerName: 'document-test', tools: [plan], documentToolErrors: true })
  const result = await runtime.wrapToolCall!({ ...request('', 'read-plan'), tool: plan, toolCall: { name: plan.name, id: 'read-plan', args: {} } }, async () => { throw new DomainRuleViolation('source_revision_stale', 'Refresh source version') })
  expect(result.status).toBe('error')
  expect(dispatchCustomEvent).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ id: 'read-plan', tool_call_id: 'read-plan', status: 'fail', end_date: expect.any(Date), error: expect.stringContaining('source_revision_stale') }))
})
it('records the business outcome when the Agent ends normally after a failed tool', async () => {
  const onDocumentExecutionEnd = jest.fn(async () => undefined)
  const runtime = createLifecycleMiddlewareRuntime({ providerName: 'document-test', tools: [testTool], documentToolErrors: true, onDocumentExecutionEnd })
  await runtime.wrapToolCall!(request('unavailable quote', 'write-failed'), async () => { throw new DomainRuleViolation('source_evidence_mismatch', 'Read source again') })
  const modelRequest: Parameters<NonNullable<AgentMiddleware['wrapModelCall']>>[0] = { model: new FakeListChatModel({ responses: [] }), messages: [], state: { messages: [] }, runtime: { context: {} }, tools: [testTool] }
  await runtime.wrapModelCall!(modelRequest, async () => new AIMessage('执行结束'))
  expect(onDocumentExecutionEnd).toHaveBeenCalledWith(expect.objectContaining({ code: 'source_evidence_mismatch' }))
})
