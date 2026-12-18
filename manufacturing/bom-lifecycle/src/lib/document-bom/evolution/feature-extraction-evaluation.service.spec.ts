jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN: 'model-runtime'
}))
import type { PluginContext } from '@xpert-ai/plugin-sdk'
import type { EntityManager } from 'typeorm'
import type { BomLifecyclePluginConfig } from '../../bom-lifecycle.config'
import { emptySuperBomModel, superBomFeatureSchema, upsertSuperBomFeature } from '../../domain/super-bom-model'
import type { DocumentBomStore } from '../runtime/document-bom.store'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import type { FeatureEvaluationModelService } from './feature-evaluation-model.service'
import { FeatureExtractionEvaluationService } from './feature-extraction-evaluation.service'
import type { rawExtractionModelInput } from './raw-extraction-source-refs'

it('passes the frozen definition and source IDs to the model and persists resolved source quotes', async () => {
  const feature = superBomFeatureSchema.parse({ key: 'marking', definitionRef: 'marking', definitionRevision: 1,
    revision: 1, name: '汽车电机铭牌', categoryKey: 'marking', requirementCategoryCode: 'marking', purposes: ['display'],
    valueType: 'string', ownerKind: 'root', ownerRef: 'root', description: '记录铭牌的原文语言及交付要求。' })
  const model = emptySuperBomModel()
  upsertSuperBomFeature(model, feature)
  const sourceText = '汽车驱动电机 AUTO-MOTOR-A：铭牌提供中英文对照，随整机交付。'
  const request = Object.assign(new FeatureChangeRequestEntity(), { id: 'request-auto', caseId: 'case-auto',
    productLineId: 'product-auto', candidateHash: 'candidate-auto', draftHash: 'draft-auto',
    candidate: { kind: 'new_feature', feature, bindings: [] },
    engineeringInputs: { product: { name: '汽车驱动电机', model: 'AUTO-MOTOR-A' }, intents: [] } })
  const gap = Object.assign(new ProductRequirementGapEntity(), { input: { value: '中英文对照，随整机交付' } })
  const manager = { getRepository: () => ({ findOneByOrFail: async () => ({ id: request.productLineId }) }) } as unknown as EntityManager
  const artifact = jest.fn()
  const store = { dataSource: { manager, transaction: (work: (tx: EntityManager) => Promise<void>) => work(manager) },
    requireCase: async () => ({ caseEntity: {}, documentCase: {} }), artifact } as unknown as DocumentBomStore
  const invoke = jest.fn(async (messages: { role: string; content: string }[]) => {
    const input = JSON.parse(messages[1].content) as ReturnType<typeof rawExtractionModelInput>
    expect(Object.keys(input).sort()).toEqual(['feature', 'product', 'sourceSpans'])
    if (input.feature.key !== feature.key) return { content: JSON.stringify({ status: 'not_found', reason: 'Unrelated regression fixture', observations: [] }) }
    expect(input.feature.description).toBe(feature.description)
    expect(input.sourceSpans).toEqual([{ id: 'S1', sourceId: 'source-auto', chunkId: 'clause-auto', text: sourceText }])
    return { content: JSON.stringify({ status: 'identified', reason: 'Explicit marking requirement', observations: [
      { value: '中英文对照，随整机交付', evidence: ['S1'], scopeEvidence: ['S1'] }
    ] }) }
  })
  const plugin = { resolve: () => ({ createScopedApi: () => ({ createModelClient: async () => ({ invoke }) }) }) } as unknown as PluginContext<BomLifecyclePluginConfig>
  const evaluationModels = { resolve: async () => ({ copilotId: 'copilot-auto', model: 'automotive-test-model' }) } as unknown as FeatureEvaluationModelService
  const service = new FeatureExtractionEvaluationService(store, evaluationModels, plugin)
  const dataset = jest.spyOn(service, 'dataset').mockResolvedValue({ hash: 'dataset-auto', feedback: [],
    chunks: [{ sourceId: 'source-auto', chunkId: 'clause-auto', text: sourceText }] })
  const result = await service.evaluate({ tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto' }, request, gap, model)
  expect(dataset).toHaveBeenCalledTimes(2)
  expect(result.checks.find(check => check.checkId === 'raw_source_reextraction')?.passed).toBe(true)
  expect(artifact).toHaveBeenCalledWith(expect.anything(), 'extraction_evaluation', expect.objectContaining({
    records: expect.arrayContaining([expect.objectContaining({ output: expect.objectContaining({ observations: [{
      value: gap.input.value,
      evidence: [{ sourceId: 'source-auto', chunkId: 'clause-auto', quote: sourceText }],
      scopeEvidence: [{ sourceId: 'source-auto', chunkId: 'clause-auto', quote: sourceText }]
    }] }) })])
  }))
})
