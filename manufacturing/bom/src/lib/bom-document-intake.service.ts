import { createHash } from 'crypto'
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import { BomCreationGateway, BomCreationResult } from './bom-creation.gateway'
import { BomChangeDetail, BomWorkOrder } from './entities'
import {
  BomChangeDetailInput,
  BomChangeReviewStatus,
  BomDocumentScope,
  BomReviewStats,
  BomReviewWarning,
  SaveParsedBomWorkOrderInput
} from './types'

const OVERWRITABLE_WORK_ORDER_STATUSES = ['parsed', 'reviewing', 'approved', 'failed'] as const
const REVIEWABLE_WORK_ORDER_STATUSES = ['parsed', 'reviewing', 'approved', 'committed', 'failed'] as const

@Injectable()
export class BomDocumentIntakeService {
  constructor(
    @InjectRepository(BomWorkOrder)
    private readonly workOrderRepository: Repository<BomWorkOrder>,
    @InjectRepository(BomChangeDetail)
    private readonly changeRepository: Repository<BomChangeDetail>,
    private readonly bomGateway: BomCreationGateway
  ) {}

  async saveParsedWorkOrder(input: SaveParsedBomWorkOrderInput, scope: BomDocumentScope) {
    const workOrderNo = input.workOrder?.workOrderNo?.trim()
    if (!workOrderNo) {
      throw new BadRequestException('workOrder.workOrderNo is required')
    }
    if (input.workOrder.status === 'committed') {
      throw new BadRequestException('Committed BOM work orders cannot be written by the parse save tool')
    }

    const replaceExistingDetails = input.replaceExistingDetails ?? true

    return this.workOrderRepository.manager.transaction(async (manager) => {
      const workOrderRepository = manager.getRepository(BomWorkOrder)
      const changeRepository = manager.getRepository(BomChangeDetail)
      const existing = await workOrderRepository.findOne({
        where: {
          ...this.scopeWhere(scope),
          workOrderNo,
          status: In(OVERWRITABLE_WORK_ORDER_STATUSES)
        }
      })

      const workOrder = await workOrderRepository.save(
        workOrderRepository.create({
          ...existing,
          tenantId: scope.tenantId,
          organizationId: scope.organizationId ?? undefined,
          createdById: existing?.createdById ?? scope.userId ?? undefined,
          assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
          conversationId: scope.conversationId ?? undefined,
          workOrderNo,
          motorModel: optionalInputString(input.workOrder.motorModel),
          ratedPower: optionalInputString(input.workOrder.ratedPower),
          explosionProofMark: optionalInputString(input.workOrder.explosionProofMark),
          wiringMode: optionalInputString(input.workOrder.wiringMode),
          bearingBrand: optionalInputString(input.workOrder.bearingBrand),
          noticeDate: optionalInputString(input.workOrder.noticeDate),
          documentName: optionalInputString(input.workOrder.documentName),
          documentHash:
            optionalInputString(input.workOrder.documentHash) ??
            (input.workOrder.documentText ? hashDocument(input.workOrder.documentText) : existing?.documentHash),
          documentText: input.workOrder.documentText ?? existing?.documentText,
          sourceHighlights: input.workOrder.sourceHighlights ?? existing?.sourceHighlights,
          status: input.workOrder.status ?? 'parsed',
          parseConfidence: input.workOrder.parseConfidence ?? existing?.parseConfidence,
          modelName: optionalInputString(input.workOrder.modelName),
          modelRationale: input.workOrder.modelRationale ?? existing?.modelRationale,
          errorMessage: input.workOrder.errorMessage ?? existing?.errorMessage
        })
      )

      if (!workOrder.id) {
        throw new BadRequestException('BOM work order was not saved')
      }

      if (existing?.id && replaceExistingDetails) {
        await changeRepository.delete({
          workOrderId: workOrder.id,
          ...this.changeScopeWhere(scope)
        })
      }

      const changes = await changeRepository.save(
        (input.changes ?? []).map((change) =>
          changeRepository.create({
            tenantId: scope.tenantId,
            organizationId: scope.organizationId ?? undefined,
            workOrderId: workOrder.id,
            bomSection: change.bomSection,
            operationType: change.operationType,
            beforeCode: change.beforeCode,
            afterCode: change.afterCode,
            quantity: change.quantity,
            unit: change.unit,
            confidence: change.confidence,
            evidenceText: change.evidenceText,
            aiJudgement: change.aiJudgement,
            reviewSuggestion: change.reviewSuggestion,
            reviewStatus: 'pending',
            finalBeforeCode: change.beforeCode,
            finalAfterCode: change.afterCode,
            finalQuantity: change.quantity
          })
        )
      )

      return {
        ...workOrder,
        changes
      }
    })
  }

