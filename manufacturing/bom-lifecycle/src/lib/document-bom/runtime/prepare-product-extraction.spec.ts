jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, RequestContext: {}, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { prepareProductExtraction } from './prepare-product-extraction'
import { sourceProductRows } from './product-source-rows'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { DocumentBomStore } from './document-bom.store'
import type { DocumentActor } from './contracts'

const source = { id: '10000000-0000-4000-8000-000000000001', revision: 'r1', chunks: [{ id: 'c1', text: '| 序号 | 型号 | 功率 |\n| 1 | EV-A | 8 |\n| 2 | EV-A | 12 |' }] }
const rows = sourceProductRows(source)
const quote = (text: string, rowId?: string) => [{ sourceId: source.id, sourceRevision: 'r1', chunkId: 'c1', quote: text, ...(rowId ? { productScope: { kind: 'row', rowId } } : {}) }]
const actor = { surface: 'agent', agentKey: 'Agent_BomEngineer', scope: { tenantId: 't', organizationId: 'o' }, execution: { caseId: 'case', productLineId: 'p2', nodeKey: 'product-features', operationId: 'run1' } } as DocumentActor

function harness() {
  const stale = { featureKey: 'rated_power', value: 8, evidence: quote('8') }
  const current = { featureKey: 'pole_count', value: 12, evidence: quote('12', rows[1].rowId) }
  const manual = { featureKey: 'finish', value: 'grey', evidence: [], humanReview: { reviewedById: 'engineer' } }
  const product = { id: 'p2', caseId: 'case', phase: 'features_draft', revision: 3, input: { lineNo: '2', model: 'EV-A', sourceReferences: quote(source.chunks[0].text) }, artifacts: { context: 'context' }, observations: [stale, current, manual], blockers: ['feature_conflict:rated_power'] }
  const gap = { id: 'gap', status: 'open', input: { category: 'source_conflict', featureKey: 'rated_power', evidence: quote('8') } }
  const repo = { find: jest.fn().mockResolvedValue([gap]), save: jest.fn().mockResolvedValue(gap) }
  const tx = { actor, documentCase: { kind: 'contract' }, product, manager: { getRepository: (entity: unknown) => entity === ProductRequirementGapEntity ? repo : { find: async () => [] } } }
  const store = { artifact: jest.fn().mockResolvedValue({ id: 'audit-1' }), mutate: jest.fn(async (_actor, _action, _input, fn) => fn(tx)) }
  return { product, stale, current, manual, gap, store: store as unknown as DocumentBomStore, calls: store }
}

it('caches a uniquely located row without deleting observations or dismissing conflicts', async () => {
  const h = harness()
  Object.assign(h.product, { extractionComplete: true })
  const result = await prepareProductExtraction(h.store, actor, 3, [source])
  expect(result.status).toBe('product_rows_cached')
  expect(h.product).toHaveProperty('extractionComplete', false)
  expect(h.product.observations).toEqual([h.stale, h.current, h.manual])
  expect(h.product.input).toMatchObject({ rawExtraction: { rows: [rows[1]] } })
  expect(h.gap.status).toBe('open')
  expect(h.calls.artifact.mock.calls[0][2]).toMatchObject({ type: 'product_scope_repair', policy: 'warn', rowIds: [rows[1].rowId] })
  const second = await prepareProductExtraction(h.store, actor, 4, [source])
  expect(second).toMatchObject({ status: 'product_scope_current' })
  expect(h.calls.artifact).toHaveBeenCalledTimes(1)
})

it('does not guess when ordinal/model matches more than one table', async () => {
  const h = harness()
  await expect(prepareProductExtraction(h.store, actor, 3, [{ ...source, chunks: [...source.chunks, { ...source.chunks[0], id: 'c2' }] }])).resolves.toMatchObject({ status: 'product_row_warning' })
  expect(h.calls.artifact).not.toHaveBeenCalled()
  expect(h.product.observations).toHaveLength(3)
})

it('rejects changed source rows and preserves the prior extraction', async () => {
  const h = harness()
  await prepareProductExtraction(h.store, actor, 3, [source])
  await expect(prepareProductExtraction(h.store, actor, 4, [{ ...source, revision: 'r2' }])).rejects.toThrow('source binding')
  expect(h.product.observations).toEqual([h.stale, h.current, h.manual])
})
