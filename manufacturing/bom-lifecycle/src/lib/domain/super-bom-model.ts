import { superBomTerminologySchema } from './super-bom-terminology'
import { assignmentTightens, featureConstraintErrors, superBomFeatureUsageSchema } from './super-bom-characteristics'
import { z } from 'zod/v3'
import { featureDerivationSchema, featureDerivationErrors } from './feature-derivation'
import { superBomFeatureDefinitionSchema, superBomFeatureAssignmentSchema, superBomObjectClassSchema, superBomComponentRoleSchema, type SuperBomFeature } from './super-bom-characteristics'
export * from './super-bom-characteristics'

const evidenceIdsSchema = z.array(z.string().trim().min(1).max(160)).max(100).default([])
const optionalNullable = <TSchema extends z.ZodTypeAny>(schema: TSchema) =>
  schema.nullish().transform((value) => value ?? undefined)

export const superBomSourceEvidenceSchema = z.object({
  id: z.string().trim().min(1).max(160),
  sourceType: z.enum(['knowledge_document', 'human', 'source_file']),
  sourceFileHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  sourceFileRef: z.string().min(1).optional(),
  sourceLocator: z.string().min(1).optional(),
  knowledgebaseId: optionalNullable(z.string().trim().min(1).max(200)),
  knowledgeDocumentId: optionalNullable(z.string().trim().min(1).max(200)),
  documentName: optionalNullable(z.string().trim().min(1).max(500)),
  page: optionalNullable(z.number().int().positive().max(20_000)),
  chunkId: optionalNullable(z.string().trim().min(1).max(200)),
  sourceBlockIds: z.array(z.string().trim().min(1).max(200)).max(100).nullish().transform((value) => value ?? []),
  evidenceText: z.string().trim().min(1).max(8_000),
  confidence: optionalNullable(z.number().min(0).max(1)),
  contentHash: optionalNullable(z.string().trim().min(1).max(200))
}).strict().superRefine((evidence, context) => {
  if (evidence.sourceType === 'source_file' && (!evidence.sourceFileHash || !evidence.sourceFileRef || !evidence.sourceLocator)) context.addIssue({ code: z.ZodIssueCode.custom, path: ['sourceFileRef'], message: 'source_file_evidence_incomplete' })
  if (evidence.sourceType === 'knowledge_document' && (!evidence.knowledgebaseId || !evidence.knowledgeDocumentId)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['knowledgeDocumentId'],
      message: 'KnowledgeDocument 证据必须同时声明 knowledgebaseId 和 knowledgeDocumentId'
    })
  }
})

export const superBomRequirementCategorySchema = z.object({
  code: z.string().trim().min(1),
  name: z.string().trim().min(1),
  description: z.string().trim().optional(),
  position: z.number().int().default(0),
  evidenceIds: evidenceIdsSchema
}).strict()

export const SUPER_BOM_DRAWING_SOURCE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf'
] as const

export const superBomDrawingSourceFileSchema = z.object({
  fileKey: z.string().trim().min(1).max(1_000),
  name: z.string().trim().min(1).max(500),
  mimeType: z.enum(SUPER_BOM_DRAWING_SOURCE_MIME_TYPES),
  size: z.number().int().nonnegative().max(25 * 1024 * 1024),
  source: z.enum(['upload', 'clipboard']).default('upload')
}).strict()

export const superBomDrawingLocatorSchema = z.object({
  scope: z.string().trim().min(1),
  reference: z.string().trim().min(1),
  target: z.string().trim().min(1),
  measurement: z.enum(['radius', 'diameter', 'length', 'angle']),
  exampleValue: z.number().optional(),
  unit: z.string().trim().default('mm'),
  geometry: z.object({
    kind: z.enum(['circle', 'arc', 'line', 'angle']),
    centerX: z.number().min(0).max(1),
    centerY: z.number().min(0).max(1),
    size: z.number().positive().max(1)
  }).optional(),
  sourceFile: superBomDrawingSourceFileSchema.optional()
})

