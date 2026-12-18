import { createHash } from 'node:crypto'
import type {
  ConfigurationDifferenceDraft,
  ConfigurationProjectionDraft,
  ProjectionPbomNode
} from './configuration-projection'
import type { EvidenceReference, JsonObject, JsonValue, RequirementStatus, RiskLevel } from './types'

export interface TechnicalNoticeRequirement {
  id: string
  scopeId: string
  requirementKey: string
  normalizedValue: JsonValue
  unit?: string
  status: RequirementStatus
  confidence?: number
  evidence: EvidenceReference[]
}

type NoticeChangeAction = 'add' | 'remove' | 'replace' | 'update'

/**
 * Maps confirmed, repeatable notice-change scopes to an immutable PBOM tree.
 * Ambiguity is retained as a reviewable conflict instead of guessing a node.
 */
export function buildTechnicalNoticeChangeProjection(input: {
  requirements: TechnicalNoticeRequirement[]
  pbomNodes: ProjectionPbomNode[]
}): ConfigurationProjectionDraft {
  const scopes = groupChangeScopes(input.requirements.filter((item) => item.status === 'confirmed'))
  const differences = scopes.flatMap(([scopeId, requirements]) => {
    const action = normalizedAction(readString(requirements, ['change_action', 'action', 'change_type']))
    if (!action) return [conflict(scopeId, requirements, 'change_action_invalid', 'Change action must be add, remove, replace or update')]
    const confidence = minimumConfidence(requirements)
    if (confidence < 0.8) return [conflict(scopeId, requirements, 'change_confidence_low', 'Change scope confidence is below the human-review threshold')]
    const targetNodeKey = readString(requirements, ['target_node_key'])
    const targetItemNumber = readString(requirements, ['target_item_number', 'target_material_no', 'item_number', 'parent_item_number'])
    const matches = findTargets(input.pbomNodes, targetNodeKey, targetItemNumber)
    if (matches.length !== 1) {
      return [conflict(
        scopeId,
        requirements,
        matches.length ? 'change_target_ambiguous' : 'change_target_not_found',
        matches.length ? 'The technical-notice target matches more than one PBOM node' : 'The technical-notice target was not found in the selected PBOM'
      )]
    }
    const requestedQuantity = readNumber(requirements, ['quantity', 'new_quantity', 'target_quantity'])
    if (requestedQuantity !== undefined && requestedQuantity <= 0) {
      return [conflict(scopeId, requirements, 'change_quantity_invalid', 'Technical-notice quantity must be greater than zero')]
    }
    const target = matches[0]
    const draft = changeDraft(scopeId, requirements, action, target)
    return isEffectiveChange(draft, target) ? [draft] : []
  })
  if (!differences.length) return emptyProjection(input.pbomNodes.length)
  const impactedNodes = new Set(differences.flatMap((item) => item.affectedNodeKeys))
  differences.sort((left, right) => riskOrder(left.riskLevel) - riskOrder(right.riskLevel) || left.featureKey.localeCompare(right.featureKey))
  const seed = differences.map((item) => ({
    featureKey: item.featureKey,
    differenceType: item.differenceType,
    targetValue: item.targetValue,
    resolution: item.resolution,
    affectedNodeKeys: item.affectedNodeKeys,
    requirementIds: item.requirementIds
  }))
  return {
    algorithmVersion: 'technical-notice-change-v1',
    contentHash: createHash('sha256').update(stableJson(seed)).digest('hex'),
    totalNodeCount: input.pbomNodes.length,
    unchangedNodeCount: Math.max(0, input.pbomNodes.length - impactedNodes.size),
    differenceCount: differences.length,
    blockerCount: differences.filter((item) => item.differenceType === 'conflict').length,
    newMaterialCount: differences.filter((item) => item.requiresNewMaterial).length,
    differences
  }
}

function groupChangeScopes(requirements: TechnicalNoticeRequirement[]) {
  const grouped = new Map<string, TechnicalNoticeRequirement[]>()
  for (const requirement of requirements) {
    if (!hasActionKey(requirement.requirementKey)) continue
    const scopeId = requirement.scopeId.trim()
    if (!scopeId || scopeId === 'case') continue
    grouped.set(scopeId, requirements.filter((candidate) => candidate.scopeId === scopeId))
  }
  return [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right))
}

