import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import type {
  MaterialMatchCandidateDto,
  MaterialMatchRequest,
  MaterialMatchResult,
  MaterialNormalizedDraft,
  MaterialScope
} from '../contracts'
import { MATERIAL_EMBEDDING_PROFILE_VERSION } from '../contracts'
import { MaterialCatalogService } from '../catalog/material-catalog.service'
import { MaterialMatchCandidate, MaterialMatchRun, SourceMaterialRecord } from '../entities'
import { MaterialOntologyConfigService } from '../indexing/material-ontology-config.service'
import { CanonicalMaterialService, requireId, scopeEntity, scopeWhere } from '../master/canonical-material.service'
import { MaterialNormalizerService } from '../normalization/material-normalizer.service'
import { CandidateRecallService } from './candidate-recall.service'
import { CandidateScoreService } from './candidate-score.service'

@Injectable()
export class MaterialMatchEngineService {
  constructor(
    @InjectRepository(MaterialMatchRun)
    private readonly runRepository: Repository<MaterialMatchRun>,
    @InjectRepository(MaterialMatchCandidate)
    private readonly candidateRepository: Repository<MaterialMatchCandidate>,
    @InjectRepository(SourceMaterialRecord)
    private readonly sourceRecordRepository: Repository<SourceMaterialRecord>,
    private readonly materialService: CanonicalMaterialService,
    private readonly catalogService: MaterialCatalogService,
    private readonly normalizer: MaterialNormalizerService,
    private readonly recallService: CandidateRecallService,
    private readonly scoreService: CandidateScoreService,
    private readonly configService: MaterialOntologyConfigService
  ) {}