export const superBomFeatureBindingSchema = z.object({
  featureKey: z.string().trim().min(1),
  sourceKind: z.enum(['drawing_characteristic', 'document_attribute', 'excel_attribute']),
  sourceCategoryCode: z.string().optional(),
  sourceAttributeCode: z.string().trim().min(1),
  priority: z.number().int().default(100),
  confirmationPolicy: z.enum(['manual', 'trusted_source']).default('manual'),
  drawingLocator: superBomDrawingLocatorSchema.optional(),
  active: z.boolean().default(true),
  evidenceIds: evidenceIdsSchema
})

export const superBomNodeSchema = z.object({
  nodeKey: z.string().trim().min(1),
  parentNodeKey: z.string().optional(),
  objectClassRef: z.string().trim().min(1).optional(),
  componentRoleRef: z.string().trim().min(1).optional(),
  nodeType: z.enum(['assembly', 'material', 'operation']).default('material'),
  description: z.string().trim().min(1),
  specification: z.string().optional(),
  quantity: z.number().positive().default(1),
  unit: z.string().default('PC'),
  baseIncluded: z.boolean().default(true),
  position: z.number().int().default(0),
  metadata: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
  evidenceIds: evidenceIdsSchema
})

export const superBomRuleSchema = z.object({
  code: z.string().trim().min(1),
  name: z.string().trim().min(1),
  priority: z.number().int().default(100),
  targetNodeKey: z.string().trim().min(1),
  action: z.enum(['include', 'exclude', 'replace', 'derive']),
  condition: z.record(z.unknown()),
  payload: z.record(z.unknown()).optional(),
  active: z.boolean().default(true),
  explanation: z.string().optional(),
  evidenceIds: evidenceIdsSchema
})

/** Studio model pickers only need a published V2 identity. Full schema checks stay on bind and use. */
export function isListedSuperBomModel(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && (value as { schemaVersion?: unknown }).schemaVersion === 2)
}

