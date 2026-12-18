import { normalizeFeatureTextFormat } from './feature-value-format'
import type { SuperBomFeature } from './super-bom-model'
import type { JsonObject, JsonValue } from './types'

export const PBOM_FACET_CONTRACT_VERSION = 'pbom-facet-cascade-v2'

export type PbomFacetGroup = 'identity' | 'core' | 'configuration' | 'advanced'

export interface PbomFacetRoot {
  id: string
}

export interface PbomFacetFeatureValue {
  rootId: string
  featureKey: string
  normalizedValue: JsonValue
}

export interface PbomFacetCaseFeature {
  featureKey: string
  normalizedValue: JsonValue | null
  status: 'confirmed' | 'missing' | 'invalid'
  requiredForMatch: boolean
}

export interface PbomFacetOption {
  token: string
  value: JsonValue
  label: string
  count: number
  available: boolean
  recommended: boolean
}

export interface PbomFacetStep {
  featureKey: string
  featureName: string
  description?: string
  valueType: SuperBomFeature['valueType']
  widget: 'select' | 'multi_select' | 'number_range' | 'text'
  group: PbomFacetGroup
  priority: number
  position: number
  requiredForMatch: boolean
  locked: boolean
  source: 'baseline' | 'manual' | 'development_override' | 'unselected'
  developmentOverrideAvailable: boolean
  selectedValue: JsonValue | null
  selectedToken?: string
  remainingBefore: number
  remainingAfter: number
  options: PbomFacetOption[]
}

export interface PbomFacetCascadeResult {
  contractVersion: typeof PBOM_FACET_CONTRACT_VERSION
  totalPbomCount: number
  baselineEligiblePbomCount: number
  workingSetPbomCount: number
  remainingPbomCount: number
  remainingRootIds: string[]
  acceptedManualFilters: JsonObject
  acceptedDevelopmentOverrides: JsonObject
  acceptedFilters: JsonObject
  unresolvedRequiredFeatureKeys: string[]
  developmentOverride: boolean
  clearedManualFilters: Array<{ featureKey: string; reason: 'unknown_feature' | 'baseline_locked' | 'no_remaining_pbom' }>
  steps: PbomFacetStep[]
}

