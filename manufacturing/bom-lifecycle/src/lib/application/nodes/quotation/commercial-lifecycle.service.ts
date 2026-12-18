import { Inject, Injectable, Optional } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import { QuotationAggregate } from '../../../domain/quotation.aggregate'
import { calculateCosting, normalizeCostingAssumptions, type CostingAssumptions } from '../../../domain/pricing'
import { PRICING_PORT, type PricingPort } from '../../../domain/ports'
import type { JsonObject, LifecycleScope, OperationReceipt } from '../../../domain/types'
import {
  CostingLineEntity,
  CostingRevisionEntity,
  LifecycleCaseEntity,
  QuotationLineEntity,
  QuotationRevisionEntity,
  RequirementItemEntity,
  TechnicalBomLineEntity,
  TechnicalBomRevisionEntity
} from '../../../infrastructure/entities'
import type { CaseMutationCommand, CreateQuotationCommand } from '../../core/commands'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { MaterialPriceService } from './material-price.service'
import { buildCostAnalysisLines } from './cost-analysis'
import { scopedColumns, scopedWhere } from '../../core/scope'

export interface CreateCostingRevisionCommand extends CaseMutationCommand {
  priceListId?: string
  currency: string
  assumptions?: Partial<CostingAssumptions>
}

export interface CreateQuotationFromCostingCommand extends CaseMutationCommand {
  costingRevisionId: string
  customerName?: string
  validDays?: number
  taxRate?: number
}

@Injectable()
export class CommercialLifecycleService {
  constructor(
    private readonly store: LifecycleStore,
    @Optional() private readonly materialPrices?: MaterialPriceService,
    @Optional() @Inject(PRICING_PORT) private readonly pricingPort?: PricingPort
  ) {}

  async getWorkbench(caseId: string, scope: LifecycleScope, page = 1, pageSize = 100) {
    return this.store.transaction(async (manager) => {
      const caseEntity = await this.store.requireCase(manager, caseId, scope)
      const technicalBom = caseEntity.technicalBomId ? await manager.getRepository(TechnicalBomRevisionEntity).findOne({
        where: scopedWhere<TechnicalBomRevisionEntity>(scope, { id: caseEntity.technicalBomId, caseId })
      }) : null
      const costing = await manager.getRepository(CostingRevisionEntity).findOne({
        where: scopedWhere<CostingRevisionEntity>(scope, { caseId }), order: { revision: 'DESC' }
      })
      const quotation = await manager.getRepository(QuotationRevisionEntity).findOne({
        where: scopedWhere<QuotationRevisionEntity>(scope, { caseId }), order: { revision: 'DESC' }
      })
      const [costingLines, quotationLines, technicalLines] = await Promise.all([
        costing ? manager.getRepository(CostingLineEntity).find({ where: scopedWhere<CostingLineEntity>(scope, { costingRevisionId: costing.id }), order: { lineKey: 'ASC' } }) : [],
        quotation ? manager.getRepository(QuotationLineEntity).find({ where: scopedWhere<QuotationLineEntity>(scope, { quotationId: quotation.id }), order: { position: 'ASC' } }) : [],
        technicalBom ? manager.getRepository(TechnicalBomLineEntity).find({
          where: scopedWhere<TechnicalBomLineEntity>(scope, { technicalBomId: technicalBom.id, status: 'active' }),
          order: { level: 'ASC', lineKey: 'ASC' }
        }) : []
      ])
      return {
        case: caseDto(caseEntity), technicalBom: technicalBom ? technicalBomDto(technicalBom) : null,
        costing: costing ? costingDto(costing, costingLines, technicalLines, page, pageSize) : null,
        quotation: quotation ? quotationDto(quotation, quotationLines) : null,
        pricingSystem: this.pricingPort?.configuration(scope) ?? { configured: false, mode: 'placeholder', system: 'quotation-system-placeholder' },
        gates: {
          canCreateCosting: technicalBom?.status === 'locked',
          canValidateCosting: costing?.status === 'draft' || costing?.status === 'reviewing',
          canLockCosting: costing?.status === 'validated',
          canCreateQuotation: costing?.status === 'locked',
          canLockQuotation: quotation?.status === 'validated' || quotation?.status === 'reviewing' || quotation?.status === 'draft'
        }
      }
    })
  }