export const superBomModelSchema = z.object({
  schemaVersion: z.literal(2),
  materialCatalog: z.object({ namespace: z.string().trim().min(1).max(160), plant: z.string().trim().min(1).max(160), evidenceIds: evidenceIdsSchema }).strict().optional(),
  terminology: superBomTerminologySchema,
  objectClasses: z.array(superBomObjectClassSchema),
  componentRoles: z.array(superBomComponentRoleSchema),
  featureDefinitions: z.array(superBomFeatureDefinitionSchema),
  featureAssignments: z.array(superBomFeatureAssignmentSchema),
  featureUsages: z.array(superBomFeatureUsageSchema).default([]),
  featureDerivations: z.array(featureDerivationSchema).max(100).optional(),
  importDatasetRefs: z.array(z.object({ datasetId: z.string().uuid(), sourceHash: z.string(), packageHash: z.string(), semanticHash: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict()),
  expectedRevision: z.number().int().positive().optional(),
  sourceEvidence: z.array(superBomSourceEvidenceSchema).default([]),
  requirementCategories: z.array(superBomRequirementCategorySchema),
  featureBindings: z.array(superBomFeatureBindingSchema).default([]),
  nodes: z.array(superBomNodeSchema),
  rules: z.array(superBomRuleSchema)
}).strict().superRefine((model, context) => {
  const evidenceIds = new Set<string>()
  model.sourceEvidence.forEach((evidence, index) => {
    if (evidenceIds.has(evidence.id)) context.addIssue({ code: z.ZodIssueCode.custom, path: ['sourceEvidence', index, 'id'], message: `证据 ID 重复：${evidence.id}` })
    evidenceIds.add(evidence.id)
  })
  const categoryCodes = new Set<string>()
  model.requirementCategories.forEach((category, index) => {
    if (categoryCodes.has(category.code)) context.addIssue({ code: z.ZodIssueCode.custom, path: ['requirementCategories', index, 'code'], message: `需求分类编码重复：${category.code}` })
    categoryCodes.add(category.code)
  })
  const definitions = new Map(model.featureDefinitions.map(item => [item.key, item]))
  const classes = new Map(model.objectClasses.map(item => [item.key, item]))
  const roles = new Set(model.componentRoles.map(item => item.key))
  const assignmentKeys = new Set<string>()
  const fail = (message: string) => context.addIssue({ code: z.ZodIssueCode.custom, message })
  for (const cls of model.objectClasses) {
    const visited = new Set([cls.key]); let parent = cls.parentClassId
    while (parent) { if (visited.has(parent) || !classes.has(parent)) { fail('object_class_hierarchy_invalid'); break }; visited.add(parent); parent = classes.get(parent)?.parentClassId }
    for (const ref of cls.featureDefinitionRefs) if (!definitions.has(ref)) fail('object_class_feature_unknown')
  }
  for (const node of model.nodes) {
    if (node.objectClassRef && !classes.has(node.objectClassRef)) fail('node_class_unknown')
    if (node.componentRoleRef && !roles.has(node.componentRoleRef)) fail('node_role_unknown')
  }
  for (const role of model.componentRoles) for (const ref of role.allowedClassRefs) if (!classes.has(ref)) fail('component_role_class_unknown')
  for (const definition of model.featureDefinitions) for (const error of featureConstraintErrors(definition)) fail(`${definition.key}:${error}`)
  for (const assignment of model.featureAssignments) {
    const definition = definitions.get(assignment.definitionRef)
    if (definition) for (const error of featureConstraintErrors(definition, assignment)) fail(`${assignment.key}:${error}`)
    if (assignmentKeys.has(assignment.key)) fail('duplicate_feature_assignment')
    assignmentKeys.add(assignment.key)
    if (definitions.get(assignment.definitionRef)?.revision !== assignment.definitionRevision) fail('feature_definition_revision_mismatch')
    if (assignment.ownerKind === 'root' && assignment.ownerRef !== 'root') fail('root_owner_ref_invalid')
    if (assignment.ownerKind === 'object_class' && !classes.has(assignment.ownerRef)) fail('feature_class_unknown')
    if (assignment.ownerKind === 'component_role' && !roles.has(assignment.ownerRef)) fail('feature_role_unknown')
    if (assignment.ownerKind === 'structure_node' && !model.nodes.some(node => node.nodeKey === assignment.ownerRef)) fail('feature_node_unknown')
  }
  if (classes.size !== model.objectClasses.length || roles.size !== model.componentRoles.length) fail('duplicate_class_or_role')
  const usageKeys = new Set<string>(), usageRelations = new Set<string>()
  const derivationFeatures = model.featureAssignments.flatMap(assignment => {
    const definition = definitions.get(assignment.definitionRef)
    return definition ? [{ ...definition, ...assignment }] : []
  })
  for (const message of featureDerivationErrors(model.featureDerivations ?? [], derivationFeatures)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['featureDerivations'], message })
  }
  for (const usage of model.featureUsages) {
    if (usageKeys.has(usage.key)) fail('duplicate_feature_usage')
    usageKeys.add(usage.key)
    const relation = JSON.stringify([usage.sourceAssignmentRef, usage.targetOwnerKind, usage.targetOwnerRef, usage.targetParameterKey ?? null, usage.quantitySemantics ?? null, usage.applicability ?? null])
    if (usageRelations.has(relation)) fail('duplicate_feature_usage_relation')
    usageRelations.add(relation)
    if (!assignmentKeys.has(usage.sourceAssignmentRef)) fail('feature_usage_assignment_unknown')
    if (usage.targetParameterKey && usage.quantitySemantics) fail('feature_usage_parameter_quantity_conflict')
    if (usage.targetParameterKey && !assignmentKeys.has(usage.targetParameterKey)) fail('feature_usage_target_parameter_unknown')
    if (new Set(usage.purposes).size !== usage.purposes.length) fail('duplicate_feature_usage_purpose')
    if (usage.targetOwnerKind === 'root' && usage.targetOwnerRef !== 'root') fail('feature_usage_root_invalid')
    if (usage.targetOwnerKind === 'object_class' && !classes.has(usage.targetOwnerRef)) fail('feature_usage_class_unknown')
    if (usage.targetOwnerKind === 'component_role' && !roles.has(usage.targetOwnerRef)) fail('feature_usage_role_unknown')
    if (usage.targetOwnerKind === 'structure_node' && !model.nodes.some(node => node.nodeKey === usage.targetOwnerRef)) fail('feature_usage_node_unknown')
    for (const term of usage.applicability?.all ?? []) if (!assignmentKeys.has(term.featureKey)) fail('feature_usage_condition_unknown')
  }
  const ancestry = (key: string | undefined) => { const result = new Set<string>(); while (key && !result.has(key)) { result.add(key); key = classes.get(key)?.parentClassId }; return result }
  for (const definition of model.featureDefinitions) {
    const owners = model.featureAssignments.filter(a => a.definitionRef === definition.key && ['root','object_class'].includes(a.ownerKind))
    for (let i = 0; i < owners.length; i++) for (const other of owners.slice(i + 1)) {
      const owner = owners[i]
      if (owner.ownerKind === other.ownerKind && owner.ownerRef === other.ownerRef) continue
      const sameLineage = owner.ownerKind === 'object_class' && other.ownerKind === 'object_class' &&
        (ancestry(owner.ownerRef).has(other.ownerRef) || ancestry(other.ownerRef).has(owner.ownerRef))
      if (!sameLineage) fail(`feature_definition_cross_object:${definition.key}`)
    }
  }
  for (const child of model.featureAssignments) {
    const node = child.ownerKind === 'structure_node' ? model.nodes.find(n => n.nodeKey === child.ownerRef) : undefined
    const role = model.componentRoles.find(r => r.key === (child.ownerKind === 'component_role' ? child.ownerRef : node?.componentRoleRef))
    const parents = child.ownerKind === 'object_class' ? ancestry(classes.get(child.ownerRef)?.parentClassId)
      : new Set([...(node ? ancestry(node.objectClassRef) : []), ...(role?.allowedClassRefs.flatMap(ref => [...ancestry(ref)]) ?? [])])
    for (const parent of model.featureAssignments.filter(a => a.definitionRef === child.definitionRef && (a.ownerKind === 'object_class' && parents.has(a.ownerRef) || a.ownerKind === 'component_role' && a.ownerRef === node?.componentRoleRef))) {
      if (parent.key !== child.key && !assignmentTightens(parent, child)) fail(`feature_inherited_constraint_conflict:${child.key}:${parent.key}`)
    }
  }
  const featureKeys = new Set<string>()
  model.featureDefinitions.forEach((feature, index) => {
    if (featureKeys.has(feature.key)) context.addIssue({ code: z.ZodIssueCode.custom, path: ['featureDefinitions', index, 'key'], message: `Feature Key 重复：${feature.key}` })
    featureKeys.add(feature.key)
    if (!categoryCodes.has(feature.requirementCategoryCode)) context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['featureDefinitions', index, 'requirementCategoryCode'],
      message: `Feature ${feature.key} 引用了不存在的需求分类：${feature.requirementCategoryCode}`
    })
  })
  for (const [section, items] of Object.entries({
    requirementCategories: model.requirementCategories,
    featureDefinitions: model.featureDefinitions,
    featureAssignments: model.featureAssignments,
    featureUsages: model.featureUsages,
    featureDerivations: model.featureDerivations ?? [],
    objectClasses: model.objectClasses,
    componentRoles: model.componentRoles,
    featureBindings: model.featureBindings,
    nodes: model.nodes,
    rules: model.rules
  })) {
    items.forEach((item, index) => item.evidenceIds.forEach((evidenceId) => {
      if (!evidenceIds.has(evidenceId)) context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [section, index, 'evidenceIds'],
        message: `引用了不存在的证据：${evidenceId}`
      })
    }))
  }
})

