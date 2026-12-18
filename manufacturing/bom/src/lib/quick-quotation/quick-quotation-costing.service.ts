import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IsNull, Repository } from 'typeorm'
import { repairBomFileNameEncoding } from '../bom-file-name'
import type { PricingEvidence, PricingStatus } from '../material-ontology/contracts'
import {
  QuotationPriceMatchService,
  type QuotationPriceResolution
} from './quotation-price-match.service'
import {
  QuickQuoteCostingLine,
  QuickQuoteCostingRevision,
  QuickQuoteQuotationRevision,
  QuickQuoteTechnicalBomLine,
  QuickQuotationProject
} from './quick-quotation.entities'
import type {
  QuickCostingAssumptions,
  QuickCostingLineDto,
  QuickCostingPreviewDto,
  QuickCostingRevisionDto,
  QuickCostingSummary,
  QuickQuotationProjectDetailDto,
  QuickQuotationRevisionDto,
  QuickQuotationScope
} from './quick-quotation.types'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import { OntologyQueryService } from '../ontology-query.service'
import { defaultQuickQuotationOntologyResourceId } from './quick-quotation-ontology.mapper'

const DEFAULT_ASSUMPTIONS: QuickCostingAssumptions = {
  currency: 'CNY',
  taxRate: 0,
  scrapRate: 0,
  laborCost: 0,
  depreciationCost: 0,
  energyCost: 0,
  otherManufacturingCost: 0,
  salesCost: 0,
  materialPriceLocked: false
}

@Injectable()
export class QuickQuotationCostingService {
  constructor(
    @InjectRepository(QuickQuotationProject)
    private readonly projectRepository: Repository<QuickQuotationProject>,
    @InjectRepository(QuickQuoteTechnicalBomLine)
    private readonly technicalLineRepository: Repository<QuickQuoteTechnicalBomLine>,
    @InjectRepository(QuickQuoteCostingRevision)
    private readonly costingRepository: Repository<QuickQuoteCostingRevision>,
    @InjectRepository(QuickQuoteCostingLine)
    private readonly costingLineRepository: Repository<QuickQuoteCostingLine>,
    @InjectRepository(QuickQuoteQuotationRevision)
    private readonly quotationRepository: Repository<QuickQuoteQuotationRevision>,
    private readonly quotationPriceMatchService: QuotationPriceMatchService,
    private readonly projectService: QuickQuotationProjectService,
    private readonly ontologyQueryService?: OntologyQueryService
  ) {}

  async previewCostingRevision(
    scope: QuickQuotationScope,
    projectId: string,
    input: {
      assumptions?: Partial<QuickCostingAssumptions>
      manualUnitPrices?: Record<string, number>
    } = {}
  ): Promise<QuickCostingPreviewDto> {
    const project = await this.requireProject(scope, projectId)
    const technicalRevisionId = project.currentTechnicalRevisionId
    if (!technicalRevisionId) throw new Error('The project has no technical BOM revision')
    await this.projectService.requireLockedTechnicalRevision(scope, technicalRevisionId)
    const assumptions = normalizeAssumptions({ ...DEFAULT_ASSUMPTIONS, ...input.assumptions })
    const technicalLines = await this.loadTechnicalMaterialLines(scope, technicalRevisionId)
    const priceContext = await this.quotationPriceMatchService.resolveLines(
      scope,
      technicalLines.map((line) => toQuotationMaterialLine(line, project.quantity)),
      { projectId, currency: assumptions.currency }
    )
    const lines = technicalLines.map((line) => buildCostingLine(
      line,
      project.quantity,
      assumptions.scrapRate,
      priceContext,
      input.manualUnitPrices
    ))
    return {
      projectId,
      technicalBomRevisionId: technicalRevisionId,
      assumptions,
      summary: calculateSummary(lines, assumptions),
      lines: lines.map((line) => ({
        technicalBomLineId: line.technicalBomLineId,
        materialNo: line.materialNo,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        matchedUnitPrice: line.matchedUnitPrice,
        effectiveUnitPrice: line.unitPrice,
        priceListId: line.priceListId,
        priceListName: line.priceListName,
        priceSourceType: line.priceSourceType,
        effectiveFrom: line.effectiveFrom,
        effectiveTo: line.effectiveTo,
        canonicalMaterialId: line.canonicalMaterialId,
        matchDecisionId: line.matchDecisionId,
        matchedReferenceMaterialId: line.matchedReferenceMaterialId,
        priceConditionId: line.priceConditionId,
        matchRelationType: line.matchRelationType,
        matchScore: line.matchScore,
        matchConfidence: line.matchConfidence,
        sourceUnitPrice: line.sourceUnitPrice,
        adjustmentRate: line.adjustmentRate,
        pricingEvidence: line.pricingEvidence,
        pricingStatus: line.pricingStatus
      }))
    }
  }