  createCostingRevision(command: CreateCostingRevisionCommand): Promise<OperationReceipt> {
    if (!this.materialPrices) throw new Error('物料价格服务不可用')
    const materialPrices = this.materialPrices
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'create_costing')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      if (!caseEntity.technicalBomId) throw new DomainRuleViolation('costing_not_allowed', '成本核算要求当前锁定技术 BOM')
      const technicalBom = await manager.getRepository(TechnicalBomRevisionEntity).findOne({
        where: scopedWhere<TechnicalBomRevisionEntity>(command.scope, { id: caseEntity.technicalBomId, caseId: command.caseId, status: 'locked' })
      })
      if (!technicalBom) throw new DomainRuleViolation('technical_bom_not_locked', '成本核算要求当前技术 BOM 已锁定')
      const allLines = await manager.getRepository(TechnicalBomLineEntity).find({
        where: scopedWhere<TechnicalBomLineEntity>(command.scope, { technicalBomId: technicalBom.id, status: 'active' }), order: { level: 'ASC', lineKey: 'ASC' }
      })
      const childParents = new Set(allLines.map((line) => line.parentLineKey).filter((value): value is string => Boolean(value)))
      const lines = allLines.filter((line) => line.materialReferenceStatus === 'formal' && !childParents.has(line.lineKey))
      if (!lines.length) throw new DomainRuleViolation('costing_lines_missing', '技术 BOM 没有可核价的正式叶子物料')
      const currency = normalizeCurrency(command.currency)
      const quantities = Object.fromEntries(lines.flatMap((line) => line.materialNo ? [[line.materialNo.trim().toUpperCase(), line.quantity]] : []))
      const prices = await materialPrices.match(command.scope, { priceListId: command.priceListId, materialNos: lines.flatMap((line) => line.materialNo ? [line.materialNo] : []), currency, quantities })
      const byMaterialNo = new Map(prices.matches.map((match) => [match.materialNo, match]))
      const assumptions = normalizeCostingAssumptions(command.assumptions ?? {})
      const calculation = calculateCosting(lines.map((line) => {
        const match = line.materialNo ? byMaterialNo.get(line.materialNo.trim().toUpperCase()) : undefined
        return {
          lineKey: line.lineKey, materialNo: line.materialNo, materialName: line.materialName || line.componentRole || line.lineKey,
          quantity: line.quantity, unit: line.unit, unitPrice: match?.unitPrice, priceConditionId: match?.conditionId,
          priceSource: match?.source ?? 'unpriced'
        }
      }), assumptions)
      const revision = await manager.getRepository(CostingRevisionEntity).count({ where: scopedWhere<CostingRevisionEntity>(command.scope, { caseId: command.caseId }) }) + 1
      const costing = await manager.getRepository(CostingRevisionEntity).save(manager.getRepository(CostingRevisionEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: technicalBom.id, priceListId: prices.priceListId ?? undefined,
        revision, status: 'draft', currency, materialCost: money(calculation.summary.materialCost), scrapCost: money(calculation.summary.scrapCost),
        manufacturingCost: money(calculation.summary.manufacturingCost), salesCost: money(calculation.summary.salesCost), totalCost: money(calculation.summary.totalCost),
        targetGrossMarginRate: assumptions.targetGrossMarginRate, assumptions: assumptionsToJson(assumptions), validationIssues: calculation.issues, changeSummary: command.changeSummary
      }))
      const lineRepository = manager.getRepository(CostingLineEntity)
      await lineRepository.save(calculation.lines.map((line) => lineRepository.create({
        ...scopedColumns(command.scope), caseId: command.caseId, costingRevisionId: costing.id, lineKey: line.lineKey,
        materialNo: line.materialNo, materialName: line.materialName, quantity: line.quantity, unit: line.unit,
        unitPrice: line.unitPrice === undefined ? undefined : money(line.unitPrice, 6), materialAmount: money(line.materialAmount),
        scrapAmount: money(line.scrapAmount), totalAmount: money(line.totalAmount), priceSource: line.priceSource, priceConditionId: line.priceConditionId
      })))
      aggregate.touch()
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'CostingRevision', costing.id, costing.status, [costing.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'CostingRevisionCreated', aggregateType: 'CostingRevision', aggregateId: costing.id, idempotencyKey: command.idempotencyKey, payload: { unpricedCount: calculation.issues.length }, receipt, scope: command.scope })
      return receipt
    })
  }

  validateCosting(command: CaseMutationCommand & { costingRevisionId: string }): Promise<OperationReceipt> {
    return this.updateCosting(command, 'validate')
  }

  lockCosting(command: CaseMutationCommand & { costingRevisionId: string }): Promise<OperationReceipt> {
    return this.updateCosting(command, 'lock')
  }

  private updateCosting(command: CaseMutationCommand & { costingRevisionId: string }, mode: 'validate' | 'lock') {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, mode === 'validate' ? 'validate_costing' : 'lock_costing')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const repository = manager.getRepository(CostingRevisionEntity)
      const costing = await repository.findOne({ where: scopedWhere<CostingRevisionEntity>(command.scope, { id: command.costingRevisionId, caseId: command.caseId }) })
      if (!costing) throw new DomainRuleViolation('costing_not_found', '成本修订不存在')
      const errors = costing.validationIssues.filter((issue) => issue.severity === 'error')
      if (errors.length) throw new DomainRuleViolation('costing_validation_failed', errors.map((issue) => issue.message).join('；'))
      if (mode === 'validate') {
        if (!['draft', 'reviewing'].includes(costing.status)) throw new DomainRuleViolation('costing_not_validatable', '当前成本修订不可校验')
        costing.status = 'validated'
      } else {
        if (costing.status !== 'validated') throw new DomainRuleViolation('costing_not_lockable', '成本修订必须先通过校验')
        costing.status = 'locked'; costing.lockedAt = new Date(); costing.lockedById = command.scope.userId
      }
      costing.changeSummary = command.changeSummary
      await repository.save(costing)
      aggregate.touch()
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'CostingRevision', costing.id, costing.status, [costing.id])
      await this.store.record(manager, { caseId: saved.id, eventType: mode === 'validate' ? 'CostingRevisionValidated' : 'CostingRevisionLocked', aggregateType: 'CostingRevision', aggregateId: costing.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  createQuotationFromCosting(command: CreateQuotationFromCostingCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'create_quotation')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const costing = await manager.getRepository(CostingRevisionEntity).findOne({ where: scopedWhere<CostingRevisionEntity>(command.scope, { id: command.costingRevisionId, caseId: command.caseId, status: 'locked' }) })
      if (!costing || caseEntity.technicalBomId !== costing.technicalBomId) throw new DomainRuleViolation('quotation_not_allowed', '报价必须从当前锁定技术 BOM 的锁定成本修订派生')
      const assumptions = costing.assumptions
      const taxRate = command.taxRate ?? numberJson(assumptions['taxRate'], 0.13)
      const totalCost = Number(costing.totalCost)
      const grossMarginRate = costing.targetGrossMarginRate
      const quantityRequirement = caseEntity.baselineId ? await manager.getRepository(RequirementItemEntity).findOne({
        where: scopedWhere<RequirementItemEntity>(command.scope, {
          baselineId: caseEntity.baselineId,
          caseId: command.caseId,
          requirementKey: 'quantity',
          status: 'confirmed'
        })
      }) : null
      const orderQuantity = normalizedOrderQuantity(quantityRequirement?.normalizedValue)
      const subtotal = totalCost * orderQuantity / Math.max(0.000001, 1 - grossMarginRate)
      const taxAmount = subtotal * taxRate
      const revision = await manager.getRepository(QuotationRevisionEntity).count({ where: scopedWhere<QuotationRevisionEntity>(command.scope, { caseId: command.caseId }) }) + 1
      const quotation = await manager.getRepository(QuotationRevisionEntity).save(manager.getRepository(QuotationRevisionEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: costing.technicalBomId, costingRevisionId: costing.id,
        revision, status: 'validated', currency: costing.currency, quotationNo: `${caseEntity.caseNo}-QT-R${revision}`, customerName: command.customerName,
        taxRate, grossMarginRate, subtotalAmount: money(subtotal), taxAmount: money(taxAmount), totalAmount: money(subtotal + taxAmount),
        pricingSnapshot: {
          costingRevisionId: costing.id,
          costingRevision: costing.revision,
          pricingContract: 'costing-to-quotation-v2',
          orderQuantity,
          quantitySource: quantityRequirement ? 'locked_requirement_baseline' : 'default'
        },
        changeSummary: command.changeSummary, validUntil: addDays(new Date(), command.validDays ?? 30)
      }))
      const [technicalLines, costingLines, bomRevision] = await Promise.all([
        manager.getRepository(TechnicalBomLineEntity).find({
          where: scopedWhere<TechnicalBomLineEntity>(command.scope, { technicalBomId: costing.technicalBomId, status: 'active' }),
          order: { level: 'ASC', lineKey: 'ASC' }
        }),
        manager.getRepository(CostingLineEntity).find({
          where: scopedWhere<CostingLineEntity>(command.scope, { costingRevisionId: costing.id }), order: { lineKey: 'ASC' }
        }),
        technicalBomRevision(manager, costing.technicalBomId, command.scope)
      ])
      const lineRepository = manager.getRepository(QuotationLineEntity)
      await lineRepository.save(quotationProductLines({ caseEntity, quotationId: quotation.id, subtotal, orderQuantity, bomRevision, technicalLines, costingLines, scope: command.scope })
        .map((line) => lineRepository.create(line)))
      aggregate.bind('quotationId', quotation.id, { quotationRevision: quotation.revision })
      aggregate.transition('pricing')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'Quotation', quotation.id, quotation.status, [quotation.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'QuotationCreatedFromCosting', aggregateType: 'Quotation', aggregateId: quotation.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  createQuotation(command: CreateQuotationCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'create_quotation')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      if (caseEntity.technicalBomId !== command.technicalBomId) throw new DomainRuleViolation('quotation_not_allowed', 'Quotation requires the current locked Technical BOM')
      const bom = await manager.getRepository(TechnicalBomRevisionEntity).findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(command.scope, { id: command.technicalBomId, caseId: command.caseId }) })
      if (!bom || bom.status !== 'locked') throw new DomainRuleViolation('technical_bom_not_locked', 'Quotation requires a locked Technical BOM')
      const count = await manager.getRepository(QuotationRevisionEntity).count({ where: scopedWhere<QuotationRevisionEntity>(command.scope, { caseId: command.caseId }) })
      const quotation = await manager.getRepository(QuotationRevisionEntity).save(manager.getRepository(QuotationRevisionEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: command.technicalBomId,
        revision: count + 1, status: 'draft', currency: command.currency.toUpperCase(), totalAmount: command.totalAmount,
        pricingSnapshot: command.pricingSnapshot, changeSummary: command.changeSummary
      }))
      aggregate.bind('quotationId', quotation.id, { quotationRevision: quotation.revision })
      aggregate.transition('pricing')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'Quotation', quotation.id, quotation.status, [quotation.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'QuotationCreated', aggregateType: 'Quotation', aggregateId: quotation.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  lockQuotation(command: CaseMutationCommand & { quotationId: string }): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'lock_quotation')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const quotation = await manager.getRepository(QuotationRevisionEntity).findOne({ where: scopedWhere<QuotationRevisionEntity>(command.scope, { id: command.quotationId, caseId: command.caseId }) })
      if (!quotation || caseEntity.quotationId !== quotation.id) throw new DomainRuleViolation('quotation_not_lockable', 'Only the current quotation can be locked')
      if (quotation.costingRevisionId) {
        const costing = await manager.getRepository(CostingRevisionEntity).findOne({ where: scopedWhere<CostingRevisionEntity>(command.scope, { id: quotation.costingRevisionId, caseId: command.caseId }) })
        if (costing?.status !== 'locked') throw new DomainRuleViolation('costing_not_locked', '报价绑定的成本修订尚未锁定')
      }
      const quotationAggregate = QuotationAggregate.restore(quotation)
      quotationAggregate.lock(command.scope.userId, command.changeSummary)
      Object.assign(quotation, quotationAggregate.snapshot)
      await manager.getRepository(QuotationRevisionEntity).save(quotation)
      aggregate.transition('contract_ready')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'Quotation', quotation.id, quotation.status, [quotation.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'QuotationLocked', aggregateType: 'Quotation', aggregateId: quotation.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  async testPricingSystem(scope: LifecycleScope) {
    return this.pricingPort?.testConnection(scope) ?? { configured: false, status: 'placeholder', system: 'quotation-system-placeholder', message: '报价系统尚未配置；适配器占位已就绪' }
  }

  async submitQuotationToPricingSystem(caseId: string, quotationId: string, scope: LifecycleScope) {
    await this.store.transaction(async (manager) => {
      const caseEntity = await this.store.requireCase(manager, caseId, scope)
      this.store.assertActionAvailable(caseEntity, 'submit_quotation')
    })
    const workbench = await this.getWorkbench(caseId, scope)
    if (!workbench.quotation || workbench.quotation.id !== quotationId) throw new Error('当前报价版本不存在')
    return this.pricingPort?.submitQuotation(workbench.quotation as unknown as JsonObject, scope)
      ?? { configured: false, status: 'placeholder', system: 'quotation-system-placeholder', message: '报价系统尚未配置，未发送任何外部请求' }
  }
}

