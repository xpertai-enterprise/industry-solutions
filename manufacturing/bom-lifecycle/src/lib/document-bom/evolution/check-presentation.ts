import { z } from 'zod/v3'
import { In, type EntityManager } from 'typeorm'
import type { EvolutionChangeEvaluation } from '@xpert-ai/contracts'
import type { LifecycleScope } from '../../domain/types'
import { scopedWhere } from '../../application/core/scope'
import { DocumentBomArtifactEntity } from '../runtime/document-bom.entities'
import { SuperBomVersionEntity } from '../../infrastructure/entities'
import { getSuperBomFeatures, parseSuperBomModel } from '../../domain/super-bom-model'
import { featureReviewRecordSchema } from '../runtime/feature-review-contracts'
import { rawExtractionResultSchema } from './raw-extraction-evaluation'
import { text } from '../contracts'
import type { FeatureChangeRequestEntity } from './entities'
const recordSchema = z.object({ requestId: z.string(), records: z.array(z.object({ id: z.string(), output: rawExtractionResultSchema.optional(), impact: z.object({ reason: z.string() }).optional() })) })

/** Legacy check IDs encode the exact persisted review ID; never infer failure causes from prose. */
export async function presentChecks(manager: EntityManager, scope: LifecycleScope, request: FeatureChangeRequestEntity, evaluation: EvolutionChangeEvaluation | null | undefined) {
  if (!evaluation) return null
  const ids = evaluation.checks.flatMap(check => {
    const match = /^raw_feedback_([0-9a-f-]{36})$/.exec(check.checkId)
    return match && z.string().uuid().safeParse(match[1]).success ? [match[1]] : []
  })
  if (!evaluation.checks.some(check => check.checkId.startsWith('raw_'))) return evaluation
  const [reviews, artifacts, version] = await Promise.all([
    manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(scope, { id: In(ids), kind: 'feature_review' }) }),
    manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(scope, { caseId: request.caseId, productLineId: request.productLineId, kind: 'extraction_evaluation' }), order: { createdAt: 'DESC' }, take: 50 }),
    request.draftVersionId ? manager.getRepository(SuperBomVersionEntity).findOneBy(scopedWhere<SuperBomVersionEntity>(scope, { id: request.draftVersionId })) : null
  ])
  const features = version ? getSuperBomFeatures(parseSuperBomModel(version.model)) : []
  const records = artifacts.map(item => recordSchema.safeParse(item.payload)).find(item => item.success && item.data.requestId === request.id)
  return { ...evaluation, checks: evaluation.checks.map(check => {
    const record = records?.success ? records.data.records.find(item => check.checkId === `raw_${item.id}`) : undefined
    const releaseScope = record?.impact?.reason === 'unchanged_feature_definition_and_bindings' ? 'unchanged_feature' as const : record?.impact?.reason === 'independent_extractor_fixture' ? 'extractor_diagnostic' as const : undefined
    const presented = { ...check, ...(releaseScope ? { releaseScope } : {}) }
    const review = reviews.find(item => check.checkId === `raw_feedback_${item.id}`)
    const parsed = review && featureReviewRecordSchema.safeParse(review.payload)
    if (!parsed?.success) return presented
    const output = record?.output
    const expected = JSON.stringify(parsed.data.selected?.value ?? null)
    const actual = output ? output.observations.map(item => JSON.stringify(item.value)).join(', ') : ''
    return { ...presented, featureName: features.find(item => item.key === parsed.data.featureKey)?.name ?? parsed.data.featureKey,
      summary: output ? output.status === 'not_found' ? text(`人工复核的预期值：${expected}。本次未提取到值。`, `Human-reviewed expected value: ${expected}. This attempt found no value.`)
        : output.status === 'ambiguous' ? text(`人工复核的预期值：${expected}。本次无法确定取值或适用范围。`, `Human-reviewed expected value: ${expected}. This attempt could not determine the value or scope.`)
        : text(`人工复核的预期值：${expected}。本次提取值：${actual}。检查包含取值及原文引用校验。`, `Human-reviewed expected value: ${expected}. Extracted value: ${actual}. Checks cover values and source citations.`) : undefined }
  }) }
}
