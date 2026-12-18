import { emptySuperBomModel, superBomModelSchema } from './super-bom-model'
import { compareObjectFeatures, summarizeObjectMatch, type ObjectMatchNode } from './pbom-object-comparison'
const model = () => superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{code:'dimension',name:'尺寸'}],
  objectClasses: [{key:'bearing',name:'汽车轴承',revision:1,featureDefinitionRefs:[]},{key:'wheel',name:'轮毂轴承',parentClassId:'bearing',revision:1,featureDefinitionRefs:[]},{key:'drum',name:'制动鼓',revision:1,featureDefinitionRefs:[]}],
  componentRoles: [{key:'front',name:'前轴承',allowedClassRefs:['bearing']},{key:'rear',name:'后轴承',allowedClassRefs:['bearing']}],
  featureDefinitions: ['front','rear','bearing','drum'].map(key => ({key:`${key}.bore`,revision:1,name:`${key}内径`,categoryKey:'dimension',requirementCategoryCode:'dimension',valueType:'number',unit:'mm',purposes:['display']})),
  featureAssignments: ['front','rear','bearing','drum'].map(key => ({key:`${key}.bore`,definitionRef:`${key}.bore`,definitionRevision:1,ownerKind:['front','rear'].includes(key)?'component_role':'object_class',ownerRef:key,required:true})),
  featureUsages:[{key:'front-drum',sourceAssignmentRef:'front.bore',targetOwnerKind:'object_class',targetOwnerRef:'drum',purposes:['selection']}]
})
const nodes: ObjectMatchNode[] = [{nodeKey:'R',name:'汽车动力总成',attributes:{}},{nodeKey:'F',parentNodeKey:'R',name:'前轴承',attributes:{objectClassRef:'wheel',componentRole:'front'}},{nodeKey:'B',parentNodeKey:'R',name:'后轴承',attributes:{objectClassRef:'bearing',componentRole:'rear'}},{nodeKey:'D',parentNodeKey:'R',name:'制动鼓',attributes:{objectClassRef:'drum'}}]
const observations = ['front','rear','bearing','drum'].map(key => ({featureKey:`${key}.bore`,value:key==='drum'?100:35,unit:'mm',evidence:[{sourceId:'source',sourceRevision:'R1',chunkId:'clause',quote:'汽车对象尺寸要求'}]}))
const facts = [{nodeKey:'F',featureKey:'front.bore',featureName:'前轴承内径',normalizedValue:30,unit:'mm'}, {nodeKey:'B',featureKey:'rear.bore',featureName:'后轴承内径',normalizedValue:35,unit:'mm'},{nodeKey:'D',featureKey:'drum.bore',featureName:'制动鼓内径',normalizedValue:100,unit:'mm'}]
it('keeps front/rear values separate and never guesses a class occurrence', () => {
  const rows=compareObjectFeatures(model(),observations,[],nodes,facts,model())
  expect(rows.map(r=>[r.featureKey,r.status,r.nodeKey])).toEqual([['bearing.bore','object_ambiguous',null],['drum.bore','matched','D'],['front.bore','value_mismatch','F'],['rear.bore','matched','B']])
  expect(rows.find(r=>r.featureKey==='front.bore')).toMatchObject({required:false,impacts:['制动鼓'],caseValue:'35',referenceValue:'30',evidence:observations[0].evidence})
  expect(summarizeObjectMatch(rows)).toMatchObject({required:0,matched:2,unresolved:1,changedObjects:2})
})
it('rejects missing or differently owned reference definitions and does not borrow a root value',()=>{
  const changed=model();changed.featureAssignments.find(f=>f.key==='front.bore')!.ownerRef='rear'
  expect(compareObjectFeatures(model(),observations,[],nodes,facts,changed).find(r=>r.featureKey==='front.bore')?.status).toBe('contract_mismatch')
  expect(compareObjectFeatures(model(),observations,[],nodes,facts).every(r=>r.status==='contract_mismatch')).toBe(true)
  const rows=compareObjectFeatures(model(),observations,[{...facts[0],normalizedValue:35}],nodes,[],model())
  expect(rows.find(r=>r.featureKey==='front.bore')?.status).toBe('reference_missing')
})
it('uses class inheritance for one occurrence, reports units and missing objects explicitly',()=>{
  const one=nodes.filter(n=>n.nodeKey!=='B')
  const rows=compareObjectFeatures(model(),observations,[],one,[...facts,{nodeKey:'F',featureKey:'bearing.bore',featureName:'轴承内径',normalizedValue:35,unit:'mm'}].map(v=>v.featureKey==='front.bore'?{...v,unit:'cm'}:v),model())
  expect(rows.find(r=>r.featureKey==='bearing.bore')?.status).toBe('matched')
  expect(rows.find(r=>r.featureKey==='front.bore')?.status).toBe('unit_mismatch')
  expect(rows.find(r=>r.featureKey==='rear.bore')?.status).toBe('object_missing')
})
it('does not compare a mapped component parameter as a shared whole-product input', () => {
  const mapped = model()
  mapped.featureUsages[0].targetParameterKey = 'bearing.bore'
  const rows = compareObjectFeatures(mapped, observations.filter(o => o.featureKey !== 'bearing.bore'), [], nodes, facts, mapped)
  expect(rows.some(r => r.featureKey === 'bearing.bore')).toBe(false)
  expect(rows.find(r => r.featureKey === 'front.bore')?.status).toBe('value_mismatch')
  // An explicitly supplied class-wide requirement remains ambiguous and cannot be silently ignored.
  expect(compareObjectFeatures(mapped, observations, [], nodes, facts, mapped).find(r => r.featureKey === 'bearing.bore')?.status).toBe('object_ambiguous')
})

