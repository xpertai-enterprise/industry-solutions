import { modelStructureNode, structureIdentity } from '../../domain/bom-structure-target'
import { z } from 'zod/v3'
import { engineeringConstraintSchema, type EngineeringConstraint } from '../../domain/component-constraints'
import { evaluateSuperBomApplicability, getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import { ownsPbomFeature, pbomNodeOwner } from '../../domain/pbom-feature-ownership'
import type { DocumentFeatureObservation } from './contracts'
import type { EngineeringLine } from './engineering'
import { describeStructure, type StructureNode, type StructureDescriptor } from '../../domain/bom-structure'

export const componentInvestigationSchema = z.object({
  id: z.string(), featureKeys: z.array(z.string()), ownerKind: z.string(), ownerRef: z.string(),
  nodeKeys: z.array(z.string()), constraints: z.array(engineeringConstraintSchema), unresolved: z.array(z.string()),
  quantityFeatureKey: z.string().optional(), quantitySemantics: z.enum(['per_parent', 'per_product']).optional(),
  catalogScope: z.object({ namespace: z.string().optional(), plant: z.string().optional(), materialClass: z.string().optional(), componentRole: z.string().optional() }).optional()
}).strict()
export type ComponentInvestigation = z.infer<typeof componentInvestigationSchema>

export function componentStructureTarget(model: SuperBomModel, tasks: ComponentInvestigation[], lines: EngineeringLine[], targetNodeKey?: string, productFamily?: string): StructureDescriptor {
  const task = tasks.length === 1 ? tasks[0] : undefined
  const nodes: StructureNode[] = lines.filter(n => n.status === 'active').map(n => ({ nodeKey: n.key, parentNodeKey: n.parentKey, attributes: n.attributes }))
  let key = task?.nodeKeys.includes(targetNodeKey ?? '') ? targetNodeKey : undefined
  if (!key && task?.ownerKind === 'structure_node') {
    const template = model.nodes.find(n => n.nodeKey === task.ownerRef)
    const parent = nodes.find(n => structureIdentity(n) === template?.parentNodeKey)
    if (template && parent) {
      key = `planned:${template.nodeKey}`
      nodes.push({ ...modelStructureNode(template), nodeKey: key, parentNodeKey: parent.nodeKey })
    }
  }
  const descriptor = key ? describeStructure(nodes, productFamily).get(key) : undefined
  return { ...(descriptor ?? { ancestorPath: [], siblingRoles: {}, complete: false }),
    materialClass: task?.catalogScope?.materialClass ?? descriptor?.materialClass, role: task?.catalogScope?.componentRole ?? descriptor?.role, productFamily }
}

/** Only a fully mapped frozen tree can prove absence. Unmapped occurrences retain uncertainty. */
export function componentBaseline(tasks: ComponentInvestigation[], targetNodeKey: string | undefined, lines: EngineeringLine[], model: SuperBomModel): 'verified_present' | 'verified_absent' | 'unknown' {
  if (tasks.length !== 1 || tasks[0].unresolved.length || !targetNodeKey) return 'unknown'
  const task = tasks[0], target = lines.find(n => n.key === targetNodeKey && n.status === 'active')
  if (!target) return 'unknown'
  if (task.nodeKeys.includes(targetNodeKey) && target.parentKey) return 'verified_present'
  if (task.nodeKeys.length || task.ownerKind !== 'structure_node') return 'unknown'
  const template = model.nodes.find(n => n.nodeKey === task.ownerRef)
  if (!template?.parentNodeKey || (target.attributes['superBomNodeKey'] ?? target.key) !== template.parentNodeKey) return 'unknown'
  const mapped = lines.filter(n => n.status === 'active').every(n => {
    const key = n.attributes['superBomNodeKey'] ?? n.key
    return model.nodes.some(t => t.nodeKey === key)
  })
  return mapped ? 'verified_absent' : 'unknown'
}

/** Tasks follow explicit ownership and usage edges; names are never an ownership mapping. */
export function componentInvestigations(model: SuperBomModel, observations: DocumentFeatureObservation[], lines: EngineeringLine[] = []): ComponentInvestigation[] {
  const features = getSuperBomFeatures(model), tasks = new Map<string, ComponentInvestigation>()
  const scalarValues = Object.fromEntries(observations.map(o => [o.featureKey, typeof o.value === 'object' ? null : o.value]))
  const add = (featureKey: string, ownerKind: ComponentInvestigation['ownerKind'], ownerRef: string, parameterKey?: string, mapping?: SuperBomModel['featureUsages'][number]) => {
    const f = features.find(item => item.key === featureKey), observation = observations.find(o => o.featureKey === featureKey)
    if (!f || !observation || observation.value === null || ownerKind === 'root') return
    const applicability = evaluateSuperBomApplicability(mapping?.applicability ?? f.applicability, scalarValues)
    if (applicability === 'inapplicable') return
    const id = `${ownerKind}:${ownerRef}`
    let task = tasks.get(id)
    if (!task) {
      const ownership = { ...f, ownerKind: mapping?.targetOwnerKind ?? f.ownerKind, ownerRef }
      const matches = lines.filter(n => n.status === 'active' && n.parentKey && ownsPbomFeature(ownership, pbomNodeOwner({ nodeKey: n.key, attributes: n.attributes }), model))
      const template = model.nodes.find(n => n.nodeKey === (ownerKind === 'structure_node' ? ownerRef : matches[0]?.attributes['superBomNodeKey']))
      const classRef = ownerKind === 'object_class' ? ownerRef : template?.objectClassRef ?? (matches.length === 1 ? matches[0].attributes['objectClassRef'] : undefined)
      const role = ownerKind === 'component_role' ? ownerRef : template?.componentRoleRef
      task = { id, featureKeys: [], ownerKind, ownerRef, nodeKeys: matches.map(n => n.key), constraints: [], unresolved: [],
        catalogScope: { namespace: model.materialCatalog?.namespace, plant: model.materialCatalog?.plant,
          ...(typeof classRef === 'string' ? { materialClass: classRef } : {}), ...(role ? { componentRole: role } : {}) } }
      tasks.set(id, task)
    }
    if (!task.featureKeys.includes(featureKey)) task.featureKeys.push(featureKey)
    if (applicability === 'unresolved') task.unresolved.push(`applicability_unresolved:${featureKey}`)
    if (mapping?.quantitySemantics) {
      if (task.quantityFeatureKey && task.quantityFeatureKey !== featureKey) task.unresolved.push('quantity_mapping_ambiguous')
      task.quantityFeatureKey = featureKey; task.quantitySemantics = mapping.quantitySemantics
      return
    }
    if (!parameterKey) { task.unresolved.push(`parameter_mapping_missing:${featureKey}`); return }
    const parsed = engineeringConstraintSchema.safeParse({ key: parameterKey, value: observation.value,
      operator: mapping?.operator ?? (f.matchPolicy.mode === 'set_contains' ? 'one_of' : 'equals'),
      unit: observation.unit || f.unit, tolerance: mapping?.tolerance, source: 'requirement', sourceRef: featureKey, required: true })
    if (parsed.success) task.constraints.push(parsed.data)
    else task.unresolved.push(`constraint_invalid:${featureKey}`)
    const v = f.valueConstraint
    for (const [operator, value] of [['gte', v?.minimum], ['lte', v?.maximum], ['one_of', v?.allowedValues]] as const) {
      if (value !== undefined) task.constraints.push(engineeringConstraintSchema.parse({ key: parameterKey, value, operator, unit: f.unit, source: 'assignment', sourceRef: f.key }))
    }
  }
  for (const f of features.filter(f => f.ownerKind !== 'root')) add(f.key, f.ownerKind, f.ownerRef, f.key)
  for (const usage of model.featureUsages) add(usage.sourceAssignmentRef, usage.targetOwnerKind, usage.targetOwnerRef, usage.targetParameterKey, usage)
  return [...tasks.values()].map(task => {
    if (task.quantitySemantics === 'per_product' && task.nodeKeys.length > 1) task.unresolved.push('quantity_instance_allocation_required')
    for (const f of features.filter(f => f.required || f.matchPolicy.requiredForMatch)) {
      if (f.ownerKind === 'root' || observations.some(o => o.featureKey === f.key && o.value !== null) || task.constraints.some(c => c.key === f.key && c.value !== null)) continue
      if (task.nodeKeys.length && task.nodeKeys.every(key => { const value = lines.find(n => n.key === key)?.attributes[f.key]; return value !== undefined && value !== null })) continue
      const owned = f.ownerKind === task.ownerKind && f.ownerRef === task.ownerRef || f.ownerKind === 'object_class' && f.ownerRef === task.catalogScope?.materialClass || task.nodeKeys.some(key => {
        const node = lines.find(n => n.key === key)
        return node && ownsPbomFeature(f, pbomNodeOwner({ nodeKey: node.key, attributes: node.attributes }), model)
      })
      if (owned) task.unresolved.push(`required_requirement_missing:${f.key}`)
    }
    return { ...task, unresolved: [...new Set(task.unresolved)] }
  })
}

export function retainedConstraints(attributes: EngineeringLine['attributes'], model: SuperBomModel, changed: EngineeringConstraint[]): EngineeringConstraint[] {
  const declared = new Set(getSuperBomFeatures(model).filter(f => f.ownerKind !== 'root').map(f => f.key))
  for (const u of model.featureUsages) if (u.targetParameterKey) declared.add(u.targetParameterKey)
  const changedKeys = new Set(changed.filter(c => c.source === 'requirement').map(c => c.key))
  return Object.entries(attributes).filter(([key]) => (declared.has(key) || /^(component_|sensor_)/.test(key)) && !key.endsWith('_unit') && !changedKeys.has(key))
    .flatMap(([key, value]) => {
      const parsed = engineeringConstraintSchema.safeParse({ key, value, operator: 'equals', unit: attributes[`${key}_unit`], source: 'original_component', sourceRef: key })
      return parsed.success ? [parsed.data] : [engineeringConstraintSchema.parse({ key, value: null, source: 'original_component', sourceRef: key })]
    })
}
