import { superBomApplicabilitySchema, validateSuperBomValueConstraints } from '../../domain/super-bom-characteristics'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { revisionAffectedFeatures } from './feature-revision'
import type { FeatureRevision } from './feature-revision-contracts'
import { In, type EntityManager } from 'typeorm'
import type { EvolutionCheck } from '@xpert-ai/contracts'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleScope } from '../../domain/types'
import type { SuperBomModel } from '../../domain/super-bom-model'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { featureDiagnostics } from '../runtime/engineering'
import type { FeatureChangeRequestEntity } from './entities'
import { isFeatureRevision } from './feature-revision-contracts'

/** Frozen-version products are reported, never rewritten during model evaluation. */
export async function revisionProductDataset(manager: EntityManager, scope: LifecycleScope, request: FeatureChangeRequestEntity) {
  if (!request.candidate || !isFeatureRevision(request.candidate)) return []
  const contexts = await manager.getRepository(DocumentBomArtifactEntity).createQueryBuilder('artifact')
    .where('artifact.tenantId = :tenantId AND artifact.organizationId = :organizationId AND artifact.kind = :kind', { ...scope, kind: 'context' })
    .andWhere("artifact.payload ->> 'versionId' = :versionId", { versionId: request.baselineVersionId }).take(2001).getMany()
  if (contexts.length > 2000) throw new DomainRuleViolation('feature_impact_dataset_limit', 'Narrow the baseline impact scope before evaluating more than 2000 product contexts')
  if (!contexts.length) return []
  const products = await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(scope, { id: In([...new Set(contexts.map(item => item.productLineId).filter((id): id is string => Boolean(id)))]) }) })
  return products.filter(product => contexts.some(context => context.id === product.artifacts.context)).map(product => ({ id: product.id,
    revision: product.revision, lineNo: product.input.lineNo, model: product.input.model, phase: product.phase, observations: product.observations })).sort((a, b) => a.id.localeCompare(b.id))
}
export function revisionProductCheck(dataset: Awaited<ReturnType<typeof revisionProductDataset>>, baseline: SuperBomModel, model: SuperBomModel): EvolutionCheck {
  const impacts = dataset.map(product => ({ product, issues: featureDiagnostics(model, product.observations) })).filter(item => item.issues.length)
  return { checkId: 'existing_product_compatibility', title: 'Existing product impact', kind: 'regression', origin: 'business_evidence', blocking: false,
    passed: dataset.length > 0 && impacts.length === 0,
    details: dataset.length ? `检查 ${dataset.length} 个仍使用基线的产品，${impacts.length} 个采用后仍需处理取值或约束。发布不更新这些产品；采用后需重新提取和复核。\n${impacts.map(({ product, issues }) => `产品 ${product.lineNo} · ${product.model}（${product.phase}）：${issues.join('; ')}`).join('\n')}` : '暂无其他产品样本，不能据此断言兼容。采用新版本前仍需重新提取和复核。', evidenceRefs: dataset.map(item => `product:${item.id}:${item.revision}`) }
}


export function revisionRuleCheck(baseline: SuperBomModel, model: SuperBomModel, candidate: FeatureRevision): EvolutionCheck {
  const affected = new Set(revisionAffectedFeatures(baseline, candidate).map(item => item.key))
  const features = getSuperBomFeatures(model), issues: string[] = []
  const conditions = [
    ...model.rules.filter(rule => rule.active).map(rule => ({ key: `rule:${rule.code}`, value: rule.condition })),
    ...model.featureAssignments.flatMap(item => item.applicability ? [{ key: `assignment:${item.key}`, value: item.applicability }] : []),
    ...model.featureUsages.flatMap(item => item.applicability ? [{ key: `usage:${item.key}`, value: item.applicability }] : [])]
  for (const condition of conditions) {
    const parsed = superBomApplicabilitySchema.safeParse(condition.value)
    if (!parsed.success) { issues.push(`${condition.key}: 条件格式不支持自动兼容性检查，需先复核其结构化条件`); continue }
    for (const term of parsed.data.all) {
      if (!affected.has(term.featureKey) || term.operator === 'exists') continue
      const feature = features.find(item => item.key === term.featureKey)!
      const values = Array.isArray(term.value) ? term.value : [term.value]
      for (const value of values) {
        if (value === undefined) continue
        const validType = feature.valueType === 'number' ? typeof value === 'number' : feature.valueType === 'boolean' ? typeof value === 'boolean' : typeof value === 'string'
        const numericOperator = ['gte', 'lte'].includes(term.operator)
        if (!validType || numericOperator && feature.valueType !== 'number') { issues.push(`${condition.key}:${feature.key}: 条件类型与新定义不兼容`); continue }
        try { if (!numericOperator) validateSuperBomValueConstraints(feature, value) } catch { issues.push(`${condition.key}:${feature.key}: 条件值不满足新定义或已停用`) }
      }
    }
  }
  for (const feature of features.filter(item => affected.has(item.key))) {
    if (feature.valueConstraint?.allowedValues?.some(value => feature.retiredOptions?.includes(String(value)))) issues.push(`${feature.key}: 使用约束仍引用待停用的选项`)
  }
  return { checkId: 'configuration_rule_compatibility', title: 'Configuration rule compatibility', kind: 'regression', origin: 'maintained_regression', blocking: true,
    passed: issues.length === 0, details: issues.join('\n') || '受影响的结构化条件与新定义兼容；不会自动修改配置规则。', evidenceRefs: [] }
}
