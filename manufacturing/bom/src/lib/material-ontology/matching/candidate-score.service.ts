import { Injectable } from '@nestjs/common'
import type {
  MaterialAttributeDifferenceDto,
  MaterialMatchCandidateDto,
  MaterialNormalizedDraft,
  MaterialNormalizedValue
} from '../contracts'
import type {
  MaterialAttributeDefinition,
  MaterialCategory,
  MaterialCategoryAttributePolicy
} from '../entities'
import type { RecalledMaterialCandidate } from './candidate-recall.service'

export type MaterialScoringContext = {
  categories: MaterialCategory[]
  attributes: MaterialAttributeDefinition[]
  policies: MaterialCategoryAttributePolicy[]
}

@Injectable()
export class CandidateScoreService {
  score(
    draft: MaterialNormalizedDraft,
    recalled: RecalledMaterialCandidate,
    context: MaterialScoringContext
  ): MaterialMatchCandidateDto & { nameScore: number } {
    const material = recalled.profile.material
    const materialId = material.id
    if (!materialId) throw new Error('Recalled canonical material id is unavailable')
    const queryCategory = context.categories.find((item) => item.code === draft.primaryCategoryCode)
    const candidateCategory = context.categories.find((item) => item.id === material.primaryCategoryId || item.code === material.primaryCategoryCode)
    const categoryAllowed = Boolean(
      queryCategory && candidateCategory && (
        queryCategory.id === candidateCategory.id
        || (queryCategory.analogGroupCode && queryCategory.analogGroupCode === candidateCategory.analogGroupCode)
      )
    )
    const categoryScore = queryCategory?.id === candidateCategory?.id ? 1 : categoryAllowed ? 0.7 : 0
    const policies = context.policies.filter((item) => item.categoryId === queryCategory?.id)
    const definitionCodeById = new Map(context.attributes.map((item) => [item.id, item.code]))
    const queryValues = new Map((draft.attributes ?? []).map((item) => [item.attributeCode, item.value]))
    const candidateValues = new Map(recalled.profile.attributes.map((item) => [item.attributeCode, item.normalizedValue]))
    const differences: MaterialAttributeDifferenceDto[] = []
    let weighted = 0
    let totalWeight = 0
    let hardFilterPassed = categoryAllowed
    for (const policy of policies) {
      const code = definitionCodeById.get(policy.attributeDefinitionId)
      if (!code) continue
      const queryValue = queryValues.get(code)
      const candidateValue = candidateValues.get(code)
      const comparison = compareValues(queryValue, candidateValue, policy)
      differences.push({
        attributeCode: code,
        result: comparison.result,
        queryValue,
        candidateValue,
        score: comparison.score,
        hardFilter: policy.matchRole === 'hard_filter'
      })
      if (queryValue !== undefined || candidateValue !== undefined) {
        totalWeight += policy.weight
        weighted += comparison.score * policy.weight
      }
      if (
        policy.matchRole === 'hard_filter'
        && (comparison.result === 'conflict' || (comparison.result !== 'match' && policy.missingPolicy === 'block'))
      ) hardFilterPassed = false
    }
    const structuredScore = totalWeight ? clamp(weighted / totalWeight) : recalled.lexicalScore
    const nameScore = recalled.lexicalScore
    const signals = [
      { value: nameScore, weight: 0.1, available: true },
      { value: recalled.identityScore, weight: 0.25, available: recalled.vectorAvailable },
      { value: recalled.specificationScore, weight: 0.25, available: recalled.vectorAvailable },
      { value: recalled.applicationScore, weight: 0.1, available: recalled.vectorAvailable },
      { value: structuredScore, weight: 0.25, available: totalWeight > 0 },
      { value: categoryScore, weight: 0.05, available: true }
    ].filter((item) => item.available)
    const availableWeight = signals.reduce((sum, item) => sum + item.weight, 0)
    const score = clamp(
      signals.reduce((sum, item) => sum + item.value * item.weight, 0) / availableWeight
      - penalty(differences, queryValues, candidateValues)
    )
    return {
      candidateMaterialId: materialId,
      canonicalName: material.materialName ?? material.materialNo ?? materialId,
      materialNo: material.materialNo,
      categoryCode: material.primaryCategoryCode,
      rank: 0,
      score,
      identityScore: recalled.identityScore,
      specificationScore: recalled.specificationScore,
      applicationScore: recalled.applicationScore,
      structuredScore,
      categoryScore,
      hardFilterPassed,
      differences,
      warnings: categoryAllowed ? [] : ['category_not_in_allowed_analog_group'],
      nameScore
    }
  }
}

