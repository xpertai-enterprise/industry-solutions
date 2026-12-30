import { PbomNodeFeatureEntity, PbomDocumentImportEntity, PbomDocumentDraftEntity } from '../../../infrastructure/entities/pbom-document.entities'
import { pbomExecutionMetrics } from './pbom-execution-metrics'
import { In, type EntityManager } from 'typeorm'
import { buildPbomOverview, type OverviewDefinition, type OverviewFilter, type OverviewValue } from '../../../domain/pbom-overview'
import { getSuperBomFeatures, parseSuperBomModel } from '../../../domain/super-bom-model'
import type { LifecycleScope } from '../../../domain/types'
import { PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity, SuperBomVersionEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'
import { pbomFeatureTargets, pbomValueContext } from '../../../domain/pbom-feature-targets'
import { evaluateSuperBomApplicability } from '../../../domain/super-bom-model'

export async function loadPbomOverview(manager: EntityManager, scope: LifecycleScope, filter: OverviewFilter, rootIds?: string[]) {
  const roots = await manager.getRepository(PbomRootEntity).find({
    where: scopedWhere<PbomRootEntity>(scope, { status: 'active', ...(rootIds ? { id: In(rootIds) } : {}) }),
    select: ['id', 'name', 'itemNumber', 'productFamily', 'sourceSystem', 'superBomVersionId', 'status', 'rootExternalKey']
  })
  const assessedRoots = roots.map(root => ({ ...root, definitionKey: root.id }))
  const selected = assessedRoots.filter(root => (!filter.sourceSystem || root.sourceSystem === filter.sourceSystem) && (!filter.productFamily || root.productFamily === filter.productFamily))
  const definitions = new Map<string, OverviewDefinition[]>()
  const values: OverviewValue[] = []
  // Bound IN clauses and select only coverage facts, not BOM structure/large document payloads.
  for (let start = 0; start < selected.length; start += 1000) {
    const batch = selected.slice(start, start + 1000)
    const versionIds = [...new Set(batch.map(root => root.superBomVersionId))].filter(id => !definitions.has(id))
    const [facts, versions, nodes, nodeFacts] = await Promise.all([
      manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: In(batch.map(root => root.id)) }), select: ['rootId', 'featureKey', 'normalizedValue', 'valueSource'] }),
      versionIds.length ? manager.getRepository(SuperBomVersionEntity).find({ where: scopedWhere<SuperBomVersionEntity>(scope, { id: In(versionIds) }), select: ['id', 'model'] }) : [],
      manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId: In(batch.map(root => root.id)) }), select: ['rootId', 'nodeKey', 'level', 'attributes'] }),
      manager.getRepository(PbomNodeFeatureEntity).find({ where: scopedWhere<PbomNodeFeatureEntity>(scope, { rootId: In(batch.map(root => root.id)) }), select: ['rootId', 'nodeKey', 'featureKey', 'normalizedValue', 'valueSource'] })
    ])
    values.push(...facts)
    for (const version of versions) {
      for (const root of batch.filter(r => r.superBomVersionId === version.id)) {
        try {
          const model = parseSuperBomModel(version.model), own: OverviewDefinition[] = []
          const localNodes = nodes.filter(n => n.rootId === root.id), localValues = [...facts, ...nodeFacts].filter(f => f.rootId === root.id)
          const targets = pbomFeatureTargets(model, localNodes)
          // Unmapped assignments remain unassessed, never fabricated as missing component facts.
          for (const feature of getSuperBomFeatures(model).filter(f => !targets.some(t => t.definition.key === f.key))) {
            own.push({ key: feature.key, name: feature.name, assessed: false })
          }
          if (model.featureAssignments.some(f => f.ownerKind === 'object_class') && localNodes.some(n => n.level !== 0 && !n.attributes?.['objectClassRef'])) {
            own.push({ key: JSON.stringify(['unclassified', root.id, 'objects']), name: '对象分类待确认', assessed: false })
          }
          for (const { definition: feature, nodeKey } of targets) {
            const applicability = evaluateSuperBomApplicability(feature.applicability, pbomValueContext(localValues, nodeKey))
            if (applicability === 'inapplicable') continue
            own.push({ key: nodeKey ? JSON.stringify([nodeKey, feature.key]) : feature.key, name: nodeKey ? `${nodeKey} · ${feature.name}` : feature.name,
              ...(applicability !== 'applicable' ? { assessed: false } : {}) })
          }
          definitions.set(root.id,own)
        } catch { definitions.set(root.id,[]) }
      }
    }
    values.push(...nodeFacts.map(f => ({...f,featureKey:JSON.stringify([f.nodeKey,f.featureKey])})))
  }
  const imports = rootIds ? [] : await manager.getRepository(PbomDocumentImportEntity).find({where:scopedWhere<PbomDocumentImportEntity>(scope,{}),select:['id','status']})
  let included = imports
  if (!rootIds && (filter.productFamily || filter.sourceSystem)) {
    const drafts = await manager.getRepository(PbomDocumentDraftEntity).find({where:scopedWhere<PbomDocumentDraftEntity>(scope,{}),select:['importId','rootExternalKey']})
    const lineages = new Set(selected.map(r=>r.rootExternalKey)), ids = new Set(drafts.filter(d=>lineages.has(d.rootExternalKey)).map(d=>d.importId))
    included = imports.filter(run=>ids.has(run.id))
  }
  const documentImports = {total:included.length,processing:0,draft:0,blocked:0,completed:0,failed:0}
  for (const run of included) documentImports[run.status]++

  return { ...buildPbomOverview(assessedRoots, values, definitions, filter), executions: await pbomExecutionMetrics(manager, scope, selected), documentImports }
}