export function buildPbomFacetCascade(input: {
  definitions: SuperBomFeature[]
  roots: PbomFacetRoot[]
  candidateFeatures: PbomFacetFeatureValue[]
  caseFeatures: PbomFacetCaseFeature[]
  manualFilters?: JsonObject
  developmentOverride?: boolean
}): PbomFacetCascadeResult {
  const developmentOverride = input.developmentOverride === true
  const definitions = orderDefinitions(input.definitions.filter((item) => item.selectionPolicy?.visible !== false))
  const definitionByKey = new Map(definitions.map((item) => [normalizeKey(item.key), item]))
  const candidateByRoot = groupCandidateFeatures(input.candidateFeatures)
  const baselineControlledKeys = new Set(definitions
    .filter((item) => item.matchPolicy.requiredForMatch)
    .map((item) => normalizeKey(item.key)))
  const lockedByKey = new Map(input.caseFeatures
    .filter((item) => item.requiredForMatch && item.status === 'confirmed' && item.normalizedValue !== null)
    .map((item) => [normalizeKey(item.featureKey), item.normalizedValue!]))
  const clearedManualFilters: PbomFacetCascadeResult['clearedManualFilters'] = []
  const requestedManualFilters = new Map<string, JsonValue>()
  const requestedDevelopmentOverrides = new Map<string, JsonValue>()

  for (const [rawKey, value] of Object.entries(input.manualFilters ?? {})) {
    const key = normalizeKey(rawKey)
    if (!definitionByKey.has(key)) {
      clearedManualFilters.push({ featureKey: rawKey, reason: 'unknown_feature' })
      continue
    }
    if (lockedByKey.has(key) || (baselineControlledKeys.has(key) && !developmentOverride)) {
      clearedManualFilters.push({ featureKey: rawKey, reason: 'baseline_locked' })
      continue
    }
    if (baselineControlledKeys.has(key)) requestedDevelopmentOverrides.set(key, value)
    else requestedManualFilters.set(key, value)
  }

  const baselineEligibleRootIds = input.roots.map((item) => item.id).filter((rootId) => {
    const values = candidateByRoot.get(rootId) ?? new Map<string, JsonValue>()
    return [...lockedByKey.entries()].every(([key, expected]) => {
      const definition = definitionByKey.get(key)
      const actual = values.get(key)
      return definition && actual !== undefined
        ? valuesMatch(definition.matchPolicy.mode, expected, actual)
        : false
    })
  })
  const workingRootIds = developmentOverride
    ? input.roots.map((item) => item.id).filter((rootId) => {
      const values = candidateByRoot.get(rootId) ?? new Map<string, JsonValue>()
      return [...lockedByKey.entries()].every(([key, expected]) => {
        const definition = definitionByKey.get(key)
        const actual = values.get(key)
        return actual === undefined || Boolean(definition && valuesMatch(definition.matchPolicy.mode, expected, actual))
      })
    })
    : baselineEligibleRootIds
  let remainingRootIds = workingRootIds
  const acceptedManualFilters: JsonObject = {}
  const acceptedDevelopmentOverrides: JsonObject = {}
  const steps: PbomFacetStep[] = []

  for (const definition of definitions) {
    const key = normalizeKey(definition.key)
    const lockedValue = lockedByKey.get(key)
    const requestedValue = requestedManualFilters.get(key)
    const requestedDevelopmentValue = requestedDevelopmentOverrides.get(key)
    const remainingBefore = remainingRootIds.length
    const developmentOverrideAvailable = developmentOverride && baselineControlledKeys.has(key) && lockedValue === undefined
    const options = buildOptions(definition, remainingRootIds, candidateByRoot, developmentOverrideAvailable)
    let selectedValue = lockedValue ?? requestedDevelopmentValue ?? requestedValue ?? null
    let source: PbomFacetStep['source'] = lockedValue !== undefined
      ? 'baseline'
      : requestedDevelopmentValue !== undefined
        ? 'development_override'
        : requestedValue !== undefined
          ? 'manual'
          : 'unselected'

    const requestedSelection = requestedDevelopmentValue ?? requestedValue
    const acceptsDevelopmentFreeForm = source === 'development_override'
      && developmentOverrideAvailable
      && allowsDevelopmentFreeForm(definition)
    if (requestedSelection !== undefined
      && !acceptsDevelopmentFreeForm
      && !options.some((item) => item.available && valuesMatch(definition.matchPolicy.mode, requestedSelection, item.value))) {
      selectedValue = null
      source = 'unselected'
      clearedManualFilters.push({ featureKey: definition.key, reason: 'no_remaining_pbom' })
    }
    if (source === 'manual' && selectedValue !== null) acceptedManualFilters[definition.key] = selectedValue
    if (source === 'development_override' && selectedValue !== null) acceptedDevelopmentOverrides[definition.key] = selectedValue
    if (selectedValue !== null) {
      remainingRootIds = remainingRootIds.filter((rootId) => {
        const actual = candidateByRoot.get(rootId)?.get(key)
        const tolerateMissingCandidateValue = developmentOverride
          && (source === 'baseline' || source === 'development_override')
        return actual === undefined
          ? tolerateMissingCandidateValue
          : valuesMatch(definition.matchPolicy.mode, selectedValue!, actual)
      })
    }

    steps.push({
      featureKey: definition.key,
      featureName: definition.name,
      ...(definition.description ? { description: definition.description } : {}),
      valueType: definition.valueType,
      widget: definition.selectionPolicy?.widget ?? defaultWidget(definition.valueType),
      group: definition.selectionPolicy?.group ?? (definition.matchPolicy.requiredForMatch ? 'core' : 'configuration'),
      priority: definition.selectionPolicy?.priority ?? 100,
      position: definition.position,
      requiredForMatch: definition.matchPolicy.requiredForMatch,
      locked: baselineControlledKeys.has(key) && !developmentOverrideAvailable,
      developmentOverrideAvailable,
      source,
      selectedValue,
      ...(selectedValue !== null ? { selectedToken: valueToken(selectedValue) } : {}),
      remainingBefore,
      remainingAfter: remainingRootIds.length,
      options
    })
  }

  const unresolvedRequiredFeatureKeys = definitions
    .filter((definition) => definition.matchPolicy.requiredForMatch)
    .map((definition) => normalizeKey(definition.key))
    .filter((key) => !lockedByKey.has(key)
      && !Object.keys(acceptedDevelopmentOverrides).some((acceptedKey) => normalizeKey(acceptedKey) === key))
  const acceptedFilters = { ...acceptedManualFilters, ...acceptedDevelopmentOverrides }

  return {
    contractVersion: PBOM_FACET_CONTRACT_VERSION,
    totalPbomCount: input.roots.length,
    baselineEligiblePbomCount: baselineEligibleRootIds.length,
    workingSetPbomCount: workingRootIds.length,
    remainingPbomCount: remainingRootIds.length,
    remainingRootIds,
    acceptedManualFilters,
    acceptedDevelopmentOverrides,
    acceptedFilters,
    unresolvedRequiredFeatureKeys,
    developmentOverride,
    clearedManualFilters,
    steps
  }
}

function orderDefinitions(definitions: SuperBomFeature[]) {
  const groupOrder: Record<PbomFacetGroup, number> = { identity: 0, core: 1, configuration: 2, advanced: 3 }
  return [...definitions].sort((left, right) => {
    const leftGroup = left.selectionPolicy?.group ?? (left.matchPolicy.requiredForMatch ? 'core' : 'configuration')
    const rightGroup = right.selectionPolicy?.group ?? (right.matchPolicy.requiredForMatch ? 'core' : 'configuration')
    return groupOrder[leftGroup] - groupOrder[rightGroup]
      || (left.selectionPolicy?.priority ?? 100) - (right.selectionPolicy?.priority ?? 100)
      || Number(right.matchPolicy.requiredForMatch) - Number(left.matchPolicy.requiredForMatch)
      || right.matchPolicy.weight - left.matchPolicy.weight
      || left.position - right.position
      || left.key.localeCompare(right.key)
  })
}