  async createCostingRevision(
    scope: QuickQuotationScope,
    projectId: string,
    input: {
      assumptions?: Partial<QuickCostingAssumptions>
      manualUnitPrices?: Record<string, number>
    } = {}
  ): Promise<QuickCostingRevisionDto> {
    const project = await this.requireProject(scope, projectId)
    const technicalRevisionId = project.currentTechnicalRevisionId
    if (!technicalRevisionId) throw new Error('The project has no technical BOM revision')
    await this.projectService.requireLockedTechnicalRevision(scope, technicalRevisionId)
    const assumptions = normalizeAssumptions({ ...DEFAULT_ASSUMPTIONS, ...input.assumptions })
    const technicalLines = await this.loadTechnicalMaterialLines(scope, technicalRevisionId)
    const priceContext = await this.quotationPriceMatchService.resolveLines(
      scope,
      technicalLines.map((line) => toQuotationMaterialLine(line, project.quantity)),
      { projectId, currency: assumptions.currency }
    )
    const costingLines = technicalLines.map((line) => buildCostingLine(
      line,
      project.quantity,
      assumptions.scrapRate,
      priceContext,
      input.manualUnitPrices
    ))
    const summary = calculateSummary(costingLines, assumptions)
    const previous = await this.costingRepository.findOne({
      where: { ...scopeWhere(scope), projectId },
      order: { revisionNo: 'DESC' }
    })
    const revisionNo = (previous?.revisionNo ?? 0) + 1
    const saved = await this.costingRepository.manager.transaction(async (manager) => {
      const costingRepository = manager.getRepository(QuickQuoteCostingRevision)
      const lineRepository = manager.getRepository(QuickQuoteCostingLine)
      const projectRepository = manager.getRepository(QuickQuotationProject)
      if (previous?.id && previous.status !== 'locked') {
        await costingRepository.update({ ...scopeWhere(scope), id: previous.id }, { status: 'superseded' })
      }
      const costing = await costingRepository.save(costingRepository.create({
        ...scopeEntity(scope),
        projectId,
        technicalBomRevisionId: technicalRevisionId,
        revisionNo,
        status: summary.unpricedLineCount ? 'draft' : 'validated',
        assumptions,
        summary
      }))
      const costingRevisionId = requireId(costing.id, 'costing revision')
      await lineRepository.save(costingLines.map((line) => lineRepository.create({
        ...scopeEntity(scope),
        costingRevisionId,
        technicalBomLineId: line.technicalBomLineId,
        materialNo: line.materialNo,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        priceListId: line.priceListId,
        priceEntryId: line.priceEntryId,
        canonicalMaterialId: line.canonicalMaterialId,
        matchDecisionId: line.matchDecisionId,
        matchedReferenceMaterialId: line.matchedReferenceMaterialId,
        priceConditionId: line.priceConditionId,
        matchRelationType: line.matchRelationType,
        matchScore: line.matchScore,
        matchConfidence: line.matchConfidence,
        sourceUnitPrice: line.sourceUnitPrice,
        adjustmentRate: line.adjustmentRate,
        pricingEvidence: line.pricingEvidence,
        materialCost: line.materialCost,
        scrapCost: line.scrapCost,
        totalCost: line.totalCost,
        pricingStatus: line.pricingStatus
      })))
      await projectRepository.update(
        { ...scopeWhere(scope), id: projectId },
        {
          currentCostingRevisionId: costingRevisionId,
          status: 'costing',
          revision: project.revision + 1
        }
      )
      return costing
    })
    return this.getCostingRevision(scope, requireId(saved.id, 'costing revision'), true)
  }

