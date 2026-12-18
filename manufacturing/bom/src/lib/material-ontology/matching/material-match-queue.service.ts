import { createHash } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { MANAGED_QUEUE_SERVICE_TOKEN, RequestContext, type ManagedQueueService } from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../../constants'
import { resolveBomManagedQueueScopeKey } from '../../bom-managed-queue'
import type { MaterialMatchRequest, MaterialScope } from '../contracts'
import { stableStringify } from '../normalization/material-normalizer.service'
import { MaterialMatchEngineService } from './material-match-engine.service'

export const MATERIAL_MATCH_QUEUE_NAME = 'material-ontology'
export const MATERIAL_MATCH_JOB_NAME = 'match-material-for-quotation'

export type MaterialMatchQueuePayload = {
  request: MaterialMatchRequest
}

/** One independent queue job per material keeps batch retries and cancellation granular. */
@Injectable()
export class MaterialMatchQueueService {
  constructor(
    private readonly matchEngine: MaterialMatchEngineService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService
  ) {}

  async enqueue(scope: MaterialScope, request: MaterialMatchRequest) {
    const safeRequest = validatePortableRequest(request)
    const fingerprint = createHash('sha256').update(stableStringify(safeRequest)).digest('hex')
    const discriminator = safeRequest.technicalBomLineId ?? safeRequest.queryMaterialId ?? safeRequest.sourceRecordId ?? fingerprint.slice(0, 16)
    const jobId = bomArtifactSlug(`material-match-${discriminator}-${fingerprint.slice(0, 16)}`)
    const queue = this.requireQueue()
    if (!await queue.getJob({ jobId })) {
      await queue.enqueue({
        pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
        queueName: MATERIAL_MATCH_QUEUE_NAME,
        jobName: MATERIAL_MATCH_JOB_NAME,
        payload: { request: safeRequest } satisfies MaterialMatchQueuePayload,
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
    return { jobId, fingerprint, technicalBomLineId: safeRequest.technicalBomLineId }
  }

  async enqueueBatch(scope: MaterialScope, requests: MaterialMatchRequest[]) {
    if (!requests.length || requests.length > 10_000) throw new Error('Material match batch size must be between 1 and 10000')
    const jobs = []
    for (const request of requests) jobs.push(await this.enqueue(scope, request))
    return { queuedCount: jobs.length, jobs }
  }

  process(payload: MaterialMatchQueuePayload) {
    return this.matchEngine.match(scopeFromRequest(), validatePortableRequest(payload.request))
  }

  private requireQueue() {
    if (!this.managedQueue) throw new Error('Managed Queue is unavailable')
    return this.managedQueue
  }
}

function validatePortableRequest(request: MaterialMatchRequest): MaterialMatchRequest {
  const selectorCount = [request.queryMaterialId, request.sourceRecordId, request.normalizedDraft]
    .filter((value) => value !== undefined).length
  if (selectorCount !== 1) throw new Error('Material match request must contain exactly one query selector')
  if (request.topK !== undefined && (!Number.isInteger(request.topK) || request.topK < 1 || request.topK > 50)) {
    throw new Error('Material match topK must be an integer between 1 and 50')
  }
  if (request.minimumScore !== undefined && (!Number.isFinite(request.minimumScore) || request.minimumScore < 0 || request.minimumScore > 1)) {
    throw new Error('Material match minimumScore must be between 0 and 1')
  }
  if (request.candidateMaterialIds !== undefined && (!Array.isArray(request.candidateMaterialIds) || request.candidateMaterialIds.length > 10_000)) {
    throw new Error('Material match candidateMaterialIds must contain no more than 10000 entries')
  }
  if (request.ignoreHardFilters !== undefined && typeof request.ignoreHardFilters !== 'boolean') {
    throw new Error('Material match ignoreHardFilters must be a boolean')
  }
  if (request.quantity !== undefined && (!Number.isFinite(request.quantity) || request.quantity <= 0)) {
    throw new Error('Material match quantity must be positive')
  }
  for (const [key, value] of Object.entries(request)) {
    if (typeof value === 'string' && (!value.trim() || value.length > 500)) {
      throw new Error(`Material match ${key} must contain 1 to 500 characters`)
    }
  }
  if (request.normalizedDraft) {
    if (request.normalizedDraft.canonicalName.length > 500) throw new Error('Canonical material name exceeds 500 characters')
    if ((request.normalizedDraft.attributes?.length ?? 0) > 200) throw new Error('Normalized material attribute count exceeds 200')
    if (Buffer.byteLength(stableStringify(request.normalizedDraft), 'utf8') > 64 * 1024) {
      throw new Error('Normalized material draft exceeds 64 KiB')
    }
  }
  if (Buffer.byteLength(stableStringify(request), 'utf8') > 64 * 1024) {
    throw new Error('Material match request exceeds 64 KiB')
  }
  return structuredClone(request)
}

function scopeFromRequest(): MaterialScope {
  return {
    tenantId: RequestContext.currentTenantId() ?? undefined,
    organizationId: RequestContext.getOrganizationId() ?? undefined,
    userId: RequestContext.currentUserId() ?? undefined
  }
}
