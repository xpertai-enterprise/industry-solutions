import { Injectable } from '@nestjs/common'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope, OperationReceipt } from '../../../domain/types'
import {
  ContractPackageEntity,
  ProductionReleaseEntity,
  QuotationLineEntity,
  QuotationRevisionEntity,
  RequirementItemEntity,
  TechnicalBomLineEntity,
  TechnicalBomRevisionEntity,
  TechnicalNoticeRevisionEntity
} from '../../../infrastructure/entities'
import type {
  CaseMutationCommand,
  PrepareContractCommand,
  PrepareProductionCommand,
  UpdateContractDraftCommand,
  UpdateProductionDraftCommand
} from '../../core/commands'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../core/scope'

@Injectable()
export class FulfillmentLifecycleService {
  constructor(private readonly store: LifecycleStore) {}

  async getWorkbench(caseId: string, scope: LifecycleScope) {
    return this.store.transaction(async (manager) => {
      const caseEntity = await this.store.requireCase(manager, caseId, scope)
      const [quotation, technicalBom, contract, production, notice] = await Promise.all([
        caseEntity.quotationId ? manager.getRepository(QuotationRevisionEntity).findOne({ where: scopedWhere<QuotationRevisionEntity>(scope, { id: caseEntity.quotationId, caseId }) }) : null,
        caseEntity.technicalBomId ? manager.getRepository(TechnicalBomRevisionEntity).findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(scope, { id: caseEntity.technicalBomId, caseId }) }) : null,
        caseEntity.contractId ? manager.getRepository(ContractPackageEntity).findOne({ where: scopedWhere<ContractPackageEntity>(scope, { id: caseEntity.contractId, caseId }) }) : null,
        caseEntity.productionReleaseId ? manager.getRepository(ProductionReleaseEntity).findOne({ where: scopedWhere<ProductionReleaseEntity>(scope, { id: caseEntity.productionReleaseId, caseId }) }) : null,
        caseEntity.technicalNoticeId ? manager.getRepository(TechnicalNoticeRevisionEntity).findOne({ where: scopedWhere<TechnicalNoticeRevisionEntity>(scope, { id: caseEntity.technicalNoticeId, caseId }) }) : null
      ])
      const [quotationLines, bomLines, requirements] = await Promise.all([
        quotation ? manager.getRepository(QuotationLineEntity).find({ where: scopedWhere<QuotationLineEntity>(scope, { quotationId: quotation.id, caseId }), order: { position: 'ASC' } }) : [],
        technicalBom ? manager.getRepository(TechnicalBomLineEntity).find({ where: scopedWhere<TechnicalBomLineEntity>(scope, { technicalBomId: technicalBom.id, caseId, status: 'active' }), order: { level: 'ASC', lineKey: 'ASC' } }) : [],
        caseEntity.baselineId ? manager.getRepository(RequirementItemEntity).find({ where: scopedWhere<RequirementItemEntity>(scope, { baselineId: caseEntity.baselineId, caseId, status: 'confirmed' }), order: { category: 'ASC', requirementKey: 'ASC' } }) : []
      ])
      const gates = {
        canPrepareContract: quotation?.status === 'locked' && caseEntity.quotationId === quotation.id,
        canConfirmContractSigned: contract?.status === 'ready' && caseEntity.contractId === contract.id,
        canPrepareProduction: contract?.status === 'signed' && technicalBom?.status === 'locked',
        canConfirmProductionAccepted: Boolean(production && ['ready', 'submitted'].includes(production.status) && caseEntity.productionReleaseId === production.id)
      }
      return {
        case: {
          id: caseEntity.id, caseNo: caseEntity.caseNo, title: caseEntity.title, customerCode: caseEntity.customerCode ?? null,
          productFamily: caseEntity.productFamily ?? null, stage: caseEntity.stage, status: caseEntity.status,
          revision: caseEntity.revision, versionBundle: caseEntity.versionBundle
        },
        quotation: quotation ? {
          id: quotation.id, revision: quotation.revision, status: quotation.status, quotationNo: quotation.quotationNo ?? null,
          customerName: quotation.customerName ?? null, currency: quotation.currency, subtotalAmount: quotation.subtotalAmount ?? null,
          taxRate: quotation.taxRate, taxAmount: quotation.taxAmount ?? null, totalAmount: quotation.totalAmount ?? null,
          validUntil: quotation.validUntil?.toISOString() ?? null,
          lines: quotationLines.map((line) => ({ id: line.id, position: line.position, itemCode: line.itemCode, description: line.description, specification: line.specification ?? null, quantity: line.quantity, unit: line.unit, unitPrice: line.unitPrice, lineAmount: line.lineAmount, remark: line.remark ?? null }))
        } : null,
        technicalBom: technicalBom ? {
          id: technicalBom.id, revision: technicalBom.revision, status: technicalBom.status, changeSummary: technicalBom.changeSummary,
          lines: bomLines.map((line) => ({ id: line.id, lineKey: line.lineKey, parentLineKey: line.parentLineKey ?? null, level: line.level, componentRole: line.componentRole ?? null, materialNo: line.materialNo ?? null, materialName: line.materialName ?? null, materialReferenceStatus: line.materialReferenceStatus, quantity: line.quantity, unit: line.unit, featureSnapshot: line.featureSnapshot ?? null }))
        } : null,
        requirements: requirements.map((item) => ({ id: item.id, requirementKey: item.requirementKey, category: item.category, normalizedValue: item.normalizedValue, unit: item.unit ?? null, riskLevel: item.riskLevel, confidence: item.confidence ?? null, evidence: item.evidence })),
        contract: contract ? { id: contract.id, quotationId: contract.quotationId, revision: contract.revision, status: contract.status, snapshot: contract.contractSnapshot, externalContractId: contract.externalContractId ?? null, signedAt: contract.signedAt?.toISOString() ?? null, createdAt: contract.createdAt.toISOString(), updatedAt: contract.updatedAt.toISOString() } : null,
        production: production ? { id: production.id, contractId: production.contractId, technicalBomId: production.technicalBomId, status: production.status, snapshot: production.releaseSnapshot, externalProductionId: production.externalProductionId ?? null, createdAt: production.createdAt.toISOString(), updatedAt: production.updatedAt.toISOString() } : null,
        notice: notice ? { id: notice.id, technicalBomId: notice.technicalBomId, revision: notice.revision, status: notice.status, reason: notice.reason, changes: notice.changes, lockedAt: notice.lockedAt?.toISOString() ?? null, createdAt: notice.createdAt.toISOString(), updatedAt: notice.updatedAt.toISOString() } : null,
        gates,
        integration: {
          contract: { mode: 'manual', system: 'contract-signing-adapter', configured: false },
          production: { mode: 'placeholder', system: 'erp-mes-production-adapter', configured: false }
        }
      }
    })
  }

  prepareContract(command: PrepareContractCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'prepare_contract')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const quotation = await manager.getRepository(QuotationRevisionEntity).findOne({ where: scopedWhere<QuotationRevisionEntity>(command.scope, { id: command.quotationId, caseId: command.caseId }) })
      if (!quotation || quotation.status !== 'locked' || caseEntity.quotationId !== quotation.id) throw new DomainRuleViolation('contract_not_allowed', 'Contract preparation requires the current locked quotation')
      const count = await manager.getRepository(ContractPackageEntity).count({ where: scopedWhere<ContractPackageEntity>(command.scope, { caseId: command.caseId }) })
      const contract = await manager.getRepository(ContractPackageEntity).save(manager.getRepository(ContractPackageEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, quotationId: command.quotationId, revision: count + 1,
        status: 'ready', contractSnapshot: command.contractSnapshot
      }))
      aggregate.bind('contractId', contract.id)
      aggregate.transition('contract_ready')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'ContractPackage', contract.id, contract.status, [contract.id])
      receipt.nextAction = 'Human approval and signing are required before production release.'
      await this.store.record(manager, { caseId: saved.id, eventType: 'ContractPrepared', aggregateType: 'ContractPackage', aggregateId: contract.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  updateContractDraft(command: UpdateContractDraftCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'update_contract_draft')
      const repository = manager.getRepository(ContractPackageEntity)
      const contract = await repository.findOne({
        where: scopedWhere<ContractPackageEntity>(command.scope, { id: command.contractId, caseId: command.caseId })
      })
      if (!contract || contract.status !== 'ready' || caseEntity.contractId !== contract.id) {
        throw new DomainRuleViolation('contract_not_editable', 'Only the current ready contract package can be edited')
      }
      contract.contractSnapshot = command.contractSnapshot
      await repository.save(contract)
      const receipt = this.store.receipt(caseEntity, 'ContractPackage', contract.id, contract.status, [contract.id])
      await this.store.record(manager, {
        caseId: caseEntity.id,
        eventType: 'ContractDraftUpdated',
        aggregateType: 'ContractPackage',
        aggregateId: contract.id,
        idempotencyKey: command.idempotencyKey,
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  /** Trusted application command; intentionally not exposed as an Agent tool. */
  confirmContractSigned(command: CaseMutationCommand & { contractId: string; externalContractId: string; signedAt: Date }): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'sign_contract')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const contract = await manager.getRepository(ContractPackageEntity).findOne({ where: scopedWhere<ContractPackageEntity>(command.scope, { id: command.contractId, caseId: command.caseId }) })
      if (!contract || contract.status !== 'ready' || caseEntity.contractId !== contract.id) throw new DomainRuleViolation('contract_not_signable', 'Only the current ready contract can be confirmed as signed')
      contract.status = 'signed'
      contract.externalContractId = command.externalContractId
      contract.signedAt = command.signedAt
      await manager.getRepository(ContractPackageEntity).save(contract)
      aggregate.transition('contract_signed')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'ContractPackage', contract.id, contract.status, [contract.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'ContractSigned', aggregateType: 'ContractPackage', aggregateId: contract.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  prepareProduction(command: PrepareProductionCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'prepare_production')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const contract = await manager.getRepository(ContractPackageEntity).findOne({ where: scopedWhere<ContractPackageEntity>(command.scope, { id: command.contractId, caseId: command.caseId }) })
      const bom = await manager.getRepository(TechnicalBomRevisionEntity).findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(command.scope, { id: command.technicalBomId, caseId: command.caseId }) })
      if (!contract || contract.status !== 'signed' || !bom || bom.status !== 'locked') throw new DomainRuleViolation('production_release_not_allowed', 'Production release requires a signed contract and locked Technical BOM')
      const release = await manager.getRepository(ProductionReleaseEntity).save(manager.getRepository(ProductionReleaseEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, contractId: command.contractId, technicalBomId: command.technicalBomId,
        status: 'ready', releaseSnapshot: command.releaseSnapshot
      }))
      aggregate.bind('productionReleaseId', release.id)
      const completesFlow = this.store.hasTerminalSuccessor(caseEntity, 'production-release')
      aggregate.transition(completesFlow ? 'closed' : 'production_release')
      if (completesFlow) caseEntity.status = 'locked'
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'ProductionRelease', release.id, release.status, [release.id])
      receipt.nextAction = 'A trusted ERP/MES adapter must submit and confirm the production release.'
      await this.store.record(manager, { caseId: saved.id, eventType: 'ProductionReleasePrepared', aggregateType: 'ProductionRelease', aggregateId: release.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  updateProductionDraft(command: UpdateProductionDraftCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'update_production_draft')
      const repository = manager.getRepository(ProductionReleaseEntity)
      const release = await repository.findOne({
        where: scopedWhere<ProductionReleaseEntity>(command.scope, { id: command.productionReleaseId, caseId: command.caseId })
      })
      if (!release || release.status !== 'ready' || caseEntity.productionReleaseId !== release.id) {
        throw new DomainRuleViolation('production_release_not_editable', 'Only the current ready production release can be edited')
      }
      release.releaseSnapshot = command.releaseSnapshot
      await repository.save(release)
      const receipt = this.store.receipt(caseEntity, 'ProductionRelease', release.id, release.status, [release.id])
      await this.store.record(manager, {
        caseId: caseEntity.id,
        eventType: 'ProductionReleaseDraftUpdated',
        aggregateType: 'ProductionRelease',
        aggregateId: release.id,
        idempotencyKey: command.idempotencyKey,
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  /** Trusted integration callback; intentionally not exposed as an Agent tool. */
  confirmProductionAccepted(command: CaseMutationCommand & { productionReleaseId: string; externalProductionId: string }): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'accept_production')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const release = await manager.getRepository(ProductionReleaseEntity).findOne({ where: scopedWhere<ProductionReleaseEntity>(command.scope, { id: command.productionReleaseId, caseId: command.caseId }) })
      if (!release || !['ready', 'submitted'].includes(release.status) || caseEntity.productionReleaseId !== release.id) throw new DomainRuleViolation('production_release_not_confirmable', 'Production release cannot be confirmed')
      if (!command.externalProductionId.trim()) throw new DomainRuleViolation('production_receipt_required', 'A trusted ERP/MES receipt is required')
      release.status = 'accepted'
      release.externalProductionId = command.externalProductionId
      await manager.getRepository(ProductionReleaseEntity).save(release)
      const completesFlow = this.store.hasTerminalSuccessor(caseEntity, 'production-release')
      aggregate.transition(completesFlow ? 'closed' : 'production_release')
      if (completesFlow) caseEntity.status = 'locked'
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'ProductionRelease', release.id, release.status, [release.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'ProductionReleaseAccepted', aggregateType: 'ProductionRelease', aggregateId: release.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

}
