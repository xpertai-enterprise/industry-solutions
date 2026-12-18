jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined }, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
jest.mock('@langchain/core/callbacks/dispatch', () => ({ dispatchCustomEvent: jest.fn(async () => undefined) }))
import { productBatchWriteSchema } from './document.middleware'

const caseId = '0173aeb3-2b1a-4dff-b50e-cd5fa8813efb'
const sourceId = 'facdbc09-143d-46f7-9abe-beeece6e9481'
const row = (lineNo: number) => ({ lineNo: String(lineNo), name: `#${lineNo} 汽车驱动电机`, model: 'YE4-100L1-4', orderQuantity: 1, unit: '台', evidenceIds: [`${sourceId.replace(/-/g, '')}0`.repeat(2).slice(0, 64)], rowIds: [`a`.padEnd(64, '0')] })

it('accepts the model-natural flat shape: caseId once on the call, row fields directly on each item', () => {
  const parsed = productBatchWriteSchema.parse({ caseId, products: [row(1), row(2)], changeSummary: '批量保存前两行产品' })
  expect(parsed.products).toHaveLength(2)
  expect(parsed.products[0]).toMatchObject({ lineNo: '1', model: 'YE4-100L1-4' })
})

it('rejects the per-item caseId and product wrapper that caused the repeated field errors', () => {
  // The historical failure shape: model wrapped rows in product and echoed caseId per item.
  const nested = productBatchWriteSchema.safeParse({ caseId, products: [{ caseId, product: row(1) }] })
  expect(nested.success).toBe(false)

  // The other historical failure shape: flat rows without any caseId must still fail on the missing call-level scope.
  const missingScope = productBatchWriteSchema.safeParse({ products: [row(1)] })
  expect(missingScope.success).toBe(false)
})
