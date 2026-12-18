jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { dispatchDocumentExecution } from './execution-dispatch'
import { documentExecutionView } from './execution-view'
import type { AgentMiddlewareAssistantTaskInput, AgentMiddlewareAssistantTaskResult } from '@xpert-ai/plugin-sdk'

const input: AgentMiddlewareAssistantTaskInput = { xpertId: 'assistant', clientMessageId: 'bom-document:attempt-1', prompt: 'Identify automotive motor product lines' }
const queued = () => Object.assign(new LifecycleAgentExecutionEntity(), { id: 'attempt-1', caseId: 'case-1', nodeKey: 'document-products', status: 'queued' as const, createdAt: new Date('2026-09-01T10:00:00Z'), updatedAt: new Date('2026-09-01T10:00:00Z') })
function fixture() {
  const save = jest.fn(async (execution: LifecycleAgentExecutionEntity) => execution)
  const startTask = jest.fn<Promise<AgentMiddlewareAssistantTaskResult>, [AgentMiddlewareAssistantTaskInput]>()
  return { repository: { save }, api: { startTask }, save, startTask }
}
it('keeps a failed runtime attempt with terminal time in persistent history', async () => {
  const f = fixture(); f.startTask.mockResolvedValue({ status: 'failed', executionId: 'execution-1', errorMessage: 'Document identification failed' })
  const result = await dispatchDocumentExecution(f.repository, f.api, queued(), input)
  expect(result).toMatchObject({ status: 'failed', executionId: 'execution-1', createdAt: '2026-09-01T10:00:00.000Z' })
  expect(result.completedAt).not.toBeNull(); expect(f.save).toHaveBeenCalledTimes(1)
})
it('retains uncertain dispatches for reconciliation instead of erasing or silently retrying them', async () => {
  const f = fixture(); f.startTask.mockRejectedValue(new Error('Runtime response interrupted'))
  const result = await dispatchDocumentExecution(f.repository, f.api, queued(), input)
  expect(result).toMatchObject({ id: 'attempt-1', status: 'unknown', errorMessage: 'Runtime response interrupted', completedAt: null })
  expect(f.save).toHaveBeenCalledTimes(1); expect(f.startTask).toHaveBeenCalledTimes(1)
})
it('keeps execution identity for ongoing task reconciliation', async () => {
  const f = fixture(); f.startTask.mockResolvedValue({ status: 'running', executionId: 'execution-1', executorAssistantTemplateKey: 'bom-lifecycle-inquiry-engineer' })
  await expect(dispatchDocumentExecution(f.repository, f.api, queued(), input)).resolves.toMatchObject({ status: 'running', completedAt: null, executionId: 'execution-1' })
  expect(f.startTask).toHaveBeenCalledWith(input)
})
it('explicitly clears the pre-dispatch marker instead of leaving an undefined SQL update', async () => {
  const f = fixture(); f.startTask.mockResolvedValue({ status: 'running', taskId: 'task-auto' })
  await dispatchDocumentExecution(f.repository, f.api, Object.assign(queued(), { errorMessage: 'dispatch_receipt_pending' }), input)
  expect(f.save.mock.calls[0][0].errorMessage).toBeNull()
})
it('does not dispatch a second task when receipt persistence fails', async () => {
  const f = fixture(); f.startTask.mockResolvedValue({ status: 'running', executionId: 'execution-1' }); f.save.mockRejectedValue(new Error('database unavailable'))
  await expect(dispatchDocumentExecution(f.repository, f.api, queued(), input)).rejects.toThrow('database unavailable')
  expect(f.startTask).toHaveBeenCalledTimes(1)
})

it('preserves the preallocated conversation used by middleware creation when the runtime receipt omits it', async () => {
  const f = fixture(); f.startTask.mockResolvedValue({ status: 'running' })
  const execution = Object.assign(queued(), { conversationId: 'reserved-conversation', executionId: 'reserved-execution' })
  await expect(dispatchDocumentExecution(f.repository, f.api, execution, input)).resolves.toMatchObject({ conversationId: 'reserved-conversation', executionId: 'reserved-execution' })
})

it('hides only a proven obsolete dispatch marker in legacy views without erasing stored diagnostics', () => {
  const row = Object.assign(queued(), { status: 'succeeded' as const, errorMessage: 'dispatch_receipt_pending' })
  expect(documentExecutionView(row).errorMessage).toBeNull()
  expect(row.errorMessage).toBe('dispatch_receipt_pending')
  expect(documentExecutionView(Object.assign(queued(), { status: 'unknown', errorMessage: 'dispatch_receipt_pending' })).errorMessage).toBe('dispatch_receipt_pending')
  expect(documentExecutionView(Object.assign(queued(), { status: 'succeeded', errorMessage: 'source_scan_partial:unread' })).errorMessage).toBe('source_scan_partial:unread')
})
