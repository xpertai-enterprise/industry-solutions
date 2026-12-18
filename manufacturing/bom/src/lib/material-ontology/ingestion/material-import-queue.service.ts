import { Inject, Injectable, Optional } from '@nestjs/common'
import { MANAGED_QUEUE_SERVICE_TOKEN, RequestContext, type ManagedQueueService } from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../../constants'
import { resolveBomManagedQueueScopeKey } from '../../bom-managed-queue'
import type { MaterialScope } from '../contracts'
import { MaterialImportService } from './material-import.service'

export const MATERIAL_IMPORT_QUEUE_NAME = 'material-ontology'
export const MATERIAL_IMPORT_JOB_NAME = 'import-material-source'

export type MaterialImportQueuePayload = { batchId: string }

@Injectable()
export class MaterialImportQueueService {
  constructor(
    private readonly importService: MaterialImportService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService
  ) {}

  async enqueue(scope: MaterialScope, batchId: string) {
    const queue = this.requireQueue()
    const jobId = bomArtifactSlug(`material-import-${batchId}`)
    if (!await queue.getJob({ jobId })) {
      await queue.enqueue({
        pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
        queueName: MATERIAL_IMPORT_QUEUE_NAME,
        jobName: MATERIAL_IMPORT_JOB_NAME,
        payload: { batchId } satisfies MaterialImportQueuePayload,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: resolveBomManagedQueueScopeKey(scope),
        userId: scope.userId,
        jobId,
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 86_400, count: 5_000 },
        removeOnFail: { age: 604_800, count: 5_000 }
      })
    }
    return { jobId, batchId }
  }

  process(payload: MaterialImportQueuePayload) {
    return this.importService.processBatch(scopeFromRequest(), payload.batchId)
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

