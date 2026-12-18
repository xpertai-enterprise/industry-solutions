import { rawExtractionModelInput } from './raw-extraction-source-refs'
import { revisionProductDataset } from './feature-revision-impact'
import { requireFeatureCandidate } from './feature-candidate'
import { reviewedExtractionExamples, rawExtractionFeature } from './reviewed-extraction-examples'
import { Inject, Injectable } from '@nestjs/common'
import type { BaseChatModel } from '@langchain/core/language_models/chat_models'
import { AiModelTypeEnum, type EvolutionCheck } from '@xpert-ai/contracts'
import { XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN, type AgentMiddlewareRuntimeServiceApi, type PluginContext } from '@xpert-ai/plugin-sdk'
import type { EntityManager } from 'typeorm'
import type { BomLifecyclePluginConfig } from '../../bom-lifecycle.config'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { scopedWhere } from '../../application/core/scope'
import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import type { LifecycleScope } from '../../domain/types'
import { DomainRuleViolation } from '../../domain/errors'
import { DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { DocumentBomStore, documentHash, documentPayload } from '../runtime/document-bom.store'
import type { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import { FeatureEvaluationModelService, type FeatureEvaluationModelRef } from './feature-evaluation-model.service'
import { RAW_EXTRACTION_DATASET_HASH, RAW_EXTRACTION_WORKFLOW_HASH, RAW_EXTRACTION_PROMPT, parseRawExtractionResponse, runRawExtractionEvaluation, type RawExtractionInput } from './raw-extraction-evaluation'

@Injectable()
export class FeatureExtractionEvaluationService {
  constructor(private readonly store: DocumentBomStore,
    private readonly evaluationModels: FeatureEvaluationModelService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext<BomLifecyclePluginConfig>) {}

  async dataset(manager: EntityManager, scope: LifecycleScope, request: FeatureChangeRequestEntity, modelConfig?: FeatureEvaluationModelRef | null) {
    const sources = request.engineeringInputs?.product.sourceReferences ?? []
    const refs = [...new Map(sources.map(ref => [ref.sourceId, ref])).values()]
    const chunks: RawExtractionInput['chunks'] = []
    for (const ref of refs) {
      const snapshot = await manager.getRepository(DocumentBomSourceSnapshotEntity).findOneByOrFail(scopedWhere<DocumentBomSourceSnapshotEntity>(scope, { caseId: request.caseId, sourceId: ref.sourceId, sourceRevision: ref.sourceRevision }))
      chunks.push(...snapshot.snapshot.chunks.map(chunk => ({ sourceId: ref.sourceId, chunkId: chunk.id, text: chunk.text })))
    }
    const feedback = await reviewedExtractionExamples(manager, scope, request)
    const model = modelConfig !== undefined ? modelConfig : await this.evaluationModels.resolve(scope)
    const products = await revisionProductDataset(manager, scope, request)
    return { chunks, feedback, hash: documentHash({ chunks, feedback, model, ...(products.length ? { products } : {}),
      workflow: RAW_EXTRACTION_WORKFLOW_HASH, regression: RAW_EXTRACTION_DATASET_HASH }) }
  }

  async evaluate(scope: LifecycleScope, request: FeatureChangeRequestEntity, gap: ProductRequirementGapEntity, model: SuperBomModel, baseline?: SuperBomModel) {
    const manager = this.store.dataSource.manager
    const modelConfig = await this.evaluationModels.resolve(scope)
    const dataset = await this.dataset(manager, scope, request, modelConfig)
    const blocked = (reason: string) => ({ hash: dataset.hash, checks: [{ checkId: 'raw_extraction_available', title: 'Raw extraction availability', kind: 'evidence', origin: 'business_evidence', blocking: true, passed: false, details: reason, evidenceRefs: [] } satisfies EvolutionCheck] })
    if (!modelConfig) return blocked('feature_evaluation_model_not_configured')
    if (!dataset.chunks.length || dataset.chunks.reduce((size, chunk) => size + chunk.text.length, 0) > 100000) return blocked('raw_evaluation_corpus_empty_or_exceeds_100000_characters')
    const candidate = requireFeatureCandidate(request)
    const key = candidate.kind === 'new_feature' ? candidate.feature.key : candidate.featureKey
    const feature = getSuperBomFeatures(model).find(item => item.key === key)
    if (!feature || !request.engineeringInputs) throw new DomainRuleViolation('raw_evaluation_feature_missing', 'The frozen candidate and product identity are required')
    const runtime = this.plugin.resolve<AgentMiddlewareRuntimeServiceApi>(XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN).createScopedApi({ tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId })
    const productInput = request.engineeringInputs.product
    const evaluated = await runRawExtractionEvaluation({ product: { name: productInput.name, model: productInput.model, equipmentTag: productInput.equipmentTag },
      feature: rawExtractionFeature(feature), chunks: dataset.chunks },
      { value: gap.input.value, unit: gap.input.unit }, async input => {
        const abortController = new AbortController()
        const timer = setTimeout(() => abortController.abort(), 45000)
        try {
          const client = await runtime.createModelClient<BaseChatModel>({ ...modelConfig, modelType: AiModelTypeEnum.LLM, options: { temperature: 0, max_tokens: 4096 } }, { abortController })
          const modelInput = rawExtractionModelInput(input)
          const response = await client.invoke([
            { role: 'system', content: RAW_EXTRACTION_PROMPT }, { role: 'user', content: JSON.stringify(modelInput) }
          ], { signal: abortController.signal, runName: 'bom-feature-raw-extraction-evaluation' })
          return parseRawExtractionResponse(response.content, modelInput.sourceSpans)
        } finally { clearTimeout(timer) }
      }, dataset.feedback, baseline ? { baseline, candidate: model } : undefined)
    evaluated.checks.push({ checkId: 'human_feedback_coverage', title: 'Human feedback coverage', kind: 'regression', origin: 'business_evidence', blocking: false, passed: dataset.feedback.length > 0, details: `${dataset.feedback.length} current human-reviewed examples from separate sources; up to five selected among the latest 200 reviews. Synthetic text regressions do not prove customer-corpus coverage.`, evidenceRefs: dataset.feedback.map(e => e.id) })
    // External calls finish before the transaction. A changed source corpus invalidates this run.
    if ((await this.dataset(manager, scope, request, modelConfig)).hash !== dataset.hash) return blocked('raw_evaluation_dataset_changed')
    await this.store.dataSource.transaction(async txManager => {
      const { caseEntity, documentCase } = await this.store.requireCase(txManager, request.caseId, scope, true)
      const product = await txManager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(scope, { id: request.productLineId, caseId: request.caseId }))
      await this.store.artifact({ manager: txManager, caseEntity, documentCase, product, actor: { scope, agentKey: 'Agent_BaseDataAdministrator', surface: 'agent', features: [] } },
        'extraction_evaluation', documentPayload({ requestId: request.id, draftHash: request.draftHash, datasetHash: dataset.hash, workflowHash: RAW_EXTRACTION_WORKFLOW_HASH, model: modelConfig, ...evaluated }))
    })
    return { hash: dataset.hash, checks: evaluated.checks }
  }
}
