import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  MANAGED_QUEUE_SERVICE_TOKEN,
  RequestContext,
  type ManagedQueueService
} from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../constants'
import { resolveBomManagedQueueScopeKey } from '../bom-managed-queue'
import { DrawingLibraryService } from './drawing-library.service'
import type { DrawingScope } from './drawing-material.types'

export const DRAWING_LIBRARY_QUEUE_PLUGIN_NAME = BOM_DOCUMENT_INTAKE_PLUGIN_NAME
export const DRAWING_LIBRARY_QUEUE_NAME = 'drawing-material'

export const DRAWING_LIBRARY_INDEX_JOB_NAME = 'index-drawing-library-document'
export const DRAWING_LIBRARY_MATCH_JOB_NAME = 'match-similar-drawings'

export type DrawingLibraryIndexQueuePayload = {
  documentId: string
  runId: string
  xpertId: string
}

export type DrawingLibraryMatchQueuePayload = {
  documentId: string
  runId?: string
  searchId: string
  xpertId: string
}

const MATCH_POLL_DELAY_MS = 5_000
const MATCH_TIMEOUT_MS = 30 * 60 * 1_000
const INDEX_JOB_ID_VERSION = 2

@Injectable()
export class DrawingLibraryQueueService {
  constructor(
    private readonly libraryService: DrawingLibraryService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService
  ) {}

  async enqueueIndex(payload: DrawingLibraryIndexQueuePayload, scope: DrawingScope) {
    // Completed index jobs are removed immediately so the explicit rebuild action can
    // safely reuse this stable id for the same document/run. The version also prevents
    // legacy retained jobs from blocking the new lifecycle semantics.
    const jobId = bomArtifactSlug(
      `drawing-index-v${INDEX_JOB_ID_VERSION}-${payload.documentId}-${payload.runId}`
    )
    if (await this.libraryService.settleUnconfiguredIndex(scope, payload.documentId)) {
      return { jobId, skipped: true }
    }
    const queue = this.requireQueue()
    const existing = await queue.getJob({ jobId })
    if (!existing) {
      await this.libraryService.markIndexQueued(scope, payload.documentId)
      await queue.enqueue({
        pluginName: DRAWING_LIBRARY_QUEUE_PLUGIN_NAME,
        queueName: DRAWING_LIBRARY_QUEUE_NAME,
        jobName: DRAWING_LIBRARY_INDEX_JOB_NAME,
        payload,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: resolveBomManagedQueueScopeKey(scope),
        userId: scope.userId,
        jobId,
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: true
      })
    }
    return { jobId }
  }

  async enqueueMatch(payload: DrawingLibraryMatchQueuePayload, scope: DrawingScope, delayMs = 0) {
    const jobId = bomArtifactSlug(`drawing-match-${payload.searchId}`)
    const queue = this.requireQueue()
    const existing = await queue.getJob({ jobId })
    if (!existing) {
      await this.libraryService.markSearchQueued(scope, payload.searchId, jobId)
      await queue.enqueue({
        pluginName: DRAWING_LIBRARY_QUEUE_PLUGIN_NAME,
        queueName: DRAWING_LIBRARY_QUEUE_NAME,
        jobName: DRAWING_LIBRARY_MATCH_JOB_NAME,
        payload,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: resolveBomManagedQueueScopeKey(scope),
        userId: scope.userId,
        jobId,
        delayMs: delayMs || undefined,
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 86_400, count: 5_000 },
        removeOnFail: { age: 604_800, count: 5_000 }
      })
    }
    return { jobId }
  }

  async enqueueWaitingMatches(documentId: string, runId: string, xpertId: string, scope: DrawingScope) {
    const searchIds = await this.libraryService.listWaitingSearchIds(scope, documentId)
    await Promise.all(searchIds.map((searchId) => this.enqueueMatch({ documentId, runId, searchId, xpertId }, scope)))
    return searchIds
  }

  async enqueueFullReindex(scope: DrawingScope, xpertId: string) {
    const documents = await this.libraryService.listIndexableDocuments(scope)
    for (const document of documents) {
      await this.enqueueIndex({ ...document, xpertId }, scope)
    }
    return { queuedCount: documents.length }
  }

  async processIndex(payload: DrawingLibraryIndexQueuePayload) {
    await this.libraryService.indexDocument(scopeFromRequest(payload.xpertId), payload.documentId, payload.runId, payload.xpertId)
  }

  async processMatch(payload: DrawingLibraryMatchQueuePayload) {
    const scope = scopeFromRequest(payload.xpertId)
    const search = await this.libraryService.getSearch(scope, payload.searchId)
    if (search.status === 'succeeded' || search.status === 'failed') return
    const requestedAt = search.requestedAt ? new Date(search.requestedAt).getTime() : Date.now()
    if (Date.now() - requestedAt >= MATCH_TIMEOUT_MS) {
      await this.libraryService.failSearch(
        scope,
        payload.searchId,
        'drawing_similarity_timeout',
        'The query drawing did not reach a searchable terminal state within 30 minutes.'
      )
      return
    }
    const result = await this.libraryService.runSearch(scope, payload.searchId)
    if (result === 'waiting') {
      await this.enqueueDelayedMatch(payload, scope)
      return
    }
    const completed = await this.libraryService.getSearch(scope, payload.searchId)
    if (completed.status === 'succeeded' && completed.queryRunId) {
      await this.enqueueIndex(
        { documentId: payload.documentId, runId: completed.queryRunId, xpertId: payload.xpertId },
        scope
      )
    }
  }

  async recordIndexFailure(payload: DrawingLibraryIndexQueuePayload, message: string) {
    await this.libraryService.failIndex(scopeFromRequest(payload.xpertId), payload.documentId, message)
  }

  async recordMatchFailure(payload: DrawingLibraryMatchQueuePayload, message: string) {
    await this.libraryService.failSearch(
      scopeFromRequest(payload.xpertId),
      payload.searchId,
      'drawing_similarity_failed',
      message
    )
  }

  private async enqueueDelayedMatch(payload: DrawingLibraryMatchQueuePayload, scope: DrawingScope) {
    await this.requireQueue().enqueue({
      pluginName: DRAWING_LIBRARY_QUEUE_PLUGIN_NAME,
      queueName: DRAWING_LIBRARY_QUEUE_NAME,
      jobName: DRAWING_LIBRARY_MATCH_JOB_NAME,
      payload,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      scopeKey: resolveBomManagedQueueScopeKey(scope),
      userId: scope.userId,
      delayMs: MATCH_POLL_DELAY_MS,
      removeOnComplete: { age: 86_400, count: 5_000 },
      removeOnFail: { age: 604_800, count: 5_000 }
    })
  }

  private requireQueue() {
    if (!this.managedQueue) throw new Error('Managed Queue service is unavailable')
    return this.managedQueue
  }
}

function scopeFromRequest(xpertId: string): DrawingScope {
  return {
    tenantId: RequestContext.currentTenantId() ?? undefined,
    organizationId: RequestContext.getOrganizationId() ?? undefined,
    userId: RequestContext.currentUserId() ?? undefined,
    xpertId
  }
}
