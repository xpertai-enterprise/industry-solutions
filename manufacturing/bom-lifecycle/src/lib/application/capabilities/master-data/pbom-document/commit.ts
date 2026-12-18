import { getSuperBomFeatures } from '../../../../domain/super-bom-model'
import type { EntityManager } from 'typeorm'
import {
  PbomRootEntity,
  PbomNodeEntity,
  PbomFeatureValueEntity,
  SuperBomVersionEntity,
  SuperBomFamilyEntity
} from '../../../../infrastructure/entities'
import {
  PbomDocumentImportEntity,
  PbomDocumentDraftEntity,
  PbomNodeFeatureEntity
} from '../../../../infrastructure/entities/pbom-document.entities'
import { parseSuperBomModel } from '../../../../domain/super-bom-model'
import type { LifecycleScope, JsonObject } from '../../../../domain/types'
import { scopedColumns, scopedWhere } from '../../../core/scope'
import { digest } from './source'
import { nodeLevel } from './validation'
export async function commitImport(
  manager: EntityManager,
  scope: LifecycleScope,
  draft: PbomDocumentDraftEntity,
  run: PbomDocumentImportEntity
) {
  // All document imports of one material serialize, including first revision creation.
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `${run.scopeKey}:pbom:${draft.itemNumber}`
  ])
  const version = await manager.getRepository(SuperBomVersionEntity).findOneOrFail({
    where: scopedWhere<SuperBomVersionEntity>(scope, { id: draft.superBomVersionId }),
    lock: { mode: 'pessimistic_read' }
  })
  if (version.status !== 'published' || version.contentHash !== draft.superBomHash)
    throw new Error('超级 BOM 已变化，未创建正式修订')
  const family = await manager
    .getRepository(SuperBomFamilyEntity)
    .findOneByOrFail(scopedWhere<SuperBomFamilyEntity>(scope, { id: version.familyId, status: 'active' }))
  const roots = manager.getRepository(PbomRootEntity)
  const history = await roots.find({
    where: scopedWhere<PbomRootEntity>(scope, { rootExternalKey: draft.rootExternalKey }),
    order: { revision: 'DESC' },
    lock: { mode: 'pessimistic_write' }
  })
  const base = draft.baseRootId ? history.find((r) => r.id === draft.baseRootId) : undefined
  if (
    draft.baseRootId &&
    (!base || base.status !== 'active' || base.revision !== draft.baseRevision || base.contentHash !== draft.baseHash)
  )
    throw new Error('基础修订已变化，原版本保持启用')
  if (!base && (await roots.existsBy(scopedWhere<PbomRootEntity>(scope, { itemNumber: draft.itemNumber }))))
    throw new Error('该物料已被创建，请基于现有修订更新')
  const model = parseSuperBomModel(version.model),
    top = draft.nodes.find((n) => !n.parentNodeKey)!
  const root = await roots.save(
    roots.create({
      ...scopedColumns(scope),
      rootExternalKey: draft.rootExternalKey,
      itemNumber: draft.itemNumber,
      name: draft.name,
      description: top.description,
      version: draft.sourceRevision,
      revision: (history[0]?.revision ?? 0) + 1,
      productFamily: family.code,
      status: 'active',
      sourceType: 'agent',
      sourceSystem: 'agent:document',
      sourceRevision: draft.sourceRevision,
      superBomFamilyId: family.id,
      superBomVersionId: version.id,
      superBomVersion: version.version,
      superBomContentHash: version.contentHash,
      sourceFileName: run.sources
        .map((s) => s.name)
        .join('; ')
        .slice(0, 300),
      sourceFileHash: digest(run.sources.map((s) => s.hash)),
      importBatchId: run.id,
      nodeCount: draft.nodes.length,
      featureCount: draft.features.length,
      contentHash: digest({ model: draft.superBomHash, nodes: draft.nodes, features: draft.features }),
      importedAt: new Date()
    })
  )
  const nodeRepo = manager.getRepository(PbomNodeEntity)
  for (let start = 0; start < draft.nodes.length; start += 100) {
    await nodeRepo.save(
      draft.nodes.slice(start, start + 100).map((n, index) => {
        const attributes: JsonObject = { ...n.attributes }
        for (const key of ['superBomNodeKey', 'componentRole', 'structureNodeType', 'objectClassRef', 'materialRef'] as const)
          if (n[key]) attributes[key] = n[key]
        if (n.evidence) attributes['documentEvidence'] = { ...n.evidence, importId: run.id }
        return nodeRepo.create({
          ...scopedColumns(scope),
          rootId: root.id,
          nodeKey: n.nodeKey,
          parentNodeKey: n.parentNodeKey,
          level: nodeLevel(n, draft.nodes),
          sortIndex: start + index,
          itemNumber: n.itemNumber,
          name: n.name,
          quantity: n.quantity,
          unit: n.unit,
          version: n.version,
          description: n.description,
          material: n.material,
          dimension: n.dimension,
          referenceDesignator: n.referenceDesignator,
          remark: n.remark,
          attributes
        })
      })
    )
  }
  const oldRootFacts = base
    ? await manager
        .getRepository(PbomFeatureValueEntity)
        .findBy(scopedWhere<PbomFeatureValueEntity>(scope, { rootId: base.id }))
    : []
  const oldNodeFacts = base
    ? await manager
        .getRepository(PbomNodeFeatureEntity)
        .findBy(scopedWhere<PbomNodeFeatureEntity>(scope, { rootId: base.id }))
    : []
  for (const f of draft.features) {
    const def = getSuperBomFeatures(model).find((d) => d.key === f.featureKey)!
    if (f.nodeKey) {
      const prior = oldNodeFacts.find((x) => x.nodeKey === f.nodeKey && x.featureKey === f.featureKey)
      await manager.getRepository(PbomNodeFeatureEntity).save({
        ...scopedColumns(scope),
        rootId: root.id,
        nodeKey: f.nodeKey,
        featureKey: def.key,
        featureName: def.name,
        normalizedValue: f.value,
        unit: def.unit,
        valueSource: f.evidence ? 'agent:extraction' : (prior?.valueSource ?? 'imported'),
        evidence: f.evidence ? { ...f.evidence, importId: run.id } : prior?.evidence
      })
    } else {
      const prior = oldRootFacts.find((x) => x.featureKey === f.featureKey)
      await manager.getRepository(PbomFeatureValueEntity).save({
        ...scopedColumns(scope),
        rootId: root.id,
        featureKey: def.key,
        featureName: def.name,
        normalizedValue: f.value,
        unit: def.unit,
        valueSource: f.evidence ? 'agent:extraction' : (prior?.valueSource ?? 'imported'),
        evidence: f.evidence
          ? {
              runId: run.id,
              sourceRootId: base?.id ?? root.id,
              sourceId: `document:${f.evidence.sourceId}:${f.evidence.chunkId}`,
              quote: f.evidence.quote,
              rationale: f.evidence.rationale,
              extractedAt: new Date().toISOString()
            }
          : prior?.evidence
      })
    }
  }
  if (base) {
    base.status = 'inactive'
    await roots.save(base)
  }
  return root
}