function changeDraft(
  scopeId: string,
  requirements: TechnicalNoticeRequirement[],
  action: NoticeChangeAction,
  target: ProjectionPbomNode
): ConfigurationDifferenceDraft {
  const materialNo = readString(requirements, ['replacement_item_number', 'new_item_number', 'replacement_material_no', 'material_no'])
  const materialName = readString(requirements, ['replacement_item_name', 'new_item_name', 'material_name'])
  const quantity = readNumber(requirements, ['quantity', 'new_quantity', 'target_quantity'])
  const unit = readString(requirements, ['unit']) ?? requirements.find((item) => item.unit)?.unit
  const attributeKey = readString(requirements, ['attribute_key', 'technical_field'])
  const attributeValue = readValue(requirements, ['technical_value', 'new_value', 'attribute_value'])
  const reason = readString(requirements, ['reason', 'change_reason'])
  const resolution: JsonObject = {
    action,
    effect: 'material_structure',
    sourceMode: 'technical_notice_change',
    scopeId,
    targetNodeKey: target.nodeKey
  }
  if (materialNo) resolution['materialNo'] = materialNo
  if (materialName) resolution['materialName'] = materialName
  if (quantity !== undefined) resolution['quantity'] = quantity
  if (unit) resolution['unit'] = unit
  if (attributeKey) resolution['attributeKey'] = attributeKey
  if (attributeValue !== undefined) resolution['attributeValue'] = attributeValue
  if (reason) resolution['reason'] = reason
  const targetValue: JsonObject = { action, targetNodeKey: target.nodeKey }
  if (materialNo) targetValue['materialNo'] = materialNo
  if (materialName) targetValue['materialName'] = materialName
  if (quantity !== undefined) targetValue['quantity'] = quantity
  if (unit) targetValue['unit'] = unit
  if (attributeKey) targetValue['attributeKey'] = attributeKey
  if (attributeValue !== undefined) targetValue['attributeValue'] = attributeValue
  return {
    featureKey: `technical_notice_change:${scopeId}`,
    featureName: reason || `${action.toUpperCase()} ${target.itemNumber}`,
    differenceType: action,
    pbomValue: pbomNodeSnapshot(target),
    targetValue,
    resolution,
    confidence: minimumConfidence(requirements),
    riskLevel: riskFor(action),
    requiresNewMaterial: ['add', 'replace'].includes(action) && !materialNo,
    affectedNodeKeys: [target.nodeKey],
    requirementIds: requirements.map((item) => item.id),
    evidenceCount: requirements.reduce((sum, item) => sum + item.evidence.length, 0),
    ruleCode: 'technical-notice-change-v1',
    ruleName: 'Technical notice change mapping',
    ruleExplanation: 'The confirmed repeatable change scope was deterministically mapped to one selected PBOM node.'
  }
}

function conflict(scopeId: string, requirements: TechnicalNoticeRequirement[], code: string, explanation: string): ConfigurationDifferenceDraft {
  return {
    featureKey: `technical_notice_change:${scopeId}`,
    featureName: `Technical notice change ${scopeId}`,
    differenceType: 'conflict',
    targetValue: readScopeSnapshot(requirements),
    resolution: { action: 'conflict', effect: 'material_structure', sourceMode: 'technical_notice_change', scopeId, conflictCode: code },
    confidence: minimumConfidence(requirements),
    riskLevel: 'high',
    requiresNewMaterial: false,
    affectedNodeKeys: [],
    requirementIds: requirements.map((item) => item.id),
    evidenceCount: requirements.reduce((sum, item) => sum + item.evidence.length, 0),
    ruleCode: code,
    ruleName: 'Technical notice change conflict',
    ruleExplanation: explanation
  }
}