  async refreshCurrentCostingRevision(
    scope: QuickQuotationScope,
    projectId: string
  ): Promise<QuickCostingRevisionDto | undefined> {
    const project = await this.requireProject(scope, projectId)
    if (!project.currentCostingRevisionId) return undefined
    const current = await this.requireCosting(scope, project.currentCostingRevisionId)
    if (current.status === 'locked') return this.getCostingRevision(scope, requireId(current.id, 'costing revision'), true)
    const lines = await this.costingLineRepository.find({
      where: { ...scopeWhere(scope), costingRevisionId: requireId(current.id, 'costing revision') }
    })
    const manualUnitPrices = Object.fromEntries(lines.flatMap((line) => (
      line.pricingStatus === 'manual' && line.materialNo && line.unitPrice !== undefined
        ? [[line.materialNo, line.unitPrice] as const]
        : []
    )))
    return this.createCostingRevision(scope, projectId, {
      assumptions: current.assumptions,
      manualUnitPrices
    })
  }

  async lockCostingRevision(scope: QuickQuotationScope, costingRevisionId: string): Promise<QuickCostingRevisionDto> {
    const costing = await this.requireCosting(scope, costingRevisionId)
    if (costing.status !== 'validated') throw new Error('Only a validated costing revision can be locked')
    if (costing.summary.unpricedLineCount) throw new Error('All material lines must be priced before locking costing')
    const project = await this.requireProject(scope, costing.projectId)
    const now = new Date()
    await this.costingRepository.manager.transaction(async (manager) => {
      await manager.getRepository(QuickQuoteCostingRevision).update(
        { ...scopeWhere(scope), id: costingRevisionId, status: 'validated' },
        { status: 'locked', lockedById: scope.userId, lockedAt: now }
      )
      await manager.getRepository(QuickQuotationProject).update(
        { ...scopeWhere(scope), id: costing.projectId },
        { status: 'priced', currentCostingRevisionId: costingRevisionId, revision: project.revision + 1 }
      )
    })
    return this.getCostingRevision(scope, costingRevisionId, true)
  }

  async createQuotationRevision(
    scope: QuickQuotationScope,
    projectId: string,
    input: { validDays?: number; customerName?: string } = {}
  ): Promise<QuickQuotationRevisionDto> {
    const project = await this.requireProject(scope, projectId)
    if (!project.currentCostingRevisionId) throw new Error('The project has no costing revision')
    const costing = await this.requireCosting(scope, project.currentCostingRevisionId)
    if (costing.status !== 'locked') throw new Error('Costing must be locked before generating a quotation revision')
    if (!this.ontologyQueryService?.isConfigured(scope)) {
      throw new Error(
        'OntologyQueryService is not configured; quotation semantic quality gate cannot run'
      )
    }
    const projectDetail = await this.projectService.getProject(scope, projectId)
    const qualityGate = await this.ontologyQueryService.evaluateQuotationQualityGate(scope, {
      resourceId: defaultQuickQuotationOntologyResourceId(project.projectNo),
      partitionKey: projectDetail.id,
      project: projectDetail,
      costing: toCostingDto(costing)
    })
    if (!qualityGate.passed) {
      const reasons = qualityGate.checks
        .filter((check) => check.status === 'blocked')
        .map((check) => check.message)
      throw new Error(`Quotation semantic quality gate blocked: ${reasons.join('; ')}`)
    }
    const previous = await this.quotationRepository.findOne({
      where: { ...scopeWhere(scope), projectId },
      order: { revisionNo: 'DESC' }
    })
    const revisionNo = (previous?.revisionNo ?? 0) + 1
    const quotationId = randomUUID()
    const now = new Date()
    const quotation = await this.quotationRepository.manager.transaction(async (manager) => {
      const quotationRepository = manager.getRepository(QuickQuoteQuotationRevision)
      const projectRepository = manager.getRepository(QuickQuotationProject)
      if (previous?.id && previous.status !== 'locked') {
        await quotationRepository.update({ ...scopeWhere(scope), id: previous.id }, { status: 'superseded' })
      }
      const saved = await quotationRepository.save(quotationRepository.create({
        id: quotationId,
        ...scopeEntity(scope),
        projectId,
        costingRevisionId: requireId(costing.id, 'costing revision'),
        quotationNo: buildQuotationNumber(now, quotationId, revisionNo),
        revisionNo,
        status: 'priced',
        customerName: optionalText(input.customerName) ?? project.customerName,
        validUntil: new Date(now.getTime() + positiveInteger(input.validDays ?? 30) * 86_400_000),
        currency: costing.assumptions.currency,
        amount: costing.summary.subtotal,
        taxAmount: costing.summary.taxAmount,
        total: costing.summary.total,
        grossMarginRate: costing.summary.grossMarginRate
      }))
      await projectRepository.update(
        { ...scopeWhere(scope), id: projectId },
        {
          currentQuotationRevisionId: requireId(saved.id, 'quotation revision'),
          status: 'priced',
          revision: project.revision + 1
        }
      )
      return saved
    })
    return toQuotationDto(quotation)
  }

