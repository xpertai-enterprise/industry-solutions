import { decodeSuperBomModelV3,encodeSuperBomModelV3 } from './super-bom-exchange'
import { superBomModelSchema, emptySuperBomModel } from './super-bom-model'
export function automotiveExchangeModel() {
  return superBomModelSchema.parse({...emptySuperBomModel(),
    sourceEvidence:[{id:'engineer',sourceType:'human',evidenceText:'汽车总成设计依据',sourceBlockIds:[]}],
    requirementCategories:[{code:'electrical_performance',name:'电气性能',position:2,evidenceIds:['engineer']}],
    objectClasses:[{key:'rotor',name:'转子总成',revision:2,featureDefinitionRefs:[],evidenceIds:[]}],
    componentRoles:[{key:'traction',name:'牵引驱动',allowedClassRefs:['rotor'],evidenceIds:[]}],
    featureDefinitions:['poles','power','rotor_poles'].map((key,i)=>({key,name:i?'额定功率':'极数',revision:2,categoryKey:'electrical_performance',requirementCategoryCode:'electrical_performance',valueType:'number',purposes:['selection_constraint','display'],aliases:['汽车特征'],valueDomain:{minimum:1,maximum:200,precision:2},evidenceIds:['engineer']})),
    featureAssignments:[{key:'root-poles',definitionRef:'poles',definitionRevision:2,ownerKind:'root',ownerRef:'root',valueConstraint:{minimum:2,maximum:12},matchPolicy:{mode:'numeric_range',weight:4,missingPolicy:'block',requiredForMatch:true},selectionPolicy:{visible:false,priority:10,group:'advanced',widget:'number_range'},evidenceIds:['engineer']},
      {key:'root-power',definitionRef:'power',definitionRevision:2,ownerKind:'root',ownerRef:'root'},
      {key:'rotor-poles',definitionRef:'rotor_poles',definitionRevision:2,ownerKind:'object_class',ownerRef:'rotor'}],
    featureUsages:[{key:'rotor-power',sourceAssignmentRef:'root-power',targetOwnerKind:'object_class',targetOwnerRef:'rotor',purposes:['selection','change_impact'],applicability:{all:[{featureKey:'root-poles',operator:'gte',value:4}]},evidenceIds:['engineer']}]})
}
it('roundtrips every model field, interleaved ownership, typed classifications and external usage without moving values',()=>{
  const model=automotiveExchangeModel(),exchange=encodeSuperBomModelV3(model)
  expect(exchange.schemaVersion).toBe(3);expect(exchange).not.toHaveProperty('featureDefinitions');expect(exchange.features[0].assignments).toHaveLength(1);expect(exchange.features[2].definition.key).toBe('rotor_poles')
  expect(exchange.classifications.map(c=>c.type)).toEqual(['feature_category','object_class','component_role'])
  expect(decodeSuperBomModelV3(exchange)).toEqual(model)
})
it('rejects an old model, dropped ownership order, a mismatched nested owner and a missing usage source',()=>{
  expect(()=>decodeSuperBomModelV3(automotiveExchangeModel())).toThrow()
  const exchange=encodeSuperBomModelV3(automotiveExchangeModel());exchange.assignmentOrder.pop();expect(()=>decodeSuperBomModelV3(exchange)).toThrow('assignment_order')
  const nested=encodeSuperBomModelV3(automotiveExchangeModel());nested.features[0].assignments[0].definitionRef='power';expect(()=>decodeSuperBomModelV3(nested)).toThrow('definition_mismatch')
  const missing=automotiveExchangeModel();missing.featureAssignments=missing.featureAssignments.filter(a=>a.key!=='root-power');expect(()=>superBomModelSchema.parse(missing)).toThrow()
})
it('rejects duplicate relationships, unknown targets, missing evidence and invalid applicability',()=>{
  const model=automotiveExchangeModel();model.featureUsages.push({...model.featureUsages[0],key:'duplicate'});expect(()=>superBomModelSchema.parse(model)).toThrow()
  for(const patch of [{targetOwnerRef:'unknown'},{evidenceIds:['unknown']},{applicability:{all:[{featureKey:'unknown',operator:'exists'}]}}]) expect(()=>superBomModelSchema.parse({...automotiveExchangeModel(),featureUsages:[{...automotiveExchangeModel().featureUsages[0],...patch}]})).toThrow()
})
