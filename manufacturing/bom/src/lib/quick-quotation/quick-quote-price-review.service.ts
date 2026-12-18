import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  MaterialPriceCondition as DrawingMaterialPriceEntry,
  MaterialPriceList as DrawingMaterialPriceList
} from '../material-pricing/material-pricing.entities'
import { BomMaterialMaster } from '../entities'
import type { ConfirmPriceAnalogyInput, MaterialLlmJudgement } from '../material-ontology/contracts'
import {
  MaterialMatchCandidate,
  MaterialMatchJudgement,
  MaterialMatchRun
} from '../material-ontology/entities'
import { CanonicalMaterialService, requireId, scopeWhere } from '../material-ontology/master/canonical-material.service'
import { MatchDecisionService } from '../material-ontology/matching/match-decision.service'
import { repairBomFileNameEncoding } from '../bom-file-name'
import { QuickQuotePriceDecision } from './quick-quotation.entities'
import type { QuickQuotationScope } from './quick-quotation.types'

export const QUICK_QUOTE_PRICE_REVIEW_SCORE_THRESHOLD = 0.65

@Injectable()
export class QuickQuotePriceReviewService {
  constructor(
    @InjectRepository(MaterialMatchRun)
    private readonly runRepository: Repository<MaterialMatchRun>,
    @InjectRepository(MaterialMatchCandidate)
    private readonly candidateRepository: Repository<MaterialMatchCandidate>,
    @InjectRepository(MaterialMatchJudgement)
    private readonly judgementRepository: Repository<MaterialMatchJudgement>,
    @InjectRepository(QuickQuotePriceDecision)
    private readonly priceDecisionRepository: Repository<QuickQuotePriceDecision>,
    @InjectRepository(DrawingMaterialPriceEntry)
    private readonly priceRepository: Repository<DrawingMaterialPriceEntry>,
    @InjectRepository(DrawingMaterialPriceList)
    private readonly priceListRepository: Repository<DrawingMaterialPriceList>,
    @InjectRepository(BomMaterialMaster)
    private readonly materialRepository: Repository<BomMaterialMaster>,
    private readonly materialService: CanonicalMaterialService,
    private readonly judgementService: MatchDecisionService
  ) {}

  async getAgentContext(scope: QuickQuotationScope, projectId: string, matchRunId: string) {
    const review = await this.getRunReview(scope, projectId, matchRunId, false)
    return {
      run: review.run,
      candidates: review.candidates.map((candidate) => ({
        candidateMaterialId: candidate.candidateMaterialId,
        materialNo: candidate.materialNo,
        canonicalName: candidate.canonicalName,
        categoryCode: candidate.categoryCode,
        rank: candidate.rank,
        score: candidate.score,
        structuredScore: candidate.structuredScore,
        hardFilterPassed: candidate.hardFilterPassed,
        differences: candidate.differences,
        warnings: candidate.warnings,
        judgement: candidate.judgement
      }))
    }
  }

  async listProjectAgentContexts(scope: QuickQuotationScope, projectId: string) {
    const runs = await this.latestProjectReviewRuns(scope, projectId)
    return Promise.all(runs.map((run) => this.getAgentContext(
      scope,
      projectId,
      requireId(run.id, 'material match run')
    )))
  }

  async submitAgentJudgement(
    scope: QuickQuotationScope,
    projectId: string,
    matchRunId: string,
    baseRevision: number,
    judgement: MaterialLlmJudgement
  ) {
    const run = await this.requireProjectRun(scope, projectId, matchRunId)
    const confirmed = await this.priceDecisionRepository.findOne({
      where: { ...scopeWhere(scope), matchRunId, status: 'confirmed' }
    })
    if (confirmed) throw new Error('A confirmed quick-quotation price decision cannot be overwritten by Agent output')
    return this.judgementService.submitAgentJudgement(scope, requireId(run.id, 'material match run'), baseRevision, judgement)
  }