function groupCandidateFeatures(items: PbomFacetFeatureValue[]) {
  const result = new Map<string, Map<string, JsonValue>>()
  for (const item of items) {
    const values = result.get(item.rootId) ?? new Map<string, JsonValue>()
    values.set(normalizeKey(item.featureKey), item.normalizedValue)
    result.set(item.rootId, values)
  }
  return result
}

function buildOptions(
  definition: SuperBomFeature,
  rootIds: string[],
  candidateByRoot: Map<string, Map<string, JsonValue>>,
  allowDefinedOptionsWithoutCandidate = false
): PbomFacetOption[] {
  const key = normalizeKey(definition.key)
  const values = new Map<string, JsonValue>()
  const definedTokens = new Set<string>()
  for (const option of definition.options) {
    const value = jsonValue(option['value']) ?? jsonValue(option['code'])
    if (value !== undefined) {
      const token = valueToken(value)
      values.set(token, value)
      definedTokens.add(token)
    }
  }
  for (const rootId of rootIds) {
    const value = candidateByRoot.get(rootId)?.get(key)
    if (value !== undefined) values.set(valueToken(value), value)
  }
  const counted = [...values.values()].map((value) => ({
    token: valueToken(value),
    value,
    label: displayValue(value),
    count: rootIds.filter((rootId) => {
      const actual = candidateByRoot.get(rootId)?.get(key)
      return actual !== undefined && valuesMatch(definition.matchPolicy.mode, value, actual)
    }).length
  })).sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
  const recommendedCount = counted[0]?.count ?? 0
  return counted.map((item, index) => ({
    ...item,
    available: item.count > 0 || (allowDefinedOptionsWithoutCandidate && definedTokens.has(item.token)),
    recommended: index === 0 && item.count > 0 && item.count === recommendedCount
  }))
}

function valuesMatch(mode: SuperBomFeature['matchPolicy']['mode'], expected: JsonValue, actual: JsonValue) {
  if (mode === 'set_contains') {
    const expectedItems = Array.isArray(expected) ? expected : [expected]
    const actualItems = Array.isArray(actual) ? actual : [actual]
    const normalized = new Set(actualItems.map(valueToken))
    return expectedItems.every((item) => normalized.has(valueToken(item)))
  }
  if (mode === 'numeric_range') {
    const expectedNumber = numericValue(expected)
    if (expectedNumber === undefined) return false
    if (isJsonObject(actual)) {
      const min = numericValue(actual['min'] ?? actual['minimum'])
      const max = numericValue(actual['max'] ?? actual['maximum'])
      return (min === undefined || expectedNumber >= min) && (max === undefined || expectedNumber <= max)
    }
    const actualNumber = numericValue(actual)
    return actualNumber !== undefined && Math.abs(expectedNumber - actualNumber) <= Math.max(1e-9, Math.abs(expectedNumber) * 0.001)
  }
  if (mode === 'semantic') return normalizeText(displayValue(expected)) === normalizeText(displayValue(actual))
  return valueToken(expected) === valueToken(actual)
}

function jsonValue(value: unknown): JsonValue | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    const items = value.map(jsonValue)
    return items.every((item) => item !== undefined) ? items as JsonValue[] : undefined
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).map(([key, item]) => [key, jsonValue(item)] as const)
    if (entries.some(([, item]) => item === undefined)) return undefined
    return Object.fromEntries(entries) as JsonObject
  }
  return undefined
}

function valueToken(value: JsonValue): string {
  if (Array.isArray(value)) return JSON.stringify(value.map((item) => JSON.parse(valueToken(item)) as JsonValue))
  if (isJsonObject(value)) return JSON.stringify(Object.fromEntries(Object.keys(value).sort().map((key) => [key, JSON.parse(valueToken(value[key])) as JsonValue])))
  return JSON.stringify(typeof value === 'string' ? normalizeFeatureTextFormat(value) : value)
}

function displayValue(value: JsonValue): string {
  if (value === null) return '—'
  if (Array.isArray(value)) return value.map(displayValue).join('、')
  if (isJsonObject(value)) return Object.entries(value).map(([key, item]) => `${key}=${displayValue(item)}`).join('；')
  return String(value)
}

function defaultWidget(valueType: SuperBomFeature['valueType']): PbomFacetStep['widget'] {
  if (valueType === 'multi_enum') return 'multi_select'
  if (valueType === 'number') return 'number_range'
  if (valueType === 'string') return 'text'
  return 'select'
}

function allowsDevelopmentFreeForm(definition: SuperBomFeature) {
  const widget = definition.selectionPolicy?.widget ?? defaultWidget(definition.valueType)
  return (widget === 'text' || widget === 'number_range') && definition.options.length === 0
}

function numericValue(value: JsonValue | undefined) {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : undefined
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeKey(value: string) { return value.trim().toLowerCase().replace(/[^a-z0-9._\u4e00-\u9fff-]+/g, '_') }
function normalizeText(value: string) { return normalizeFeatureTextFormat(value) }
