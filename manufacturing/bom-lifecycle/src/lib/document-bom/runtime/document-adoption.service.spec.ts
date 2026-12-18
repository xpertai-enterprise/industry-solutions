jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns:string,key:string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { DocumentEngineeringService } from './document-engineering.service'
import { DocumentBomStore, documentPayload, type DocumentTransaction, assertDocumentAuthority } from './document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { PbomRootEntity, SuperBomVersionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { emptySuperBomModel } from '../../domain/super-bom-model'
import { engineeringMatchSchema } from './engineering'
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
function fixture() {
 const ds=new DataSource({type:'postgres',driver:{}}), store=new DocumentBomStore(ds)
 const product=Object.assign(new LifecycleCaseProductEntity(),{id:id(1),caseId:id(2),phase:'features_confirmed',input:{},artifacts:{context:id(3),features:id(4),matchSearch:id(5)},changeIntents:[],blockers:[]})
 const tx:DocumentTransaction={manager:ds.manager,product,caseEntity:Object.assign(new LifecycleCaseEntity(),{id:id(2)}),documentCase:Object.assign(new DocumentBomCaseEntity(),{productsConfirmed:true}),actor:{scope:{tenantId:id(90),organizationId:id(91),userId:id(92)},agentKey:'Agent_BomEngineer',features:['bom_lifecycle.document_engineering'],surface:'view'}}
 const payloads = new Map<string,DocumentBomArtifactEntity>()
 const put=(key:string,payload:unknown)=>payloads.set(key,Object.assign(new DocumentBomArtifactEntity(),{id:key,payload:documentPayload(payload),inputArtifacts:{context:id(3),features:id(4)}}))
 put(id(3),{versionId:id(6),familyId:id(7),version:'1',contentHash:'model',model:emptySuperBomModel()});put(id(4),{observations:[],intents:[],reviewedById:id(92),reviewedAt:'2026-09-11T00:00:00Z'})
 const candidates=[10,11].map(n=>({id:id(n),code:`AUTO-${n}`,version:'R1',score:1,eligible:true,reason:'complete_feature_match',differences:[],comparisons:[{featureKey:'drive',featureName:'汽车驱动配置',order:1,weight:10,required:true,caseValue:'FWD',referenceValue:'FWD',caseUnit:null,referenceUnit:null,status:'matched',sequenceMatched:true,cumulativeScore:1}],snapshot:{rootContentHash:`hash-${n}`,features:[],lines:[{key:`root-${n}`,parentKey:null,materialNo:`AUTO-${n}`,name:'汽车电驱总成',quantity:1,unit:'EA',attributes:{},status:'active',change:'unchanged',materialStatus:'formal'}]}}))
 put(id(5),engineeringMatchSchema.parse({selectedRootId:null,rootContentHash:null,candidates,lines:[],features:[],evaluatedAt:'2026-09-11',algorithm:'family-object-features-v4'}))
 const root=Object.assign(new PbomRootEntity(),{id:id(11),status:'active',contentHash:'hash-11'})
 jest.spyOn(ds.getRepository(SuperBomVersionEntity),'findOne').mockResolvedValue(Object.assign(new SuperBomVersionEntity(),{contentHash:'model'}))
 jest.spyOn(ds.getRepository(PbomRootEntity),'findOne').mockResolvedValue(root)
 jest.spyOn(ds.getRepository(DocumentBomArtifactEntity),'find').mockResolvedValue([])
 jest.spyOn(store,'requireArtifact').mockImplementation(async(_tx,_kind,key)=>payloads.get(key!)!)
 const saved:{kind:string,payload:unknown}[]=[]
 jest.spyOn(store,'artifact').mockImplementation(async(_tx,kind,payload)=>{const key=id(30+saved.length);put(key,payload);saved.push({kind,payload});return payloads.get(key)!})
 jest.spyOn(store,'mutate').mockImplementation(async(_actor,action,input,work)=>{expect(action).toBe('adopt_reference');const receipt=await work(tx);return {caseId:input.caseId,revision:2,caseRevision:2,status:receipt.status??'',blockers:product.blockers}})
 const input={caseId:id(2),productLineId:id(1),searchId:id(5),rootId:id(11),expectedRevision:1,operationId:'adopt-test'}
 return {service:new DocumentEngineeringService(store),tx,input,root,product,saved,payloads}
}
it('adopts the explicitly selected second candidate and produces only a draft assessment',async()=>{
 const f=fixture();await f.service.adoptReference(f.tx.actor,f.input)
 expect(f.saved.map(s=>s.kind)).toEqual(['match','plan'])
 expect(f.saved[0].payload).toMatchObject({selectedRootId:id(11),rootContentHash:'hash-11',lines:[{key:'root-11',materialNo:'AUTO-11'}]})
 expect(f.product.phase).toBe('plan_draft');expect(f.product.artifacts).toMatchObject({matchSearch:id(5),match:id(30),plan:id(31)})
 expect(f.product.artifacts).not.toHaveProperty('bom');expect(f.product.artifacts).not.toHaveProperty('reuse')
})
it.each(['search','features','hash','uncompared','approved'] as const)('rejects stale or unavailable adoption: %s',async reason=>{
 const f=fixture()
 if(reason==='search')f.product.artifacts.matchSearch=id(99)
 if(reason==='features')f.payloads.get(id(5))!.inputArtifacts.features=id(99)
 if(reason==='hash')f.root.contentHash='changed'
 if(reason==='uncompared'){const search=engineeringMatchSchema.parse(f.payloads.get(id(5))!.payload);search.candidates[1].comparisons=[];f.payloads.get(id(5))!.payload=documentPayload(search)}
 if(reason==='approved')f.product.phase='change_approved'
 await expect(f.service.adoptReference(f.tx.actor,f.input)).rejects.toThrow()
 expect(f.saved).toHaveLength(0)
})
it('reserves baseline adoption for the authenticated human view',()=>{
 const f=fixture();expect(()=>assertDocumentAuthority(f.tx.actor,'adopt_reference')).not.toThrow();expect(()=>assertDocumentAuthority({...f.tx.actor,surface:'agent'},'adopt_reference')).toThrow()
})
it.each(['blocked', 'unresolved'] as const)('refuses adoption of a candidate with %s key constraints before writing a draft', async admission => {
 const f=fixture(), search=engineeringMatchSchema.parse(f.payloads.get(id(5))!.payload)
 search.candidates[1].admission=admission
 search.candidates[1].eligible=false
 f.payloads.get(id(5))!.payload=documentPayload(search)
 await expect(f.service.adoptReference(f.tx.actor,f.input)).rejects.toMatchObject({code:'pbom_candidate_unavailable'})
 expect(f.saved).toHaveLength(0)
 expect(f.product.artifacts).not.toHaveProperty('match')
})
