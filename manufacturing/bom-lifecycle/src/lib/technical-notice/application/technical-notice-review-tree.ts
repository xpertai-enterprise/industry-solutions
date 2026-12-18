import type { SuperBomModel, SuperBomNode } from '../../domain/super-bom-model'
import type { JsonObject, JsonValue } from '../../domain/types'

export type TechnicalNoticeReviewLocationStatus = 'matched' | 'ambiguous' | 'unmatched'

export interface TechnicalNoticeReviewItemRow extends JsonObject {
  id: string
  kind: string
  itemKey: string
  payload: JsonObject
  evidenceCount: number
  evidence: JsonObject[]
  reviewStatus: string
  revision: number
}

export interface TechnicalNoticeReviewTreeNode extends JsonObject {
  nodeKey: string
  parentNodeKey: string
  nodeType: SuperBomNode['nodeType']
  description: string
  specification: string
  quantity: number
  unit: string
  position: number
  metadata: JsonObject
  features: TechnicalNoticeReviewItemRow[]
  changes: TechnicalNoticeReviewItemRow[]
}

export interface TechnicalNoticeReviewLocatedItem extends JsonObject {
  item: TechnicalNoticeReviewItemRow
  locationStatus: TechnicalNoticeReviewLocationStatus
  nodeKeys: string[]
  reason: string
}

export interface TechnicalNoticeReviewTreeProjection extends JsonObject {
  schemaVersion: 'technical-notice-review-tree@1'
  structureSource: 'selected_pbom' | 'super_bom'
  interpretationId: string
  interpretationRevision: number
  superBom: JsonObject
  selectedPbom: JsonObject | null
  nodes: TechnicalNoticeReviewTreeNode[]
  unlocated: TechnicalNoticeReviewLocatedItem[]
}

export interface BuildTechnicalNoticeReviewTreeInput {
  interpretationId: string
  interpretationRevision: number
  superBom: {
    versionId?: string
    familyCode: string
    familyName: string
    version: string
    revision: number
    contentHash: string
  }
  selectedPbom?: {
    rootId: string
    itemNumber: string
    name: string
    version: string
    revision: number
    sourceSystem: string
    sourceFileName?: string
  }
  structureSource?: 'selected_pbom' | 'super_bom'
  model: SuperBomModel
  items: TechnicalNoticeReviewItemRow[]
}

/**
 * Places interpreted Features and BOM changes on the frozen Super BOM without
 * guessing when a target is missing or resolves to more than one node.
 */
export function buildTechnicalNoticeReviewTree(
  input: BuildTechnicalNoticeReviewTreeInput
): TechnicalNoticeReviewTreeProjection {
  const nodes = input.model.nodes
    .slice()
    .sort((left, right) => left.position - right.position || left.nodeKey.localeCompare(right.nodeKey))
    .map<TechnicalNoticeReviewTreeNode>((node) => ({
      nodeKey: node.nodeKey,
      parentNodeKey: node.parentNodeKey ?? '',
      nodeType: node.nodeType,
      description: node.description,
      specification: node.specification ?? '',
      quantity: node.quantity,
      unit: node.unit,
      position: node.position,
      metadata: jsonObject(node.metadata),
      features: [],
      changes: []
    }))
  const nodesByKey = new Map(nodes.map((node) => [node.nodeKey, node]))
  const unlocated: TechnicalNoticeReviewLocatedItem[] = []

  for (const item of input.items) {
    if (!['feature', 'clause'].includes(item.kind)) continue
    const location = item.kind === 'feature'
      ? locateFeature(item, input.model.nodes)
      : locateChange(item, input.model.nodes)
    if (location.status !== 'matched' || location.nodeKeys.length !== 1) {
      unlocated.push({
        item,
        locationStatus: location.status,
        nodeKeys: location.nodeKeys,
        reason: location.reason
      })
      continue
    }
    const node = nodesByKey.get(location.nodeKeys[0])
    if (!node) {
      unlocated.push({ item, locationStatus: 'unmatched', nodeKeys: [], reason: 'node_not_in_frozen_tree' })
      continue
    }
    if (item.kind === 'feature') node.features.push(item)
    else node.changes.push(item)
  }

  return {
    schemaVersion: 'technical-notice-review-tree@1',
    structureSource: input.structureSource ?? (input.selectedPbom ? 'selected_pbom' : 'super_bom'),
    interpretationId: input.interpretationId,
    interpretationRevision: input.interpretationRevision,
    superBom: jsonObject(input.superBom),
    selectedPbom: input.selectedPbom ? jsonObject(input.selectedPbom) : null,
    nodes,
    unlocated
  }
}

