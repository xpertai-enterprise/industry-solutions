import type { EntityManager } from 'typeorm'
import type { LifecycleScope } from '../../../../domain/types'
import { PbomNodeFeatureEntity } from '../../../../infrastructure/entities/pbom-document.entities'
import { scopedColumns, scopedWhere } from '../../../core/scope'
export async function copyNodeFeatures(
  manager: EntityManager,
  scope: LifecycleScope,
  sourceRootId: string,
  rootId: string
) {
  const repository = manager.getRepository(PbomNodeFeatureEntity),
    facts = await repository.findBy(scopedWhere<PbomNodeFeatureEntity>(scope, { rootId: sourceRootId }))
  if (facts.length)
    await repository.save(
      facts.map((f) => ({
        ...scopedColumns(scope),
        rootId,
        nodeKey: f.nodeKey,
        featureKey: f.featureKey,
        featureName: f.featureName,
        normalizedValue: f.normalizedValue,
        unit: f.unit,
        valueSource: f.valueSource,
        evidence: f.evidence
      }))
    )
  return facts.length
}
