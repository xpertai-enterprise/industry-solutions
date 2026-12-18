import { emptySuperBomModel, superBomModelSchema } from '../../domain/super-bom-model'

export function automotiveSelectionModel() {
  const model = emptySuperBomModel()
  model.materialCatalog = { namespace: 'automotive-test', plant: 'AUTO-PLANT', evidenceIds: [] }
  model.requirementCategories = [{ code: 'auto', name: 'Automotive requirements', position: 0, evidenceIds: [] }]
  model.objectClasses = [{ key: 'bearing', revision: 1, name: 'Bearing', featureDefinitionRefs: ['bore-def'], evidenceIds: [] }]
  model.componentRoles = [{ key: 'front-bearing', name: 'Front bearing', allowedClassRefs: ['bearing'], evidenceIds: [] }, { key: 'rear-bearing', name: 'Rear bearing', allowedClassRefs: ['bearing'], evidenceIds: [] }]
  return superBomModelSchema.parse({ ...model,
    featureDefinitions: [{ key: 'bore-def', revision: 1, name: 'Bore diameter', categoryKey: 'dimensions', requirementCategoryCode: 'auto', purposes: ['selection_constraint'], valueType: 'number', unit: 'mm' },
      { key: 'target-def', revision: 1, name: 'Requested front bore', categoryKey: 'dimensions', requirementCategoryCode: 'auto', purposes: ['configuration_input'], valueType: 'number', unit: 'mm' }],
    featureAssignments: [{ key: 'bore', definitionRef: 'bore-def', definitionRevision: 1, ownerKind: 'object_class', ownerRef: 'bearing', required: true }, { key: 'front-request', definitionRef: 'target-def', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' }],
    featureUsages: [{ key: 'front-sizing', sourceAssignmentRef: 'front-request', targetOwnerKind: 'structure_node', targetOwnerRef: 'front', targetParameterKey: 'bore', purposes: ['selection','change_impact'] }],
    nodes: [{ nodeKey: 'root', description: 'Assembly', nodeType: 'assembly' }, { nodeKey: 'front', parentNodeKey: 'root', description: 'Front bearing', objectClassRef: 'bearing', componentRoleRef: 'front-bearing' }, { nodeKey: 'rear', parentNodeKey: 'root', description: 'Rear bearing', objectClassRef: 'bearing', componentRoleRef: 'rear-bearing' }] })
}
