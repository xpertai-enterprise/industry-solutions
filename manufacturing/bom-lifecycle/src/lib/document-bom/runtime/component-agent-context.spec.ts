import { currentAgentProduct, componentReferenceNode } from './component-agent-context'
import { studioRuntimeSchema } from './ui-contracts'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const evidence = [{ sourceId: id(30), sourceRevision: 'R1', chunkId: 'auto-clause', quote: '汽车驱动电机测温要求。' }]
it('excludes stale decisions while retaining current requirements, active reviews and paired component tasks', () => {
  const review = { featureKey: 'bearing_brand', mode: 'select', contextId: id(1), sourceHash: 'source', previous: [], selected: { featureKey: 'bearing_brand', value: ['BRAND-A'], confidence: 1, evidence }, reason: '汽车测试人工确认', reviewedById: id(2), reviewedAt: '2026-01-01', id: id(3), current: false }
  const runtime = studioRuntimeSchema.parse({ productsConfirmed: true, caseRevision: 1, completed: false, sources: [], contexts: [], cases: [], permissions: [], products: [{ id: id(4), revision: 2, phase: 'plan_draft', input: { lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'SET', sourceReferences: evidence }, artifacts: {}, observations: [{ featureKey: 'bearing_brand', value: ['BRAND-A', 'BRAND-B'], confidence: 1, evidence }, { featureKey: 'stator_temperature_sensor', value: 'RTD', confidence: 1, evidence }, { featureKey: 'stator_temperature_count', value: 6, confidence: 1, evidence }], changeIntents: [], extractionComplete: true, featureContract: [], materialRequests: [], featureReviews: [review, { ...review, id: id(5), featureKey: 'color', current: true }] }] })
  const product = currentAgentProduct(runtime.products[0])
  expect(product.featureReviews).toHaveLength(1)
  expect(product.featureReviews[0].current).toBe(true)
  expect(product.observations[0].value).toEqual(['BRAND-A', 'BRAND-B'])
  expect(product.componentPlanning.tasks).toEqual(expect.arrayContaining([expect.objectContaining({ featureKeys: ['stator_temperature_sensor', 'stator_temperature_count'], quantityFeatureKey: 'stator_temperature_count' })]))
  expect(runtime.products[0].featureReviews).toHaveLength(2)
})
it('exposes frozen component attributes and units without order or source metadata', () => {
  expect(componentReferenceNode({ key: 'bearing', parentKey: 'root', materialNo: 'AUTO-BEARING', name: '汽车轴承', quantity: 1, unit: 'UNKNOWN', attributes: { component_brand: 'BRAND-A', component_specification: 'B-10', sourceRow: 3, sourceFile: '汽车测试.xlsx', objectClassRef: 'bearing' }, status: 'active', change: 'unchanged', materialStatus: 'formal' })).toMatchObject({ unit: 'UNKNOWN', attributes: { component_brand: 'BRAND-A', component_specification: 'B-10' } })
})
it('exposes explicitly mapped engineering parameters and their units without copying provenance', () => {
  const result = componentReferenceNode({ key: 'front', parentKey: 'root', materialNo: 'AUTO-B', name: '轴承', quantity: 1, unit: 'EA', attributes: { bore: 10, bore_unit: 'mm', sourceRow: 3, sourceFile: 'test.xlsx', objectClassRef: 'bearing', componentRole: 'front-bearing' }, status: 'active', change: 'unchanged', materialStatus: 'formal' }, ['bore'])
  expect(result).toMatchObject({ attributes: { bore: 10, bore_unit: 'mm' }, componentRole: 'front-bearing' })
  expect(result.attributes).not.toHaveProperty('sourceRow')
  expect(result.attributes).not.toHaveProperty('sourceFile')
})
