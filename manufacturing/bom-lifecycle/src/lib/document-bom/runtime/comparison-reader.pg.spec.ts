jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { documentBomBlueprint } from '../blueprints'
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DocumentBomStore, documentPayload } from './document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleCaseEntity, PbomRootEntity, PbomNodeEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { automotiveSelectionModel } from './component-selection.fixtures'
import { readCandidateComparison } from './comparison-reader'
import { comparisonMatrixSchema, comparisonStructureSchema, type ComparisonQuery } from '../comparison-contracts'
import { engineeringMatchSchema } from './engineering'
import type { DocumentActor } from './contracts'
import { componentSearchRecordSchema } from './component-change-contracts'

const suite=process.env.BOM_CATALOG_PG==='1'?describe:describe.skip
suite('candidate comparison scoped PostgreSQL reads',()=>{
  let control:DataSource, ds:DataSource, store:DocumentBomStore
  const schema=`bom_compare_${randomUUID().replaceAll('-','')}`, scope={tenantId:randomUUID(),organizationId:randomUUID()}
  const caseId=randomUUID(), productId=randomUUID(), contextId=randomUUID(), featuresId=randomUUID(), searchId=randomUUID(), componentId=randomUUID(), rootId=randomUUID()
  const actor:DocumentActor={scope,agentKey:'Agent_BomEngineer',surface:'view',features:[]}
  const query:ComparisonQuery={caseId,productLineId:productId,mode:'reference'}
  const model=automotiveSelectionModel()
  beforeAll(async()=>{
    const platform=process.env.BOM_PLATFORM_DIR!, require=createRequire(resolve(platform,'package.json')), env=require('dotenv').parse(readFileSync(resolve(platform,'.env')))
    const options={type:'postgres' as const,driver:require('pg'),host:env.DB_HOST,port:Number(env.DB_PORT),username:env.DB_USER,password:env.DB_PASS,database:env.DB_NAME}
    control=await new DataSource(options).initialize();await control.query(`CREATE SCHEMA "${schema}"`)
    ds=await new DataSource({...options,schema,entities:[LifecycleCaseEntity,DocumentBomCaseEntity,LifecycleCaseProductEntity,DocumentBomArtifactEntity,PbomRootEntity,PbomNodeEntity],synchronize:true}).initialize();store=new DocumentBomStore(ds)
    await ds.getRepository(LifecycleCaseEntity).save({...scopedColumns(scope),id:caseId,caseNo:'AUTO-COMPARE',title:'汽车候选对比测试',flowTemplateKey:documentBomBlueprint('contract').templateKey,flowTemplateVersion:documentBomBlueprint('contract').version})
    await ds.getRepository(DocumentBomCaseEntity).save({...scopedColumns(scope),caseId,kind:'contract'})
    await ds.getRepository(LifecycleCaseProductEntity).save({...scopedColumns(scope),id:productId,caseId,lineNo:'1',input:{lineNo:'1',name:'汽车驱动电机',model:'AUTO',orderQuantity:1,unit:'SET',sourceReferences:[]},artifacts:{context:contextId,features:featuresId,matchSearch:searchId,match:searchId}})
    await ds.getRepository(PbomRootEntity).save({...scopedColumns(scope),id:rootId,rootExternalKey:'AUTO',itemNumber:'AUTO-MOTOR',name:'汽车驱动电机',productFamily:'AUTO',superBomFamilyId:randomUUID(),superBomVersionId:randomUUID(),superBomVersion:'R1',superBomContentHash:'model',sourceType:'agent',sourceSystem:'test',contentHash:'pbom-v1',importedAt:new Date()})
    const line=(key:string,parentKey:string|null)=>({key,parentKey,materialNo:parentKey?'AUTO-SAME':'AUTO-MOTOR',name:key,quantity:1,unit:'EA',attributes:{componentRole:key,superBomNodeKey:key,objectClassRef:parentKey?'bearing':'assembly'},status:'active',change:'unchanged',materialStatus:'formal'})
    const match=engineeringMatchSchema.parse({selectedRootId:rootId,rootContentHash:'pbom-v1',candidates:[{id:rootId,code:'AUTO-MOTOR',version:'R1',score:.8,eligible:true,admission:'passed',differences:[],reason:'test',snapshot:{rootContentHash:'pbom-v1',lines:[line('root',null),line('front','root'),line('rear','root')],features:[]},structureComparison:{version:'pbom-structure-v1',status:'evaluated',score:90,targets:3,aligned:3,missing:0,extra:0,unknown:0,relationshipChanges:0,quantityChanges:0,fullMatch:true,mappings:['root','front','rear'].map(key=>({target:key,candidate:key,status:'aligned',differences:[]})),detailsTruncated:false,warnings:[]}}],lines:[line('root',null),line('front','root'),line('rear','root')],features:[],evaluatedAt:'2026-09-18',algorithm:'family-feature-structure-v1'})
    const artifact=(id:string,kind:DocumentBomArtifactEntity['kind'],payload:DocumentBomArtifactEntity['payload'])=>({...scopedColumns(scope),id,caseId,productLineId:productId,kind,revision:1,payload,contentHash:id,inputArtifacts:{context:contextId,features:featuresId,match:searchId}})
    const component=componentSearchRecordSchema.parse({schemaVersion:2,request:{featureKeys:['front-request'],search:'bearing',targetNodeKey:'front'},matchId:searchId,featuresId,requirements:{bore:10},candidates:[{id:'catalog-only',materialNo:'AUTO-10',name:'汽车正式轴承',unit:'EA',source:'material_master',attributes:{bore:10,bore_unit:'mm'},checks:[{key:'bore',expected:10,actual:10,unit:'mm',status:'matched'}],status:'compatible'}],catalogStatus:'available',truncated:false,searchedAt:'2026-09-18',constraints:[{key:'bore',value:10,unit:'mm',source:'requirement',sourceRef:'front-request',required:true}],originalComponent:{nodeKey:'front',materialNo:'AUTO-SAME',name:'汽车前端轴承',quantity:1,unit:'EA',attributes:{bore:8,bore_unit:'mm'}}})
    await ds.getRepository(DocumentBomArtifactEntity).save([
      artifact(contextId,'context',documentPayload({versionId:randomUUID(),familyId:randomUUID(),version:'R1',contentHash:'model',model})),
      artifact(featuresId,'features',documentPayload({observations:[{featureKey:'front-request',value:10,unit:'mm',confidence:1,evidence:[{sourceId:randomUUID(),sourceRevision:'R1',chunkId:'auto',quote:'汽车前端内径 10 mm'}]}],intents:[],reviewedById:randomUUID(),reviewedAt:'2026-09-18'})),
      artifact(searchId,'match_search',documentPayload(match)),artifact(componentId,'component_search',documentPayload(component))])
  },30000)
  afterAll(async()=>{if(ds?.isInitialized)await ds.destroy();if(control?.isInitialized){await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await control.destroy()}})
  it('projects frozen definitions and preserves same-code front/rear occurrences',async()=>{
    const matrix=comparisonMatrixSchema.parse(await readCandidateComparison(store,undefined,actor,'contract',query,1))
    expect(matrix.columns).toHaveLength(2);expect(matrix.rows[0].featureScore).toBe(80)
    const graph=comparisonStructureSchema.parse(await readCandidateComparison(store,undefined,actor,'contract',query,1,rootId))
    expect(graph.candidateNodes.filter(n=>n.materialNo==='AUTO-SAME').map(n=>n.key)).toEqual(['front','rear'])
    expect(graph.pairs.filter(p=>p.status==='aligned')).toHaveLength(3)
  })
  it('marks changed PBOM versions while retaining the immutable saved reference',async()=>{
    await ds.getRepository(PbomRootEntity).update(rootId,{contentHash:'pbom-v2'})
    const result=comparisonStructureSchema.parse(await readCandidateComparison(store,undefined,actor,'contract',query,1,rootId))
    expect(result.stale).toBe(true);expect(result.candidateNodes).toHaveLength(3)
  })
  it('does not fabricate an occurrence or score for catalog-only materials',async()=>{
    const result=comparisonStructureSchema.parse(await readCandidateComparison(store,undefined,actor,'contract',{...query,mode:'component',searchId:componentId},1,'catalog-only'))
    expect(result.candidateNodes).toEqual([]);expect(result.structureScore).toBeNull();expect(result.warnings).toContain('structure_unavailable')
    const matrix=comparisonMatrixSchema.parse(await readCandidateComparison(store,undefined,actor,'contract',{...query,mode:'component',searchId:componentId},1))
    expect(matrix.baseline?.cells['bore:0'].status).toBe('blocked')
  })
  it('rejects foreign organizations, product/Case mismatches and invented candidates',async()=>{
    await expect(readCandidateComparison(store,undefined,{...actor,scope:{...scope,organizationId:randomUUID()}},'contract',query,1)).rejects.toThrow()
    await expect(readCandidateComparison(store,undefined,actor,'contract',{...query,productLineId:randomUUID()},1)).rejects.toThrow()
    await expect(readCandidateComparison(store,undefined,actor,'technical_notice',query,1)).rejects.toThrow()
    await expect(readCandidateComparison(store,undefined,actor,'contract',query,1,'invented')).rejects.toMatchObject({code:'comparison_candidate_missing'})
    await expect(readCandidateComparison(store,undefined,actor,'contract',{...query,mode:'component',searchId:featuresId},1)).rejects.toMatchObject({code:'comparison_source_invalid'})
  })
})