  async lockQuotationRevision(scope: QuickQuotationScope, quotationId: string): Promise<QuickQuotationRevisionDto> {
    const quotation = await this.quotationRepository.findOne({ where: { ...scopeWhere(scope), id: quotationId } })
    if (!quotation) throw new Error('Quick quotation revision was not found')
    if (quotation.status !== 'priced') throw new Error('Only a priced quotation revision can be locked')
    const project = await this.requireProject(scope, quotation.projectId)
    const lockedAt = new Date()
    const locked = await this.quotationRepository.manager.transaction(async (manager) => {
      const quotationRepository = manager.getRepository(QuickQuoteQuotationRevision)
      const projectRepository = manager.getRepository(QuickQuotationProject)
      quotation.status = 'locked'
      quotation.lockedById = scope.userId
      quotation.lockedAt = lockedAt
      const saved = await quotationRepository.save(quotation)
      await projectRepository.update(
        { ...scopeWhere(scope), id: quotation.projectId },
        {
          status: 'closed',
          currentQuotationRevisionId: requireId(saved.id, 'quotation revision'),
          revision: project.revision + 1
        }
      )
      return saved
    })
    return toQuotationDto(locked)
  }

  async getCostingRevision(
    scope: QuickQuotationScope,
    costingRevisionId: string,
    includeLines = false
  ): Promise<QuickCostingRevisionDto> {
    const costing = await this.requireCosting(scope, costingRevisionId)
    const lines = includeLines
      ? await this.costingLineRepository.find({
          where: { ...scopeWhere(scope), costingRevisionId },
          order: { createdAt: 'ASC' }
        })
      : undefined
    return toCostingDto(costing, lines)
  }

  async getQuotationRevision(scope: QuickQuotationScope, quotationId: string): Promise<QuickQuotationRevisionDto> {
    const quotation = await this.quotationRepository.findOne({ where: { ...scopeWhere(scope), id: quotationId } })
    if (!quotation) throw new Error('Quick quotation revision was not found')
    return toQuotationDto(quotation)
  }

