import type { SuperBomFeature, SuperBomModel } from './super-bom-model'

/** Object identity is independent of a display label or an occurrence's material number. */
export interface PbomFeatureOwner {
  nodeKey: string
  objectClassRef?: string
  componentRole?: string
  superBomNodeKey?: string
  materialRef?: string
}
export function ownsPbomFeature(feature: Pick<SuperBomFeature, 'ownerKind' | 'ownerRef'>, node?: PbomFeatureOwner, model?: Pick<SuperBomModel, 'objectClasses'>): boolean {
  if (feature.ownerKind === 'root') return !node
  if (!node) return false
  if (feature.ownerKind === 'component_role') return node.componentRole === feature.ownerRef
  if (feature.ownerKind === 'structure_node') return node.superBomNodeKey === feature.ownerRef
  if (feature.ownerKind === 'node_instance') return node.nodeKey === feature.ownerRef
  if (feature.ownerKind === 'material') return node.materialRef === feature.ownerRef
  const seen = new Set<string>(); let current = node.objectClassRef
  while (current && !seen.has(current)) {
    if (current === feature.ownerRef) return true
    seen.add(current); current = model?.objectClasses.find(item => item.key === current)?.parentClassId
  }
  return false
}
export function pbomNodeOwner(node: { nodeKey: string; attributes?: Record<string, unknown> }): PbomFeatureOwner {
  const a = node.attributes ?? {}
  const text = (key: string) => typeof a[key] === 'string' ? a[key] as string : undefined
  return { nodeKey: node.nodeKey, objectClassRef: text('objectClassRef'), materialRef: text('materialRef'), componentRole: text('componentRole'), superBomNodeKey: text('superBomNodeKey') }
}
export function pbomFactKey(nodeKey: string | undefined, featureKey: string) { return JSON.stringify([nodeKey ?? '', featureKey]) }
