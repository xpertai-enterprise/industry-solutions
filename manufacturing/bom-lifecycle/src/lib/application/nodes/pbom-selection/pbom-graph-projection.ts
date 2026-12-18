import type { PbomNodeEntity, PbomRootEntity } from '../../../infrastructure/entities'

export const PBOM_GRAPH_SCHEMA = 'pbom-graph-v2'
type GraphEntityType = 'BOM' | 'Root' | '组件' | '物料'
interface GraphEntity {
  type: GraphEntityType
  nodeKey: string
  name: string
  description: string
  scope: string
  identifier: { namespace: string; value: string }
}

/** Codes are business keys. Identity namespaces retain revision and occurrence boundaries. */
export function pbomGraphFacts(root: PbomRootEntity, rootNode: PbomNodeEntity | undefined, node?: PbomNodeEntity, parent?: PbomNodeEntity) {
  const revision = `PBOM:${root.id}:R${root.revision}`
  const entity = (type: GraphEntityType, code: string, description: string, scope: string): GraphEntity => ({
    type, nodeKey: code, name: `${code} ${description}`.slice(0, 512), description, scope,
    identifier: { namespace: `${scope}:${type}:code`, value: code }
  })
  const bom = entity('BOM', root.rootExternalKey, `${root.name} / 来源版本 ${root.version} / R${root.revision}`, revision)
  const rootEntity = entity('Root', rootNode?.itemNumber ?? root.itemNumber, root.name, revision)
  const entities = [bom, rootEntity]
  const relations: Array<{ type: string; source: GraphEntity['identifier']; target: GraphEntity['identifier']; quantity?: number; unit?: string }> = [
    { type: 'HAS_ROOT', source: bom.identifier, target: rootEntity.identifier }
  ]
  if (node) {
    const component = entity('组件', node.itemNumber, node.name, `${revision}:occurrence:${node.nodeKey}`)
    const plant = node.attributes?.['sourcePlant'] ?? rootNode?.attributes?.['sourcePlant']
    // Without a known issuer/plant, avoid merging material identities across unrelated imports.
    const issuer = typeof plant === 'string' && plant.trim() ? `${root.sourceSystem}:plant:${plant}` : `${root.sourceSystem}:bom:${root.rootExternalKey}`
    const namespace = node.attributes?.['materialNamespace'], version = node.attributes?.['materialVersion']
    const formalIdentity = typeof namespace === 'string' && typeof version === 'string' && typeof plant === 'string'
      ? `catalog:${JSON.stringify([namespace, plant, version])}` : `${issuer}:unverified-version:${root.id}:${root.revision}:${node.nodeKey}`
    const material = entity('物料', node.itemNumber, node.description || node.name, `material:${formalIdentity}`)
    const parentEntity = parent?.parentNodeKey
      ? entity('组件', parent.itemNumber, parent.name, `${revision}:occurrence:${parent.nodeKey}`)
      : rootEntity
    if (parentEntity !== rootEntity) entities.push(parentEntity)
    entities.push(component, material)
    relations.push(
      { type: 'CONTAINS', source: parentEntity.identifier, target: component.identifier, quantity: node.quantity, unit: node.unit },
      { type: 'USES_MATERIAL', source: component.identifier, target: material.identifier }
    )
  }
  return { schema: PBOM_GRAPH_SCHEMA, entities, relations }
}
