import { createHash } from 'node:crypto'
import type { KnowledgeGraphPublishInput, KnowledgeGraphPublishedEntity, KnowledgeGraphPublishedRelation } from '@xpert-ai/plugin-sdk'
import type { PbomFeatureValueEntity, PbomNodeEntity, PbomNodeFeatureEntity, PbomRootEntity } from '../../../infrastructure/entities'
import { pbomGraphFacts } from './pbom-graph-projection'
import type { buildPbomProjectionChunks } from './pbom-search-projection'
import type { CatalogMaterialRecord } from '../../../domain/material-catalog'

const entityId = (namespace: string, value: string) => createHash('sha256').update(JSON.stringify([namespace, value])).digest('hex')

/** Publish only saved values. Component occurrences own their features; shared materials do not inherit them. */
export function buildPbomGraphPublication(
  root: PbomRootEntity, nodes: PbomNodeEntity[], features: PbomFeatureValueEntity[], values: PbomNodeFeatureEntity[],
  chunks: ReturnType<typeof buildPbomProjectionChunks>, catalogIdentities = new Map<string, CatalogMaterialRecord>()
): Pick<KnowledgeGraphPublishInput, 'publicationKey' | 'sourceVersion' | 'chunkIds' | 'entities' | 'relations'> {
  const entities = new Map<string, KnowledgeGraphPublishedEntity>()
  const relations = new Map<string, KnowledgeGraphPublishedRelation>()
  const ordered = [...nodes].sort((a, b) => a.sortIndex - b.sortIndex || a.nodeKey.localeCompare(b.nodeKey))
  const rootNode = ordered.find(n => n.level === 0)
  const byKey = new Map(nodes.map(n => [n.nodeKey, n]))
  const owners = new Map<string, KnowledgeGraphPublishedEntity>()
  const evidence = new Map<string, string>()
  const addRelation = (r: KnowledgeGraphPublishedRelation) => {
    const key = JSON.stringify([r.source, r.target, r.type])
    const old = relations.get(key)
    relations.set(key, { ...r, chunkIds: [...new Set([...(old?.chunkIds ?? []), ...r.chunkIds])] })
  }
  for (const node of [undefined, ...ordered.filter(n => Boolean(n.parentNodeKey))]) {
    const chunk = node ? chunks.find(c => c.metadata?.['node_key'] === node.nodeKey) : chunks[0]
    if (!chunk) throw new Error('PBOM graph source chunk is missing')
    const facts = pbomGraphFacts(root, rootNode, node, node ? byKey.get(node.parentNodeKey!) : undefined)
    const material = node ? catalogIdentities.get(node.nodeKey) : undefined
    for (const fact of facts.entities) {
      const id = entityId(fact.identifier.namespace, fact.nodeKey)
      const old = entities.get(id)
      const entity: KnowledgeGraphPublishedEntity = {
        id, namespace: fact.identifier.namespace, nodeKey: fact.nodeKey, type: fact.type,
        name: fact.type === '物料' ? material ? `${material.materialNo} ${material.name}` : fact.nodeKey : fact.name,
        description: fact.type === '物料' ? material?.name ?? fact.nodeKey : fact.description,
        properties: { code: fact.nodeKey, pbomRootId: root.id, pbomRevision: root.revision, pbomContentHash: root.contentHash, sourceVersion: root.version,
          ...(node && fact.type === '物料' ? { materialNamespace: node.attributes?.['materialNamespace'] ?? null, materialVersion: node.attributes?.['materialVersion'] ?? null, plant: node.attributes?.['sourcePlant'] ?? rootNode?.attributes?.['sourcePlant'] ?? null, identityDeclared: fact.scope.startsWith('material:catalog:') } : {}),
          ...(fact.type === '物料' ? { identityVerified: Boolean(material), ...(material ? { catalogSnapshotId: material.snapshotId, catalogContentHash: material.contentHash, catalogItemId: material.id, objectClassRef: material.materialClass, componentRoles: material.componentRoles,
            parameterEvidence: material.features.map(f => ({ key: f.key, value: f.value, unit: f.unit ?? null, sourceRow: f.row })) } : {}) } : {}),
          ...(node && fact.scope.endsWith(`:occurrence:${node.nodeKey}`) ? { occurrenceNodeKey: node.nodeKey, componentRole: node.attributes?.['componentRole'] ?? null, objectClassRef: node.attributes?.['objectClassRef'] ?? null } : {}) },
        chunkIds: [...new Set([...(old?.chunkIds ?? []), chunk.writeKey])]
      }
      entities.set(id, entity)
      if ((!node && fact.type === 'Root') || (node && fact.type === '组件' && fact.scope.endsWith(`:occurrence:${node.nodeKey}`))) {
        owners.set(node?.nodeKey ?? '', entity)
        evidence.set(node?.nodeKey ?? '', chunk.writeKey)
      }
    }
    for (const relation of facts.relations) addRelation({
      source: entityId(relation.source.namespace, relation.source.value),
      target: entityId(relation.target.namespace, relation.target.value), type: relation.type,
      ...(relation.quantity !== undefined ? { properties: { quantity: relation.quantity, unit: relation.unit ?? null },
        description: `${relation.quantity} ${relation.unit ?? ''}`.trim() } : {}),
      chunkIds: [chunk.writeKey]
    })
  }
  const saved = [
    ...features.map(feature => ({ owner: '', feature })),
    ...values.filter(v => v.nodeKey !== rootNode?.nodeKey).map(feature => ({ owner: feature.nodeKey, feature }))
  ]
  for (const { owner, feature } of saved) {
    const parent = owners.get(owner), chunkId = evidence.get(owner)
    if (!parent || !chunkId) throw new Error('PBOM feature owner is missing from graph source')
    const namespace = `${parent.namespace}:feature`
    const id = entityId(namespace, feature.featureKey)
    const value = feature.normalizedValue
    const display = typeof value === 'string' ? value : JSON.stringify(value)
    entities.set(id, {
      id, namespace, nodeKey: feature.featureKey, type: '特征',
      name: `${feature.featureName}: ${display} ${feature.unit ?? ''}`.trim().slice(0, 512),
      description: `${feature.featureName} [${feature.featureKey}] = ${display} ${feature.unit ?? ''}`.trim(),
      properties: { featureKey: feature.featureKey, value, unit: feature.unit ?? null, ownerNodeKey: owner || root.itemNumber,
        pbomRevision: root.revision }, chunkIds: [chunkId]
    })
    addRelation({ source: parent.id, target: id, type: 'HAS_FEATURE', chunkIds: [chunkId] })
  }
  return { publicationKey: `pbom:${root.id}`, sourceVersion: `R${root.revision}:${root.contentHash}`,
    chunkIds: chunks.map(c => c.writeKey), entities: [...entities.values()], relations: [...relations.values()] }
}
