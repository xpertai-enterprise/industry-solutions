import type { CapabilityExecutionPlan, EvolutionRuntimeApi, EvolutionRuntimeObservationInput, EvolutionScope } from '@xpert-ai/contracts'
import { EvolutionRuntimeCapability, type RuntimeCapabilityRegistry, XPERT_RUNTIME_CAPABILITIES_TOKEN } from '@xpert-ai/plugin-sdk'
import { Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import type { JsonObject, LifecycleScope } from '../domain/types'
import { scopedColumns, scopedWhere } from '../application/core/scope'
import { BomEvolutionExecutionBundleEntity } from './evolution.entities'
import { BomEvolutionArtifactService } from './bom-evolution-artifact.service'
import { ensureMissingBomRules } from './bom-rule-admin.service'
import { BOM_EVOLUTION_TARGET_IDS } from './bom-rule-admin.contracts'

export { BOM_EVOLUTION_TARGET_IDS } from './bom-rule-admin.contracts'

@Injectable()
export class BomEvolutionRuntimeService {
  constructor(
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly artifacts: BomEvolutionArtifactService
  ) {}

  async resolveAndPin(input: {
    executionId: string
    subjectKey: string
    scope: LifecycleScope
    targetIds?: string[]
  }): Promise<CapabilityExecutionPlan> {
    const tenantId = requireTenant(input.scope)
    const repository = this.dataSource.getRepository(BomEvolutionExecutionBundleEntity)
    const existing = await repository.findOne({
      where: scopedWhere<BomEvolutionExecutionBundleEntity>(input.scope, { executionId: input.executionId })
    })
    if (existing) return existing.plan as unknown as CapabilityExecutionPlan
    await ensureMissingBomRules(this.capabilities, input.scope, input.targetIds ?? BOM_EVOLUTION_TARGET_IDS)
    const plan = await this.runtime().resolveExecutionPlan({
      tenantId,
      organizationId: input.scope.organizationId ?? null,
      scope: evolutionScope(input.scope),
      targetIds: input.targetIds ?? [...BOM_EVOLUTION_TARGET_IDS],
      subjectKey: input.subjectKey,
      executionId: input.executionId
    })
    await repository.save(repository.create({
      ...scopedColumns(input.scope),
      executionId: input.executionId,
      subjectKey: input.subjectKey,
      bundleId: plan.bundle.bundleId,
      bundleHash: plan.bundle.bundleHash,
      executionMode: plan.executionMode === 'replay' ? 'production' : plan.executionMode,
      plan: toJsonObject(plan)
    }))
    return plan
  }

  async getPinnedPlan(executionId: string, scope: LifecycleScope) {
    const entity = await this.dataSource.getRepository(BomEvolutionExecutionBundleEntity).findOne({
      where: scopedWhere<BomEvolutionExecutionBundleEntity>(scope, { executionId })
    })
    return entity?.plan as unknown as CapabilityExecutionPlan | undefined
  }

  async getProductionArtifact(plan: CapabilityExecutionPlan, targetId: string, scope: LifecycleScope) {
    const item = plan.bundle.items.find((candidate) => candidate.targetId === targetId)
    if (!item) throw new Error(`Pinned Capability Bundle is missing '${targetId}'`)
    return this.artifacts.findContent(scope, targetId, item.artifactHash)
  }

  async getShadowArtifact(plan: CapabilityExecutionPlan, targetId: string, scope: LifecycleScope) {
    const item = plan.shadowBundle?.items.find((candidate) => candidate.targetId === targetId)
    return item ? this.artifacts.findContent(scope, targetId, item.artifactHash) : undefined
  }

  recordObservation(scope: LifecycleScope, observation: EvolutionRuntimeObservationInput) {
    return this.runtime().recordRuntimeObservation({
      tenantId: requireTenant(scope),
      organizationId: scope.organizationId ?? null,
      observation
    })
  }

  private runtime(): EvolutionRuntimeApi {
    return this.capabilities.require(EvolutionRuntimeCapability)
  }
}

function requireTenant(scope: LifecycleScope) {
  if (!scope.tenantId) throw new Error('BOM Evolution requires a tenant-scoped execution')
  return scope.tenantId
}

function evolutionScope(scope: LifecycleScope): EvolutionScope {
  return scope.organizationId
    ? { type: 'organization', key: scope.organizationId }
    : { type: 'tenant', key: requireTenant(scope) }
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}