export type SuperBomModel = z.infer<typeof superBomModelSchema>
export type SuperBomRequirementCategory = z.infer<typeof superBomRequirementCategorySchema>
export type SuperBomFeatureBinding = z.infer<typeof superBomFeatureBindingSchema>
export type SuperBomSourceEvidence = z.infer<typeof superBomSourceEvidenceSchema>
export type SuperBomNode = z.infer<typeof superBomNodeSchema>
export type SuperBomRule = z.infer<typeof superBomRuleSchema>

export function parseSuperBomModel(value: unknown): SuperBomModel {
  return superBomModelSchema.parse(value)
}

export function getSuperBomFeatures(model: SuperBomModel): SuperBomFeature[] {
  const definitions = new Map(model.featureDefinitions.map(item => [item.key, item]))
  return model.featureAssignments.map(assignment => {
    const definition = definitions.get(assignment.definitionRef)
    if (!definition || definition.revision !== assignment.definitionRevision) throw new Error('feature_definition_revision_mismatch')
    const node = assignment.ownerKind === 'structure_node' ? model.nodes.find(n => n.nodeKey === assignment.ownerRef) : undefined
    const role = model.componentRoles.find(r => r.key === (assignment.ownerKind === 'component_role' ? assignment.ownerRef : node?.componentRoleRef))
    const classes = new Set<string>()
    for (let key of assignment.ownerKind === 'object_class' ? [model.objectClasses.find(c => c.key === assignment.ownerRef)?.parentClassId] : [node?.objectClassRef, ...(role?.allowedClassRefs ?? [])]) {
      while (key && !classes.has(key)) { classes.add(key); key = model.objectClasses.find(c => c.key === key)?.parentClassId }
    }
    const inherited = model.featureAssignments.filter(a => a.key !== assignment.key && a.definitionRef === assignment.definitionRef && (a.ownerKind === 'object_class' && classes.has(a.ownerRef) || a.ownerKind === 'component_role' && a.ownerRef === node?.componentRoleRef))
    const constraints = [...inherited, assignment].flatMap(a => a.valueConstraint ? [a.valueConstraint] : [])
    const valueConstraint = constraints.length ? constraints.reduce((combined, value) => ({
      ...(combined.minimum !== undefined || value.minimum !== undefined ? { minimum: Math.max(combined.minimum ?? -Infinity, value.minimum ?? -Infinity) } : {}),
      ...(combined.maximum !== undefined || value.maximum !== undefined ? { maximum: Math.min(combined.maximum ?? Infinity, value.maximum ?? Infinity) } : {}),
      ...(combined.allowedValues || value.allowedValues ? { allowedValues: combined.allowedValues && value.allowedValues ? combined.allowedValues.filter(item => value.allowedValues!.includes(item)) : combined.allowedValues ?? value.allowedValues } : {})
    }), {} as NonNullable<SuperBomFeature['valueConstraint']>) : undefined
    return { ...definition, ...assignment, ...(valueConstraint ? { valueConstraint } : {}), required: assignment.required || inherited.some(a => a.required),
      ...(inherited.some(item => item.constraintValidationVersion === 1) ? { constraintValidationVersion: 1 as const } : {}),
      evidenceIds: [...new Set([...definition.evidenceIds, ...assignment.evidenceIds, ...inherited.flatMap(a => a.evidenceIds)])] }
  })
}

