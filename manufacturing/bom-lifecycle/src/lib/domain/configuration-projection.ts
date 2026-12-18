import { createHash } from 'node:crypto'
import type { JsonObject, JsonValue, RiskLevel } from './types'
import { getSuperBomFeatures, type SuperBomModel } from './super-bom-model'
import { createFeatureValueMatcher } from './feature-value-comparison'

type SuperBomRule = SuperBomModel['rules'][number]

export type ConfigurationProjectionEffect = 'root_attribute' | 'material_structure'

export interface ProjectionCaseFeature {
  featureKey: string
  featureName: string
  normalizedValue: JsonValue
  confidence: number
  requiredForMatch: boolean
  requirementIds: string[]
  evidenceCount: number
}

export interface ProjectionPbomFeature {
  featureKey: string
  featureName: string
  normalizedValue: JsonValue
}

export interface ProjectionPbomNode {
  nodeKey: string
  parentNodeKey?: string
  itemNumber: string
  name: string
  attributes: JsonObject
  quantity?: number
  unit?: string
}

export interface ConfigurationDifferenceDraft {
  featureKey: string
  featureName: string
  differenceType: 'add' | 'replace' | 'remove' | 'update' | 'conflict'
  pbomValue?: JsonValue
  targetValue: JsonValue
  resolution: JsonObject
  confidence: number
  riskLevel: RiskLevel
  requiresNewMaterial: boolean
  affectedNodeKeys: string[]
  requirementIds: string[]
  evidenceCount: number
  ruleCode?: string
  ruleName?: string
  ruleExplanation?: string
}

export interface ConfigurationProjectionDraft {
  algorithmVersion: 'configuration-projection-v2' | 'technical-notice-change-v1'
  contentHash: string
  totalNodeCount: number
  unchangedNodeCount: number
  differenceCount: number
  blockerCount: number
  newMaterialCount: number
  differences: ConfigurationDifferenceDraft[]
}

/**
 * Builds a deterministic Case overlay. The standard PBOM remains immutable;
 * only non-equal governed features become reviewable differences.
 */
export function buildConfigurationProjection(input: {
  caseFeatures: ProjectionCaseFeature[]
  pbomFeatures: ProjectionPbomFeature[]
  pbomNodes: ProjectionPbomNode[]
  superBomModel: SuperBomModel
}): ConfigurationProjectionDraft {
  const pbomFeatures = new Map(input.pbomFeatures.map((item) => [normalizeKey(item.featureKey), item]))
  const definitions = new Map(getSuperBomFeatures(input.superBomModel).map(feature => [normalizeKey(feature.key), feature]))
  const equivalent = createFeatureValueMatcher(input.superBomModel.terminology)
  const impactedNodes = new Set<string>()
  const differences: ConfigurationDifferenceDraft[] = []

  for (const feature of input.caseFeatures) {
    const current = pbomFeatures.get(normalizeKey(feature.featureKey))
    if (current && equivalent(definitions.get(normalizeKey(feature.featureKey)), feature.normalizedValue, current.normalizedValue)) continue

    const rule = findRule(input.superBomModel.rules, feature.featureKey)
    const effect = projectionEffectForRule(rule)
    const targetNodeKey = rule?.targetNodeKey
    const matchedNode = effect === 'root_attribute'
      ? findRootNode(input.pbomNodes)
      : findTargetNode(input.pbomNodes, targetNodeKey, feature)
    const differenceType = differenceTypeFor(feature.requiredForMatch, current, rule, effect)
    const requiresNewMaterial = effect === 'material_structure'
      && ['add', 'replace'].includes(differenceType)
      && !materialNoFromRule(rule)
    const affectedNodeKeys = matchedNode ? [matchedNode.nodeKey] : input.pbomNodes[0] ? [input.pbomNodes[0].nodeKey] : []
    for (const nodeKey of affectedNodeKeys) impactedNodes.add(nodeKey)

    const resolution: JsonObject = {
      action: differenceType,
      effect,
      featureKey: feature.featureKey,
      targetNodeKey: targetNodeKey ?? matchedNode?.nodeKey ?? null
    }
    const suggestedMaterialNo = materialNoFromRule(rule)
    if (suggestedMaterialNo) resolution['materialNo'] = suggestedMaterialNo
    if (rule?.payload && typeof rule.payload === 'object' && !Array.isArray(rule.payload)) resolution['rulePayload'] = rule.payload as JsonObject

    differences.push({
      featureKey: feature.featureKey,
      featureName: feature.featureName,
      differenceType,
      pbomValue: current?.normalizedValue,
      targetValue: feature.normalizedValue,
      resolution,
      confidence: feature.confidence,
      riskLevel: riskFor(feature.requiredForMatch, differenceType, feature.confidence),
      requiresNewMaterial,
      affectedNodeKeys,
      requirementIds: feature.requirementIds,
      evidenceCount: feature.evidenceCount,
      ruleCode: rule?.code,
      ruleName: rule?.name,
      ruleExplanation: rule?.explanation
    })
  }

  differences.sort((left, right) => riskOrder(left.riskLevel) - riskOrder(right.riskLevel) || left.featureKey.localeCompare(right.featureKey))
  const seed = differences.map((item) => ({
    featureKey: item.featureKey,
    differenceType: item.differenceType,
    effect: item.resolution['effect'],
    pbomValue: item.pbomValue ?? null,
    targetValue: item.targetValue,
    affectedNodeKeys: item.affectedNodeKeys,
    ruleCode: item.ruleCode ?? null
  }))

  return {
    algorithmVersion: 'configuration-projection-v2',
    contentHash: createHash('sha256').update(stableJson(seed)).digest('hex'),
    totalNodeCount: input.pbomNodes.length,
    unchangedNodeCount: Math.max(0, input.pbomNodes.length - impactedNodes.size),
    differenceCount: differences.length,
    blockerCount: differences.filter((item) => item.differenceType === 'conflict').length,
    newMaterialCount: differences.filter((item) => item.requiresNewMaterial).length,
    differences
  }
}

