jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { PbomNodeEntity, PbomRootEntity } from '../../../infrastructure/entities'
import { pbomGraphFacts } from './pbom-graph-projection'

const root = Object.assign(new PbomRootEntity(), { id: 'auto-revision-1', itemNumber: 'AUTO-MOTOR', rootExternalKey: 'AUTO-MOTOR:DESIGN-1', name: '汽车驱动电机', revision: 1, version: 'DESIGN-1', sourceSystem: 'workbook' })
const rootNode = Object.assign(new PbomNodeEntity(), { nodeKey: 'root', itemNumber: root.itemNumber, name: root.name, attributes: { sourcePlant: 'AUTO-PLANT' } })
const component = (key: string) => Object.assign(new PbomNodeEntity(), { nodeKey: key, parentNodeKey: 'root', itemNumber: 'AUTO-SENSOR', name: '汽车温度传感器', quantity: 2, unit: 'EA' })

it('uses codes as names and keys, retains assembly quantities, and separates occurrences from material identity', () => {
  const front = pbomGraphFacts(root, rootNode, component('front'), rootNode)
  const rear = pbomGraphFacts(root, rootNode, component('rear'), rootNode)
  expect(front.entities.map(e => e.type)).toEqual(['BOM', 'Root', '组件', '物料'])
  expect(front.entities[2]).toMatchObject({ name: expect.stringContaining('AUTO-SENSOR'), nodeKey: 'AUTO-SENSOR' })
  expect(front.entities[2].identifier).not.toEqual(rear.entities[2].identifier)
  expect(front.entities[3].identifier).not.toEqual(rear.entities[3].identifier)
  expect(front.relations[1]).toMatchObject({ type: 'CONTAINS', quantity: 2, unit: 'EA' })
  expect(front.relations[2]).toMatchObject({ type: 'USES_MATERIAL' })
})
it('links occurrences only when governed material identity and version are explicit', () => {
  const a = Object.assign(component('front'), { attributes: { materialNamespace: 'automotive-test', materialVersion: 'R1' } })
  const b = Object.assign(component('rear'), { attributes: { materialNamespace: 'automotive-test', materialVersion: 'R1' } })
  expect(pbomGraphFacts(root, rootNode, a, rootNode).entities[3].identifier).toEqual(pbomGraphFacts(root, rootNode, b, rootNode).entities[3].identifier)
  b.attributes['materialVersion'] = 'R2'
  expect(pbomGraphFacts(root, rootNode, a, rootNode).entities[3].identifier).not.toEqual(pbomGraphFacts(root, rootNode, b, rootNode).entities[3].identifier)
})
it('separates revisions and preserves nested parent components', () => {
  const parent = component('assembly'), child = Object.assign(component('nested'), { parentNodeKey: 'assembly' })
  const graph = pbomGraphFacts(root, rootNode, child, parent)
  expect(graph.entities[2]).toMatchObject({ type: '组件', scope: expect.stringContaining('assembly') })
  expect(graph.relations[1].source).toEqual(graph.entities[2].identifier)
  const next = pbomGraphFacts(Object.assign(new PbomRootEntity(), root, { id: 'auto-revision-2', revision: 2 }), rootNode, child, parent)
  expect(graph.entities[0].identifier).not.toEqual(next.entities[0].identifier)
})