  async confirmPriceAnalogy(scope: QuickQuotationScope, input: ConfirmPriceAnalogyInput) {
    if (!Number.isFinite(input.adjustmentRate) || input.adjustmentRate <= -1 || input.adjustmentRate > 10) {
      throw new Error('Adjustment rate must be greater than -1 and no more than 10')
    }
    if (!input.comment.trim()) throw new Error('A confirmation comment is required')
    const { run, candidate } = await this.requireCandidate(scope, input.matchRunId, input.candidateMaterialId)
    if (!run.projectId || !run.technicalBomLineId || !['price_estimation', 'technical_substitution'].includes(run.purpose)) {
      throw new Error('Only a quick-quotation price-estimation match run can adopt an analog price')
    }
    if (run.revision !== input.baseRevision) throw new Error('Material match run revision is stale')
    const judgement = await this.judgementRepository.findOne({
      where: { ...scopeWhere(scope), matchRunId: input.matchRunId, candidateMaterialId: input.candidateMaterialId }
    })
    const agentApproved = judgement?.status === 'agent_proposed'
      && (judgement.relationType === 'substitute' || judgement.relationType === 'quote_analog')
    const manualConfirmation = input.confirmationMode === 'manual'
    if (!agentApproved && !manualConfirmation) {
      throw new Error('An Agent-proposed substitute or quote analog judgement is required before human confirmation')
    }
    const relationType: 'substitute' | 'quote_analog' = agentApproved && judgement.relationType === 'substitute'
      ? 'substitute'
      : 'quote_analog'
    const profile = await this.materialService.getProfile(scope, input.candidateMaterialId)
    if ((profile.material.canonicalRevision ?? 1) !== candidate.candidateRevision) {
      throw new Error('Candidate material revision is stale; run matching again')
    }
    const price = await this.priceRepository.findOne({
      where: { ...scopeWhere(scope), id: input.priceConditionId, status: 'active' }
    })
    if (!price) throw new Error('Price condition was not found or is inactive')
    validatePriceMapping(price, input.candidateMaterialId)
    const sourceUnitPrice = price.unitPrice / positive(price.priceBaseQuantity, 'price base quantity')
    const finalUnitPrice = roundMoney(sourceUnitPrice * (1 + input.adjustmentRate))
    const now = new Date()
    const existing = await this.priceDecisionRepository.findOne({
      where: {
        ...scopeWhere(scope),
        matchRunId: input.matchRunId,
        candidateMaterialId: input.candidateMaterialId
      }
    })
    const decision = existing ?? this.priceDecisionRepository.create({
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      createdById: scope.userId,
      projectId: run.projectId,
      technicalBomLineId: run.technicalBomLineId,
      matchRunId: input.matchRunId,
      candidateMaterialId: input.candidateMaterialId
    })
    Object.assign(decision, {
      projectId: run.projectId,
      technicalBomLineId: run.technicalBomLineId,
      agentJudgementId: agentApproved ? requireId(judgement.id, 'material match judgement') : undefined,
      priceConditionId: requireId(price.id, 'price condition'),
      relationType,
      matchConfidence: agentApproved ? judgement.confidence : candidate.score,
      sourceUnitPrice,
      adjustmentRate: input.adjustmentRate,
      finalUnitPrice,
      currency: price.currency.toLocaleUpperCase(),
      matchRunRevision: run.revision,
      candidateRevision: candidate.candidateRevision,
      priceConditionRevision: price.revision,
      status: 'confirmed',
      confirmedById: scope.userId,
      confirmedAt: now,
      comment: input.comment.trim(),
      revision: (existing?.revision ?? 0) + 1
    } satisfies Partial<QuickQuotePriceDecision>)
    const superseded = await this.priceDecisionRepository.find({
      where: {
        ...scopeWhere(scope),
        technicalBomLineId: run.technicalBomLineId,
        status: 'confirmed'
      }
    })
    for (const other of superseded) {
      if (other.id === existing?.id) continue
      other.status = 'superseded'
      other.revision += 1
    }
    if (superseded.length) await this.priceDecisionRepository.save(superseded)
    return this.priceDecisionRepository.save(decision)
  }