  async match(scope: MaterialScope, request: MaterialMatchRequest): Promise<MaterialMatchResult> {
    validateRequest(request)
    const draft = await this.resolveDraft(scope, request)
    const normalized = await this.normalizer.normalize(scope, draft)
    // A technical-substitution request deliberately searches around an already
    // known canonical object; resolving that object as an exact hit would make
    // the shared engine unusable by technical notices and engineering review.
    const exact = await this.resolveExact(scope, request, normalized.draft)
    const config = this.configService.get(scope)
    const run = await this.runRepository.save(this.runRepository.create({
      ...scopeEntity(scope),
      purpose: request.purpose,
      queryMaterialId: request.queryMaterialId,
      sourceRecordId: request.sourceRecordId,
      projectId: request.projectId,
      technicalBomLineId: request.technicalBomLineId,
      normalizedQuery: normalized.draft,
      queryFingerprint: normalized.fingerprint,
      ontologyVersion: normalized.ontologyVersion,
      indexVersion: config.embeddingProfileVersion || MATERIAL_EMBEDDING_PROFILE_VERSION,
      status: exact ? 'exact' : 'not_found',
      exactMaterialId: exact?.id,
      quantity: request.quantity,
      unitCode: request.unitCode,
      currency: request.currency?.toLocaleUpperCase(),
      pricingDate: request.pricingDate,
      revision: 1
    }))
    const runId = requireId(run.id, 'material match run')
    if (exact?.id) return this.result(run, [])
    const [recalled, context] = await Promise.all([
      this.recallService.recall(scope, normalized.draft, normalized.ontologyVersion, {
        ignoreCategoryFilter: request.ignoreHardFilters === true,
        includeLowScoreCandidates: request.ignoreHardFilters === true
      }),
      this.catalogService.getPublishedContext(scope)
    ])
    const reviewFloor = request.minimumScore ?? (request.purpose === 'material_resolution'
      ? config.recallThreshold
      : Math.max(config.recallThreshold, config.reviewThreshold))
    const candidateAllowlist = request.candidateMaterialIds?.length
      ? new Set(request.candidateMaterialIds)
      : undefined
    const allowUnclassifiedPriceAnalogy = request.purpose === 'price_estimation'
      && !normalized.draft.primaryCategoryCode
    const candidates = recalled.items
      .filter((item) => item.profile.material.id !== request.queryMaterialId)
      .filter((item) => !candidateAllowlist || candidateAllowlist.has(item.profile.material.id ?? ''))
      .map((item) => this.scoreService.score(normalized.draft, item, context))
      .map((item) => allowUnclassifiedPriceAnalogy && !item.hardFilterPassed
        && item.warnings.includes('category_not_in_allowed_analog_group')
        ? {
            ...item,
            hardFilterPassed: true,
            warnings: [
              ...item.warnings.filter((warning) => warning !== 'category_not_in_allowed_analog_group'),
              'query_category_unresolved_price_analogy'
            ]
          }
        : item)
      .map((item) => request.ignoreHardFilters === true && !item.hardFilterPassed
        ? {
            ...item,
            hardFilterPassed: true,
            warnings: uniqueStrings([...item.warnings, 'quotation_hard_filters_ignored'])
          }
        : item)
      .filter((item) => item.hardFilterPassed && item.score >= reviewFloor)
      .sort((left, right) => right.score - left.score)
      .slice(0, Math.min(20, request.topK ?? 5))
      .map((item, index) => ({ ...item, rank: index + 1, warnings: [...item.warnings, ...recalled.warnings] }))
    if (candidates.length) {
      const profileById = new Map(recalled.items.flatMap((item) => item.profile.material.id ? [[item.profile.material.id, item.profile] as const] : []))
      await this.candidateRepository.save(candidates.map((item) => this.candidateRepository.create({
        ...scopeEntity(scope),
        matchRunId: runId,
        candidateMaterialId: item.candidateMaterialId,
        candidateRevision: profileById.get(item.candidateMaterialId)?.material.canonicalRevision ?? 1,
        rank: item.rank,
        score: item.score,
        nameScore: item.nameScore,
        identityScore: item.identityScore,
        specificationScore: item.specificationScore,
        applicationScore: item.applicationScore,
        structuredScore: item.structuredScore,
        categoryScore: item.categoryScore,
        hardFilterPassed: item.hardFilterPassed,
        differences: item.differences,
        evidenceIds: uniqueStrings(item.differences.flatMap((difference) => {
          const attribute = profileById.get(item.candidateMaterialId)?.attributes.find((value) => value.attributeCode === difference.attributeCode)
          return attribute?.evidenceIds ?? []
        })),
        warnings: item.warnings
      })))
      run.status = 'review_required'
      run.revision += 1
      await this.runRepository.save(run)
    }
    return this.result(run, candidates)
  }

