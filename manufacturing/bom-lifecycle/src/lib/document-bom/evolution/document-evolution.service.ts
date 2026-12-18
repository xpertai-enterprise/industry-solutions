import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import { BomEvolutionRuntimeService } from '../../evolution/bom-evolution-runtime.service'
import { BomEvolutionOutboxService } from '../../evolution/bom-evolution-outbox.service'
import { featureBindingArtifactSchema, normalizationArtifactSchema } from '../../evolution/evolution-artifact.schemas'
import { documentHash, documentPayload, requireDocumentProduct, type DocumentTransaction } from '../runtime/document-bom.store'
import type { LifecycleScope } from '../../domain/types'
import { engineeringContextSchema } from '../runtime/engineering'

export const documentEvolutionContextSchema = z.object({
  executionId: z.string(), bundleId: z.string(), bundleHash: z.string(),
  bindings: featureBindingArtifactSchema.shape.bindings,
  normalization: normalizationArtifactSchema,
  versions: z.array(z.object({ targetId: z.string(), versionId: z.string(), artifactHash: z.string() })),
  assignments: z.array(z.object({ targetId: z.string(), channel: z.enum(['production', 'shadow', 'canary']), deploymentId: z.string().optional() }))
}).strict()

@Injectable()
export class DocumentEvolutionService {
  constructor(private readonly runtime: BomEvolutionRuntimeService, private readonly outbox: BomEvolutionOutboxService) {}
  async freeze(scope: LifecycleScope, input: { caseId: string; productLineId: string; operationId: string; familyId: string; versionId: string; contentHash: string }) {
    const executionId = `document-context:${input.operationId}`
    const plan = await this.runtime.resolveAndPin({ scope, executionId, subjectKey: `${input.caseId}:${input.productLineId}`, targetIds: ['bom.feature_binding', 'bom.normalization_policy'] })
    const binding = featureBindingArtifactSchema.parse(await this.runtime.getProductionArtifact(plan, 'bom.feature_binding', scope))
    const normalization = normalizationArtifactSchema.parse(await this.runtime.getProductionArtifact(plan, 'bom.normalization_policy', scope))
    const modelCovered = binding.generatedFrom.some((item) => item.familyId === input.familyId && item.versionId === input.versionId && item.contentHash === input.contentHash)
    return documentEvolutionContextSchema.parse({ executionId, bundleId: plan.bundle.bundleId, bundleHash: plan.bundle.bundleHash,
      bindings: modelCovered ? binding.bindings.filter((item) => item.productFamilyId === input.familyId && item.superBomVersionId === input.versionId && item.active) : [],
      normalization, versions: plan.bundle.items.map(({ targetId, versionId, artifactHash }) => ({ targetId, versionId, artifactHash })),
      assignments: plan.assignments.map(({ targetId, channel, deploymentId }) => ({ targetId, channel, ...(deploymentId ? { deploymentId } : {}) })) })
  }

  async reviewed(tx: DocumentTransaction, contextPayload: object, operationId: string) {
    const context = engineeringContextSchema.parse(contextPayload)
    if (!context.evolution) return // Historical contexts preserve their original unversioned semantics.
    const product = requireDocumentProduct(tx)
    const frozen = documentEvolutionContextSchema.parse(context.evolution)
    for (const targetId of ['bom.feature_binding', 'bom.normalization_policy']) {
      await this.outbox.append(tx.manager, { scope: tx.actor.scope, caseId: product.caseId, targetId, event: {
        eventType: 'prediction_reviewed', schemaVersion: '1.0.0', idempotencyKey: `document-review:${product.id}:${operationId}:${targetId}`,
        eventTime: new Date().toISOString(), scope: { type: 'organization', key: tx.actor.scope.organizationId! }, executionId: frozen.executionId,
        targetId, decisionPoint: 'product_features_human_review', subjectRef: `bom-case:${product.caseId}:product:${product.id}:node:product-features`,
        inputFingerprint: documentHash({ context: product.artifacts.context, observations: product.observations }),
        predictionSummary: JSON.stringify({ featureCount: product.observations.length, productLineId: product.id, nodeKey: 'product-features' }),
        finalOutcomeSummary: JSON.stringify({ reviewedById: tx.actor.scope.userId, featureCount: product.observations.length, modelHash: context.contentHash }),
        confidence: Math.min(...product.observations.map((item) => item.confidence), 1), reasonCodes: ['accepted'],
        capabilityVersionBundleId: frozen.bundleId, bundleHash: frozen.bundleHash, trustLevel: 'L2', classification: 'internal', redactionStatus: 'redacted'
      } })
    }
  }

  async observe(tx: DocumentTransaction, contextPayload: object, operationId: string, success: boolean) {
    const context = engineeringContextSchema.parse(contextPayload)
    if (!context.evolution || tx.actor.surface !== 'agent') return
    const frozen = documentEvolutionContextSchema.parse(context.evolution)
    const product = requireDocumentProduct(tx)
    const execution = await tx.manager.getRepository(LifecycleAgentExecutionEntity).findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, operationId: tx.actor.execution?.operationId }))
    if (!execution) throw new Error('The product extraction execution must exist before recording its outcome')
    for (const assignment of frozen.assignments) await this.outbox.appendObservation(tx.manager, { caseId: product.caseId, scope: tx.actor.scope, observation: {
      observationId: `document:${operationId}:${assignment.targetId}`, targetId: assignment.targetId,
      scope: { type: 'organization', key: tx.actor.scope.organizationId! }, executionId: execution.executionId ?? frozen.executionId,
      bundleId: frozen.bundleId, subjectKey: `${product.caseId}:${product.id}:product-features`, channel: assignment.channel,
      ...(assignment.deploymentId ? { deploymentId: assignment.deploymentId } : {}), success, severeError: false,
      latencyMs: Math.max(0, Date.now() - execution.createdAt.getTime()), correctionRequired: !success, observedAt: new Date().toISOString()
    } })
  }
}
