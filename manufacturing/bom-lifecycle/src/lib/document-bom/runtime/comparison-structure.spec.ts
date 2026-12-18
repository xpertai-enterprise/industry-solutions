import { occurrenceGraph, structureWindow, addParameterDifferences, componentContextDifferences } from './comparison-structure'
import { comparisonStructurePreview } from '../comparison-preview'
import type { ComparisonStructure } from '../comparison-contracts'

it('bounds relation evidence to the selected occurrence instead of other uses of a material', () => {
  const graph: NonNullable<ComparisonStructure['graph']> = { status: 'available', truncated: false, warnings: [],
    entities: ['front', 'rear', 'material'].map(id => ({ id, name: id, type: 'component' })),
    relations: ['front', 'rear'].map(id => ({ source: id, target: 'material', type: 'uses_material', documentId: id })),
    sources: ['front', 'rear'].map(documentId => ({ documentId, sourceVersion: 'R1', status: 'ready' })),
    evidencePaths: ['front', 'rear'].map(nodeKey => ({ rootId: 'root', nodeKey, entityId: nodeKey, complete: true, relations: 1, warnings: [] })) }
  const selected = occurrenceGraph(graph, { rootId: 'root', nodeKey: 'front' })!
  expect(selected.entities.map(e => e.id)).toEqual(['front', 'material'])
  expect(selected.relations).toHaveLength(1)
  expect(selected.sources.map(s => s.documentId)).toEqual(['front'])
  expect(selected.status).toBe('available')
  expect(occurrenceGraph(graph)).toBeUndefined()
  expect(occurrenceGraph(graph, { rootId: 'root', nodeKey: 'absent' })).toMatchObject({ status: 'degraded', relations: [], entities: [], warnings: ['candidate_graph_not_recorded'] })
})
it('bounds tree windows without losing parent identity or looping through cycles', () => {
  const nodes = comparisonStructurePreview('candidate-1').targetNodes
  expect(structureWindow([...nodes].reverse(),2).map(n => n.key)).toEqual([nodes[0].key,nodes[1].key])
  const cycle = nodes.slice(0,2).map((n,i) => ({...n,parentKey:nodes[1-i].key}))
  expect(structureWindow(cycle,80)).toHaveLength(2)
})
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))

it('shows recorded parameter differences alongside structural mappings without changing scores', () => {
  const data = comparisonStructurePreview('auto-candidate-0'), score = data.structureScore
  addParameterDifferences(data.pairs,[{nodeKey:'front',ownerKind:'structure_node',featureKey:'bore',status:'value_mismatch'},{nodeKey:'front',ownerKind:'structure_node',featureKey:'interface',status:'reference_missing'}],data.candidateNodes)
  expect(data.pairs.find(p=>p.candidate==='front')?.differences).toEqual(['parameter_changed:bore','parameter_unknown:interface'])
  expect(data.structureScore).toBe(score)
})

it('compares sibling roles independently of key order and never labels unknown context as different',()=>{
  const target={ancestorPath:[],siblingRoles:{front:1,rear:1},complete:true}
  expect(componentContextDifferences(target,{...target,siblingRoles:{rear:1,front:1}})).toEqual([])
  expect(componentContextDifferences(target,{...target,siblingRoles:{},complete:false})).toEqual([])
  expect(componentContextDifferences(target,{...target,siblingRoles:{front:2,rear:1}})).toEqual(['structure_changed'])
})