  async requireLockedQuotationExportChain(
    scope: QuickQuotationScope,
    projectId: string
  ): Promise<{
    project: QuickQuotationProjectDetailDto
    costing: QuickCostingRevisionDto
    quotation: QuickQuotationRevisionDto
  }> {
    const project = await this.projectService.getProject(scope, projectId)
    if (project.status !== 'closed') throw new Error('Quick Quotation export requires a closed project')
    if (!project.technicalBom || project.technicalBom.status !== 'locked') {
      throw new Error('Quick Quotation export requires a locked technical BOM')
    }
    if (!project.currentCostingRevisionId || !project.currentQuotationRevisionId) {
      throw new Error('Quick Quotation export requires locked costing and quotation revisions')
    }
    const [costing, quotation] = await Promise.all([
      this.getCostingRevision(scope, project.currentCostingRevisionId),
      this.getQuotationRevision(scope, project.currentQuotationRevisionId)
    ])
    if (costing.status !== 'locked' || quotation.status !== 'locked') {
      throw new Error('Quick Quotation export requires locked costing and quotation revisions')
    }
    if (
      project.currentTechnicalRevisionId !== project.technicalBom.id
      || costing.technicalBomRevisionId !== project.technicalBom.id
      || quotation.costingRevisionId !== costing.id
    ) {
      throw new Error('Quick Quotation export requires one consistent locked revision chain')
    }
    return { project, costing, quotation }
  }

  private async loadTechnicalMaterialLines(
    scope: QuickQuotationScope,
    technicalRevisionId: string
  ): Promise<QuickQuoteTechnicalBomLine[]> {
    const lines = await this.technicalLineRepository.find({
      where: {
        ...scopeWhere(scope),
        revisionId: technicalRevisionId,
        status: 'active',
        nodeType: 'material'
      },
      order: { position: 'ASC', lineKey: 'ASC' }
    })
    if (!lines.length) throw new Error('The locked technical BOM has no active material lines')
    return lines
  }

  private async requireProject(scope: QuickQuotationScope, id: string): Promise<QuickQuotationProject> {
    const project = await this.projectRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!project) throw new Error('Quick quotation project was not found')
    return project
  }

  private async requireCosting(scope: QuickQuotationScope, id: string): Promise<QuickQuoteCostingRevision> {
    const costing = await this.costingRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!costing) throw new Error('Quick costing revision was not found')
    return costing
  }
}

interface CostingLineCalculation {
  technicalBomLineId: string
  materialNo?: string
  description: string
  quantity: number
  unit: string
  unitPrice?: number
  matchedUnitPrice?: number
  priceListId?: string
  priceListName?: string
  priceSourceType?: string
  priceEntryId?: string
  canonicalMaterialId?: string
  matchDecisionId?: string
  matchedReferenceMaterialId?: string
  priceConditionId?: string
  matchRelationType?: string
  matchScore?: number
  matchConfidence?: number
  sourceUnitPrice?: number
  adjustmentRate: number
  pricingEvidence?: PricingEvidence
  effectiveFrom?: string
  effectiveTo?: string
  materialCost: number
  scrapCost: number
  totalCost: number
  pricingStatus: PricingStatus
}

function buildCostingLine(
  line: QuickQuoteTechnicalBomLine,
  projectQuantity: number,
  scrapRate: number,
  prices: Map<string, QuotationPriceResolution>,
  manualUnitPrices?: Record<string, number>
): CostingLineCalculation {
  const materialNo = optionalText(line.materialNo)
  const quantity = round(line.quantity * projectQuantity)
  const manualPrice = materialNo ? manualUnitPrices?.[materialNo] : undefined
  const match = prices.get(requireId(line.id, 'technical BOM line'))
  const matchedUnitPrice = match?.unitPrice
  const unitPrice = manualPrice !== undefined
    ? nonNegativeNumber(manualPrice, `Manual unit price for ${materialNo}`)
    : match?.unitPrice
  const materialCost = unitPrice === undefined ? 0 : round(quantity * unitPrice)
  const scrapCost = round(materialCost * scrapRate)
  return {
    technicalBomLineId: requireId(line.id, 'technical BOM line'),
    materialNo,
    description: line.description,
    quantity,
    unit: line.unit,
    unitPrice,
    matchedUnitPrice,
    priceListId: match?.priceListId,
    priceListName: match?.priceListName ? repairBomFileNameEncoding(match.priceListName) : undefined,
    priceSourceType: match?.priceSourceType,
    priceEntryId: match?.priceConditionId,
    canonicalMaterialId: match?.canonicalMaterialId,
    matchDecisionId: match?.matchDecisionId,
    matchedReferenceMaterialId: match?.matchedReferenceMaterialId,
    priceConditionId: match?.priceConditionId,
    matchRelationType: match?.matchRelationType,
    matchScore: match?.matchScore,
    matchConfidence: match?.matchConfidence,
    sourceUnitPrice: match?.sourceUnitPrice,
    adjustmentRate: match?.adjustmentRate ?? 0,
    pricingEvidence: match?.pricingEvidence,
    effectiveFrom: match?.effectiveFrom,
    effectiveTo: match?.effectiveTo,
    materialCost,
    scrapCost,
    totalCost: round(materialCost + scrapCost),
    pricingStatus: manualPrice !== undefined ? 'manual' : match?.pricingStatus ?? 'unpriced'
  }
}

