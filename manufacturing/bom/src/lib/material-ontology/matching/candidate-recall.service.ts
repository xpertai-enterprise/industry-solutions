import { Injectable } from '@nestjs/common'
import type { MaterialNormalizedDraft, MaterialScope } from '../contracts'
import type { CanonicalMaterialProfile } from '../indexing/canonical-embedding-serializer'
import { CanonicalEmbeddingSerializer } from '../indexing/canonical-embedding-serializer'
import { MaterialOntologyConfigService } from '../indexing/material-ontology-config.service'
import { MaterialVectorIndexPort } from '../indexing/material-vector-index.port'
import { CanonicalMaterialService } from '../master/canonical-material.service'

export type RecalledMaterialCandidate = {
  profile: CanonicalMaterialProfile
  identityScore: number
  specificationScore: number
  applicationScore: number
  rrfScore: number
  lexicalScore: number
  vectorAvailable: boolean
}

@Injectable()
export class CandidateRecallService {
  private readonly serializer = new CanonicalEmbeddingSerializer()

  constructor(
    private readonly vectorIndex: MaterialVectorIndexPort,
    private readonly materialService: CanonicalMaterialService,
    private readonly configService: MaterialOntologyConfigService
  ) {}

  async recall(
    scope: MaterialScope,
    draft: MaterialNormalizedDraft,
    ontologyVersion: string,
    options: { ignoreCategoryFilter?: boolean; includeLowScoreCandidates?: boolean } = {}
  ) {
    const config = this.configService.get(scope)
    const documents = this.serializer.serializeDraft(draft, ontologyVersion)
    const vector = await this.vectorIndex.recall(scope, documents, {
      identity: config.identityTopK,
      specification: config.specificationTopK,
      application: config.applicationTopK
    })
    const vectorAvailable = !vector.warnings.some((warning) => [
      'material_vector_index_not_configured',
      'material_vector_index_unavailable'
    ].includes(warning))
    const accumulated = new Map<string, {
      rrfScore: number
      identityScore: number
      specificationScore: number
      applicationScore: number
    }>()
    for (const item of vector.items) {
      const current = accumulated.get(item.materialMasterId) ?? {
        rrfScore: 0,
        identityScore: 0,
        specificationScore: 0,
        applicationScore: 0
      }
      current.rrfScore += 1 / (60 + item.rank)
      current[`${item.view}Score`] = Math.max(current[`${item.view}Score`], item.score)
      accumulated.set(item.materialMasterId, current)
    }
    const lexicalPool = await this.materialService.listPublished(
      scope,
      options.ignoreCategoryFilter ? undefined : draft.primaryCategoryCode,
      10_000
    )
    const lexical = lexicalPool
      .map((material) => ({ material, score: lexicalMaterialScore(draft, material) }))
      .filter((item) => options.includeLowScoreCandidates === true || item.score >= 0.2)
      .sort((left, right) => right.score - left.score)
      .slice(0, 100)
    for (const item of lexical) {
      if (!item.material.id) continue
      if (!accumulated.has(item.material.id)) {
        accumulated.set(item.material.id, {
          rrfScore: 0,
          identityScore: 0,
          specificationScore: 0,
          applicationScore: 0
        })
      }
    }
    const lexicalById = new Map(lexical.flatMap((item) => item.material.id ? [[item.material.id, item.score] as const] : []))
    const ids = [...accumulated.entries()]
      .sort((left, right) => {
        const leftScore = left[1].rrfScore + (lexicalById.get(left[0]) ?? 0) * 0.01
        const rightScore = right[1].rrfScore + (lexicalById.get(right[0]) ?? 0) * 0.01
        return rightScore - leftScore
      })
      .slice(0, 100)
      .map(([id]) => id)
    const profiles = await this.materialService.getProfiles(scope, ids)
    const profileById = new Map(profiles.flatMap((item) => item.material.id ? [[item.material.id, item] as const] : []))
    return {
      items: ids.flatMap((id) => {
        const profile = profileById.get(id)
        const score = accumulated.get(id)
        if (!profile || !score) return []
        return [{
          profile,
          ...score,
          lexicalScore: lexicalById.get(id) ?? 0,
          vectorAvailable
        } satisfies RecalledMaterialCandidate]
      }),
      warnings: vector.warnings
    }
  }
}

export function lexicalMaterialScore(draft: MaterialNormalizedDraft, material: CanonicalMaterialProfile['material']) {
  const query = tokens([draft.canonicalName, draft.materialNo, draft.brand, draft.model, ...(draft.aliases ?? [])])
  const candidate = tokens([
    material.materialName,
    material.materialNo,
    material.specification,
    ...(material.aliases ?? []),
    ...(material.keywords ?? [])
  ])
  if (!query.size || !candidate.size) return 0
  let intersection = 0
  query.forEach((token) => { if (candidate.has(token)) intersection += 1 })
  const tokenScore = intersection / new Set([...query, ...candidate]).size
  const queryPrimary = normalizeText([draft.canonicalName, draft.specification].filter(Boolean).join(' '))
  const candidatePrimary = normalizeText([material.materialName, material.specification].filter(Boolean).join(' '))
  const characterScore = diceCoefficient(queryPrimary, candidatePrimary)
  return clamp(characterScore * 0.82 + tokenScore * 0.18)
}

function tokens(values: Array<string | undefined>) {
  const result = new Set<string>()
  for (const value of values) {
    value?.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).forEach((token) => result.add(token))
    const compact = value?.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
    if (compact) result.add(compact)
  }
  return result
}

function normalizeText(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

function diceCoefficient(left: string, right: string) {
  if (!left || !right) return 0
  if (left === right) return 1
  const a = shingles(left)
  const b = shingles(right)
  if (!a.size || !b.size) return 0
  let intersection = 0
  for (const item of a) if (b.has(item)) intersection += 1
  return 2 * intersection / (a.size + b.size)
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
