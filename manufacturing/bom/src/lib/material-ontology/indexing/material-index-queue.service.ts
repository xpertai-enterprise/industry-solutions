import { Inject, Injectable, Optional } from '@nestjs/common'
import { MANAGED_QUEUE_SERVICE_TOKEN, RequestContext, type ManagedQueueService } from '@xpert-ai/plugin-sdk'
import { randomUUID } from 'node:crypto'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../../constants'
import { resolveBomManagedQueueScopeKey } from '../../bom-managed-queue'
import type { MaterialScope } from '../contracts'
import { CanonicalMaterialService } from '../master/canonical-material.service'
import { MaterialVectorIndexPort } from './material-vector-index.port'

export const MATERIAL_INDEX_QUEUE_NAME = 'material-ontology'
export const MATERIAL_INDEX_JOB_NAME = 'index-canonical-material'

export type MaterialIndexQueuePayload = {
  materialId: string
  xpertId: string
  /**
   * Present only for an operator-requested full rebuild. It deliberately creates
   * a fresh BullMQ job even when an earlier job for the same material revision
   * is still retained for audit/diagnostics.
   */
  rebuildId?: string
}

@Injectable()
export class MaterialIndexQueueService {
  constructor(
    private readonly vectorIndex: MaterialVectorIndexPort,
    private readonly materialService: CanonicalMaterialService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService
  ) {}

  async enqueueMaterial(scope: MaterialScope, payload: MaterialIndexQueuePayload) {
    const profile = await this.materialService.getProfile(scope, payload.materialId)
    const revision = profile.material.canonicalRevision ?? 1
    const jobId = bomArtifactSlug(
      `material-index-${payload.materialId}-r${revision}${payload.rebuildId ? `-rebuild-${payload.rebuildId}` : ''}`
    )
    const queue = this.requireQueue()
    if (!await queue.getJob({ jobId })) {
      await queue.enqueue({
        pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
        queueName: MATERIAL_INDEX_QUEUE_NAME,
        jobName: MATERIAL_INDEX_JOB_NAME,
        payload,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: resolveBomManagedQueueScopeKey(scope),
        userId: scope.userId,
        jobId,
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 86_400, count: 20_000 },
        removeOnFail: { age: 604_800, count: 20_000 }
      })
    }
    return { jobId, materialId: payload.materialId, revision }
  }

  async enqueueAll(scope: MaterialScope, xpertId: string) {
    const materials = await this.materialService.listPublished(scope, undefined, 100_000)
    const rebuildId = randomUUID()
    for (const material of materials) {
      if (material.id) await this.enqueueMaterial(scope, { materialId: material.id, xpertId, rebuildId })
    }
    return { queuedCount: materials.length, rebuildId }
  }

  async process(payload: MaterialIndexQueuePayload) {
    return this.vectorIndex.indexMaterial(scopeFromRequest(), payload.materialId, payload.xpertId)
  }

  private requireQueue() {
    if (!this.managedQueue) throw new Error('Managed Queue is unavailable')
    return this.managedQueue
  }
}

function scopeFromRequest(): MaterialScope {
  return {
    tenantId: RequestContext.currentTenantId() ?? undefined,
    organizationId: RequestContext.getOrganizationId() ?? undefined,
    userId: RequestContext.currentUserId() ?? undefined
  }
}