function calculateSummary(lines: CostingLineCalculation[], assumptions: QuickCostingAssumptions): QuickCostingSummary {
  const materialCost = round(lines.reduce((sum, line) => sum + line.materialCost, 0))
  const scrapCost = round(lines.reduce((sum, line) => sum + line.scrapCost, 0))
  const manufacturingCost = round(
    materialCost
    + scrapCost
    + assumptions.laborCost
    + assumptions.depreciationCost
    + assumptions.energyCost
    + assumptions.otherManufacturingCost
  )
  const costBeforeMargin = round(manufacturingCost + assumptions.salesCost)
  const targetMargin = assumptions.targetGrossMarginRate ?? 0
  const subtotal = targetMargin > 0 ? round(costBeforeMargin / (1 - targetMargin)) : costBeforeMargin
  const grossMarginAmount = round(subtotal - costBeforeMargin)
  const grossMarginRate = subtotal ? round(grossMarginAmount / subtotal) : 0
  const taxAmount = round(subtotal * assumptions.taxRate)
  return {
    materialCost,
    scrapCost,
    manufacturingCost,
    salesCost: assumptions.salesCost,
    subtotal,
    taxAmount,
    total: round(subtotal + taxAmount),
    grossMarginAmount,
    grossMarginRate,
    // The highest-ranked priced candidate is already part of the live estimate.
    // Human/Agent review may override it, but only a genuinely missing numeric
    // price remains a costing blocker.
    unpricedLineCount: lines.filter((line) => line.unitPrice === undefined).length,
    estimatedPendingLineCount: lines.filter((line) => line.pricingStatus === 'estimated_pending').length,
    estimatedConfirmedLineCount: lines.filter((line) => line.pricingStatus === 'estimated_confirmed').length
  }
}

function normalizeAssumptions(input: QuickCostingAssumptions): QuickCostingAssumptions {
  const margin = input.targetGrossMarginRate
  if (margin !== undefined && (!Number.isFinite(margin) || margin < 0 || margin >= 1)) {
    throw new Error('Target gross margin rate must be at least 0 and less than 1')
  }
  return {
    currency: requiredText(input.currency, 'Costing currency').toUpperCase(),
    taxRate: rate(input.taxRate, 'Tax rate'),
    scrapRate: rate(input.scrapRate, 'Scrap rate'),
    laborCost: nonNegativeNumber(input.laborCost, 'Labor cost'),
    depreciationCost: nonNegativeNumber(input.depreciationCost, 'Depreciation cost'),
    energyCost: nonNegativeNumber(input.energyCost, 'Energy cost'),
    otherManufacturingCost: nonNegativeNumber(input.otherManufacturingCost, 'Other manufacturing cost'),
    salesCost: nonNegativeNumber(input.salesCost, 'Sales cost'),
    targetGrossMarginRate: margin,
    copperPrice: optionalNonNegativeNumber(input.copperPrice, 'Copper price'),
    steelPrice: optionalNonNegativeNumber(input.steelPrice, 'Steel price'),
    aluminumPrice: optionalNonNegativeNumber(input.aluminumPrice, 'Aluminum price'),
    materialPriceLocked: input.materialPriceLocked ?? false
  }
}