function emptyProjection(totalNodeCount: number): ConfigurationProjectionDraft {
  return {
    algorithmVersion: 'technical-notice-change-v1',
    contentHash: createHash('sha256').update('[]').digest('hex'),
    totalNodeCount,
    unchangedNodeCount: totalNodeCount,
    differenceCount: 0,
    blockerCount: 0,
    newMaterialCount: 0,
    differences: []
  }
}

function findTargets(nodes: ProjectionPbomNode[], nodeKey?: string, itemNumber?: string) {
  if (nodeKey) return nodes.filter((node) => normalize(node.nodeKey) === normalize(nodeKey))
  if (itemNumber) return nodes.filter((node) => normalize(node.itemNumber) === normalize(itemNumber))
  return []
}

function isEffectiveChange(draft: ConfigurationDifferenceDraft, target: ProjectionPbomNode) {
  if (draft.differenceType === 'remove' || draft.differenceType === 'add') return true
  const materialNo = stringFromJson(draft.resolution['materialNo'])
  const quantity = numberFromJson(draft.resolution['quantity'])
  const unit = stringFromJson(draft.resolution['unit'])
  const attributeKey = stringFromJson(draft.resolution['attributeKey'])
  const attributeValue = draft.resolution['attributeValue']
  if (draft.differenceType === 'replace' && materialNo && normalize(materialNo) !== normalize(target.itemNumber)) return true
  if (quantity !== undefined && quantity !== target.quantity) return true
  if (unit && normalize(unit) !== normalize(target.unit ?? '')) return true
  if (attributeKey && stableJson(target.attributes[attributeKey]) !== stableJson(attributeValue)) return true
  return draft.requiresNewMaterial || Boolean(stringFromJson(draft.resolution['materialName']))
}

function pbomNodeSnapshot(node: ProjectionPbomNode): JsonObject {
  return {
    nodeKey: node.nodeKey,
    itemNumber: node.itemNumber,
    name: node.name,
    quantity: node.quantity ?? 1,
    unit: node.unit ?? 'EA',
    attributes: node.attributes
  }
}

function readScopeSnapshot(requirements: TechnicalNoticeRequirement[]): JsonObject {
  return Object.fromEntries(requirements.map((item) => [item.requirementKey, item.normalizedValue]))
}

function readString(requirements: TechnicalNoticeRequirement[], keys: string[]) {
  return stringFromJson(readValue(requirements, keys))
}

function readNumber(requirements: TechnicalNoticeRequirement[], keys: string[]) {
  return numberFromJson(readValue(requirements, keys))
}

function readValue(requirements: TechnicalNoticeRequirement[], keys: string[]): JsonValue | undefined {
  const normalizedKeys = new Set(keys.map(normalize))
  return requirements.find((item) => normalizedKeys.has(normalize(item.requirementKey)))?.normalizedValue
}

function stringFromJson(value: JsonValue | undefined) {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function numberFromJson(value: JsonValue | undefined) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function normalizedAction(value: string | undefined): NoticeChangeAction | undefined {
  const normalizedValue = normalize(value ?? '')
  const aliases: Record<string, NoticeChangeAction> = {
    add: 'add', new: 'add', create: 'add', 新增: 'add', 添加: 'add',
    remove: 'remove', delete: 'remove', 删除: 'remove', 移除: 'remove',
    replace: 'replace', substitute: 'replace', 替换: 'replace',
    update: 'update', modify: 'update', 修改: 'update', 更新: 'update'
  }
  return aliases[normalizedValue]
}

function hasActionKey(value: string) {
  return ['change_action', 'action', 'change_type'].includes(normalize(value))
}

function minimumConfidence(requirements: TechnicalNoticeRequirement[]) {
  return requirements.reduce((minimum, item) => Math.min(minimum, item.confidence ?? 0), 1)
}

function riskFor(action: NoticeChangeAction): RiskLevel {
  return ['add', 'replace', 'remove'].includes(action) ? 'medium' : 'low'
}

function riskOrder(value: RiskLevel) {
  return value === 'high' || value === 'critical' ? 0 : value === 'medium' ? 1 : 2
}

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_')
}

function stableJson(value: JsonValue | undefined): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}
