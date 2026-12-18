import { automotiveSelectionModel } from './component-selection.fixtures'
import { componentColumns, componentRow, originalRow, referenceColumns, referenceRow } from './comparison-matrix'
import { componentSearchRecordSchema, type ComponentSearchResult } from './component-change-contracts'
import { evaluateSelectionCandidate } from './component-selection.service'
import { engineeringMatchSchema } from './engineering'
import { comparisonMatrixSchema } from '../comparison-contracts'
import { comparisonPreview } from '../comparison-preview'
import { objectComparisonSchema, summarizeObjectMatch } from '../../domain/pbom-object-comparison'

const id='00000000-0000-4000-8000-000000000001'
const record = (): ComponentSearchResult => ({...componentSearchRecordSchema.parse({request:{featureKeys:['front-request'],search:'bearing'},matchId:id,featuresId:id,requirements:{bore:10},candidates:[],catalogStatus:'available',truncated:false,searchedAt:'2026-09-18',
  constraints:[{key:'bore',value:10,unit:'mm',operator:'equals',source:'requirement',sourceRef:'front-request',required:true}],
  originalComponent:{nodeKey:'front',materialNo:'AUTO-OLD',name:'汽车前端轴承',quantity:1,unit:'EA',attributes:{bore:8,bore_unit:'mm'}}}),id})

it('uses explicit feature mapping and preserves actual units after controlled conversion',()=>{
  const search=record(), columns=componentColumns(automotiveSelectionModel(),search)
  expect(columns[0]).toMatchObject({name:'Bore diameter',target:'10',unit:'mm',required:true})
  const candidate=evaluateSelectionCandidate({id:'formal',materialNo:'AUTO-10',name:'汽车前端轴承',source:'material_master',unit:'EA',attributes:{bore:1,bore_unit:'cm'}},search.constraints!)
  expect(componentRow(candidate,search,columns)).toMatchObject({admission:'passed',featureScore:100,structureScore:null,cells:{'bore:0':{value:'1',unit:'cm',status:'matched'}}})
  expect(originalRow(search,columns)).toMatchObject({admission:'blocked',cells:{'bore:0':{value:'8',status:'blocked'}}})
})
it('keeps missing parameters unknown and never fabricates a score or graph',()=>{
  const search=record(), columns=componentColumns(automotiveSelectionModel(),search)
  const candidate=evaluateSelectionCandidate({id:'formal',materialNo:'AUTO-UNKNOWN',name:'汽车轴承',source:'material_master',unit:'EA',attributes:{}},search.constraints!)
  expect(componentRow(candidate,search,columns)).toMatchObject({admission:'unresolved',featureScore:null,structureScore:null,hasStructure:false,cells:{'bore:0':{value:null,status:'unknown'}}})
})
it('keeps every frozen definition visible without turning omitted comparisons into matches',()=>{
  const columns=referenceColumns(automotiveSelectionModel(),[])
  expect(columns.map(c=>c.key)).toEqual(['bore','front-request'])
  const candidate=engineeringMatchSchema.shape.candidates.element.parse({id,code:'AUTO-MOTOR',version:'R1',score:.7,eligible:true,differences:[],reason:'legacy'})
  const row=referenceRow(candidate,columns)
  expect(row.featureScore).toBe(70)
  expect(row.cells.bore.status).toBe('unassessed')
  expect(row.structureScore).toBeNull()
})
it('validates both paged preview adapters through the production DTO',()=>{
  for(const mode of ['reference','component'] as const) {
    expect(comparisonMatrixSchema.parse(comparisonPreview(mode,1)).rows).toHaveLength(20)
    expect(comparisonMatrixSchema.parse(comparisonPreview(mode,2)).rows).toHaveLength(3)
  }
})
it('exposes core coverage, known differences and unknowns without claiming unassessed structure matches', () => {
  const comparison = objectComparisonSchema.parse({ featureKey: 'power', featureName: '汽车驱动功率', definitionRef: 'power',
    objectKey: 'root', objectName: '汽车电机', ownerKind: 'root', ownerRef: 'root', nodeKey: null, parentNodeKey: null,
    mappingCandidates: [], status: 'reference_missing', caseValue: '80', referenceValue: null, caseUnit: 'kW', referenceUnit: null,
    required: false, priority: 'core', weight: 1, mode: 'exact', impacts: [], evidence: [], referenceEvidence: null })
  const candidate = engineeringMatchSchema.shape.candidates.element.parse({ id, code: 'AUTO-MOTOR', version: 'R1', score: 0,
    eligible: false, admission: 'unresolved', differences: [], reason: 'reference_data_unresolved', objectComparisons: [comparison], objectSummary: summarizeObjectMatch([comparison]) })
  const row = referenceRow(candidate, [{ key: 'power', name: '汽车驱动功率', group: '整机', required: false, priority: 'core', target: '80', unit: 'kW', source: '' }])
  expect(row).toMatchObject({ admission: 'unresolved', structureScore: null, referenceSummary: { matched: 0, mismatched: 0, unresolved: 1, core: { compared: 1, matched: 0, unresolved: 1 } }, cells: { power: { status: 'unknown' } } })
})
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))

it('never reuses an ambiguous check for a different requirement on the same parameter',()=>{
  const search=record()
  search.constraints!.push({...search.constraints![0],value:12,source:'agent_evidence',sourceRef:'second-requirement'})
  const candidate=evaluateSelectionCandidate({id:'formal',materialNo:'AUTO-10',name:'汽车前端轴承',source:'material_master',unit:'EA',attributes:{bore:10,bore_unit:'mm'}},search.constraints!)
  const columns=componentColumns(automotiveSelectionModel(),search)
  expect(componentRow(candidate,search,columns).cells['bore:1'].status).toBe('blocked')
  candidate.checks=candidate.checks.map(c=>({...c,source:undefined,sourceRef:undefined}))
  expect(componentRow(candidate,search,columns).cells['bore:1'].status).toBe('unassessed')
})