function toCostingDto(item: QuickQuoteCostingRevision, lines?: QuickQuoteCostingLine[]): QuickCostingRevisionDto {
  return {
    id: requireId(item.id, 'costing revision'),
    projectId: item.projectId,
    technicalBomRevisionId: item.technicalBomRevisionId,
    revisionNo: item.revisionNo,
    status: item.status,
    assumptions: item.assumptions,
    summary: item.summary,
    lockedAt: item.lockedAt?.toISOString(),
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString(),
    lines: lines?.map(toCostingLineDto)
  }
}

function toCostingLineDto(item: QuickQuoteCostingLine): QuickCostingLineDto {
  return {
    id: requireId(item.id, 'costing line'),
    costingRevisionId: item.costingRevisionId,
    technicalBomLineId: item.technicalBomLineId,
    materialNo: item.materialNo,
    description: item.description,
    quantity: item.quantity,
    unit: item.unit,
    unitPrice: item.unitPrice,
    priceListId: item.priceListId,
    priceEntryId: item.priceEntryId,
    canonicalMaterialId: item.canonicalMaterialId,
    matchDecisionId: item.matchDecisionId,
    matchedReferenceMaterialId: item.matchedReferenceMaterialId,
    priceConditionId: item.priceConditionId,
    matchRelationType: item.matchRelationType,
    matchScore: item.matchScore,
    matchConfidence: item.matchConfidence,
    sourceUnitPrice: item.sourceUnitPrice,
    adjustmentRate: item.adjustmentRate,
    pricingEvidence: item.pricingEvidence,
    materialCost: item.materialCost,
    scrapCost: item.scrapCost,
    totalCost: item.totalCost,
    pricingStatus: normalizePricingStatus(item.pricingStatus)
  }
}

function toQuotationDto(item: QuickQuoteQuotationRevision): QuickQuotationRevisionDto {
  return {
    id: requireId(item.id, 'quotation revision'),
    projectId: item.projectId,
    costingRevisionId: item.costingRevisionId,
    quotationNo: item.quotationNo,
    revisionNo: item.revisionNo,
    status: item.status,
    customerName: item.customerName,
    validUntil: item.validUntil?.toISOString(),
    currency: item.currency,
    amount: item.amount,
    taxAmount: item.taxAmount,
    total: item.total,
    grossMarginRate: item.grossMarginRate,
    lockedAt: item.lockedAt?.toISOString(),
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

function scopeWhere(scope: QuickQuotationScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function scopeEntity(scope: QuickQuotationScope) {
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    createdById: scope.userId
  }
}

function normalizePricingStatus(value: PricingStatus | 'priced'): PricingStatus {
  return value === 'priced' ? 'priced_exact' : value
}

function toQuotationMaterialLine(line: QuickQuoteTechnicalBomLine, projectQuantity: number) {
  return {
    id: requireId(line.id, 'technical BOM line'),
    materialNo: line.materialNo,
    description: line.description,
    specification: line.specification,
    quantity: round(line.quantity * projectQuantity),
    unit: line.unit
  }
}

function buildQuotationNumber(now: Date, id: string, revisionNo: number): string {
  return `QQ-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}-R${revisionNo}`
}

function rate(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error(`${label} must be at least 0 and less than 1`)
  return value
}

function nonNegativeNumber(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be a non-negative number`)
  return value
}

function optionalNonNegativeNumber(value: number | undefined, label: string): number | undefined {
  return value === undefined ? undefined : nonNegativeNumber(value, label)
}

function positiveInteger(value: number): number {
  if (!Number.isInteger(value) || value < 1) throw new Error('Valid days must be a positive integer')
  return value
}

function requiredText(value: string, label: string): string {
  const text = value.trim()
  if (!text) throw new Error(`${label} is required`)
  return text
}

function optionalText(value?: string): string | undefined {
  const text = value?.trim()
  return text || undefined
}

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000
}

function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is required`)
  return value
}
