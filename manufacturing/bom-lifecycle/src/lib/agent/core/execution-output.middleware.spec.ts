jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, PLUGIN_CONFIG_RESOLVER_TOKEN: 'config' }))
import { SystemMessage } from '@langchain/core/messages'
import { ExecutionOutputMiddleware } from './execution-output.middleware'
import { bomLifecycleConfigSchema, bomLifecycleConfigFormSchema } from '../../bom-lifecycle.config'
import { DEFAULT_AGENT_OUTPUT_INSTRUCTIONS, outputPolicyBlock } from '../../assistant/execution-output-policy'

it('reads configuration on each call, replaces the default once and preserves unrelated system instructions', async () => {
  let text = '只输出执行状态。'
  const resolve = jest.fn(() => ({ agentOutputInstructions: text }))
  const middleware = new ExecutionOutputMiddleware({ resolve } as never).createMiddleware({}, { organizationId: 'org-1' } as never)
  expect(middleware.tools).toEqual([])
  const request = { systemMessage: new SystemMessage({ content: `Keep authority checks.\n${outputPolicyBlock(DEFAULT_AGENT_OUTPUT_INSTRUCTIONS)}`, additional_kwargs: { test: 'retained' } }), messages: [], tools: [] } as never
  const handler = jest.fn(async input => input)
  await middleware.wrapModelCall!(request, handler)
  expect(handler.mock.calls[0][0].systemMessage.content).toContain('Keep authority checks.')
  expect(handler.mock.calls[0][0].systemMessage.content).toContain(text)
  expect(handler.mock.calls[0][0].systemMessage.additional_kwargs).toEqual({ test: 'retained' })
  expect(handler.mock.calls[0][0].systemMessage.content).not.toContain(DEFAULT_AGENT_OUTPUT_INSTRUCTIONS)
  text = '结果限制为两句，保留失败事项。'
  await middleware.wrapModelCall!(request, handler)
  expect(handler.mock.calls[1][0].systemMessage.content).toContain(text)
  expect(resolve).toHaveBeenCalledWith('@xpert-ai/plugin-bom-lifecycle', { organizationId: 'org-1', defaults: {} })
})

it('preserves non-text blocks and rejects empty or unbounded configuration', async () => {
  const middleware = new ExecutionOutputMiddleware().createMiddleware({}, {} as never)
  const image = { type: 'image_url' as const, image_url: { url: 'data:image/png;base64,abc' } }
  const systemMessage = new SystemMessage({ content: [{ type: 'text', text: 'Original role.' }, image] })
  const handler = jest.fn(async input => input)
  await middleware.wrapModelCall!({ systemMessage } as never, handler)
  expect(handler.mock.calls[0][0].systemMessage.content).toContainEqual(image)
  expect(bomLifecycleConfigSchema.parse({}).agentOutputInstructions).toBe(DEFAULT_AGENT_OUTPUT_INSTRUCTIONS)
  expect(bomLifecycleConfigFormSchema.properties.agentOutputInstructions.default).toBe(DEFAULT_AGENT_OUTPUT_INSTRUCTIONS)
  for (const agentOutputInstructions of ['', '  ', 'x'.repeat(4001)]) expect(bomLifecycleConfigSchema.safeParse({ agentOutputInstructions }).success).toBe(false)
})