  async getRun(scope: MaterialScope, runId: string): Promise<MaterialMatchResult> {
    const run = await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: runId } })
    if (!run) throw new Error('Material match run was not found')
    const entities = await this.candidateRepository.find({
      where: { ...scopeWhere(scope), matchRunId: runId },
      order: { rank: 'ASC' }
    })
    const profiles = await this.materialService.getProfiles(scope, entities.map((item) => item.candidateMaterialId))
    const profileById = new Map(profiles.flatMap((item) => item.material.id ? [[item.material.id, item] as const] : []))
    return this.result(run, entities.map((item) => {
      const profile = profileById.get(item.candidateMaterialId)
      return {
        candidateMaterialId: item.candidateMaterialId,
        canonicalName: profile?.material.materialName ?? item.candidateMaterialId,
        materialNo: profile?.material.materialNo,
        categoryCode: profile?.material.primaryCategoryCode,
        rank: item.rank,
        score: item.score,
        identityScore: item.identityScore,
        specificationScore: item.specificationScore,
        applicationScore: item.applicationScore,
        structuredScore: item.structuredScore,
        categoryScore: item.categoryScore,
        hardFilterPassed: item.hardFilterPassed,
        differences: item.differences,
        warnings: item.warnings
      }
    }))
  }

  private async resolveDraft(scope: MaterialScope, request: MaterialMatchRequest): Promise<MaterialNormalizedDraft> {
    if (request.normalizedDraft) return request.normalizedDraft
    if (request.queryMaterialId) {
      const profile = await this.materialService.getProfile(scope, request.queryMaterialId)
      return profileToDraft(profile)
    }
    if (request.sourceRecordId) {
      const source = await this.sourceRecordRepository.findOne({ where: { ...scopeWhere(scope), id: request.sourceRecordId } })
      if (!source?.normalizedDraft || !isNormalizedDraft(source.normalizedDraft)) {
        throw new Error('Source material record has no valid normalized draft')
      }
      return source.normalizedDraft
    }
    throw new Error('A material query is required')
  }

  private async resolveExact(
    scope: MaterialScope,
    request: MaterialMatchRequest,
    draft: MaterialNormalizedDraft
  ) {
    if (request.purpose === 'technical_substitution') return null
    if (request.queryMaterialId) {
      return this.materialService.resolveExact(scope, { materialId: request.queryMaterialId })
    }
    if (request.sourceRecordId) {
      const source = await this.sourceRecordRepository.findOne({
        where: { ...scopeWhere(scope), id: request.sourceRecordId }
      })
      if (source?.mappingStatus !== 'mapped' || !source.materialMasterId) return null
      return this.materialService.resolveExact(scope, { materialId: source.materialMasterId })
    }
    return this.materialService.resolveExact(scope, { materialNo: draft.materialNo })
  }

  private result(run: MaterialMatchRun, candidates: MaterialMatchCandidateDto[]): MaterialMatchResult {
    return {
      runId: requireId(run.id, 'material match run'),
      queryFingerprint: run.queryFingerprint,
      exactMaterialId: run.exactMaterialId,
      candidates,
      status: run.status,
      ontologyVersion: run.ontologyVersion,
      indexVersion: run.indexVersion
    }
  }
}

function profileToDraft(profile: Awaited<ReturnType<CanonicalMaterialService['getProfile']>>): MaterialNormalizedDraft {
  return {
    materialKind: profile.material.materialKind,
    primaryCategoryCode: profile.material.primaryCategoryCode,
    canonicalName: profile.material.materialName ?? profile.material.materialNo ?? 'Unnamed material',
    aliases: profile.material.aliases,
    materialNo: profile.material.materialNo,
    specification: profile.material.specification,
    baseUnitCode: profile.material.baseUnitCode,
    classificationAssignments: profile.material.classificationAssignments,
    attributes: profile.attributes.map((item) => ({
      attributeCode: item.attributeCode,
      value: item.normalizedValue,
      originalValue: item.originalValue,
      originalUnit: item.originalUnit,
      sourceField: item.sourceField,
      evidenceIds: item.evidenceIds
    }))
  }
}

function isNormalizedDraft(value: MaterialNormalizedDraft): value is MaterialNormalizedDraft {
  return typeof value.canonicalName === 'string' && Boolean(value.canonicalName.trim())
}

function validateRequest(request: MaterialMatchRequest) {
  const queryCount = [request.queryMaterialId, request.sourceRecordId, request.normalizedDraft].filter(Boolean).length
  if (queryCount !== 1) throw new Error('Exactly one of queryMaterialId, sourceRecordId, or normalizedDraft is required')
  if (request.topK !== undefined && (!Number.isInteger(request.topK) || request.topK < 1 || request.topK > 20)) {
    throw new Error('topK must be an integer between 1 and 20')
  }
  if (request.minimumScore !== undefined && (!Number.isFinite(request.minimumScore) || request.minimumScore < 0 || request.minimumScore > 1)) {
    throw new Error('minimumScore must be between 0 and 1')
  }
  if (request.candidateMaterialIds !== undefined && (!Array.isArray(request.candidateMaterialIds) || request.candidateMaterialIds.length > 10_000)) {
    throw new Error('candidateMaterialIds must contain no more than 10000 entries')
  }
  if (request.ignoreHardFilters !== undefined && typeof request.ignoreHardFilters !== 'boolean') {
    throw new Error('ignoreHardFilters must be a boolean')
  }
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.filter(Boolean))]
}