function locateFeature(item: TechnicalNoticeReviewItemRow, nodes: SuperBomNode[]) {
  const value = payloadValue(item)
  const ownerType = text(value['ownerType'])
  const ownerRef = text(value['ownerRef'])
  if (ownerType === 'root') return resultFor(rootNodes(nodes), 'root_feature')
  if (ownerType === 'component_role') {
    return resultFor(nodes.filter((node) => nodeRoleKeys(node).has(normalize(ownerRef))), 'component_role')
  }
  if (ownerType === 'structure_node') {
    return resultFor(nodes.filter((node) => nodeTypeKeys(node).has(normalize(ownerRef))), 'structure_node')
  }
  return { status: 'unmatched' as const, nodeKeys: [], reason: 'feature_owner_missing' }
}

function locateChange(item: TechnicalNoticeReviewItemRow, nodes: SuperBomNode[]) {
  const value = payloadValue(item)
  const operationType = text(value['operationType'])
  if (operationType === 'update_root_attribute') return resultFor(rootNodes(nodes), 'root_change')
  if (operationType === 'add_component') {
    const destination = object(value['destinationParent'])
    return locateByHints(nodes, {
      materialNumber: text(destination['materialNumber']),
      componentRole: text(destination['componentRole']),
      nodeType: text(destination['nodeType'])
    }, 'parent_target')
  }
  const hints = object(value['sourceComponent'])
  return locateByHints(nodes, {
    materialNumber: text(hints['materialNumber']),
    componentRole: text(hints['componentRole']),
    nodeType: text(hints['nodeType'])
  }, 'change_target')
}

function locateByHints(
  nodes: SuperBomNode[],
  hints: { materialNumber?: string; componentRole?: string; nodeType?: string },
  reason: string
) {
  let candidates = nodes
  let supplied = false
  if (hints.materialNumber) {
    supplied = true
    const key = normalize(hints.materialNumber)
    candidates = candidates.filter((node) => nodeIdentityKeys(node).has(key))
  }
  if (hints.componentRole) {
    supplied = true
    const key = normalize(hints.componentRole)
    candidates = candidates.filter((node) => nodeRoleKeys(node).has(key))
  }
  if (hints.nodeType) {
    supplied = true
    const key = normalize(hints.nodeType)
    candidates = candidates.filter((node) => nodeTypeKeys(node).has(key))
  }
  if (!supplied) return { status: 'unmatched' as const, nodeKeys: [], reason: `${reason}_missing` }
  return resultFor(candidates, reason)
}

function resultFor(nodes: SuperBomNode[], reason: string) {
  return {
    status: nodes.length === 1 ? 'matched' as const : nodes.length ? 'ambiguous' as const : 'unmatched' as const,
    nodeKeys: nodes.map((node) => node.nodeKey),
    reason: nodes.length === 1 ? `${reason}_matched` : nodes.length ? `${reason}_ambiguous` : `${reason}_unmatched`
  }
}

function rootNodes(nodes: SuperBomNode[]) {
  const keys = new Set(nodes.map((node) => node.nodeKey))
  return nodes.filter((node) => !node.parentNodeKey || !keys.has(node.parentNodeKey))
}

function nodeIdentityKeys(node: SuperBomNode) {
  return normalizedSet([
    node.nodeKey,
    node.specification,
    metadataText(node, 'materialNumber'),
    metadataText(node, 'materialNo'),
    metadataText(node, 'itemNumber'),
    metadataText(node, 'code')
  ])
}

function nodeRoleKeys(node: SuperBomNode) {
  return normalizedSet([
    node.nodeKey,
    metadataText(node, 'componentRole'),
    metadataText(node, 'role')
  ])
}

function nodeTypeKeys(node: SuperBomNode) {
  return normalizedSet([
    node.nodeType,
    metadataText(node, 'structureNodeType'),
    metadataText(node, 'nodeType')
  ])
}

function metadataText(node: SuperBomNode, key: string) {
  const value = node.metadata[key]
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined
}

function normalizedSet(values: Array<string | undefined>) {
  return new Set(values.map((value) => normalize(value ?? '')).filter(Boolean))
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[\s_\-./\\]+/g, '')
}

function payloadValue(item: TechnicalNoticeReviewItemRow) {
  const payload = object(item.payload)
  return object(payload['value'])
}

function object(value: JsonValue | undefined): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {}
}

function text(value: JsonValue | undefined) {
  return typeof value === 'string' ? value.trim() : ''
}

function jsonObject(value: object): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}