  async listProjectReviews(scope: QuickQuotationScope, projectId: string) {
    const runs = await this.latestProjectReviewRuns(scope, projectId)
    return Promise.all(runs.map((run) => this.getRunReview(scope, projectId, requireId(run.id, 'material match run'), true)))
  }

  async listDefaultCandidatesForTechnicalLines(scope: QuickQuotationScope, technicalBomLineIds: string[]) {
    const ids = uniqueStrings(technicalBomLineIds)
    if (!ids.length) return new Map<string, DefaultQuickQuoteCandidate>()
    const runs = await this.runRepository.find({
      where: { ...scopeWhere(scope), technicalBomLineId: In(ids), status: 'review_required' },
      order: { createdAt: 'DESC' }
    })
    const newestByLine = new Map<string, MaterialMatchRun>()
    for (const run of runs) {
      if (run.technicalBomLineId && !newestByLine.has(run.technicalBomLineId)) {
        newestByLine.set(run.technicalBomLineId, run)
      }
    }
    const runIds = [...newestByLine.values()].flatMap((run) => run.id ? [run.id] : [])
    const candidates = runIds.length ? await this.candidateRepository.find({
      where: { ...scopeWhere(scope), matchRunId: In(runIds) },
      order: { rank: 'ASC' }
    }) : []
    const firstByRun = new Map<string, MaterialMatchCandidate>()
    for (const candidate of candidates) {
      if (!firstByRun.has(candidate.matchRunId)) firstByRun.set(candidate.matchRunId, candidate)
    }
    const result = new Map<string, DefaultQuickQuoteCandidate>()
    for (const [lineId, run] of newestByLine) {
      const candidate = run.id ? firstByRun.get(run.id) : undefined
      if (candidate) result.set(lineId, { run, candidate })
    }
    return result
  }

  private async latestProjectReviewRuns(scope: QuickQuotationScope, projectId: string) {
    const runs = await this.runRepository.find({
      where: { ...scopeWhere(scope), projectId, status: 'review_required' },
      order: { createdAt: 'DESC' },
      take: 100
    })
    const newestByLine = new Map<string, MaterialMatchRun>()
    for (const run of runs) {
      if (run.technicalBomLineId && !newestByLine.has(run.technicalBomLineId)) newestByLine.set(run.technicalBomLineId, run)
    }
    return [...newestByLine.values()]
  }

