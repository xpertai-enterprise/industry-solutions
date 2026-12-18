import { dispatchPresentation } from './dispatch-presentation'
import { requirementRoute } from './requirement-route'
import { requirementFeatureMapping } from './requirement-feature-mapping'
import { modelFromContext } from '../runtime/engineering'
import type { EvolutionChange } from '@xpert-ai/contracts'
import { requirementAdoptionProgress } from './adoption-progress'
import { FEATURE_DISPATCH_EVENT, featureDispatchSchema } from './feature-dispatch-outbox'
import { presentChecks } from './check-presentation'
import { evolutionProgress, retryPresentation } from './requirement-progress'
import { Inject, Injectable } from '@nestjs/common'
import { In } from 'typeorm'
import { XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { EvolutionChangeRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { DocumentBomStore } from '../runtime/document-bom.store'
import { FeatureChangeRequestEntity, ProductModelAdoptionEntity, ProductRequirementGapEntity } from './entities'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleAgentExecutionEntity, LifecycleSourceDocumentEntity, OutboxEventEntity } from '../../infrastructure/entities'
import { studioEvolutionSchema } from './ui-contracts'

@Injectable()
export class FeatureEvolutionQueryService {
  constructor(private readonly store: DocumentBomStore, @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}
  async progress(scope: LifecycleScope, caseId: string, productLineId?: string) { return evolutionProgress(await this.get(scope, caseId, false, productLineId)) }
  async get(scope: LifecycleScope, caseId: string, includeCheckDetails = true, productLineId?: string) {
    const productScope = productLineId ? { productLineId } : {}
    const manager = this.store.dataSource.manager
    const gaps = await manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(scope, { caseId, ...productScope }), order: { createdAt: 'ASC' } })
    const executions = await manager.getRepository(LifecycleAgentExecutionEntity).find({ where: scopedWhere<LifecycleAgentExecutionEntity>(scope, { caseId, ...productScope, nodeKey: 'feature-model-draft' }), order: { createdAt: 'DESC' } })
    const feedback = gaps.some(gap => ['alias', 'normalization'].includes(gap.input.category)) ? await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(scope, { caseId, ...productScope, kind: 'rule_feedback' }) }) : []
    const feedbackGaps = new Set(feedback.flatMap(item => typeof item.payload['gapId'] === 'string' ? [item.payload['gapId']] : []))
    const ids = gaps.flatMap((gap) => gap.requestId ? [gap.requestId] : [])
    const requests = await manager.getRepository(FeatureChangeRequestEntity).find({ where: [scopedWhere<FeatureChangeRequestEntity>(scope, { caseId, ...productScope }), ...(ids.length ? [scopedWhere<FeatureChangeRequestEntity>(scope, { id: In(ids) })] : [])], order: { createdAt: 'DESC' } })
    const adoptions = await manager.getRepository(ProductModelAdoptionEntity).find({ where: scopedWhere<ProductModelAdoptionEntity>(scope, { caseId, ...productScope }), order: { createdAt: 'ASC' } })
    const products = gaps.some((gap) => gap.input.category === 'alias' || ['resolved', 'adopted'].includes(gap.status)) ? await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId, ...(productLineId ? { id: productLineId } : {}) }) }) : []
    const mappingContexts = [...new Set(gaps.filter(gap => gap.input.category === 'alias' && !gap.requestId && !feedbackGaps.has(gap.id) && products.some(product => product.id === gap.productLineId && product.artifacts.context === gap.contextArtifactId)).flatMap(gap => gap.contextArtifactId ? [gap.contextArtifactId] : []))]
    const contexts = mappingContexts.length ? await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(scope, { caseId, ...productScope, kind: 'context', id: In(mappingContexts) }) }) : []
    const sources = contexts.length ? await manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId }) }) : []
    const models = new Map(contexts.map(context => [context.id, { productLineId: context.productLineId, model: modelFromContext(context.payload) }]))
    const mappingFor = (gap: ProductRequirementGapEntity) => {
      if (gap.requestId || feedbackGaps.has(gap.id)) return undefined
      const context = gap.contextArtifactId ? models.get(gap.contextArtifactId) : undefined
      const product = products.find(item => item.id === gap.productLineId)
      return context?.productLineId === gap.productLineId && product ? requirementFeatureMapping(context.model, gap, product, sources) : undefined
    }
    const dispatches = await manager.getRepository(OutboxEventEntity).find({ where: scopedWhere<OutboxEventEntity>(scope, { caseId, ...(productLineId ? { aggregateId: productLineId } : {}), eventType: FEATURE_DISPATCH_EVENT }), order: { createdAt: 'DESC' } })
    const dispatchFor = (gap: ProductRequirementGapEntity) => dispatches.find(event => { const parsed = featureDispatchSchema.safeParse(event.payload); return requirementRoute(gap.input.category).channel === 'model' && ['open', 'proposed'].includes(gap.status) && parsed.success && event.aggregateId === gap.productLineId && parsed.data.contextId === gap.contextArtifactId && (!parsed.data.gapId || parsed.data.gapId === gap.id) && !parsed.data.completedGapIds.includes(gap.id) })
    const summaries = await Promise.all(requests.map(async (request) => {
      let change: EvolutionChange | undefined
      let statusError: string | undefined
      if (request.platformChangeId && request.status !== 'withdrawn') {
        try { change = await this.capabilities.require(EvolutionChangeRuntimeCapability).get({ tenantId: scope.tenantId!, organizationId: scope.organizationId!, changeId: request.platformChangeId }) }
        catch (error) { statusError = error instanceof Error ? error.message : 'evolution_status_unavailable' }
      }
      const preparation = executions.find((item) => item.caseId === request.caseId && item.productLineId === request.productLineId && item.operationId === request.gapId && item.requestId === `feature-evolution:${request.gapId}:${request.attempt}`)
      return { executionConversation: change?.executionConversation, statusError, id: request.id, productLineId: request.productLineId, gapId: request.gapId, attempt: request.attempt, preparationExecutionId: preparation?.id ?? null, createdAt: request.createdAt.toISOString(), updatedAt: change?.updatedAt ?? request.updatedAt.toISOString(), baselineVersion: request.baselineVersion, baselineHash: request.baselineHash,
        draftVersionId: request.draftVersionId ?? null, candidateHash: request.draftHash ?? null, candidate: request.candidate ? JSON.stringify(request.candidate, null, 2) : null, proposal: request.proposal ?? null, generation: request.generation ?? null, platformChangeId: request.platformChangeId ?? null,
        status: request.status === 'withdrawn' ? 'withdrawn' : change?.status ?? (request.submissionError ? 'failed' : request.status), failureReasons: change?.failureReasons ?? (request.submissionError ? [request.submissionError] : []), evaluation: includeCheckDetails ? await presentChecks(manager, scope, request, change?.evaluation ?? request.evaluation) : change?.evaluation ?? request.evaluation ?? null, approval: change?.approval ?? request.approval ?? null, receipt: change?.receipt ?? request.receipt ?? null }
    }))
    return studioEvolutionSchema.parse({ dispatches: dispatchPresentation(dispatches, gaps), gaps: gaps.map((gap) => ({ id: gap.id, productLineId: gap.productLineId, input: gap.input, featureMapping: mappingFor(gap), adoptionProgress: requirementAdoptionProgress(gap, requests.find(item => item.id === gap.requestId), adoptions.find(item => item.requestId === gap.requestId && item.productLineId === gap.productLineId), products.find(item => item.id === gap.productLineId)), status: gap.status === 'resolved' && gap.input.category !== 'clarification' && products.find((product) => product.id === gap.productLineId)?.artifacts.plan !== gap.resolutionArtifactId ? 'open' : gap.status, taskError: gap.requestId ? null : executions.find((item) => item.operationId === gap.id && item.productLineId === gap.productLineId && item.requestId === `feature-evolution:${gap.id}:${gap.draftAttempt ?? 0}`)?.errorMessage ?? (dispatchFor(gap)?.status === 'failed' ? String(dispatchFor(gap)?.payload['dispatchError'] ?? 'feature_dispatch_failed') : null), taskStatus: gap.requestId ? null : executions.find((item) => item.operationId === gap.id && item.productLineId === gap.productLineId && item.requestId === `feature-evolution:${gap.id}:${gap.draftAttempt ?? 0}`)?.status ?? (dispatchFor(gap)?.status === 'pending' ? 'queued' : dispatchFor(gap)?.status === 'failed' ? 'failed' : null), requestId: gap.requestId ?? null, resolutionReason: gap.resolutionReason ?? null, ruleFeedbackSubmitted: feedbackGaps.has(gap.id), ...retryPresentation(gap.draftAttempt ?? 0, gap.resolutionReason) })), requests: summaries,
      adoptions: adoptions.map((adoption) => ({ id: adoption.id, productLineId: adoption.productLineId, requestId: adoption.requestId, versionId: adoption.versionId, versionHash: adoption.versionHash, adoptedAt: adoption.createdAt.toISOString() })) })
  }
}