  async openReview(scope: BomDocumentScope, input: { workOrderId?: string; workOrderNo?: string }) {
    if (input.workOrderId) {
      return this.getScopedWorkOrder(scope, input.workOrderId)
    }

    const workOrder = await this.findLatestWorkOrder(scope, input.workOrderNo)
    if (!workOrder) {
      throw new NotFoundException('No BOM work order is available for review')
    }
    return workOrder
  }

  async getViewData(scope: BomDocumentScope, input: { workOrderId?: string; workOrderNo?: string } = {}) {
    const workOrder = input.workOrderId
      ? await this.getScopedWorkOrder(scope, input.workOrderId)
      : await this.findLatestWorkOrder(scope, input.workOrderNo)
    const recentWorkOrders = await this.findRecentWorkOrders(scope)

    if (!workOrder?.id) {
      return {
        items: recentWorkOrders.map((item) => toWorkOrderListItem(item)),
        total: recentWorkOrders.length,
        summary: {
          mode: 'empty',
          stats: emptyStats(),
          recentWorkOrders: recentWorkOrders.map((item) => toWorkOrderListItem(item))
        },
        meta: {
          reason: 'no_review_work_order'
        }
      }
    }

    const changes = await this.changeRepository.find({
      where: {
        workOrderId: workOrder.id,
        ...this.changeScopeWhere(scope)
      },
      order: {
        createdAt: 'ASC'
      }
    })
    const stats = buildStats(changes)
    const warnings = buildWarnings(changes)

    return {
      items: changes.map(toChangeRow),
      total: changes.length,
      item: toWorkOrderItem(workOrder),
      summary: {
        mode: 'review',
        workOrder: toWorkOrderItem(workOrder),
        stats,
        warnings,
        recentWorkOrders: recentWorkOrders.map((item) => toWorkOrderListItem(item))
      }
    }
  }

  async approveChange(scope: BomDocumentScope, changeId: string) {
    const change = await this.getScopedChange(scope, changeId)
    await this.markWorkOrderReviewing(scope, change.workOrderId)
    return this.changeRepository.save({
      ...change,
      reviewStatus: 'confirmed',
      reviewedById: scope.userId ?? undefined,
      reviewedAt: new Date(),
      finalBeforeCode: change.finalBeforeCode ?? change.beforeCode,
      finalAfterCode: change.finalAfterCode ?? change.afterCode,
      finalQuantity: change.finalQuantity ?? change.quantity
    })
  }

  async editChange(scope: BomDocumentScope, changeId: string, input: Record<string, unknown> | null | undefined) {
    const change = await this.getScopedChange(scope, changeId)
    await this.markWorkOrderReviewing(scope, change.workOrderId)
    return this.changeRepository.save({
      ...change,
      reviewStatus: 'modified',
      reviewedById: scope.userId ?? undefined,
      reviewedAt: new Date(),
      reviewComment: optionalString(input, 'reviewComment') ?? change.reviewComment,
      finalBeforeCode: optionalString(input, 'beforeCode') ?? optionalString(input, 'finalBeforeCode') ?? change.beforeCode,
      finalAfterCode: optionalString(input, 'afterCode') ?? optionalString(input, 'finalAfterCode') ?? change.afterCode,
      finalQuantity: optionalString(input, 'quantity') ?? optionalString(input, 'finalQuantity') ?? change.quantity
    })
  }

