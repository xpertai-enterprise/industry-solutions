import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  MaterialPriceCondition as DrawingMaterialPriceEntry,
  MaterialPriceList as DrawingMaterialPriceList
} from '../material-pricing/material-pricing.entities'
import type { PricingEvidence, PricingStatus, MaterialScope } from '../material-ontology/contracts'
import { MaterialMatchRun } from '../material-ontology/entities'
import { CanonicalMaterialService, scopeWhere } from '../material-ontology/master/canonical-material.service'
import { MaterialMatchEngineService } from '../material-ontology/matching/material-match-engine.service'
import type { MaterialMatchResult } from '../material-ontology/contracts'
import { QuickQuotePriceReviewService } from './quick-quote-price-review.service'
import { repairBomFileNameEncoding } from '../bom-file-name'
import { normalizeQuickQuotationUnit } from './quick-quotation-unit'

export type QuotationMaterialLine = {
  id: string
  materialNo?: string
  description: string
  specification?: string
  quantity: number
  unit: string
}

export type QuotationPriceResolution = {
  technicalBomLineId: string
  pricingStatus: PricingStatus
  canonicalMaterialId?: string
  matchDecisionId?: string
  matchedReferenceMaterialId?: string
  priceConditionId?: string
  priceListId?: string
  priceListName?: string
  priceSourceType?: string
  matchRelationType?: string
  matchScore?: number
  matchConfidence?: number
  sourceUnitPrice?: number
  unitPrice?: number
  adjustmentRate?: number
  effectiveFrom?: string
  effectiveTo?: string
  pricingEvidence?: PricingEvidence
}

@Injectable()
export class QuotationPriceMatchService {
  constructor(
    @InjectRepository(DrawingMaterialPriceList)
    private readonly priceListRepository: Repository<DrawingMaterialPriceList>,
    @InjectRepository(DrawingMaterialPriceEntry)
    private readonly priceEntryRepository: Repository<DrawingMaterialPriceEntry>,
    @InjectRepository(MaterialMatchRun)
    private readonly matchRunRepository: Repository<MaterialMatchRun>,
    private readonly materialService: CanonicalMaterialService,
    private readonly priceReviewService: QuickQuotePriceReviewService,
    private readonly matchEngine: MaterialMatchEngineService
  ) {}