function caseDto(entity: LifecycleCaseEntity) { return { id: entity.id, caseNo: entity.caseNo, title: entity.title, customerCode: entity.customerCode ?? null, productFamily: entity.productFamily ?? null, stage: entity.stage, status: entity.status, revision: entity.revision, technicalBomId: entity.technicalBomId ?? null, quotationId: entity.quotationId ?? null } }
function technicalBomDto(entity: TechnicalBomRevisionEntity) { return { id: entity.id, revision: entity.revision, status: entity.status, lockedAt: entity.lockedAt?.toISOString() ?? null } }
function costingDto(entity: CostingRevisionEntity, lines: CostingLineEntity[], technicalLines: TechnicalBomLineEntity[], page: number, pageSize: number) {
  const analysisLines = buildCostAnalysisLines(technicalLines, lines)
  const start = Math.max(0, page - 1) * Math.max(1, pageSize)
  return {
    id: entity.id, revision: entity.revision, status: entity.status, currency: entity.currency, priceListId: entity.priceListId ?? null,
    materialCost: Number(entity.materialCost), scrapCost: Number(entity.scrapCost), manufacturingCost: Number(entity.manufacturingCost),
    salesCost: Number(entity.salesCost), totalCost: Number(entity.totalCost), targetGrossMarginRate: entity.targetGrossMarginRate,
    assumptions: entity.assumptions, validationIssues: entity.validationIssues,
    unpricedCount: entity.validationIssues.filter((issue) => issue.code === 'material_price_missing').length,
    lockedAt: entity.lockedAt?.toISOString() ?? null,
    analysisLineCount: analysisLines.length,
    analysisLines: analysisLines.slice(start, start + Math.max(1, pageSize)),
    lines: lines.map((line, index) => ({ id: line.id, position: index + 1, lineKey: line.lineKey, materialNo: line.materialNo ?? '', materialName: line.materialName, quantity: line.quantity, unit: line.unit, unitPrice: line.unitPrice === undefined ? null : Number(line.unitPrice), materialAmount: Number(line.materialAmount), scrapAmount: Number(line.scrapAmount), totalAmount: Number(line.totalAmount), priceSource: line.priceSource }))
  }
}
function quotationDto(entity: QuotationRevisionEntity, lines: QuotationLineEntity[]) { return { id: entity.id, quotationNo: entity.quotationNo ?? `QT-R${entity.revision}`, revision: entity.revision, status: entity.status, currency: entity.currency, customerName: entity.customerName ?? null, taxRate: entity.taxRate, grossMarginRate: entity.grossMarginRate, subtotalAmount: entity.subtotalAmount === undefined ? null : Number(entity.subtotalAmount), taxAmount: entity.taxAmount === undefined ? null : Number(entity.taxAmount), totalAmount: entity.totalAmount === undefined ? null : Number(entity.totalAmount), validUntil: entity.validUntil?.toISOString() ?? null, costingRevisionId: entity.costingRevisionId ?? null, lockedAt: entity.lockedAt?.toISOString() ?? null, lines: lines.map((line) => ({ id: line.id, position: line.position, itemCode: line.itemCode, description: line.description, specification: line.specification ?? null, quantity: line.quantity, unit: line.unit, unitPrice: Number(line.unitPrice), lineAmount: Number(line.lineAmount), remark: line.remark ?? null })) } }
function assumptionsToJson(value: CostingAssumptions): JsonObject { return { scrapRate: value.scrapRate, laborCost: value.laborCost, depreciationCost: value.depreciationCost, energyCost: value.energyCost, otherManufacturingCost: value.otherManufacturingCost, salesCost: value.salesCost, targetGrossMarginRate: value.targetGrossMarginRate, taxRate: value.taxRate } }
function normalizeCurrency(value: string) { const currency = value.trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(currency)) throw new Error('币种必须是 ISO 4217 三位字母代码'); return currency }
function money(value: number, scale = 4) { return value.toFixed(scale) }
function addDays(value: Date, days: number) { if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('报价有效天数必须在 1 到 365 之间'); return new Date(value.getTime() + days * 86_400_000) }
function numberJson(value: unknown, fallback: number) { return typeof value === 'number' && Number.isFinite(value) ? value : fallback }
function normalizedOrderQuantity(value: unknown) {
  const candidate = typeof value === 'number'
    ? value
    : typeof value === 'string'
      ? Number(value)
      : value && typeof value === 'object' && 'value' in value
        ? Number((value as { value?: unknown }).value)
        : NaN
  return Number.isFinite(candidate) && candidate > 0 ? candidate : 1
}
async function technicalBomRevision(manager: EntityManager, technicalBomId: string, scope: LifecycleScope) { return (await manager.getRepository(TechnicalBomRevisionEntity).findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(scope, { id: technicalBomId }) }))?.revision ?? 0 }