  async rejectChange(scope: BomDocumentScope, changeId: string, input: Record<string, unknown> | null | undefined) {
    const change = await this.getScopedChange(scope, changeId)
    await this.markWorkOrderReviewing(scope, change.workOrderId)
    return this.changeRepository.save({
      ...change,
      reviewStatus: 'rejected',
      reviewedById: scope.userId ?? undefined,
      reviewedAt: new Date(),
      reviewComment: optionalString(input, 'reviewComment') ?? change.reviewComment
    })
  }

  async submitReview(scope: BomDocumentScope, workOrderId: string) {
    const workOrder = await this.getScopedWorkOrder(scope, workOrderId)
    const pending = await this.countChangesByStatus(scope, workOrderId, ['pending'])
    if (pending > 0) {
      throw new BadRequestException(`There are ${pending} pending BOM changes`)
    }
    return this.workOrderRepository.save({
      ...workOrder,
      status: 'approved'
    })
  }

  async commitApprovedChanges(scope: BomDocumentScope, workOrderId: string): Promise<BomCreationResult> {
    const workOrder = await this.getScopedWorkOrder(scope, workOrderId)
    const pending = await this.countChangesByStatus(scope, workOrderId, ['pending'])
    if (pending > 0) {
      throw new BadRequestException(`There are ${pending} pending BOM changes`)
    }

    const changes = await this.changeRepository.find({
      where: {
        workOrderId,
        reviewStatus: In(['confirmed', 'modified']),
        ...this.changeScopeWhere(scope)
      },
      order: {
        createdAt: 'ASC'
      }
    })
    const result = await this.bomGateway.createBomFromApprovedChanges(workOrder, changes)
    await this.workOrderRepository.save({
      ...workOrder,
      status: 'committed',
      modelRationale: `${workOrder.modelRationale ?? ''}\nPlaceholder BOM creation result: ${result.bomId}`.trim()
    })
    return result
  }

  private async markWorkOrderReviewing(scope: BomDocumentScope, workOrderId?: string) {
    if (!workOrderId) {
      return
    }
    const workOrder = await this.getScopedWorkOrder(scope, workOrderId)
    if (workOrder.status === 'parsed') {
      await this.workOrderRepository.save({
        ...workOrder,
        status: 'reviewing'
      })
    }
  }

  private async getScopedWorkOrder(scope: BomDocumentScope, workOrderId: string) {
    const workOrder = await this.workOrderRepository.findOne({
      where: {
        id: workOrderId,
        ...this.scopeWhere(scope)
      }
    })
    if (!workOrder) {
      throw new NotFoundException(`BOM work order '${workOrderId}' was not found`)
    }
    return workOrder
  }

  private async getScopedChange(scope: BomDocumentScope, changeId: string) {
    const change = await this.changeRepository.findOne({
      where: {
        id: changeId,
        ...this.changeScopeWhere(scope)
      }
    })
    if (!change?.workOrderId) {
      throw new NotFoundException(`BOM change '${changeId}' was not found`)
    }
    await this.getScopedWorkOrder(scope, change.workOrderId)
    return change
  }

  private async findLatestWorkOrder(scope: BomDocumentScope, workOrderNo?: string) {
    return this.workOrderRepository.findOne({
      where: {
        ...this.scopeWhere(scope),
        ...(workOrderNo ? { workOrderNo } : {}),
        status: In(REVIEWABLE_WORK_ORDER_STATUSES)
      },
      order: {
        updatedAt: 'DESC'
      }
    })
  }

