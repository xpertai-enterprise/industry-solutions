import { extractionSources, planExtractionBatches, applicableBatchFeatures, EXTRACTION_BATCH_LIMITS, type ExtractionSnapshot } from './pbom-extraction-batch'
import { pbomFactKey } from './pbom-feature-ownership'
import { superBomFeatureSchema } from './super-bom-characteristics'

function fixture(): ExtractionSnapshot {
  const definition = (key: string, root: boolean) => superBomFeatureSchema.parse({ key, definitionRef: key, definitionRevision: 1, revision: 1, name: key, categoryKey: 'configuration', requirementCategoryCode: 'configuration', purposes: ['display'], valueType: 'string', ownerKind: root ? 'root' : 'object_class', ownerRef: root ? 'root' : 'component' })
  return { objects: [{ name: '汽车驱动总成' }, ...Array.from({ length: 88 }, (_, i) => ({ owner: { nodeKey: `AUTO-${i}`, objectClassRef: 'component' }, name: `汽车组件 ${i}` }))],
    definitions: [...Array.from({ length: 34 }, (_, i) => definition(`root_${i}`, true)), ...Array.from({ length: 8 }, (_, i) => definition(`part_${i}`, false))],
    objectClasses: [{ key: 'component', name: '汽车组件', revision: 1, featureDefinitionRefs: [], evidenceIds: [] }],
    sources: [{ id: 'root:name', text: '汽车驱动总成' }, ...Array.from({ length: 88 }, (_, i) => ({ id: `node:AUTO-${i}:name`, nodeKey: `AUTO-${i}`, text: `汽车组件 ${i}` }))], occupied: [], modelHash: 'pinned-model' }
}
it('covers every object and feature exactly once, separates roots and caps batch size', () => {
  const source = fixture(), batches = planExtractionBatches(source)
  const cells = batches.flatMap(b => b.objects.flatMap(o => b.definitions.map(f => pbomFactKey(o.owner?.nodeKey, f.key))))
  expect(new Set(cells).size).toBe(34 + 88 * 8); expect(cells.length).toBe(34 + 88 * 8)
  expect(batches.filter(b => b.objects.some(o => !o.owner))).toHaveLength(1)
  expect(batches.every(b => b.objects.length <= EXTRACTION_BATCH_LIMITS.objects && (!b.objects[0].owner || b.definitions.length * b.objects.length <= EXTRACTION_BATCH_LIMITS.cells))).toBe(true)
  expect(batches.every(b => b.sources.every(s => b.objects.some(o => o.owner?.nodeKey === s.nodeKey)))).toBe(true)
})
it('keeps source evidence complete while excluding bookkeeping and deduplicating equal text', () => {
  const sources = extractionSources({ name: '汽车驱动总成' }, [{ nodeKey: 'C', level: 1, name: '汽车组件', description: '汽车组件', material: '钢', attributes: { sourceRawText: '原始行'.repeat(10000), sourceHash: 'hash', sourceFile: '汽车示例.xls', customSpecification: 'M8×20' } }])
  expect(sources.filter(s => s.text === '汽车组件')).toHaveLength(1)
  expect(sources.some(s => s.text === 'M8×20')).toBe(true)
  expect(sources.find(s => s.id.endsWith('sourceRawText'))?.text.length).toBe(30000)
  expect(sources.some(s => /sourceHash|sourceFile/.test(s.id))).toBe(false)
})
it('skips saved or pending facts and never assumes a component class', () => {
  const source = fixture(); source.occupied.push(pbomFactKey('AUTO-0', 'part_0'))
  const b = planExtractionBatches(source).find(b => b.objects.some(o => o.owner?.nodeKey === 'AUTO-0'))!
  const o = b.objects.find(o => o.owner?.nodeKey === 'AUTO-0')!
  expect(applicableBatchFeatures(b, o, [])).toHaveLength(7)
  delete o.owner!.objectClassRef
  expect(applicableBatchFeatures(b, o, [])).toHaveLength(0)
  const features = applicableBatchFeatures(b, o, [{ nodeKey: 'AUTO-0', objectClassRef: 'component', sourceId: 'node:AUTO-0:name', quote: '汽车组件', rationale: '原文名称' }])
  expect(features).toHaveLength(7); expect(features.some(f => f.key === 'part_0')).toBe(false)
})
it('splits long definition sets by text budget and does not discard a large source', () => {
  const source = fixture(); source.definitions.slice(0, 3).forEach(f => { f.description = '汽车说明'.repeat(1500) })
  source.sources[0].text = '完整原始规格'.repeat(10000)
  const batches = planExtractionBatches(source)
  expect(batches.filter(b => b.objects.some(o => !o.owner)).length).toBeGreaterThan(1)
  expect(batches[0].sources[0].text).toBe(source.sources[0].text)
})

it('excludes unclassified objects instead of speculatively extracting every class', () => {
  const source = fixture(); source.objects.forEach(o => { if (o.owner) delete o.owner.objectClassRef })
  expect(planExtractionBatches(source)).toHaveLength(1)
  expect(planExtractionBatches(source)[0].objects).toEqual([{ name: '汽车驱动总成' }])
})
