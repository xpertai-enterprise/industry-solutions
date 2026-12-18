import { z } from 'zod/v3'
import { prepareFeatureRuleImport } from './feature-rule-import'
import { superBomModelSchema, type SuperBomModel, superBomFeatureDefinitionSchema, superBomFeatureAssignmentSchema,
  superBomFeatureUsageSchema, superBomObjectClassSchema, superBomComponentRoleSchema, superBomRequirementCategorySchema } from './super-bom-model'

const fields = superBomModelSchema.innerType().shape
/** The only public full-package model format. Normalized execution storage is not an import format. */
export const superBomExchangeSchema = z.object({
  schemaVersion: z.literal(3),
  materialCatalog: fields.materialCatalog,
  features: z.array(z.object({ definition: superBomFeatureDefinitionSchema, assignments: z.array(superBomFeatureAssignmentSchema) }).strict()),
  assignmentOrder: z.array(z.string().min(1)),
  classifications: z.array(z.discriminatedUnion('type', [
    superBomRequirementCategorySchema.extend({ type: z.literal('feature_category') }),
    superBomObjectClassSchema.extend({ type: z.literal('object_class') }),
    superBomComponentRoleSchema.extend({ type: z.literal('component_role') })
  ])),
  featureUsages: z.array(superBomFeatureUsageSchema),
  featureDerivations: fields.featureDerivations,
  terminology: fields.terminology,
  sourceEvidence: fields.sourceEvidence, importDatasetRefs: fields.importDatasetRefs,
  featureBindings: fields.featureBindings, nodes: fields.nodes, rules: fields.rules
}).strict()
export type SuperBomExchange = z.infer<typeof superBomExchangeSchema>

export function encodeSuperBomModelV3(input: SuperBomModel): SuperBomExchange {
  const model = superBomModelSchema.parse(input)
  return superBomExchangeSchema.parse({ schemaVersion: 3, materialCatalog: model.materialCatalog,
    features: model.featureDefinitions.map(definition => ({ definition, assignments: model.featureAssignments.filter(a => a.definitionRef === definition.key) })),
    assignmentOrder: model.featureAssignments.map(a => a.key),
    classifications: [
      ...model.requirementCategories.map(item => ({ ...item, type: 'feature_category' as const })),
      ...model.objectClasses.map(item => ({ ...item, type: 'object_class' as const })),
      ...model.componentRoles.map(item => ({ ...item, type: 'component_role' as const }))
    ], featureUsages: model.featureUsages, terminology: model.terminology, sourceEvidence: model.sourceEvidence, importDatasetRefs: model.importDatasetRefs,
    ...(model.featureDerivations ? { featureDerivations: model.featureDerivations } : {}),
    featureBindings: model.featureBindings, nodes: model.nodes, rules: model.rules })
}

export function decodeSuperBomModelV3(input: unknown): SuperBomModel {
  const model = superBomExchangeSchema.parse(input), assignments = model.features.flatMap(item => item.assignments)
  if (model.features.some(item => item.assignments.some(a => a.definitionRef !== item.definition.key))) throw new Error('exchange_assignment_definition_mismatch')
  const map = new Map(assignments.map(item => [item.key, item]))
  if (map.size !== assignments.length || model.assignmentOrder.length !== assignments.length || new Set(model.assignmentOrder).size !== assignments.length || model.assignmentOrder.some(key => !map.has(key))) throw new Error('exchange_assignment_order_invalid')
  const requirementCategories: SuperBomModel['requirementCategories'] = [], objectClasses: SuperBomModel['objectClasses'] = [], componentRoles: SuperBomModel['componentRoles'] = []
  for (const item of model.classifications) {
    if (item.type === 'feature_category') { const { type: _type, ...category } = item; requirementCategories.push(category) }
    else if (item.type === 'object_class') { const { type: _type, ...category } = item; objectClasses.push(category) }
    else { const { type: _type, ...role } = item; componentRoles.push(role) }
  }
  return prepareFeatureRuleImport({ schemaVersion: 2, materialCatalog: model.materialCatalog, featureDefinitions: model.features.map(item => item.definition),
    featureAssignments: model.assignmentOrder.map(key => map.get(key)!), requirementCategories, objectClasses, componentRoles,
    featureUsages: model.featureUsages, terminology: model.terminology, sourceEvidence: model.sourceEvidence, importDatasetRefs: model.importDatasetRefs,
    ...(model.featureDerivations ? { featureDerivations: model.featureDerivations } : {}),
    featureBindings: model.featureBindings, nodes: model.nodes, rules: model.rules })
}
