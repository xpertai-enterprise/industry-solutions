import base from './values.preview.config.mjs'
const model = structuredClone(base.state.model)
const definition = (key, name) => ({key, name, revision: 1, categoryKey: 'identity', requirementCategoryCode: 'identity', valueType: 'string', purposes: ['display'], options: [], position: 1, aliases: [], optionValidation: 'warn', evidenceIds: []})
model.featureDefinitions.push(definition('material_grade', '材料牌号'), definition('front_diameter', '前端安装孔径'))
model.featureAssignments.push(
  {key: 'grade', definitionRef: 'material_grade', definitionRevision: 1, ownerKind: 'object_class', ownerRef: 'metal', required: false, evidenceIds: []},
  {key: 'front_size', definitionRef: 'front_diameter', definitionRevision: 1, ownerKind: 'structure_node', ownerRef: 'front', required: false, evidenceIds: []})
model.objectClasses = [{key: 'metal', name: '金属件', revision: 1, featureDefinitionRefs: ['material_grade'], evidenceIds: []}, {key: 'rotor', name: '转子', revision: 1, parentClassId: 'metal', featureDefinitionRefs: [], evidenceIds: []}]
model.componentRoles = [{key: 'drive', name: '驱动端转子', allowedClassRefs: ['rotor'], evidenceIds: []}]
model.nodes = [
  {nodeKey: 'assembly', description: '汽车动力总成', nodeType: 'assembly'},
  {nodeKey: 'front', description: '前端转子', parentNodeKey: 'assembly', objectClassRef: 'rotor', componentRoleRef: 'drive'},
  {nodeKey: 'shaft', description: '转轴', parentNodeKey: 'front'},
  {nodeKey: 'rear', description: '后端转子', parentNodeKey: 'assembly', objectClassRef: 'rotor'}
].map(n=>({nodeType: 'material', quantity: 1, unit: 'EA', baseIncluded: false, position: 0, metadata: {}, evidenceIds: [], ...n}))
model.featureUsages = [
  ...['AUTO-A','AUTO-B'].map((series,i)=>({key: `select-${i}`, sourceAssignmentRef: 'power', targetOwnerKind: 'structure_node', targetOwnerRef: 'front', purposes: ['selection'], applicability: {all: [{featureKey: 'motor_type', operator: 'eq', value: series}]}, evidenceIds: [`e${i}`]})),
  {key: 'change', sourceAssignmentRef: 'power', targetOwnerKind: 'structure_node', targetOwnerRef: 'front', purposes: ['change_impact'], evidenceIds: ['e0']}
]
model.sourceEvidence = ['e0','e1'].map((id,i)=>({id, sourceType: 'human', evidenceText: `汽车转子选型依据 ${i+1}：按明确型号分别配置。`}))
model.featureBindings = [{featureKey: 'power', sourceKind: 'document_attribute', sourceAttributeCode: '额定功率', priority: 100, confirmationPolicy: 'manual', active: true, evidenceIds: ['e0']}]
export default {...base, viewportBound: true, title: 'Assembly objects and associated features', instanceId: 'super-bom-objects', state: {...structuredClone(base.state), model}}