  private async findRecentWorkOrders(scope: BomDocumentScope) {
    return this.workOrderRepository.find({
      where: {
        ...this.scopeWhere(scope),
        status: In(REVIEWABLE_WORK_ORDER_STATUSES)
      },
      order: {
        updatedAt: 'DESC'
      },
      take: 20
    })
  }

  private countChangesByStatus(scope: BomDocumentScope, workOrderId: string, statuses: BomChangeReviewStatus[]) {
    return this.changeRepository.count({
      where: {
        workOrderId,
        reviewStatus: In(statuses),
        ...this.changeScopeWhere(scope)
      }
    })
  }

  private scopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private changeScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }
}

function toWorkOrderItem(workOrder: BomWorkOrder) {
  return {
    id: workOrder.id,
    workOrderNo: workOrder.workOrderNo,
    motorModel: workOrder.motorModel,
    ratedPower: workOrder.ratedPower,
    explosionProofMark: workOrder.explosionProofMark,
    wiringMode: workOrder.wiringMode,
    bearingBrand: workOrder.bearingBrand,
    noticeDate: workOrder.noticeDate,
    documentName: workOrder.documentName,
    status: workOrder.status,
    parseConfidence: workOrder.parseConfidence,
    modelName: workOrder.modelName,
    modelRationale: workOrder.modelRationale,
    sourceHighlights: workOrder.sourceHighlights ?? [],
    createdAt: workOrder.createdAt,
    updatedAt: workOrder.updatedAt
  }
}

function toWorkOrderListItem(workOrder: BomWorkOrder) {
  return {
    id: workOrder.id,
    title: workOrder.workOrderNo ?? workOrder.documentName ?? workOrder.id,
    status: workOrder.status,
    documentName: workOrder.documentName,
    parseConfidence: workOrder.parseConfidence,
    updatedAt: workOrder.updatedAt
  }
}

function toChangeRow(change: BomChangeDetail) {
  return {
    id: change.id,
    workOrderId: change.workOrderId,
    bomSection: change.bomSection,
    operationType: change.operationType,
    beforeCode: change.beforeCode,
    afterCode: change.afterCode,
    quantity: change.quantity,
    unit: change.unit,
    confidence: change.confidence,
    evidenceText: change.evidenceText,
    aiJudgement: change.aiJudgement,
    reviewSuggestion: change.reviewSuggestion,
    reviewStatus: change.reviewStatus,
    reviewComment: change.reviewComment,
    finalBeforeCode: change.finalBeforeCode,
    finalAfterCode: change.finalAfterCode,
    finalQuantity: change.finalQuantity
  }
}

function buildStats(changes: BomChangeDetail[]): BomReviewStats {
  return changes.reduce(
    (stats, change) => {
      stats.total += 1
      if (change.reviewStatus === 'confirmed') {
        stats.confirmed += 1
      } else if (change.reviewStatus === 'modified') {
        stats.modified += 1
      } else if (change.reviewStatus === 'rejected') {
        stats.rejected += 1
      } else {
        stats.pending += 1
      }
      return stats
    },
    emptyStats()
  )
}

function emptyStats(): BomReviewStats {
  return {
    total: 0,
    pending: 0,
    confirmed: 0,
    modified: 0,
    rejected: 0
  }
}

function buildWarnings(changes: BomChangeDetail[]): BomReviewWarning[] {
  return changes
    .filter((change) => (change.confidence ?? 1) < 0.8 || !!change.reviewSuggestion)
    .map((change, index) => ({
      level: (change.confidence ?? 1) < 0.8 ? 'warning' : 'info',
      changeId: change.id,
      message:
        change.reviewSuggestion ??
        `第${index + 1}行置信度 ${change.confidence?.toFixed(2) ?? '-'}，请重点核查。`
    }))
}

function optionalInputString(value: string | null | undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function optionalString(input: Record<string, unknown> | null | undefined, key: string) {
  const value = input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function hashDocument(documentText: string) {
  return createHash('sha256').update(documentText).digest('hex')
}