  async listConfirmedForTechnicalLines(scope: QuickQuotationScope, technicalBomLineIds: string[]) {
    const ids = uniqueStrings(technicalBomLineIds)
    if (!ids.length) return new Map<string, ConfirmedQuickQuotePrice>()
    const decisions = await this.priceDecisionRepository.find({
      where: { ...scopeWhere(scope), technicalBomLineId: In(ids), status: 'confirmed' },
      order: { confirmedAt: 'DESC' }
    })
    const runIds = uniqueStrings(decisions.map((item) => item.matchRunId))
    const candidateIds = uniqueStrings(decisions.map((item) => item.candidateMaterialId))
    const judgementIds = uniqueStrings(decisions.flatMap((item) => item.agentJudgementId ? [item.agentJudgementId] : []))
    const priceIds = uniqueStrings(decisions.map((item) => item.priceConditionId))
    const [runs, candidates, judgements, prices] = await Promise.all([
      runIds.length ? this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : [],
      runIds.length && candidateIds.length ? this.candidateRepository.find({ where: { ...scopeWhere(scope), matchRunId: In(runIds), candidateMaterialId: In(candidateIds) } }) : [],
      judgementIds.length ? this.judgementRepository.find({ where: { ...scopeWhere(scope), id: In(judgementIds) } }) : [],
      priceIds.length ? this.priceRepository.find({ where: { ...scopeWhere(scope), id: In(priceIds), status: 'active' } }) : []
    ])
    const runById = new Map(runs.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const judgementById = new Map(judgements.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const priceById = new Map(prices.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const candidateByKey = new Map(candidates.map((item) => [`${item.matchRunId}:${item.candidateMaterialId}`, item]))
    const result = new Map<string, ConfirmedQuickQuotePrice>()
    for (const decision of decisions) {
      if (result.has(decision.technicalBomLineId)) continue
      const run = runById.get(decision.matchRunId)
      const candidate = candidateByKey.get(`${decision.matchRunId}:${decision.candidateMaterialId}`)
      const judgement = decision.agentJudgementId ? judgementById.get(decision.agentJudgementId) : undefined
      const price = priceById.get(decision.priceConditionId)
      if (!run || !candidate || !price) continue
      if (run.revision !== decision.matchRunRevision || candidate.candidateRevision !== decision.candidateRevision || price.revision !== decision.priceConditionRevision) continue
      result.set(decision.technicalBomLineId, { run, candidate, judgement, decision, price })
    }
    return result
  }

  private async getRunReview(scope: QuickQuotationScope, projectId: string, matchRunId: string, includePrices: boolean) {
    const run = await this.requireProjectRun(scope, projectId, matchRunId)
    const candidates = await this.candidateRepository.find({
      where: { ...scopeWhere(scope), matchRunId },
      order: { rank: 'ASC' }
    })
    const materialIds = uniqueStrings(candidates.map((item) => item.candidateMaterialId))
    const [materials, judgements, decisions, prices, lists] = await Promise.all([
      materialIds.length ? this.materialRepository.find({ where: { ...scopeWhere(scope), id: In(materialIds) } }) : [],
      this.judgementRepository.find({ where: { ...scopeWhere(scope), matchRunId } }),
      this.priceDecisionRepository.find({ where: { ...scopeWhere(scope), matchRunId } }),
      includePrices && materialIds.length ? this.priceRepository.find({ where: { ...scopeWhere(scope), materialMasterId: In(materialIds), status: 'active' }, order: { updatedAt: 'DESC' } }) : [],
      includePrices ? this.priceListRepository.find({ where: { ...scopeWhere(scope), status: 'active' } }) : []
    ])
    const materialById = new Map(materials.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const listById = new Map(lists.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const defaultCandidateId = candidates[0]?.candidateMaterialId
    return {
      run: {
        id: run.id,
        projectId: run.projectId,
        technicalBomLineId: run.technicalBomLineId,
        purpose: run.purpose,
        query: run.normalizedQuery,
        quantity: run.quantity,
        unitCode: run.unitCode,
        currency: run.currency,
        ontologyVersion: run.ontologyVersion,
        indexVersion: run.indexVersion,
        revision: run.revision,
        createdAt: run.createdAt?.toISOString()
      },
      candidates: candidates.map((candidate) => {
        const material = materialById.get(candidate.candidateMaterialId)
        const judgement = judgements.find((item) => item.candidateMaterialId === candidate.candidateMaterialId)
        const priceDecision = decisions.find((item) => item.candidateMaterialId === candidate.candidateMaterialId)
        const priceConditions = prices.filter((item) => (
          item.materialMasterId === candidate.candidateMaterialId
        )).map((price) => ({
          id: price.id,
          priceListId: price.priceListId,
          priceListName: repairOptionalName(listById.get(price.priceListId)?.name),
          priceType: price.priceType,
          currency: price.currency,
          unitPrice: price.unitPrice,
          priceBaseQuantity: price.priceBaseQuantity,
          priceUnit: price.priceUnit,
          minimumQuantity: price.minimumQuantity,
          effectiveFrom: price.effectiveFrom?.toISOString(),
          effectiveTo: price.effectiveTo?.toISOString(),
          revision: price.revision
        }))
        return {
          candidateMaterialId: candidate.candidateMaterialId,
          materialNo: material?.materialNo,
          canonicalName: material?.materialName,
          categoryCode: material?.primaryCategoryCode,
          rank: candidate.rank,
          score: candidate.score,
          structuredScore: candidate.structuredScore,
          hardFilterPassed: candidate.hardFilterPassed,
          differences: candidate.differences,
          warnings: candidate.warnings,
          isDefaultProvisional: candidate.candidateMaterialId === defaultCandidateId,
          belowReviewThreshold: candidate.score < QUICK_QUOTE_PRICE_REVIEW_SCORE_THRESHOLD,
          reviewScoreThreshold: QUICK_QUOTE_PRICE_REVIEW_SCORE_THRESHOLD,
          judgement: judgement ? {
            id: judgement.id,
            relationType: judgement.relationType,
            confidence: judgement.confidence,
            matchedAttributeCodes: judgement.matchedAttributeCodes,
            conflictingAttributeCodes: judgement.conflictingAttributeCodes,
            missingCriticalAttributeCodes: judgement.missingCriticalAttributeCodes,
            rationale: judgement.rationale,
            status: judgement.status,
            revision: judgement.revision
          } : null,
          priceDecision: priceDecision ? {
            id: priceDecision.id,
            status: priceDecision.status,
            adjustmentRate: priceDecision.adjustmentRate,
            finalUnitPrice: priceDecision.finalUnitPrice,
            currency: priceDecision.currency,
            comment: priceDecision.comment,
            revision: priceDecision.revision
          } : null,
          priceConditions,
          provenance: candidateProvenance(run, candidate, priceConditions)
        }
      })
    }
  }

  private async requireProjectRun(scope: QuickQuotationScope, projectId: string, matchRunId: string) {
    const run = await this.runRepository.findOne({ where: { ...scopeWhere(scope), id: matchRunId, projectId } })
    if (!run) throw new Error('Quick-quotation material match run was not found in the selected project')
    return run
  }

  private async requireCandidate(scope: QuickQuotationScope, matchRunId: string, candidateMaterialId: string) {
    const [run, candidate] = await Promise.all([
      this.runRepository.findOne({ where: { ...scopeWhere(scope), id: matchRunId } }),
      this.candidateRepository.findOne({ where: { ...scopeWhere(scope), matchRunId, candidateMaterialId } })
    ])
    if (!run) throw new Error('Material match run was not found')
    if (!candidate) throw new Error('Candidate is not part of the recalled match run')
    return { run, candidate }
  }
}

export interface ConfirmedQuickQuotePrice {
  run: MaterialMatchRun
  candidate: MaterialMatchCandidate
  judgement?: MaterialMatchJudgement
  decision: QuickQuotePriceDecision
  price: DrawingMaterialPriceEntry
}

export interface DefaultQuickQuoteCandidate {
  run: MaterialMatchRun
  candidate: MaterialMatchCandidate
}

function validatePriceMapping(price: DrawingMaterialPriceEntry, candidateMaterialId: string) {
  if (price.materialMasterId !== candidateMaterialId) throw new Error('Price condition is not mapped to the selected canonical material')
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((item) => item.trim()).filter(Boolean))]
}

function repairOptionalName(value: string | undefined) {
  return value ? repairBomFileNameEncoding(value) : undefined
}

function candidateProvenance(
  run: MaterialMatchRun,
  candidate: MaterialMatchCandidate,
  priceConditions: Array<{ priceListId: string; priceListName?: string; priceType: string }>
) {
  const hardFiltersIgnored = candidate.warnings.includes('quotation_hard_filters_ignored')
  const vectorScore = Math.max(
    candidate.identityScore ?? 0,
    candidate.specificationScore ?? 0,
    candidate.applicationScore ?? 0
  )
  const recallChannels = [
    ...(vectorScore > 0 ? [{
      type: 'knowledgebase_vector' as const,
      score: vectorScore,
      indexVersion: run.indexVersion
    }] : []),
    ...((candidate.nameScore ?? 0) >= 0.2 ? [{
      type: 'catalog_lexical' as const,
      score: candidate.nameScore
    }] : [])
  ]
  return {
    recallChannels,
    ontologyValidation: {
      passed: candidate.hardFilterPassed && !hardFiltersIgnored,
      ...(hardFiltersIgnored ? { ignored: true } : {}),
      ontologyVersion: run.ontologyVersion
    },
    priceEligibility: priceConditions.length ? {
      type: 'price_list_rule' as const,
      priceListIds: uniqueStrings(priceConditions.map((item) => item.priceListId)),
      priceListNames: uniqueStrings(priceConditions.map((item) => item.priceListName ?? item.priceType))
    } : null
  }
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be positive`)
  return value
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000
}
