import { createRequire } from 'node:module'
import baseConfig from './matching-assessment.preview.config.mjs'
const require = createRequire(import.meta.url)
const { comparisonPreview, comparisonStructurePreview } = require('../../../../dist/lib/document-bom/comparison-preview.js')
const { componentChangeRecordSchema } = require('../../../../dist/lib/document-bom/runtime/component-change-contracts.js')
const config = baseConfig
const original = config.handleRequest
const product = config.state.item.products[0], runtime = config.state.runtime.products[0]
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const evidence = [{sourceId:id(20),sourceRevision:'R1',chunkId:'auto-front-bore',quote:'汽车前端轴承内径从 8 mm 调整为 10 mm。'}]
product.referenceTree = [
  {key:'root',parentKey:null,name:{zh_Hans:'汽车驱动电机',en_US:'Automotive motor'},materialNo:'AUTO-MOTOR-001',quantity:1,unit:'SET',change:'unchanged'},
  {key:'front',parentKey:'root',name:{zh_Hans:'前端轮毂轴承',en_US:'Front bearing'},materialNo:'AUTO-B-008',quantity:2,unit:'EA',change:'unchanged'}
]
const { projectPlanOperation } = require('../../../../dist/lib/document-bom/runtime/plan-view.js')
product.operations = [projectPlanOperation({id:'component:front',type:'replace_component',targetNodeKey:'front',materialNo:'AUTO-B-010',materialName:'汽车前端轴承',oldValue:'AUTO-B-008',newValue:'AUTO-B-010',status:'pending',origin:'explicit_clause',featureKey:'front-bore',evidence})]
runtime.componentChanges = [componentChangeRecordSchema.parse({schemaVersion:2,id:'front',title:'前端轴承替换',searchId:id(1),matchId:id(2),featuresId:id(3),type:'replace_component',targetNodeKey:'front',materialName:'汽车前端轴承',quantity:2,unit:'EA',baseline:'verified_present',rationale:'根据合同明确内径要求检查正式物料与原组件。',unresolved:[],evidence,featureKeys:['front-bore'],requirements:{bore:10},catalogStatus:'available',createdAt:'2026-09-18T00:00:00Z',constraints:[{key:'bore',value:10,unit:'mm',source:'requirement',sourceRef:'front-bore',required:true}],originalComponent:{nodeKey:'front',materialNo:'AUTO-B-008',name:'前端轮毂轴承',quantity:2,unit:'EA',attributes:{bore:8,bore_unit:'mm'}}})]
config.title = '候选特征与结构对照 · 中性汽车样本'
config.state.comparisonRequests = []
config.state.failNextComparison = process.env.BOM_COMPARISON_FAIL_ONCE === '1'
config.handleRequest = async (message,context) => {
  const parameters = message.query?.parameters
  if(message.type==='requestData' && ['candidate_comparison','candidate_structure'].includes(parameters?.table)) {
    if (context.state.failNextComparison) { context.state.failNextComparison = false; throw new Error('Neutral comparison retry fixture') }
    context.state.comparisonRequests.push({table:parameters.table,mode:parameters.mode,page:message.query.page,candidate:parameters.candidateId})
    return {item:parameters.table==='candidate_comparison'?comparisonPreview(parameters.mode,message.query.page??1):comparisonStructurePreview(parameters.candidateId)}
  }
  return original(message,context)
}
export default config