function quotationProductLines(input: {
  caseEntity: LifecycleCaseEntity
  quotationId: string
  subtotal: number
  orderQuantity: number
  bomRevision: number
  technicalLines: TechnicalBomLineEntity[]
  costingLines: CostingLineEntity[]
  scope: LifecycleScope
}) {
  const analysis = buildCostAnalysisLines(input.technicalLines, input.costingLines)
  const roots = analysis.filter((line) => !line.parentLineKey)
  if (roots.length <= 1) return [{
    ...scopedColumns(input.scope), caseId: input.caseEntity.id, quotationId: input.quotationId, position: 1,
    itemCode: roots[0]?.materialNo || input.caseEntity.caseNo, description: input.caseEntity.title,
    specification: `技术 BOM R${input.bomRevision}`, quantity: input.orderQuantity, unit: roots[0]?.unit || 'SET',
    unitPrice: money(input.subtotal / Math.max(input.orderQuantity, 0.000001)), lineAmount: money(input.subtotal),
    remark: '数量来自锁定需求基线；单价依据锁定技术 BOM 与单台成本修订形成'
  }]
  const costTotal = roots.reduce((sum, line) => sum + line.totalAmount, 0)
  let allocated = 0
  return roots.map((root, index) => {
    const lineAmount = index === roots.length - 1
      ? input.subtotal - allocated
      : input.subtotal * (costTotal > 0 ? root.totalAmount / costTotal : 1 / roots.length)
    allocated += lineAmount
    const quantity = root.quantity || 1
    return {
      ...scopedColumns(input.scope), caseId: input.caseEntity.id, quotationId: input.quotationId, position: index + 1,
      itemCode: root.materialNo || `${input.caseEntity.caseNo}-${index + 1}`, description: root.materialName,
      specification: `${root.specification ? `${root.specification} · ` : ''}技术 BOM R${input.bomRevision}`,
      quantity, unit: root.unit || 'SET', unitPrice: money(lineAmount / Math.max(quantity, 0.000001)), lineAmount: money(lineAmount),
      remark: '按整机根节点内部成本占比分摊报价'
    }
  })
}
