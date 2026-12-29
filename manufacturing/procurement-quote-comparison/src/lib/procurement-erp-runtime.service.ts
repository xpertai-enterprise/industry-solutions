import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import {
  createErpPipelineExecutionReceipt,
  createErpPipelineReceiptLinks,
  ErpCoreError,
  erpDigest,
  erpPipelineExecutionReceiptSchema,
  type ErpPipelineExecutionReceipt,
} from '@xpert-ai/erp-core'
import { ErpXpertRuntimeRegistry } from '@xpert-ai/erp-xpert-runtime'
import type { StrategySource } from '@xpert-ai/plugin-sdk'
import { Repository } from 'typeorm'
import { ProcurementErpPipelineReceipt } from './entities/procurement-erp-pipeline-receipt.entity.js'
import type { ProcurementScope } from './types.js'
import { PROCUREMENT_ERP_ADAPTER_DESCRIPTORS } from './erp-registry.js'

function scopeWhere(scope: ProcurementScope, extra: Record<string, string> = {}) {
  return {
    tenantId: scope.tenantId,
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.workspaceId && !scope.projectId ? { workspaceId: scope.workspaceId } : {}),
    ...extra,
  }
}

function digest(value: unknown): string {
  return erpDigest(value)
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const value = error as {
    code?: unknown
    message?: unknown
    driverError?: { code?: unknown; message?: unknown }
  }
  const codes = [value.code, value.driverError?.code].filter((item): item is string => typeof item === 'string')
  if (codes.some((code) => ['23505', 'ER_DUP_ENTRY', 'SQLITE_CONSTRAINT', 'SQLITE_CONSTRAINT_UNIQUE'].includes(code))) return true
  return [value.message, value.driverError?.message]
    .filter((item): item is string => typeof item === 'string')
    .some((message) => /duplicate key|unique constraint|unique violation/i.test(message))
}

@Injectable()
export class ProcurementErpRuntimeService {
  readonly registry: ErpXpertRuntimeRegistry

  constructor(
    @InjectRepository(ProcurementErpPipelineReceipt)
    private readonly receiptRepository: Repository<ProcurementErpPipelineReceipt>,
    erpRegistry: ErpXpertRuntimeRegistry
  ) {
    this.registry = erpRegistry
    const source: StrategySource = {
      kind: 'plugin',
      pluginName: 'procurement',
      scopeKey: 'system:global'
    }
    this.registry.registerDescriptors(PROCUREMENT_ERP_ADAPTER_DESCRIPTORS, source)
  }

  async saveReceipt(scope: ProcurementScope, receipt: ErpPipelineExecutionReceipt, caseId: string) {
    const parsed = createErpPipelineExecutionReceipt(receipt)
    if (parsed.plugin !== 'procurement') {
      throw new ErpCoreError('invalid_reference', 'Procurement can only persist Procurement ERP receipts')
    }
    const receiptDigest = digest(parsed)
    const existing = await this.receiptRepository.findOne({
      where: scopeWhere(scope, { idempotencyKey: parsed.idempotencyKey }),
    })
    if (existing) {
      if (existing.digest !== receiptDigest) {
        throw new ErpCoreError('receipt_conflict', 'The idempotency key already has a different ERP receipt', {
          idempotencyKey: parsed.idempotencyKey,
        })
      }
      return { receipt: existing.receipt, digest: existing.digest, persisted: false }
    }
    try {
      const saved = await this.receiptRepository.save(
        this.receiptRepository.create({
          ...scopeWhere(scope),
          caseId,
          idempotencyKey: parsed.idempotencyKey,
          operationRef: parsed.operationRef,
          status: parsed.status,
          digest: receiptDigest,
          receipt: parsed,
        })
      )
      return { receipt: saved.receipt, digest: saved.digest, persisted: true }
    } catch (error) {
      // A unique constraint can win a concurrent first-write race after the
      // initial read. Re-read the scoped row and apply the same idempotency
      // decision instead of leaking a driver-specific duplicate-key error.
      if (!isUniqueConstraintError(error)) throw error
      let raced: ProcurementErpPipelineReceipt | null = null
      try {
        raced = await this.receiptRepository.findOne({
          where: scopeWhere(scope, { idempotencyKey: parsed.idempotencyKey }),
        })
      } catch {
        throw error
      }
      if (!raced) throw error
      if (raced.digest !== receiptDigest) {
        throw new ErpCoreError('receipt_conflict', 'The idempotency key already has a different ERP receipt', {
          idempotencyKey: parsed.idempotencyKey,
        })
      }
      return { receipt: raced.receipt, digest: raced.digest, persisted: false }
    }
  }

  async readReceipt(scope: ProcurementScope, objectKey: string, expectedDigest?: string) {
    const stored = await this.receiptRepository.findOne({ where: scopeWhere(scope, { idempotencyKey: objectKey }) })
    if (!stored) throw new ErpCoreError('receipt_not_found', 'ERP execution receipt was not found')
    if (expectedDigest && stored.digest !== expectedDigest) {
      throw new ErpCoreError('receipt_conflict', 'ERP execution receipt digest does not match the stored receipt')
    }
    return erpPipelineExecutionReceiptSchema.parse(stored.receipt)
  }

  async latestReceipt(scope: ProcurementScope, caseId: string) {
    const stored = await this.receiptRepository.findOne({
      where: scopeWhere(scope, { caseId }),
      order: { createdAt: 'DESC' },
    })
    return stored ? { receipt: erpPipelineExecutionReceiptSchema.parse(stored.receipt), digest: stored.digest } : null
  }

  async readWorkbenchStatus(scope: ProcurementScope, caseId?: string) {
    const latest = caseId ? await this.latestReceipt(scope, caseId) : null
    return {
      registry: this.registry.snapshot(),
      latestReceipt: latest,
      receiptLinks: latest ? createErpPipelineReceiptLinks(latest.receipt, latest.digest) : null,
    }
  }
}
