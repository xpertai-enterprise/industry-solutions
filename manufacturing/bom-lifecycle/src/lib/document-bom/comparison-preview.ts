import { comparisonMatrixSchema, comparisonStructureSchema, type ComparisonMatrix, type ComparisonStructure } from './comparison-contracts'

/** Neutral adapter fixtures. Production components never import this module. */
export function comparisonPreview(mode: 'reference' | 'component', page = 1): ComparisonMatrix {
  const columns = [
    {key:'bore',name:'内径',group:'前端轴承 / 尺寸',required:true,target:'10',unit:'mm',source:'合同技术要求：前端轴承内径 10 mm。'},
    {key:'interface',name:'安装接口',group:'前端轴承 / 安装',required:true,target:'F1',unit:'',source:'安装接口沿用 F1。'},
    {key:'quantity',name:'单套数量',group:'装配要求',required:false,target:'2',unit:'EA',source:'每套前端装配使用 2 个轴承。'},
    {key:'finish',name:'表面处理',group:'整机 / 工艺',required:false,target:'喷涂',unit:'',source:'汽车驱动电机表面喷涂。'}
  ]
  const rows: ComparisonMatrix['rows'] = Array.from({length:23},(_,index)=>({id:`auto-candidate-${index}`,code:`AUTO-B-${String(index+10).padStart(3,'0')}`,
    name:'汽车前端轮毂轴承',version:'R2',admission:index===22?'blocked':index===2?'unresolved':'passed',featureScore:index===2?null:index===22?75:100,structureScore:index===2?null:Math.max(50,96-index*2),hasStructure:index!==2,
    cells:Object.fromEntries(columns.map(c=>[c.key,{value:c.key==='interface'&&index===2?null:c.key==='bore'&&index===22?'8':c.target,unit:c.unit,status:c.key==='interface'&&index===2?'unknown':c.key==='bore'&&index===22?'blocked':'matched',evidence:c.source}]))}))
  return comparisonMatrixSchema.parse({version:'candidate-comparison-v1',mode,targetName:'汽车驱动电机 / 前端轮毂轴承',context:'R2',columns,rows:rows.slice((page-1)*20,page*20),
    ...(mode==='component'?{baseline:{...rows[0],id:'baseline',code:'AUTO-B-008',admission:'blocked',featureScore:null,structureScore:null,cells:{...rows[0].cells,bore:{value:'8',unit:'mm',status:'blocked'}}}}:{}),
    page,pageSize:20,total:23,scanned:23,complete:true,stale:false,warnings:[],ordering:mode==='reference'?'reference':'selection'})
}
export function comparisonStructurePreview(candidateId: string): ComparisonStructure {
  const node = (key:string,parentKey:string|null,name:string,materialNo='') => ({key,parentKey,name,materialNo,quantity:1,unit:'EA',role:key==='front'?'front-bearing':'',materialClass:key==='front'?'轮毂轴承':'装配',position:key==='front'?'FRONT':'',features:[]})
  const targets = [node('root',null,'目标驱动电机'),node('assembly','root','前端总成'),{...node('front','assembly','前端轴承','AUTO-B-008'),quantity:2,features:[{name:'内径',value:'10',unit:'mm'},{name:'安装接口',value:'F1',unit:''}]}]
  const candidates = [node('root',null,'候选驱动电机'),node('assembly','root','轮端总成'),{...targets[2],materialNo:'AUTO-B-010'}]
  const absent = candidateId==='auto-candidate-2'
  return comparisonStructureSchema.parse({version:'candidate-structure-v1',title:`AUTO-B-${String(Number(candidateId.split('-').pop())+10).padStart(3,'0')} R2`,targetTitle:'R2',candidateTitle:'AUTO-MOTOR-001 R4',
    targetNodes:targets,candidateNodes:absent?[]:candidates,pairs:targets.map(n=>({key:n.key,target:n.key,candidate:absent?null:n.key,status:absent || n.key==='assembly'?'ambiguous':'aligned',differences:absent || n.key==='assembly'?['mapping_unavailable']:[]})),
    targetTotal:3,candidateTotal:absent?0:3,complete:!absent,stale:false,warnings:absent?['structure_unavailable']:[],featureScore:absent?null:100,structureScore:absent?null:96,
    graph:absent?undefined:{status:'available',truncated:false,warnings:[],sources:[{documentId:'neutral-pbom',sourceVersion:'R4',status:'succeeded'}],entities:[{id:'front',name:'前端轴承',type:'component'},{id:'material',name:'AUTO-B-010',type:'material'}],relations:[{source:'front',target:'material',type:'uses_material',documentId:'neutral-pbom'}],evidencePaths:[{rootId:'neutral-pbom',nodeKey:'front',entityId:'front',complete:true,relations:1,warnings:[]}]}})
}
