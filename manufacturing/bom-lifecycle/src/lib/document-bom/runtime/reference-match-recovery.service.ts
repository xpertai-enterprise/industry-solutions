import { Inject, Injectable } from '@nestjs/common'
import { AssistantTaskRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleScope } from '../../domain/types'
import { OutboxEventEntity } from '../../infrastructure/entities'
import type { DocumentActor, DocumentMutationReceipt } from './contracts'
import { DocumentBomArtifactEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { DocumentBomStore, assertDocumentAuthority } from './document-bom.store'
import { DocumentEngineeringService } from './document-engineering.service'
import { REFERENCE_MATCH_EVENT, referenceMatchIntentSchema, referenceMatchKey } from './reference-match-outbox'

export interface ReferenceMatchStatus {
  status: 'idle' | 'pending' | 'ready' | 'failed' | 'superseded'
  featuresId?: string
  candidateArtifactId?: string
  message?: string
  code?: string
}

@Injectable()
export class ReferenceMatchRecoveryService {
  constructor(@Inject(DocumentBomStore) private readonly store: Pick<DocumentBomStore, 'dataSource'>,
    @Inject(DocumentEngineeringService) private readonly engineering: Pick<DocumentEngineeringService, 'match'>,
    @Inject(CaseProjectService) private readonly projects: Pick<CaseProjectService, 'executionProject'>,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  async status(actor: DocumentActor, caseId: string, productLineId: string): Promise<ReferenceMatchStatus> {
    assertDocumentAuthority(actor, 'match_pbom')
    const product = await this.store.dataSource.getRepository(LifecycleCaseProductEntity).findOneByOrFail(
      scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: productLineId, caseId }))
    if (!product.artifacts.features) return { status: 'idle' as const }
    const event = await this.store.dataSource.getRepository(OutboxEventEntity).findOneBy(scopedWhere<OutboxEventEntity>(actor.scope,
      { caseId, aggregateId: productLineId, eventType: REFERENCE_MATCH_EVENT,
        idempotencyKey: referenceMatchKey(productLineId, product.artifacts.features) }))
    if (!event) return { status: 'idle' as const }
    const input = referenceMatchIntentSchema.parse(event.payload)
    let candidateArtifactId = input.candidateArtifactId
    if (event.status === 'published' && input.outcome === 'ready' && product.artifacts.matchSearch && product.artifacts.matchSearch !== candidateArtifactId) {
      const current = await this.store.dataSource.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(actor.scope,
        { id: product.artifacts.matchSearch, caseId, productLineId, kind: 'match_search' }))
      if (current?.inputArtifacts.features === input.featuresId && current.inputArtifacts.context === product.artifacts.context)
        candidateArtifactId = current.id
    }
    return { status: event.status === 'published' ? input.outcome ?? 'ready' : event.status, featuresId: input.featuresId,
      ...(event.status === 'published' && input.outcome === 'ready' ? { candidateArtifactId }
        : { message: input.errorMessage, code: input.errorCode }) }
  }

  async matchConfirmed(actor: DocumentActor, confirmed: DocumentMutationReceipt) {
    const event = await this.store.dataSource.getRepository(OutboxEventEntity).findOneBy(scopedWhere<OutboxEventEntity>(actor.scope,
      { caseId: confirmed.caseId, eventType: REFERENCE_MATCH_EVENT,
        idempotencyKey: referenceMatchKey(confirmed.productLineId!, confirmed.artifactId!) }))
    if (!event) throw new DomainRuleViolation('reference_match_intent_missing', 'The confirmation predates automatic matching; run BOM matching separately')
    return this.process(actor.scope, event.id)
  }

  async process(scope: LifecycleScope, eventId: string): Promise<DocumentMutationReceipt> {
    const event = await this.requireEvent(scope, eventId)
    const input = referenceMatchIntentSchema.parse(event.payload)
    if (event.status === 'published') return this.completedReceipt(scope, event)
    if (event.status === 'failed') throw new DomainRuleViolation(input.errorCode ?? 'reference_match_failed', input.errorMessage ?? 'Retry BOM matching after resolving the saved failure')
    try {
      const published = event.xpertId && await this.capabilities.require(AssistantTaskRuntimeCapability).getPublishedContext?.(event.xpertId)
      if (!published || published.primaryAgentKey !== input.agentKey || published.templateSource?.pluginName !== BOM_LIFECYCLE_PLUGIN_NAME)
        throw new DomainRuleViolation('reference_match_requester_unavailable', 'The original assistant publication is no longer available')
      const actor: DocumentActor = { scope: { tenantId: event.tenantId!, organizationId: event.organizationId!,
        userId: event.createdById!, xpertId: event.xpertId, agentKey: input.agentKey },
        agentKey: input.agentKey, surface: 'view', features: published.features }
      assertDocumentAuthority(actor, 'match_pbom')
      await this.projects.executionProject(actor.scope, event.caseId)
      const product = await this.store.dataSource.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(scope,
        { id: event.aggregateId, caseId: event.caseId }))
      if (!product || product.artifacts.features !== input.featuresId || product.artifacts.context !== input.contextId)
        throw new DomainRuleViolation('reference_match_superseded', 'Confirmed features or context have changed')
      return await this.engineering.match(actor, { caseId: event.caseId, productLineId: event.aggregateId,
        expectedRevision: input.expectedRevision, operationId: input.operationId })
    } catch (error) {
      const current = await this.requireEvent(scope, eventId)
      if (current.status === 'published') return this.completedReceipt(scope, current)
      const code = error instanceof DomainRuleViolation ? error.code : 'reference_match_unavailable'
      const superseded = ['reference_match_superseded', 'document_revision_conflict', 'matching_phase_invalid', 'product_result_immutable', 'product_line_not_found'].includes(code)
      const denied = error instanceof Error && 'getStatus' in error && typeof error.getStatus === 'function' && [401, 403].includes(error.getStatus())
      await this.recordFailure(scope, eventId, error, superseded ? 'superseded' : error instanceof DomainRuleViolation || denied ? 'failed' : 'pending')
      throw error
    }
  }

  async failExhausted(scope: LifecycleScope, eventId: string, error: unknown) {
    await this.recordFailure(scope, eventId, error, 'failed')
  }

  private async requireEvent(scope: LifecycleScope, eventId: string) {
    const event = await this.store.dataSource.getRepository(OutboxEventEntity).findOneBy(scopedWhere<OutboxEventEntity>(scope,
      { id: eventId, eventType: REFERENCE_MATCH_EVENT }))
    if (!event || !scope.userId || scope.userId !== event.createdById)
      throw new DomainRuleViolation('reference_match_actor_mismatch', 'Reference matching must retain its original authenticated author')
    return event
  }

  private async completedReceipt(scope: LifecycleScope, event: OutboxEventEntity) {
    const input = referenceMatchIntentSchema.parse(event.payload)
    if (input.outcome === 'superseded') throw new DomainRuleViolation('reference_match_superseded', input.errorMessage ?? 'Confirmed feature version is no longer current')
    const operation = input.matchingOperationId && await this.store.dataSource.getRepository(DocumentBomOperationEntity).findOneBy(
      scopedWhere<DocumentBomOperationEntity>(scope, { caseId: event.caseId, productScope: event.aggregateId, operationId: input.matchingOperationId, action: 'match_pbom' }))
    if (!operation) throw new DomainRuleViolation('reference_match_receipt_missing', 'The matching receipt is unavailable')
    return operation.receipt
  }

  private async recordFailure(scope: LifecycleScope, eventId: string, error: unknown, state: 'pending' | 'failed' | 'superseded') {
    await this.store.dataSource.transaction(async manager => {
      const repository = manager.getRepository(OutboxEventEntity)
      const event = await repository.findOne({ where: scopedWhere<OutboxEventEntity>(scope, { id: eventId,
        eventType: REFERENCE_MATCH_EVENT, status: 'pending' }), lock: { mode: 'pessimistic_write' } })
      if (!event || event.createdById !== scope.userId) return
      event.status = state === 'superseded' ? 'published' : state
      event.attemptCount += 1
      event.payload = { ...event.payload, errorCode: error instanceof DomainRuleViolation ? error.code : 'reference_match_unavailable',
        errorMessage: error instanceof Error ? error.message : String(error), ...(state === 'superseded' ? { outcome: 'superseded' } : {}) }
      if (state === 'superseded') event.publishedAt = new Date()
      await repository.save(event)
    })
  }
}
