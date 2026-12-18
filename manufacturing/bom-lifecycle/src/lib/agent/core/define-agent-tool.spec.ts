jest.mock('@xpert-ai/plugin-sdk', () => ({ RequestContext: {} }))
import { z } from 'zod/v3'
import { defineContextualCaseAgentTool, resolveContextualCaseToolArgs } from './define-agent-tool'

const selectedCaseId = '11111111-1111-4111-8111-111111111111'

describe('contextual Case Agent tool', () => {
  const schema = z.object({
    caseId: z.string().uuid().optional(),
    query: z.string().min(1),
    idempotencyKey: z.string().min(8).max(128).optional()
  }).strict()

  function createTool() {
    return defineContextualCaseAgentTool(async (input: z.infer<typeof schema> & { caseId: string }) => ({
      caseId: input.caseId,
      query: input.query,
      idempotencyKey: input.idempotencyKey
    }), {
      name: 'test_contextual_case_tool',
      description: 'Test context resolution.',
      schema,
      verboseParsingErrors: true
    })
  }

  it('resolves an omitted caseId from config.configurable.context', async () => {
    const result = await createTool().invoke({ query: 'current Case' }, {
      configurable: {
        context: {
          bomLifecycleFlow: { currentCase: { caseId: selectedCaseId } }
        }
      }
    })

    expect(result).toEqual({ caseId: selectedCaseId, query: 'current Case' })
  })

  it('keeps an explicit Case override instead of silently replacing it with the View selection', async () => {
    const explicitCaseId = '22222222-2222-4222-8222-222222222222'
    const result = await createTool().invoke({ caseId: explicitCaseId, query: 'specified Case' }, {
      configurable: {
        context: {
          bomLifecycleFlow: { currentCase: { caseId: selectedCaseId } }
        }
      }
    })

    expect(result).toEqual({ caseId: explicitCaseId, query: 'specified Case' })
  })

  it('namespaces model-authored idempotency keys by Case and flow operation', async () => {
    const explicitCaseId = '22222222-2222-4222-8222-222222222222'
    const result = await createTool().invoke({
      caseId: explicitCaseId,
      query: 'mutate current Case',
      idempotencyKey: 'sync-source-status-001'
    }, {
      configurable: {
        context: {
          operationId: '33333333-3333-4333-8333-333333333333',
          bomLifecycleFlow: { currentCase: { caseId: selectedCaseId } }
        }
      }
    })

    expect(result).toEqual({
      caseId: explicitCaseId,
      query: 'mutate current Case',
      idempotencyKey: `${explicitCaseId}:33333333-3333-4333-8333-333333333333:sync-source-status-001`
    })
  })

  it('injects the selected Case at the middleware tool boundary when RunnableConfig drops request context', () => {
    createTool()

    expect(resolveContextualCaseToolArgs(
      'test_contextual_case_tool',
      { query: 'current Case' },
      { bomLifecycleFlow: { currentCase: { caseId: selectedCaseId } } }
    )).toEqual({ caseId: selectedCaseId, query: 'current Case' })
  })

  it('does not inject Case context into an unrelated tool', () => {
    expect(resolveContextualCaseToolArgs(
      'unrelated_tool',
      { query: 'current Case' },
      { bomLifecycleFlow: { currentCase: { caseId: selectedCaseId } } }
    )).toEqual({ query: 'current Case' })
  })
})
