import { DOCUMENT_BOM_BLUEPRINTS, documentBomBlueprint } from './blueprints'
import { resolvedFeatureAttempt, selectStudioExecutions, type StudioExecution } from './execution-history'

const blueprint = documentBomBlueprint('contract')
function execution(id: string, nodeKey: string, productLineId: string | null, status: StudioExecution['status'] = 'succeeded', createdAt = '2026-09-01T10:00:00.000Z'): StudioExecution {
  return { id, nodeKey, productLineId, operationId: null, status, createdAt, updatedAt: createdAt, completedAt: null, executionId: `execution-${id}`, conversationId: `conversation-${id}`, threadId: null, errorMessage: null, executorAssistantTemplateKey: null }
}
const records = [
  execution('identify-1', 'document-products', null),
  execution('features-a-2', 'product-features', 'auto-product-a', 'running', '2026-09-01T12:00:00.000Z'),
  execution('features-b-1', 'product-features', 'auto-product-b', 'failed'),
  execution('features-a-1', 'product-features', 'auto-product-a', 'failed'),
  execution('match-a-1', 'product-pbom-match', 'auto-product-a')
]

it('shows Case-wide product identification before any product exists and for any selected product', () => {
  for (const productId of [undefined, 'auto-product-a', 'auto-product-b']) {
    expect(selectStudioExecutions(records, blueprint, 'products', productId).map((entry) => entry.execution.id)).toEqual(['identify-1'])
  }
})
it('selects every attempt for only the current product and step, preserving errors and running states', () => {
  const entries = selectStudioExecutions(records, blueprint, 'features', 'auto-product-a')
  expect(entries.map(({ execution, sequence }) => [execution.id, execution.status, sequence])).toEqual([
    ['features-a-1', 'failed', 1], ['features-a-2', 'running', 2]
  ])
  expect(entries[0].title).toEqual(blueprint.tasks.find((task) => task.nodeKey === 'product-features')?.title)
  expect(selectStudioExecutions(records, blueprint, 'features')).toEqual([])
  expect(selectStudioExecutions(records, blueprint, 'features', 'auto-product-b').map((entry) => entry.execution.id)).toEqual(['features-b-1'])
})
it('includes Case and selected-product attempts in history with the same per-node numbering as stage tabs', () => {
  const history = selectStudioExecutions(records, blueprint, 'history', 'auto-product-a')
  expect(history.map((entry) => entry.execution.id)).not.toContain('features-b-1')
  expect(history).toHaveLength(4)
  expect(history.filter((entry) => entry.execution.nodeKey === 'product-features')).toEqual(selectStudioExecutions(records, blueprint, 'features', 'auto-product-a'))
  expect(history.find((entry) => entry.execution.nodeKey === 'product-pbom-match')?.sequence).toBe(1)
})
it.each(DOCUMENT_BOM_BLUEPRINTS.map((item) => [item.kind, item] as const))('uses the shared blueprint mapping for every step of %s', (_kind, current) => {
  for (const task of current.tasks) {
    const record = execution(task.nodeKey, task.nodeKey, task.scope === 'case' ? null : 'auto-product-a')
    expect(selectStudioExecutions([record], current, task.tab, 'auto-product-a')).toEqual([{ execution: record, sequence: 1, title: task.title }])
  }
})
it('retains all execution states and deterministic ordering without modifying the response array', () => {
  const states: StudioExecution['status'][] = ['queued', 'running', 'succeeded', 'failed', 'interrupted', 'unknown']
  const input = states.map((status, index) => execution(`attempt-${index}`, 'product-features', 'auto-product-a', status)).reverse()
  const before = [...input]
  expect(selectStudioExecutions(input, blueprint, 'features', 'auto-product-a').map((entry) => entry.execution.status)).toEqual(states)
  expect(input).toEqual(before)
})
it('does not treat a missing product identity as a Case task; unknown product nodes remain inspectable only in history', () => {
  const malformed = [execution('no-product', 'product-features', null), execution('wrong-scope', 'document-products', 'auto-product-a')]
  expect(selectStudioExecutions(malformed, blueprint, 'history', 'auto-product-a')).toEqual([])
  const unknown = [execution('unknown-node', 'custom-node', 'auto-product-a')]
  expect(selectStudioExecutions(unknown, blueprint, 'features', 'auto-product-a')).toEqual([])
  expect(selectStudioExecutions(unknown, blueprint, 'history', 'auto-product-b')).toEqual([])
  expect(selectStudioExecutions(unknown, blueprint, 'history', 'auto-product-a')[0].execution.id).toBe('unknown-node')
})

it('includes evolution draft attempts in features and history, without exposing another product', () => {
  const own = { ...execution('draft-a', 'feature-model-draft', 'auto-product-a'), operationId: 'gap-a' }
  const other = { ...execution('draft-b', 'feature-model-draft', 'auto-product-b'), operationId: 'gap-b' }
  for (const current of DOCUMENT_BOM_BLUEPRINTS) {
    const entries = selectStudioExecutions([own, other], current, 'features', 'auto-product-a')
    expect(entries.map(entry => entry.execution.id)).toEqual(['draft-a'])
    expect(entries[0].title.zh_Hans).toBe('进化草稿准备')
    expect(selectStudioExecutions([own], current, 'matching', 'auto-product-a')).toEqual([])
    expect(selectStudioExecutions([own], current, 'history', 'auto-product-a')).toEqual(entries)
  }
})


it('labels source scans separately from feature extraction and keeps independent attempt numbers', () => {
  const scan = { ...execution('scan-1', 'product-features', 'auto-product-a'), workflowKey: 'bom-scan-source-requirements', businessStatus: 'partial' as const }
  const entries = selectStudioExecutions([...records, scan], blueprint, 'features', 'auto-product-a')
  expect(entries.find(e => e.execution.id === 'scan-1')).toMatchObject({ sequence: 1, title: { zh_Hans: '资料要求扫描' } })
  expect(entries.filter(e => e.execution.id.startsWith('features')).map(e => e.sequence)).toEqual([1, 2])
})

it('separates a past incomplete attempt from a later resolution of this product only', () => {
  const item = { ...execution('old', 'product-features', 'motor'), completedAt: '2026-12-29T08:39:47Z', businessStatus: 'incomplete' as const, errorMessage: 'feature_extraction_incomplete' }
  const current = { id: 'motor', extractionComplete: true, featureReviews: [{current:true, reviewedAt:'2026-12-29T08:40:32Z'}] }
  expect(resolvedFeatureAttempt(item, current)).toBe(true)
  expect(resolvedFeatureAttempt(item, { ...current, id: 'different' })).toBe(false)
  expect(resolvedFeatureAttempt(item, { ...current, extractionComplete: false })).toBe(false)
  expect(resolvedFeatureAttempt(item, { ...current, featureReviews: [{...current.featureReviews[0], current:false}] })).toBe(false)
  expect(resolvedFeatureAttempt(item, { ...current, featureReviews: [], featuresConfirmedAt:'2026-12-29T08:40:53Z' })).toBe(true)
  expect(resolvedFeatureAttempt({ ...item, businessStatus:'partial' }, current)).toBe(true)
  expect(resolvedFeatureAttempt({ ...item, completedAt: '2026-12-29T09:00:00Z' }, current)).toBe(false)
  expect(resolvedFeatureAttempt({ ...item, status:'failed' }, current)).toBe(false)
  expect(resolvedFeatureAttempt({ ...item, nodeKey:'product-pbom-match' }, current)).toBe(false)
  expect(item.errorMessage).toBe('feature_extraction_incomplete')
})
