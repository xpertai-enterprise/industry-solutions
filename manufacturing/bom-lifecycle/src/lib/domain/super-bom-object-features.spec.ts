import {emptySuperBomModel,superBomModelSchema} from './super-bom-model'
const cls=(key:string,parentClassId?:string)=>({key,name:key,revision:1,parentClassId,featureDefinitionRefs:[],evidenceIds:[]})
const definition=(key:string)=>({key,name:key,revision:1,categoryKey:'dimension',requirementCategoryCode:'dimension',valueType:'number',unit:'mm',purposes:['display'],valueDomain:{minimum:10,maximum:120}})
const assignment=(key:string,definitionRef:string,ownerRef:string)=>({key,definitionRef,definitionRevision:1,ownerKind:'object_class',ownerRef,evidenceIds:[]})
const base=()=>({...emptySuperBomModel(),requirementCategories:[{code:'dimension',name:'尺寸',evidenceIds:[]}],objectClasses:[cls('bearing'),cls('drum')],featureDefinitions:[definition('bearing_inner')],featureAssignments:[assignment('bearing_inner','bearing_inner','bearing')]})
it('rejects one inner-diameter definition owned by both bearing and drum',()=>{
 const parsed=superBomModelSchema.safeParse({...base(),featureAssignments:[...base().featureAssignments,assignment('drum_inner','bearing_inner','drum')]})
 expect(parsed.success).toBe(false)
 if(!parsed.success)expect(parsed.error.issues.some(i=>i.message==='feature_definition_cross_object:bearing_inner')).toBe(true)
})
it('keeps object-specific inner diameters independent with different ranges',()=>{
 const model=superBomModelSchema.parse({...base(),featureDefinitions:[definition('bearing_inner'),{...definition('drum_inner'),valueDomain:{minimum:80,maximum:600}}],featureAssignments:[...base().featureAssignments,assignment('drum_inner','drum_inner','drum')]})
 expect(model.featureDefinitions[0].valueDomain?.maximum).toBe(120)
 expect(model.featureDefinitions[1].valueDomain?.maximum).toBe(600)
})
it('allows explicit subtype constraints and external usage without granting ownership',()=>{
 const model=superBomModelSchema.parse({...base(),objectClasses:[...base().objectClasses,cls('wheel_bearing','bearing')],featureAssignments:[...base().featureAssignments,assignment('wheel_inner','bearing_inner','wheel_bearing')],featureUsages:[{key:'use-bearing',sourceAssignmentRef:'bearing_inner',targetOwnerKind:'object_class',targetOwnerRef:'drum',purposes:['selection'],evidenceIds:[]}]})
 expect(model.featureUsages).toHaveLength(1)
 expect(model.featureDefinitions).toHaveLength(1)
})
