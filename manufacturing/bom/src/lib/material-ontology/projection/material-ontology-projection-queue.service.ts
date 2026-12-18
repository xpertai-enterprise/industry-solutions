import { randomUUID } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  MANAGED_QUEUE_SERVICE_TOKEN,
  RequestContext,
  type ManagedQueueService
} from '@xpert-ai/plugin-sdk'
import { resolveBomManagedQueueScopeKey } from '../../bom-managed-queue'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../../constants'
import { resolveDataXpertAccessToken } from '../../data-xpert-request-headers'
import type { MaterialScope } from '../contracts'
import { MaterialOntologyProjectorService } from './material-ontology-projector.service'

export const MATERIAL_ONTOLOGY_PROJECTION_QUEUE_NAME = 'material-ontology'
export const MATERIAL_ONTOLOGY_PROJECTION_JOB_NAME = 'project-uose-read-model'

export type MaterialOntologyProjectionQueuePayload = {
  confirmDefinitionOverwrite: boolean
}

@Injectable()
export class MaterialOntologyProjectionQueueService {
  constructor(
    private readonly projector: MaterialOntologyProjectorService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService
  ) {}

  /**
   * Publish with the interactive user's OIDC token when present, or the
   * explicitly configured service credential for approved background agents.
   * Managed Queue deliberately does not persist bearer tokens, so keep this
   * cross-system write in the current execution context.
   */
  async publishInteractive(scope: MaterialScope, options: MaterialOntologyProjectionQueuePayload) {
    resolveDataXpertAccessToken()
    const result = await this.projector.project(scope, options)
    return { status: 'completed' as const, result }
  }

  async enqueueFull(scope: MaterialScope, options: MaterialOntologyProjectionQueuePayload) {
    const jobId = bomArtifactSlug(`material-ontology-projection-${randomUUID()}`)
    await this.requireQueue().enqueue({
      pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
      queueName: MATERIAL_ONTOLOGY_PROJECTION_QUEUE_NAME,
      jobName: MATERIAL_ONTOLOGY_PROJECTION_JOB_NAME,
      payload: options,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      userId: scope.userId,
      scopeKey: resolveBomManagedQueueScopeKey(scope),
      jobId,
      attempts: 3,
      backoffMs: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { age: 86_400, count: 1_000 },
      removeOnFail: { age: 604_800, count: 1_000 }
    })
    return { jobId, status: 'queued' as const }
  }

  process(payload: MaterialOntologyProjectionQueuePayload) {
    return this.projector.project(scopeFromRequest(), payload)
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
