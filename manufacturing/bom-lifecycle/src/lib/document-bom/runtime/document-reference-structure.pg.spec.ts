jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PbomRootEntity, PbomNodeEntity, PbomNodeFeatureEntity, PbomFeatureValueEntity, SuperBomVersionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { searchDocumentReferences } from './document-match-search'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { documentPayload, type DocumentTransaction } from './document-bom.store'
import { assessDocumentReference } from './reference-assessment'

const suite = process.env.BOM_CATALOG_PG === '1' ? describe : describe.skip
suite('whole PBOM structural matching in PostgreSQL', () => {
  let ds: DataSource, control: DataSource, best: PbomRootEntity
  const schema = `bom_reference_${randomUUID().replaceAll('-', '')}`, familyId = randomUUID(), versionId = randomUUID()
  const scope = { tenantId: randomUUID(), organizationId: randomUUID() }
  const model = parseSuperBomModel(superBomFixture({ rules: [], requirementCategories: [{code:'auto',name:'Automotive'}],
    features: [{key:'platform',name:'Platform',categoryKey:'auto',requirementCategoryCode:'auto',purposes:['configuration_input'],valueType:'string',required:true,matchPolicy:{mode:'exact',requiredForMatch:true,weight:1}},
      {key:'finish',name:'Finish',categoryKey:'auto',requirementCategoryCode:'auto',purposes:['configuration_input'],valueType:'string',matchPolicy:{mode:'exact',weight:1}}],
    objectClasses:[{key:'drive',name:'Drive',revision:1,featureDefinitionRefs:[]},{key:'bearing',name:'Bearing',revision:1,featureDefinitionRefs:[]}],
    nodes:[{nodeKey:'root',description:'Drive',objectClassRef:'drive',unit:'PC'},{nodeKey:'front',parentNodeKey:'root',description:'Bearing',objectClassRef:'bearing',unit:'PC'}] }))
  const observations = [{ featureKey:'platform',value:'AUTO',confidence:1,evidence:[] },{ featureKey:'finish',value:'requested',confidence:1,evidence:[] }]
  const transaction = (): DocumentTransaction => ({ manager:ds.manager,actor:{scope,agentKey:'Agent_BomEngineer',surface:'view',features:[]},product:new LifecycleCaseProductEntity(),caseEntity:new LifecycleCaseEntity(),documentCase:new DocumentBomCaseEntity() })
  beforeAll(async () => {
    const platform=process.env.BOM_PLATFORM_DIR!, require=createRequire(resolve(platform,'package.json'))
    const env=require('dotenv').parse(readFileSync(resolve(platform,'.env')))
    const options={type:'postgres' as const,driver:require('pg'),host:env.DB_HOST,port:Number(env.DB_PORT),username:env.DB_USER,password:env.DB_PASS,database:env.DB_NAME}
    control=await new DataSource(options).initialize(); await control.query(`CREATE SCHEMA "${schema}"`)
    ds=await new DataSource({...options,schema,entities:[PbomRootEntity,PbomNodeEntity,PbomNodeFeatureEntity,PbomFeatureValueEntity,SuperBomVersionEntity],synchronize:true}).initialize()
    await ds.getRepository(SuperBomVersionEntity).save({ ...scopedColumns(scope),id:versionId,familyId,version:'R1',status:'published',model:documentPayload(model),contentHash:'model' })
    for(let i=0;i<13;i++) {
      const root=await ds.getRepository(PbomRootEntity).save(ds.getRepository(PbomRootEntity).create({...scopedColumns(scope),rootExternalKey:`AUTO-${i}`,itemNumber:`AUTO-${String(i).padStart(2,'0')}`,name:'Automotive drive',productFamily:'AUTO',sourceType:'agent',sourceSystem:'neutral-test',superBomFamilyId:familyId,superBomVersionId:versionId,superBomVersion:'R1',superBomContentHash:'model',contentHash:`hash-${i}`,importedAt:new Date()}))
      if(i===11) best=root
      await ds.getRepository(PbomFeatureValueEntity).save(['platform','finish'].map(key=>ds.getRepository(PbomFeatureValueEntity).create({...scopedColumns(scope),rootId:root.id,featureKey:key,featureName:key,normalizedValue:key==='platform'?(i===12?'OTHER':'AUTO'):(i===11?'different':'requested')})))
      const keys=i<11?['root','front','extra']:['root','front']
      await ds.getRepository(PbomNodeEntity).save(keys.map((key,j)=>ds.getRepository(PbomNodeEntity).create({...scopedColumns(scope),rootId:root.id,nodeKey:key,parentNodeKey:j?'root':null,level:j?1:0,itemNumber:j?'AUTO-BEARING':root.itemNumber,name:'Automotive component',quantity:1,unit:'PC',attributes:{superBomNodeKey:key,objectClassRef:j?'bearing':'drive'}})))
    }
  },30000)
  afterAll(async()=>{if(ds?.isInitialized)await ds.destroy();if(control?.isInitialized){await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await control.destroy()}})
  it('scores all 13 references before top ten and refuses a perfect structure with wrong mandatory features',async()=>{
    const search=await searchDocumentReferences(transaction(),{familyId},model,observations)
    expect(search.candidates).toHaveLength(10)
    expect(search.candidates[0]).toMatchObject({id:best.id,eligible:true,score:0.5,structureComparison:{score:100,fullMatch:true}})
    expect(search.retrieval).toMatchObject({complete:true,scanned:13,qualified:12,blocked:1,returned:10})
    const blocked=await searchDocumentReferences(transaction(),{familyId},model,observations,{itemNumber:'AUTO-12'})
    expect(assessDocumentReference(blocked.candidates[0])).toEqual({state:'unavailable',reason:'required_constraint_conflict'})
  })
  it('admits a missing required PBOM value for review without match credit and retains organization and version scope',async()=>{
    await ds.getRepository(PbomFeatureValueEntity).delete({rootId:best.id,featureKey:'platform'})
    const search=await searchDocumentReferences(transaction(),{familyId},model,observations,{itemNumber:best.itemNumber})
    const candidate = search.candidates[0]
    expect(candidate).toMatchObject({ admission: 'passed', eligible: true, score: 0,
      objectSummary: { required: 1, requiredMatched: 0, unresolved: 1 } })
    expect(candidate.objectComparisons?.find(row => row.featureKey === 'platform'))
      .toMatchObject({ status: 'reference_missing', referenceValue: null, required: true })
    expect(assessDocumentReference(candidate)).toEqual({ state: 'changes', reason: 'differences_require_review' })
    const other=transaction();other.actor.scope={...scope,organizationId:randomUUID()}
    expect((await searchDocumentReferences(other,{familyId},model,observations)).candidates).toHaveLength(0)
    expect((await searchDocumentReferences(transaction(),{familyId},model,observations,{itemNumber:best.itemNumber,version:'missing'})).candidates).toHaveLength(0)
  })
  it('rejects a changed source manifest before saving search results',async()=>{
    const repo=ds.getRepository(PbomRootEntity),read=repo.find.bind(repo);let calls=0
    const spy=jest.spyOn(repo,'find').mockImplementation(async options=>{const roots=await read(options);if(++calls===2)roots[0].revision++;return roots})
    try{await expect(searchDocumentReferences(transaction(),{familyId},model,observations)).rejects.toMatchObject({code:'pbom_search_stale'})}finally{spy.mockRestore()}
  })
})