function differenceTypeFor(
  required: boolean,
  current: ProjectionPbomFeature | undefined,
  rule: SuperBomRule | undefined,
  effect: ConfigurationProjectionEffect
) {
  if (effect === 'root_attribute') {
    if (!current || rule?.action === 'derive') return 'update' as const
    return 'update' as const
  }
  if (rule?.action === 'exclude') return 'remove' as const
  if (!current || rule?.action === 'include') return 'add' as const
  if (rule?.action === 'replace') return 'replace' as const
  if (required && !rule) return 'conflict' as const
  return 'update' as const
}

function findRule(rules: SuperBomRule[], featureKey: string) {
  const key = normalizeKey(featureKey)
  return [...rules]
    .sort((left, right) => right.priority - left.priority)
    .find((rule) => {
      if (!rule.active) return false
      const payloadFeatureKey = objectString(rule.payload, 'featureKey')
      if (payloadFeatureKey && normalizeKey(payloadFeatureKey) === key) return true
      return normalizeKey(stableJson(rule.condition)).includes(key)
    })
}

function projectionEffectForRule(rule: SuperBomRule | undefined): ConfigurationProjectionEffect {
  return !rule || rule.action === 'derive' ? 'root_attribute' : 'material_structure'
}

function findRootNode(nodes: ProjectionPbomNode[]) {
  return nodes.find((node) => !node.parentNodeKey) ?? nodes[0]
}

/**
 * Reads the persisted projection effect and safely classifies projections
 * created before the effect contract was introduced.
 */
export function configurationProjectionEffect(input: {
  resolution: JsonObject
  ruleCode?: string
  differenceType: ConfigurationDifferenceDraft['differenceType']
}): ConfigurationProjectionEffect {
  const persisted = input.resolution['effect']
  if (persisted === 'root_attribute' || persisted === 'material_structure') return persisted
  if (input.ruleCode || ['replace', 'remove'].includes(input.differenceType)) return 'material_structure'
  return 'root_attribute'
}

function findTargetNode(nodes: ProjectionPbomNode[], targetNodeKey: string | undefined, feature: ProjectionCaseFeature) {
  if (targetNodeKey) {
    const exact = nodes.find((node) => normalizeKey(node.nodeKey) === normalizeKey(targetNodeKey))
    if (exact) return exact
    const bound = nodes.find((node) => ['role', 'nodeRole', 'superBomNodeKey'].some((key) => normalizeKey(String(node.attributes[key] ?? '')) === normalizeKey(targetNodeKey)))
    if (bound) return bound
  }
  const tokens = [feature.featureKey, feature.featureName].map(normalizeKey).filter((value) => value.length > 2)
  return nodes.find((node) => tokens.some((token) => normalizeKey(`${node.itemNumber} ${node.name} ${stableJson(node.attributes)}`).includes(token)))
}

function materialNoFromRule(rule: SuperBomRule | undefined) {
  return rule ? objectString(rule.payload, 'materialNo') ?? objectString(rule.payload, 'itemNumber') : undefined
}

function objectString(value: unknown, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const candidate = (value as Record<string, unknown>)[key]
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined
}

function riskFor(required: boolean, type: ConfigurationDifferenceDraft['differenceType'], confidence: number): RiskLevel {
  if (type === 'conflict' || required) return 'high'
  if (type === 'add' || type === 'replace' || confidence < 0.8) return 'medium'
  return 'low'
}

function riskOrder(value: RiskLevel) {
  return value === 'high' ? 0 : value === 'medium' ? 1 : 2
}

function normalizeKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_')
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
  }
  return JSON.stringify(value)
}