  async resolveLines(
    scope: MaterialScope,
    lines: QuotationMaterialLine[],
    input: { projectId: string; currency: string; pricingDate?: Date }
  ): Promise<Map<string, QuotationPriceResolution>> {
    const currency = input.currency.trim().toLocaleUpperCase()
    const pricingDate = input.pricingDate ?? new Date()
    const exactPairs = await Promise.all(lines.map(async (line) => ({
      line,
      material: line.materialNo
        ? await this.materialService.resolveExact(scope, { materialNo: line.materialNo })
        : null
    })))
    const lists = await this.priceListRepository.find({
      where: { ...scopeWhere(scope), status: 'active' },
      order: { updatedAt: 'DESC' }
    })
    const listIds = lists.flatMap((item) => item.id ? [item.id] : [])
    const entries = listIds.length
      ? await this.loadCandidatePrices(scope, listIds)
      : []
    const listById = new Map(lists.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const exactByLine = new Map<string, QuotationPriceResolution>()
    for (const pair of exactPairs) {
      if (!pair.material?.id) continue
      const price = selectPrice(entries, pair.material.id, pair.line.quantity, pair.line.unit, pricingDate, currency)
      if (!price) {
        exactByLine.set(pair.line.id, {
          technicalBomLineId: pair.line.id,
          canonicalMaterialId: pair.material.id,
          pricingStatus: 'unpriced'
        })
        continue
      }
      const list = listById.get(price.priceListId)
      const priceListName = repairOptionalName(list?.name)
      const sourceUnitPrice = price.unitPrice / positive(price.priceBaseQuantity, 'price base quantity')
      exactByLine.set(pair.line.id, {
        technicalBomLineId: pair.line.id,
        canonicalMaterialId: pair.material.id,
        priceConditionId: price.id,
        priceListId: list?.id,
        priceListName,
        priceSourceType: price.priceType,
        sourceUnitPrice,
        unitPrice: sourceUnitPrice,
        adjustmentRate: 0,
        effectiveFrom: price.effectiveFrom?.toISOString(),
        effectiveTo: price.effectiveTo?.toISOString(),
        pricingStatus: normalizeMaterialNo(pair.line.materialNo) === normalizeMaterialNo(pair.material.materialNo)
          ? 'priced_exact'
          : 'priced_equivalent',
        pricingEvidence: {
          sourceType: price.priceType,
          sourceSystem: list?.externalSystem,
          sourceMaterialNo: price.materialNo,
          priceListName,
          effectiveFrom: price.effectiveFrom?.toISOString(),
          effectiveTo: price.effectiveTo?.toISOString()
        }
      })
    }
    const unresolvedIds = lines
      .filter((line) => !exactByLine.has(line.id) || exactByLine.get(line.id)?.pricingStatus === 'unpriced')
      .map((line) => line.id)
    const [confirmed, recentRuns] = await Promise.all([
      this.priceReviewService.listConfirmedForTechnicalLines(scope, unresolvedIds),
      unresolvedIds.length ? this.matchRunRepository.find({
        where: { ...scopeWhere(scope), technicalBomLineId: In(unresolvedIds) },
        order: { createdAt: 'DESC' }
      }) : []
    ])
    const recentByLine = new Map<string, MaterialMatchRun>()
    for (const run of recentRuns) if (run.technicalBomLineId && !recentByLine.has(run.technicalBomLineId)) recentByLine.set(run.technicalBomLineId, run)
    const confirmedLineIds = new Set(confirmed.keys())
    const startedByLine = await this.startUnresolvedMatches(
      scope,
      lines.filter((line) => (
        !exactByLine.has(line.id) || exactByLine.get(line.id)?.pricingStatus === 'unpriced'
      ) && !confirmedLineIds.has(line.id) && (
        !recentByLine.has(line.id) || recentByLine.get(line.id)?.status === 'not_found'
      )),
      new Map([...exactByLine.entries()].flatMap(([lineId, item]) => item.canonicalMaterialId ? [[lineId, item.canonicalMaterialId] as const] : [])),
      currency,
      pricingDate,
      input.projectId
    )
    const provisionalCandidates = await this.priceReviewService.listDefaultCandidatesForTechnicalLines(scope, unresolvedIds)
    const result = new Map<string, QuotationPriceResolution>()
    for (const line of lines) {
      const exact = exactByLine.get(line.id)
      if (exact && exact.pricingStatus !== 'unpriced') {
        result.set(line.id, exact)
        continue
      }
      const analogy = confirmed.get(line.id)
      if (analogy?.decision.id) {
        const list = listById.get(analogy.price.priceListId)
        const priceListName = repairOptionalName(list?.name)
        result.set(line.id, {
          technicalBomLineId: line.id,
          canonicalMaterialId: exact?.canonicalMaterialId,
          pricingStatus: 'estimated_confirmed',
          matchDecisionId: analogy.decision.id,
          matchedReferenceMaterialId: analogy.decision.candidateMaterialId,
          priceConditionId: analogy.price.id,
          priceListId: analogy.price.priceListId,
          priceListName,
          priceSourceType: analogy.price.priceType,
          matchRelationType: analogy.decision.relationType,
          matchScore: analogy.candidate.score,
          matchConfidence: analogy.decision.matchConfidence,
          sourceUnitPrice: analogy.decision.sourceUnitPrice,
          unitPrice: analogy.decision.finalUnitPrice,
          adjustmentRate: analogy.decision.adjustmentRate,
          effectiveFrom: analogy.price.effectiveFrom?.toISOString(),
          effectiveTo: analogy.price.effectiveTo?.toISOString(),
          pricingEvidence: {
            sourceType: analogy.price.priceType,
            sourceSystem: list?.externalSystem,
            sourceMaterialNo: analogy.price.materialNo,
            priceListName,
            effectiveFrom: analogy.price.effectiveFrom?.toISOString(),
            effectiveTo: analogy.price.effectiveTo?.toISOString(),
            confirmedById: analogy.decision.confirmedById,
            confirmedAt: analogy.decision.confirmedAt?.toISOString(),
            comment: analogy.decision.comment
          }
        })
        continue
      }
      const run = recentByLine.get(line.id)
      const started = startedByLine.get(line.id)
      const provisional = provisionalCandidates.get(line.id)
      const provisionalPrice = provisional
        ? selectPrice(
            entries,
            provisional.candidate.candidateMaterialId,
            line.quantity,
            line.unit,
            pricingDate,
            currency,
            true
          )
        : undefined
      if (provisional && provisionalPrice) {
        const list = listById.get(provisionalPrice.priceListId)
        const priceListName = repairOptionalName(list?.name)
        const sourceUnitPrice = provisionalPrice.unitPrice / positive(provisionalPrice.priceBaseQuantity, 'price base quantity')
        result.set(line.id, {
          technicalBomLineId: line.id,
          canonicalMaterialId: exact?.canonicalMaterialId,
          pricingStatus: 'estimated_pending',
          matchedReferenceMaterialId: provisional.candidate.candidateMaterialId,
          priceConditionId: provisionalPrice.id,
          priceListId: provisionalPrice.priceListId,
          priceListName,
          priceSourceType: provisionalPrice.priceType,
          matchRelationType: 'provisional',
          matchScore: provisional.candidate.score,
          matchConfidence: provisional.candidate.score,
          sourceUnitPrice,
          unitPrice: sourceUnitPrice,
          adjustmentRate: 0,
          effectiveFrom: provisionalPrice.effectiveFrom?.toISOString(),
          effectiveTo: provisionalPrice.effectiveTo?.toISOString(),
          pricingEvidence: {
            sourceType: provisionalPrice.priceType,
            sourceSystem: list?.externalSystem,
            sourceMaterialNo: provisionalPrice.materialNo,
            priceListName,
            effectiveFrom: provisionalPrice.effectiveFrom?.toISOString(),
            effectiveTo: provisionalPrice.effectiveTo?.toISOString(),
            comment: provisionalPriceComment(provisionalPrice, line.quantity, line.unit, pricingDate, currency)
          }
        })
        continue
      }
      result.set(line.id, {
        technicalBomLineId: line.id,
        canonicalMaterialId: exact?.canonicalMaterialId,
        pricingStatus: run?.status === 'review_required' || started?.status === 'review_required'
          ? 'estimated_pending'
          : 'unpriced'
      })
    }
    return result
  }

  private async loadCandidatePrices(
    scope: MaterialScope,
    listIds: string[]
  ) {
    const qb = this.priceEntryRepository.createQueryBuilder('price')
    qb.where('price.tenantId IS NOT DISTINCT FROM :tenantId', { tenantId: scope.tenantId ?? null })
      .andWhere('price.organizationId IS NOT DISTINCT FROM :organizationId', { organizationId: scope.organizationId ?? null })
      .andWhere('price.priceListId IN (:...listIds)', { listIds })
      .andWhere('price.status = :status', { status: 'active' })
    qb.andWhere('price.materialMasterId IS NOT NULL')
    return qb.getMany()
  }

  async startPriceMatch(
    scope: MaterialScope,
    line: QuotationMaterialLine,
    input: { projectId: string; currency: string; pricingDate?: Date }
  ) {
    const currency = input.currency.trim().toLocaleUpperCase()
    const pricingDate = input.pricingDate ?? new Date()
    const exact = line.materialNo
      ? await this.materialService.resolveExact(scope, { materialNo: line.materialNo })
      : null
    return this.matchEngine.match(scope, {
      purpose: exact?.id ? 'technical_substitution' : 'price_estimation',
      ...(exact?.id ? { queryMaterialId: exact.id } : {
        normalizedDraft: {
          canonicalName: [line.description, line.specification].filter(Boolean).join(' · '),
          materialNo: line.materialNo,
          baseUnitCode: line.unit
        }
      }),
      quantity: line.quantity,
      unitCode: line.unit,
      currency,
      pricingDate: pricingDate.toISOString().slice(0, 10),
      topK: 20,
      minimumScore: 0,
      ignoreHardFilters: true,
      projectId: input.projectId,
      technicalBomLineId: line.id
    })
  }

  private async startUnresolvedMatches(
    scope: MaterialScope,
    lines: QuotationMaterialLine[],
    canonicalByLine: Map<string, string>,
    currency: string,
    pricingDate: Date,
    projectId: string
  ) {
    const result = new Map<string, MaterialMatchResult>()
    for (let offset = 0; offset < lines.length; offset += 10) {
      const chunk = lines.slice(offset, offset + 10)
      const matches = await Promise.all(chunk.map(async (line) => {
        const canonicalMaterialId = canonicalByLine.get(line.id)
        return {
          lineId: line.id,
          match: await this.matchEngine.match(scope, {
            purpose: canonicalMaterialId ? 'technical_substitution' : 'price_estimation',
            ...(canonicalMaterialId ? { queryMaterialId: canonicalMaterialId } : {
              normalizedDraft: {
                canonicalName: [line.description, line.specification].filter(Boolean).join(' · '),
                materialNo: line.materialNo,
                baseUnitCode: line.unit
              }
            }),
            quantity: line.quantity,
            unitCode: line.unit,
            currency,
            pricingDate: pricingDate.toISOString().slice(0, 10),
            topK: 20,
            minimumScore: 0,
            ignoreHardFilters: true,
            projectId,
            technicalBomLineId: line.id
          })
        }
      }))
      matches.forEach((item) => result.set(item.lineId, item.match))
    }
    return result
  }
}

function selectPrice(
  entries: DrawingMaterialPriceEntry[],
  canonicalMaterialId: string,
  quantity: number,
  unit: string,
  pricingDate: Date,
  currency: string,
  ignoreEligibility = false
) {
  return entries
    .filter((entry) => entry.materialMasterId === canonicalMaterialId && entry.status === 'active')
    .filter((entry) => ignoreEligibility || isPriceUsable(entry, quantity, unit, pricingDate, currency))
    .sort((left, right) => (
      (ignoreEligibility
        ? priceEligibilityWarnings(left, quantity, unit, pricingDate, currency).length
          - priceEligibilityWarnings(right, quantity, unit, pricingDate, currency).length
        : 0)
      || pricePriority(left) - pricePriority(right)
      || right.revision - left.revision
    ))[0]
}

function provisionalPriceComment(
  entry: DrawingMaterialPriceEntry,
  quantity: number,
  unit: string,
  pricingDate: Date,
  currency: string
) {
  const warnings = priceEligibilityWarnings(entry, quantity, unit, pricingDate, currency)
  return warnings.length
    ? `Highest-ranked candidate used automatically; price eligibility warnings were retained but did not block the estimate: ${warnings.join(', ')}`
    : 'Highest-ranked candidate used automatically as the provisional estimate; review remains optional.'
}

function priceEligibilityWarnings(
  entry: DrawingMaterialPriceEntry,
  quantity: number,
  unit: string,
  date: Date,
  currency: string
) {
  const warnings: string[] = []
  if (entry.currency.toLocaleUpperCase() !== currency.toLocaleUpperCase()) warnings.push(`currency ${entry.currency}`)
  if (entry.effectiveFrom && entry.effectiveFrom > date) warnings.push('not effective yet')
  if (entry.effectiveTo && entry.effectiveTo < date) warnings.push('expired')
  if (entry.minimumQuantity !== undefined && quantity < entry.minimumQuantity) warnings.push(`MOQ ${entry.minimumQuantity}`)
  if (normalizeQuickQuotationUnit(entry.priceUnit || entry.unit) !== normalizeQuickQuotationUnit(unit)) {
    warnings.push(`pricing unit ${entry.priceUnit || entry.unit}`)
  }
  return warnings
}

function isPriceUsable(entry: DrawingMaterialPriceEntry, quantity: number, unit: string, date: Date, currency: string) {
  return entry.status === 'active'
    && entry.currency.toLocaleUpperCase() === currency.toLocaleUpperCase()
    && (!entry.effectiveFrom || entry.effectiveFrom <= date)
    && (!entry.effectiveTo || entry.effectiveTo >= date)
    && (entry.minimumQuantity === undefined || quantity >= entry.minimumQuantity)
    && normalizeQuickQuotationUnit(entry.priceUnit || entry.unit) === normalizeQuickQuotationUnit(unit)
}

function pricePriority(entry: DrawingMaterialPriceEntry) {
  return ({
    contract_price: 0,
    purchase_info: 1,
    supplier_quote: 2,
    standard_cost: 3,
    moving_average: 4,
    manual_price_list: 5
  })[entry.priceType]
}

function normalizeMaterialNo(value: string | undefined) {
  return value?.trim().toLocaleUpperCase().replace(/[\s_\-./]+/g, '') ?? ''
}

function repairOptionalName(value: string | undefined) {
  return value ? repairBomFileNameEncoding(value) : undefined
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be positive`)
  return value
}
