jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `${ns}_${key}` }))
import { PbomRootEntity, PbomNodeEntity, PbomNodeFeatureEntity } from '../../../infrastructure/entities'
import { buildPbomProjectionChunks } from './pbom-search-projection'
import type { CatalogMaterialRecord } from '../../../domain/material-catalog'
import { buildPbomGraphPublication } from './pbom-graph-publication'

it('publishes existing component occurrences, shared material and saved feature values without graph JSON chunks', () => {
  const root = Object.assign(new PbomRootEntity(), { id: 'auto-root', rootExternalKey: 'AUTO-BOM', itemNumber: 'AUTO-MOTOR', name: '汽车驱动电机',
    version: 'DESIGN-1', revision: 1, contentHash: 'saved-content', sourceSystem: 'test' })
  const nodes = [
    { nodeKey: 'root', itemNumber: 'AUTO-MOTOR', level: 0, sortIndex: 0 },
    { nodeKey: 'front', itemNumber: 'AUTO-SENSOR', parentNodeKey: 'root', level: 1, sortIndex: 1 },
    { nodeKey: 'rear', itemNumber: 'AUTO-SENSOR', parentNodeKey: 'root', level: 1, sortIndex: 2 }
  ].map(n => Object.assign(new PbomNodeEntity(), { rootId: root.id, name: '汽车组件', quantity: 1, unit: 'EA', ...n }))
  const values = [Object.assign(new PbomNodeFeatureEntity(), { rootId: root.id, nodeKey: 'front', featureKey: 'sensor_type',
    featureName: '传感器类型', normalizedValue: 'PT100', valueSource: 'agent:extraction' })]
  const chunks = buildPbomProjectionChunks(root, [], nodes, values)
  const graph = buildPbomGraphPublication(root, nodes, [], values, chunks)
  expect(chunks.every(c => !c.text.includes('BOM 图谱实体与关系事实'))).toBe(true)
  expect(graph.entities.filter(e => e.type === '组件')).toHaveLength(2)
  expect(graph.entities.filter(e => e.type === '物料')).toHaveLength(2)
  expect(graph.entities.filter(e => e.type === '特征')).toHaveLength(1)
  expect(graph.entities.find(e => e.type === '特征')?.properties).toMatchObject({ value: 'PT100', ownerNodeKey: 'front' })
  expect(graph.relations.filter(r => r.type === 'HAS_FEATURE')).toHaveLength(1)
  expect(graph.relations.filter(r => r.type === 'CONTAINS').every(r => r.properties?.['quantity'] === 1)).toBe(true)
  expect(graph.entities.every(e => e.chunkIds.every(id => graph.chunkIds.includes(id)))).toBe(true)
  expect(graph.entities.filter(e => e.type === '物料').map(e => e.name)).toEqual(['AUTO-SENSOR', 'AUTO-SENSOR'])
  const material: CatalogMaterialRecord = { id: 'catalog-item', snapshotId: 'catalog', contentHash: 'hash', namespace: 'automotive-test', plant: 'AUTO-PLANT', materialNo: 'AUTO-SENSOR', version: 'R1', name: 'Automotive temperature sensor', unit: 'EA', materialClass: 'sensor', status: 'active', aliases: [], componentRoles: [], features: [], row: 2 }
  const formal = buildPbomGraphPublication(root, nodes, [], values, chunks, new Map([['front', material], ['rear', material]]))
  expect(formal.entities.filter(e => e.type === '物料').every(e => e.name === 'AUTO-SENSOR Automotive temperature sensor')).toBe(true)
})