function terminologyModel() {
  return superBomModelSchema.parse({ ...emptySuperBomModel(),
    terminology: [{ canonicalTerm: '双向', aliases: ['双'] }, { canonicalTerm: '顶部右出线', aliases: ['顶右'] }],
    requirementCategories: [{ code: 'auto', name: '汽车电驱' }],
    componentRoles: [{ key: 'drive', name: '汽车驱动电机', allowedClassRefs: [] }],
    featureDefinitions: ['direction', 'outlet'].map(key => ({ key, revision: 1, name: key, categoryKey: 'auto', requirementCategoryCode: 'auto', valueType: 'string', purposes: ['configuration_input'] })),
    featureAssignments: ['direction', 'outlet'].map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: key === 'direction' ? 'root' : 'component_role', ownerRef: key === 'direction' ? 'root' : 'drive', required: true, matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1 } }))
  })
}

it('uses the bound terminology for root and component comparisons while retaining the original values and evidence', () => {
  const target = terminologyModel(), reference = terminologyModel()
  reference.terminology = []
  const targets = [{ featureKey: 'direction', value: '双向', evidence: observations[0].evidence }, { featureKey: 'outlet', value: '顶右' }]
  const rootValues = [{ featureKey: 'direction', featureName: '汽车电机旋转方向', normalizedValue: '双', referenceEvidence: '双' }]
  const objects = [{ nodeKey: 'motor', name: '汽车驱动电机', attributes: { componentRole: 'drive' } }]
  const nodeValues = [{ nodeKey: 'motor', featureKey: 'outlet', featureName: '汽车电机出线方向', normalizedValue: '顶部右出线' }]
  const before = JSON.stringify({ target, reference, targets, rootValues, objects, nodeValues })
  const rows = compareObjectFeatures(target, targets, rootValues, objects, nodeValues, reference)
  expect(rows.map(r => r.status)).toEqual(['matched', 'matched'])
  expect(rows[0]).toMatchObject({ caseValue: '双向', referenceValue: '双', evidence: targets[0].evidence, referenceEvidence: '双 · root / direction' })
  expect(rows[1]).toMatchObject({ caseValue: '顶右', referenceValue: '顶部右出线' })
  expect(summarizeObjectMatch(rows)).toMatchObject({ matched: 2, requiredMatched: 2, changedObjects: 0 })
  expect(JSON.stringify({ target, reference, targets, rootValues, objects, nodeValues })).toBe(before)
})

it('does not borrow terminology from another reference version or match parts of an unconfigured value', () => {
  const target = terminologyModel(), reference = terminologyModel()
  const candidate = [{ featureKey: 'direction', featureName: '汽车电机旋转方向', normalizedValue: '双' }]
  target.terminology = []
  expect(compareObjectFeatures(target, [{ featureKey: 'direction', value: '双向' }], candidate, [], [], reference)[0].status).toBe('value_mismatch')
  target.terminology = reference.terminology
  expect(compareObjectFeatures(target, [{ featureKey: 'direction', value: '双向制动' }], candidate, [], [], reference)[0].status).toBe('value_mismatch')
})

it('keeps unit, missing-value and definition checks ahead of terminology equivalence', () => {
  const target = terminologyModel(), reference = terminologyModel()
  const targets = [{ featureKey: 'direction', value: '双向', unit: '台' }]
  const candidate = [{ featureKey: 'direction', featureName: '汽车电机旋转方向', normalizedValue: '双' }]
  expect(compareObjectFeatures(target, targets, candidate, [], [], reference)[0].status).toBe('unit_mismatch')
  expect(compareObjectFeatures(target, targets, [], [], [], reference)[0].status).toBe('reference_missing')
  reference.featureDefinitions[0].revision = 2; reference.featureAssignments[0].definitionRevision = 2
  expect(compareObjectFeatures(target, targets, candidate, [], [], reference)[0].status).toBe('contract_mismatch')
})

it('applies configured aliases to multi-selection matching but never normalizes numeric features', () => {
  const target = terminologyModel()
  target.featureDefinitions[0].valueType = 'multi_enum'
  target.featureAssignments[0].matchPolicy.mode = 'set_contains'
  const candidate = [{ featureKey: 'direction', featureName: '汽车电机旋转方向', normalizedValue: ['双', '顺时针'] }]
  expect(compareObjectFeatures(target, [{ featureKey: 'direction', value: ['双向'] }], candidate, [], [], target)[0].status).toBe('matched')
  expect(compareObjectFeatures(target, [{ featureKey: 'direction', value: ['双向', '未配置'] }], candidate, [], [], target)[0].status).toBe('value_mismatch')
  const dimensions = model()
  dimensions.terminology = [{ canonicalTerm: '35', aliases: ['30'] }]
  const rows = compareObjectFeatures(dimensions, observations.map(o => ({ ...o, value: String(o.value) })), [], nodes, facts.map(v => ({ ...v, normalizedValue: String(v.normalizedValue) })), dimensions)
  expect(rows.find(r => r.featureKey === 'front.bore')?.status).toBe('value_mismatch')
})