function compareValues(
  query: MaterialNormalizedValue | undefined,
  candidate: MaterialNormalizedValue | undefined,
  policy: MaterialCategoryAttributePolicy
): { result: MaterialAttributeDifferenceDto['result']; score: number } {
  if (!query) return { result: 'missing_query', score: missingScore(policy) }
  if (!candidate) return { result: 'missing_candidate', score: missingScore(policy) }
  if (query.kind !== candidate.kind) return { result: 'conflict', score: 0 }
  switch (policy.operator) {
    case 'numeric_tolerance': {
      const left = numericValue(query)
      const right = numericValue(candidate)
      if (left === undefined || right === undefined) return { result: 'conflict', score: 0 }
      const allowed = Math.max(policy.absoluteTolerance ?? 0, Math.abs(left) * (policy.relativeTolerance ?? 0))
      const difference = Math.abs(left - right)
      return difference <= allowed
        ? { result: 'match', score: allowed > 0 ? clamp(1 - difference / (allowed * 2)) : 1 }
        : { result: 'conflict', score: 0 }
    }
    case 'range_overlap': {
      const left = rangeValue(query)
      const right = rangeValue(candidate)
      if (!left || !right) return { result: 'conflict', score: 0 }
      const overlap = Math.max(0, Math.min(left.max, right.max) - Math.max(left.min, right.min))
      const union = Math.max(left.max, right.max) - Math.min(left.min, right.min)
      return overlap > 0 || (left.min === right.min && left.max === right.max)
        ? { result: 'match', score: union ? clamp(overlap / union) : 1 }
        : { result: 'conflict', score: 0 }
    }
    case 'set_contains': {
      const querySet = valueSet(query)
      const candidateSet = valueSet(candidate)
      const matched = [...querySet].every((item) => candidateSet.has(item))
      return matched ? { result: 'match', score: 1 } : { result: 'conflict', score: 0 }
    }
    case 'text_semantic': {
      const score = textSimilarity(displayValue(query), displayValue(candidate))
      return score >= 0.5 ? { result: 'match', score } : { result: 'conflict', score }
    }
    case 'exact':
    case 'enum_equal': {
      const matched = displayValue(query).toLocaleUpperCase() === displayValue(candidate).toLocaleUpperCase()
      return matched ? { result: 'match', score: 1 } : { result: 'conflict', score: 0 }
    }
  }
}

function numericValue(value: MaterialNormalizedValue) {
  if (value.kind === 'number') return value.value
  if (value.kind === 'tolerance') return value.nominal
  return undefined
}

function rangeValue(value: MaterialNormalizedValue) {
  if (value.kind === 'range') return { min: value.min ?? Number.NEGATIVE_INFINITY, max: value.max ?? Number.POSITIVE_INFINITY }
  if (value.kind === 'tolerance') return { min: value.nominal - value.minus, max: value.nominal + value.plus }
  if (value.kind === 'number') return { min: value.value, max: value.value }
  return undefined
}

function valueSet(value: MaterialNormalizedValue) {
  return new Set((value.kind === 'list' ? value.items : [value]).map(displayValue))
}

function displayValue(value: MaterialNormalizedValue): string {
  switch (value.kind) {
    case 'text': return value.value.trim()
    case 'number': return `${value.value}:${value.unitCode ?? ''}`
    case 'boolean': return String(value.value)
    case 'enum': return value.code
    case 'range': return `${value.min ?? ''}..${value.max ?? ''}:${value.unitCode ?? ''}`
    case 'tolerance': return `${value.nominal}+${value.plus}-${value.minus}:${value.unitCode}`
    case 'list': return value.items.map(displayValue).sort().join('|')
  }
}

function textSimilarity(left: string, right: string) {
  const a = tokens(left)
  const b = tokens(right)
  if (!a.size || !b.size) return 0
  let intersection = 0
  a.forEach((item) => { if (b.has(item)) intersection += 1 })
  const tokenScore = intersection / new Set([...a, ...b]).size
  const characterScore = diceCoefficient(normalizeText(left), normalizeText(right))
  return Math.max(tokenScore, characterScore)
}

function tokens(value: string) {
  return new Set(value.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))
}

function missingScore(policy: MaterialCategoryAttributePolicy) {
  return policy.missingPolicy === 'ignore' ? 1 : policy.missingPolicy === 'penalize' ? 0.35 : 0
}

function penalty(
  differences: MaterialAttributeDifferenceDto[],
  queryValues: Map<string, MaterialNormalizedValue>,
  candidateValues: Map<string, MaterialNormalizedValue>
) {
  const missing = differences.filter((item) => item.result.startsWith('missing')
    && (queryValues.has(item.attributeCode) || candidateValues.has(item.attributeCode))).length
  const conflicts = differences.filter((item) => item.result === 'conflict' && !item.hardFilter).length
  return Math.min(0.3, missing * 0.025 + conflicts * 0.06)
}

function normalizeText(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

function diceCoefficient(left: string, right: string) {
  if (!left || !right) return 0
  if (left === right) return 1
  const a = shingles(left)
  const b = shingles(right)
  let intersection = 0
  for (const item of a) if (b.has(item)) intersection += 1
  return a.size + b.size ? 2 * intersection / (a.size + b.size) : 0
}

function shingles(value: string) {
  const characters = [...value]
  const result = new Set<string>()
  if (characters.length === 1) result.add(characters[0]!)
  for (let index = 0; index < characters.length - 1; index += 1) {
    result.add(`${characters[index]}${characters[index + 1]}`)
  }
  return result
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}
