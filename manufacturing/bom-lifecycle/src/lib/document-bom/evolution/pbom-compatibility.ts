import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { In, type EntityManager } from 'typeorm'
import type { SuperBomModel } from '../../domain/super-bom-model'
import type { LifecycleScope } from '../../domain/types'
import { PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { documentHash } from '../runtime/document-bom.store'
import type { PbomProjectionValue } from './contracts'
import { activeFamilyPbomWhere } from '../../application/core/pbom-family-scope'

export async function projectReferenceBom(manager: EntityManager, scope: LifecycleScope, root: PbomRootEntity,
  target: { id: string; contentHash: string }, model: SuperBomModel, verified: PbomProjectionValue[] = []) {
  const values = await manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: root.id }) })
  const nodes = await manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId: root.id }) })
  const rootNode = nodes.find((node) => !node.parentNodeKey)
  const projected: PbomProjectionValue[] = []
  for (const feature of getSuperBomFeatures(model)) {
    const original = values.find((value) => value.featureKey === feature.key)
    if (original) {
      projected.push({ featureKey: feature.key, value: original.normalizedValue, ...(original.unit ? { unit: original.unit } : {}), source: 'pbom_feature', evidenceRef: `pbom:${root.id}:${root.contentHash}:feature:${feature.key}` })
      continue
    }
    const confirmed = verified.find((value) => value.featureKey === feature.key && value.source === 'verified_reference' && value.verifiedById)
    if (confirmed) { projected.push(confirmed); continue }
    if (feature.ownerKind !== 'root' || !rootNode) continue
    const keys = [feature.key, feature.name, ...feature.aliases]
    const key = keys.find((candidate) => Object.prototype.hasOwnProperty.call(rootNode.attributes, candidate))
    // Never consult contract observations; a numeric value without a known reference unit stays unknown.
    if (!key || (feature.unit && rootNode.attributes[`${key}_unit`] !== feature.unit)) continue
    const value = rootNode.attributes[key]
    if (value === null || value === '') continue
    projected.push({ featureKey: feature.key, value, ...(feature.unit ? { unit: feature.unit } : {}), source: 'pbom_root_attribute', evidenceRef: `pbom:${root.id}:${root.contentHash}:node:${rootNode.nodeKey}:${key}` })
  }
  const missingFeatureKeys = getSuperBomFeatures(model).filter((feature) => !projected.some((value) => value.featureKey === feature.key)).map((feature) => feature.key)
  const contentHash = documentHash({ rootId: root.id, rootContentHash: root.contentHash, targetVersionId: target.id, targetContentHash: target.contentHash, values: projected, missingFeatureKeys })
  return { rootId: root.id, rootContentHash: root.contentHash, targetVersionId: target.id, targetContentHash: target.contentHash, values: projected, missingFeatureKeys, contentHash }
}

/** Match within the stable Super BOM family. Version snapshots are audit data,
 * not admission requirements, and no per-PBOM compatibility record is needed. */
export async function familyReferenceValues(manager: EntityManager, scope: LifecycleScope, context: { familyId: string },
  specified?: { itemNumber: string; version?: string }) {
  const roots = await manager.getRepository(PbomRootEntity).find({
    where: activeFamilyPbomWhere(scope, context.familyId, specified),
    order: { itemNumber: 'ASC', version: 'DESC', id: 'ASC' }, take: 2001
  })
  const native = roots.length ? await manager.getRepository(PbomFeatureValueEntity).find({
    where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: In(roots.map((root) => root.id)) })
  }) : []
  return { roots, values: native.map((value) => ({ rootId: value.rootId, featureKey: value.featureKey,
    featureName: value.featureName, normalizedValue: value.normalizedValue, unit: value.unit, evidence: value.evidence })) }
}
