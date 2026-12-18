import { getSuperBomFeatures } from './super-bom-model'
import { createHash } from 'node:crypto'
import type { JsonObject, JsonValue, ValidationIssue } from './types'
import { parseSuperBomModel, type SuperBomFeature, type SuperBomModel } from './super-bom-model'

export interface FeatureSourceRequirement {
  id: string
  scopeId: string
  requirementKey: string
  normalizedValue: JsonValue
  unit?: string
  status: string
  confidence?: number
  confidenceBand?: string
  evidenceCount: number
}

export interface ProjectedCaseFeature {
  scopeId: string
  featureKey: string
  featureName: string
  normalizedValue: JsonValue | null
  unit?: string
  status: 'confirmed' | 'missing' | 'invalid'
  requiredForMatch: boolean
  matchPolicy: JsonObject
  confidence?: number
  confidenceBand?: string
  requirementIds: string[]
  evidenceCount: number
}

export interface CaseFeatureProjection {
  items: ProjectedCaseFeature[]
  issues: ValidationIssue[]
  featureCount: number
  confirmedCount: number
  missingRequiredForMatchCount: number
  contentHash: string
}

export function buildCaseFeatureProjection(
  rawModel: SuperBomModel | JsonObject,
  requirements: FeatureSourceRequirement[]
): CaseFeatureProjection {
  const model = parseSuperBomModel(rawModel)
  const confirmed = requirements.filter((item) => item.status === 'confirmed')
  const scopes = [...new Set((confirmed.length ? confirmed : requirements).map((item) => item.scopeId || 'case'))]
  if (!scopes.length) scopes.push('case')
  const items: ProjectedCaseFeature[] = []
  const issues: ValidationIssue[] = []
  for (const scopeId of scopes.sort()) {
    for (const feature of getSuperBomFeatures(model).filter(feature => feature.ownerKind === 'root').slice().sort((left, right) => left.position - right.position || left.key.localeCompare(right.key))) {
      const source = confirmed.find((item) => item.scopeId === scopeId && normalizeKey(item.requirementKey) === normalizeKey(feature.key))
      if (!source || source.normalizedValue === null) {
        items.push(projectedMissing(scopeId, feature))
        if (feature.matchPolicy.requiredForMatch) {
          issues.push({
            code: 'required_match_feature_missing',
            severity: 'error',
            target: `${scopeId}:${feature.key}`,
            message: `Feature '${feature.name}' is required for PBOM matching but has no confirmed Requirement`
          })
        }
        continue
      }
      const validity = validateFeatureValue(feature, source.normalizedValue)
      items.push({
        scopeId,
        featureKey: feature.key,
        featureName: feature.name,
        normalizedValue: source.normalizedValue,
        unit: source.unit,
        status: validity ? 'confirmed' : 'invalid',
        requiredForMatch: feature.matchPolicy.requiredForMatch,
        matchPolicy: cloneJson(feature.matchPolicy),
        confidence: source.confidence,
        confidenceBand: source.confidenceBand,
        requirementIds: [source.id],
        evidenceCount: source.evidenceCount
      })
      if (!validity) {
        issues.push({
          code: 'feature_value_invalid',
          severity: feature.matchPolicy.requiredForMatch ? 'error' : 'warning',
          target: `${scopeId}:${feature.key}`,
          message: `Confirmed Requirement value does not satisfy Super BOM Feature '${feature.name}'`
        })
      }
    }
  }
  const hashInput = items.map((item) => ({
    scopeId: item.scopeId,
    featureKey: item.featureKey,
    normalizedValue: item.normalizedValue,
    unit: item.unit ?? null,
    status: item.status,
    requirementIds: item.requirementIds
  }))
  return {
    items,
    issues,
    featureCount: items.length,
    confirmedCount: items.filter((item) => item.status === 'confirmed').length,
    missingRequiredForMatchCount: issues.filter((item) => item.code === 'required_match_feature_missing').length,
    contentHash: createHash('sha256').update(stableJson(hashInput)).digest('hex')
  }
}

function projectedMissing(scopeId: string, feature: SuperBomFeature): ProjectedCaseFeature {
  return {
    scopeId,
    featureKey: feature.key,
    featureName: feature.name,
    normalizedValue: null,
    status: 'missing',
    requiredForMatch: feature.matchPolicy.requiredForMatch,
    matchPolicy: cloneJson(feature.matchPolicy),
    requirementIds: [],
    evidenceCount: 0
  }
}

function validateFeatureValue(feature: SuperBomFeature, value: JsonValue): boolean {
  if (feature.valueType === 'string') return typeof value === 'string' || typeof value === 'number'
  if (feature.valueType === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (feature.valueType === 'boolean') return typeof value === 'boolean'
  const options = feature.options.flatMap((item) => {
    const option = item['value'] ?? item['code'] ?? item['label']
    return typeof option === 'string' || typeof option === 'number' ? [String(option)] : []
  })
  if (feature.valueType === 'multi_enum') {
    return Array.isArray(value) && value.every((item) => typeof item === 'string' && (!options.length || options.includes(item)))
  }
  return typeof value === 'string' && (!options.length || options.includes(value))
}

function normalizeKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9._\u4e00-\u9fff-]+/g, '_')
}

function cloneJson(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`
}
