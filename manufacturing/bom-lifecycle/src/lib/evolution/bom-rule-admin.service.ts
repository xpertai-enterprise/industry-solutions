import { Inject, Injectable } from '@nestjs/common'
import { EvolutionBaselineRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import type { LifecycleScope } from '../domain/types'
import { DomainRuleViolation } from '../domain/errors'
import { BOM_EVOLUTION_TARGET_IDS, publishBomRuleSchema, type BomRuleStatus } from './bom-rule-admin.contracts'
import type { z } from 'zod/v3'

@Injectable()
export class BomRuleAdminService {
  constructor(@Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  async inspect(scope: LifecycleScope): Promise<BomRuleStatus[]> {
    const identity = this.identity(scope)
    const api = this.capabilities.require(EvolutionBaselineRuntimeCapability)
    return Promise.all(BOM_EVOLUTION_TARGET_IDS.map(async targetId => {
      const item = await api.inspect({ ...identity, targetId })
      return { targetId, canManage: item.canManage, status: item.status, preview: item.preview,
        current: item.current ? { versionId: item.current.version.versionId, sequence: item.current.version.sequence,
          revision: item.current.pointer.revision, hash: item.current.version.artifact.hash,
          contentJson: item.current.contentJson, updatedAt: item.current.pointer.updatedAt } : null }
    }))
  }

  async publish(scope: LifecycleScope, input: z.infer<typeof publishBomRuleSchema>) {
    const parsed = publishBomRuleSchema.parse(input)
    const result = await this.capabilities.require(EvolutionBaselineRuntimeCapability).publish({ ...this.identity(scope), ...parsed })
    return { targetId: result.targetId, revision: result.revision, versionId: result.activeVersionId }
  }

  async ensureMissing(scope: LifecycleScope, targetIds: readonly string[] = BOM_EVOLUTION_TARGET_IDS): Promise<BomRuleStatus[]> {
    return ensureMissingBomRules(this.capabilities, scope, targetIds)
  }

  private identity(scope: LifecycleScope) {
    if (!scope.tenantId || !scope.organizationId || !scope.userId) {
      throw new DomainRuleViolation('organization_required', 'Open rule administration in an organization with a signed-in user')
    }
    return { tenantId: scope.tenantId, organizationId: scope.organizationId }
  }
}

export async function ensureMissingBomRules(capabilities: RuntimeCapabilityRegistry, scope: LifecycleScope,
  targetIds: readonly string[]): Promise<BomRuleStatus[]> {
  if (!scope.tenantId || !scope.organizationId || !scope.userId) return []
  const identity = { tenantId: scope.tenantId, organizationId: scope.organizationId }
  const results: BomRuleStatus[] = []
  for (const targetId of BOM_EVOLUTION_TARGET_IDS.filter(id => targetIds.includes(id))) {
    try {
      const api = capabilities.require(EvolutionBaselineRuntimeCapability)
      let item = await api.inspect({ ...identity, targetId })
      let initializationError: string | undefined
      if (item.status === 'missing' && !item.current && item.preview.ready && item.canManage) {
        try {
          await api.publish({ ...identity, targetId, mode: 'initialize', expectedRevision: 0,
            expectedHash: item.preview.hash, reason: '首次使用时启用缺失的内置规则' })
          item = await api.inspect({ ...identity, targetId })
        } catch (error) {
          item = await api.inspect({ ...identity, targetId })
          if (!item.current) initializationError = error instanceof Error ? error.message : String(error)
        }
      }
      results.push({ targetId, canManage: item.canManage, status: item.status, preview: item.preview,
        ...(initializationError ? { initializationError } : {}), current: item.current ? {
          versionId: item.current.version.versionId, sequence: item.current.version.sequence,
          revision: item.current.pointer.revision, hash: item.current.version.artifact.hash,
          contentJson: item.current.contentJson, updatedAt: item.current.pointer.updatedAt
        } : null })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      results.push({ targetId, canManage: false, status: 'blocked', preview: { hash: '', contentJson: '', ready: false, issues: [message] },
        current: null, initializationError: message })
    }
  }
  return results
}