export function emptySuperBomModel(): SuperBomModel {
  return superBomModelSchema.parse({ schemaVersion: 2, featureDefinitions: [], featureAssignments: [], objectClasses: [], componentRoles: [],
    importDatasetRefs: [], sourceEvidence: [], requirementCategories: [], featureBindings: [], nodes: [], rules: [] })
}

export function upsertSuperBomFeature(model: SuperBomModel, feature: SuperBomFeature) {
  const { definitionRef, definitionRevision, ownerKind, ownerRef, applicability, required, matchPolicy, selectionPolicy, valueConstraint, ...definition } = feature
  const nextDefinition = superBomFeatureDefinitionSchema.parse({ ...definition, key: definitionRef, revision: definitionRevision })
  const nextAssignment = superBomFeatureAssignmentSchema.parse({ key: feature.key, definitionRef, definitionRevision,
    ownerKind, ownerRef, applicability, required, matchPolicy, selectionPolicy, valueConstraint, evidenceIds: feature.evidenceIds })
  const definitionIndex = model.featureDefinitions.findIndex(item => item.key === definitionRef)
  if (definitionIndex < 0) model.featureDefinitions.push(nextDefinition); else model.featureDefinitions[definitionIndex] = nextDefinition
  const assignmentIndex = model.featureAssignments.findIndex(item => item.key === feature.key)
  if (assignmentIndex < 0) model.featureAssignments.push(nextAssignment); else model.featureAssignments[assignmentIndex] = nextAssignment
}

export function selectSuperBomFeatures(model: SuperBomModel, keys: string[]): SuperBomModel {
  return { ...model, featureAssignments: model.featureAssignments.filter(item => keys.includes(item.key)) }
}
