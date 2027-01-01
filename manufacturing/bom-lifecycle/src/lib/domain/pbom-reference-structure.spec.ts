import { buildStructureTarget, type QuantityStructureNode } from './bom-structure-target'
import { emptySuperBomModel, superBomNodeSchema, superBomRuleSchema, superBomFeatureUsageSchema } from './super-bom-model'
import { compareReferenceStructure, compareReferenceCandidates, referenceAdmission } from './pbom-reference-structure'
import { objectMatchSummarySchema, objectComparisonSchema } from './pbom-object-comparison'

const node = (nodeKey: string, parentNodeKey?: string, role = nodeKey): QuantityStructureNode => ({ nodeKey, parentNodeKey, quantity: 1, unit: 'PC', attributes: { objectClassRef: parentNodeKey ? 'bearing' : 'drive', componentRole: role } })
const targets = [node('root'), node('front','root'), node('rear','root')]
const copy = () => structuredClone(targets)
const compare = (nodes: QuantityStructureNode[]) => compareReferenceStructure(targets, nodes, 'AUTO')

it('aligns identical automotive structures and retains occurrence identity despite a shared material', () => {
  expect(compare(copy())).toMatchObject({ aligned: 3, fullMatch: true, score: 100, unknown: 0 })
})
it('uses engineering structure when instance keys and material numbers differ', () => {
  const nodes = targets.map(n => ({ ...n, nodeKey: `copy-${n.nodeKey}`, parentNodeKey: n.parentNodeKey ? `copy-${n.parentNodeKey}` : undefined }))
  expect(compare(nodes)).toMatchObject({ aligned: 3, fullMatch: true })
})
it('never uses one occurrence to satisfy two target positions', () => {
  const sameRoles = [node('root'), node('left','root','bearing'), node('right','root','bearing')]
  const s = compareReferenceStructure(sameRoles, [node('root'),node('one','root','bearing')], 'AUTO')
  expect(s).toMatchObject({ aligned: 1, unknown: 2, fullMatch: false })
  expect(s.mappings.filter(m => m.candidate === 'one')).toHaveLength(0)
})
it('does not let fallback correspondence steal an explicitly mapped occurrence', () => {
  const s = compareReferenceStructure([node('root'),node('a','root','bearing'),node('b','root','bearing')], [node('root'),node('b','root','bearing')], 'AUTO')
  expect(s.mappings.find(m => m.target === 'b')?.candidate).toBe('b')
  expect(s.mappings.find(m => m.target === 'a')?.candidate).toBeNull()
})
it('detects quantity and parent differences despite explicit model node mapping', () => {
  const nodes = copy(); nodes[1].quantity = 2; nodes[2].parentNodeKey = 'front'
  expect(compare(nodes)).toMatchObject({ fullMatch: false, quantityChanges: 1, relationshipChanges: 1 })
})
it('does not infer unknown units or use a name as a role', () => {
  const nodes = copy(); nodes[1].unit = 'mystery'; nodes[2].attributes = { name: 'rear' }
  expect(compare(nodes)).toMatchObject({ fullMatch: false, unknown: 2 })
})
it('converts controlled units without inventing an engineering tolerance', () => {
  const target = node('root'); target.quantity = 1000; target.unit = 'mm'
  const candidate = node('root'); candidate.quantity = 1; candidate.unit = 'm'
  expect(compareReferenceStructure([target],[candidate],'AUTO').fullMatch).toBe(true)
  candidate.quantity = 1.0001
  expect(compareReferenceStructure([target],[candidate],'AUTO').quantityChanges).toBe(1)
})
it('keeps empty or cyclic target structures unresolved', () => {
  expect(compareReferenceStructure([],copy(),'AUTO')).toMatchObject({ status: 'unavailable', fullMatch: false, score: null })
  const cyclic = [node('root','root')]
  expect(compareReferenceStructure(cyclic,cyclic,'AUTO')).toMatchObject({ fullMatch: false, unknown: 1 })
})
it('reports partial sibling topology as a difference, never a full match', () => {
  const nodes = copy(); nodes.push(node('sensor','root'))
  expect(compare(nodes)).toMatchObject({ extra: 1, fullMatch: false })
})
it('allows a missing reference for review while rejecting a conflicting required value', () => {
  const row = objectComparisonSchema.parse({ featureKey:'platform',featureName:'platform',definitionRef:'platform',objectKey:'root',objectName:'drive',ownerKind:'root',ownerRef:'root',nodeKey:null,parentNodeKey:null,mappingCandidates:[],status:'value_mismatch',caseValue:'A',referenceValue:'B',caseUnit:null,referenceUnit:null,required:true,weight:1,mode:'exact',impacts:[],evidence:[],referenceEvidence:null })
  expect(referenceAdmission([row])).toBe('blocked')
  expect(referenceAdmission([{...row,status:'reference_missing'}])).toBe('passed')
  expect(referenceAdmission([{...row,required:false}])).toBe('passed')
})
it('ranks all qualified structures before limiting and keeps full feature and structure matches first', () => {
  const summary = (score: number) => objectMatchSummarySchema.parse({ compared: 2,matched:score===1?2:1,required:1,requiredMatched:1,unresolved:0,changedObjects:1,totalObjects:1,satisfiedObjects:0,score })
  const weak = [...copy(),node('extra','root')]
  const candidates = Array.from({length:12},(_,i) => ({ id:`id-${i}`,code:`AUTO-${i}`,version:'1',eligible:true,admission:'passed' as const,objectSummary:summary(i===11?0.5:0.9),structureComparison:compare(i===11?copy():weak) }))
  expect([...candidates].sort(compareReferenceCandidates).slice(0,10)[0].id).toBe('id-11')
  candidates[0].objectSummary=summary(1); candidates[0].structureComparison=compare(copy())
  expect([...candidates].sort(compareReferenceCandidates)[0].id).toBe('id-0')
  const blocked = {...candidates[0],id:'blocked',eligible:false,admission:'blocked' as const}
  expect([blocked,...candidates].sort(compareReferenceCandidates).at(-1)?.id).toBe('blocked')
})
it('evaluates explicit include/exclude rules and keeps unknown conditions out of the target', () => {
  const model = emptySuperBomModel()
  model.nodes = ['root','front','rear'].map((key,i) => superBomNodeSchema.parse({ nodeKey:key,description:key,parentNodeKey:i?'root':undefined }))
  model.rules = [superBomRuleSchema.parse({code:'rear',name:'rear',targetNodeKey:'rear',action:'exclude',condition:{all:[{featureKey:'rear',operator:'eq',value:false}]}})]
  expect(buildStructureTarget(model,[{featureKey:'rear',value:false}]).nodes.map(n=>n.nodeKey)).toEqual(['root','front'])
  expect(buildStructureTarget(model,[])).toMatchObject({ unknownNodes:1,warnings:['rule_unresolved:rear'] })
  model.rules[0].condition={ featureKey:'rear' }
  expect(buildStructureTarget(model,[{featureKey:'rear',value:false}]).unknownNodes).toBe(1)
})
it('uses parent quantity for per-product demand and ignores order quantity', () => {
  const model=emptySuperBomModel()
  model.nodes=[superBomNodeSchema.parse({nodeKey:'root',description:'drive',quantity:2}),superBomNodeSchema.parse({nodeKey:'bearing',parentNodeKey:'root',description:'bearing'})]
  model.featureUsages=[superBomFeatureUsageSchema.parse({key:'count',sourceAssignmentRef:'count',targetOwnerKind:'structure_node',targetOwnerRef:'bearing',quantitySemantics:'per_product',purposes:['selection']})]
  expect(buildStructureTarget(model,[{featureKey:'count',value:6,unit:'PC'},{featureKey:'order_quantity',value:100}]).nodes[1].quantity).toBe(3)
})
