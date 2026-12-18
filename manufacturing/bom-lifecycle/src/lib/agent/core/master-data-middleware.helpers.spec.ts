jest.mock('@xpert-ai/plugin-sdk', () => ({
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined }
}))

jest.mock('@langchain/core/callbacks/dispatch', () => ({ dispatchCustomEvent: jest.fn(async () => undefined) }))

import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { withMasterDataProgress } from './master-data-middleware.helpers'

describe('master-data middleware progress projection', () => {
  it('publishes a bounded notice batch summary without evidence text or raw feature values', async () => {
    const middleware = withMasterDataProgress('notice-provider', new Set(['notice_put_facts']), [])
    const handler = jest.fn(async () => 'ok')
    await middleware.wrapToolCall!({
      toolCall: {
        id: 'call-1',
        name: 'notice_put_facts',
        args: {
          targetId: '11111111-1111-4111-8111-111111111111',
          baseRevision: 2,
          idempotencyKey: 'notice-batch-001',
          changeSummary: 'Save two interpreted technical-notice features',
          items: [{
            fact: {
              kind: 'feature',
              value: { featureKey: 'protection_grade', normalizedValue: 'IP56' }
            },
            evidence: [{ evidenceText: 'Ingress protection IP56' }]
          }]
        }
      }
    } as never, handler as never)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(dispatchCustomEvent).toHaveBeenCalledTimes(2)
    const running = (dispatchCustomEvent as jest.Mock).mock.calls[0]?.[1]
    expect(running).toMatchObject({
      title: 'Save two interpreted technical-notice features',
      input: {
        targetId: '11111111-1111-4111-8111-111111111111',
        baseRevision: 2,
        itemCount: 1,
        items: [{
          kind: 'feature',
          featureKey: 'protection_grade',
          evidenceCount: 1
        }]
      }
    })
    expect(JSON.stringify(running)).not.toContain('Ingress protection IP56')
    expect(JSON.stringify(running)).not.toContain('normalizedValue')
  })
})

it('uses localized fixed titles in running, success and failure events without changeSummary', async () => {
  const name = 'pbom_library_prepare_import_target'
  const middleware = withMasterDataProgress('pbom', new Set([name]), [])
  const request = { toolCall: { name, id: 'automotive-import', args: { importId: 'automotive-import' } } }
  ;(dispatchCustomEvent as jest.Mock).mockClear()
  await middleware.wrapToolCall!(request as never, (async () => 'ok') as never)
  await expect(middleware.wrapToolCall!(request as never, (async () => { throw new Error('汽车测试失败') }) as never)).rejects.toThrow('汽车测试失败')
  for (const [, event] of (dispatchCustomEvent as jest.Mock).mock.calls) expect(event.title).toBe('创建 PBOM 导入草稿')
})
