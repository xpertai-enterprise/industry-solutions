import { createHash } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import { z } from 'zod/v3'
import { getSuperBomFeatures, parseSuperBomModel } from '../../../domain/super-bom-model'
import { ownsPbomFeature, pbomNodeOwner, pbomFactKey } from '../../../domain/pbom-feature-ownership'
import type { LifecycleScope, JsonObject } from '../../../domain/types'
import { PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity, PbomNodeFeatureEntity, PbomFeatureCandidateEntity, PbomImportRunEntity, SuperBomVersionEntity } from '../../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { pbomFeatureBaseline } from './pbom-feature-workspace'
import { addPbomFeatureSchema, validateManualPbomValue } from './pbom-feature-maintenance'
const text = z.string(), optional = text.nullish().transform(v => v ?? undefined)
const evidence = z.record(z.unknown()).nullish().transform(v => v ?? undefined)
export const pbomObjectPackageSchema = z.object({
  format: z.literal('pbom-object-features'), schemaVersion: z.literal(2),
  binding: z.object({ versionId: z.string().uuid(), contentHash: z.string().min(1) }).strict(),
  root: z.object({ rootExternalKey: text.min(1).max(180), itemNumber: text.min(1).max(160), name: text.min(1).max(300), description: optional,
    version: text.min(1).max(80), productFamily: text.min(1).max(160), sourceType: z.enum(['upload', 'sync', 'agent']), sourceSystem: text.min(1).max(120), sourceRevision: optional,
    sourceFileName: optional, sourceFileHash: optional, worksheetName: optional }).strict(),
  nodes: z.array(z.object({ nodeKey: text.min(1).max(180), parentNodeKey: optional, level: z.number().int().nonnegative(), sortIndex: z.number().int(), itemNumber: text.min(1).max(160), name: text.min(1).max(300),
    quantity: z.number().positive(), unit: text.min(1).max(40), version: optional, referenceDesignator: optional, material: optional, dimension: optional, description: optional, remark: optional, attributes: z.record(z.unknown()) }).strict()).min(1).max(40000),
  features: z.array(z.object({ nodeKey: text.min(1).max(180).optional(), featureKey: text.min(1).max(160), featureName: text.min(1).max(240), value: addPbomFeatureSchema.shape.value.nullable(), unit: optional, valueSource: text.min(1).max(40), evidence }).strict()).max(100000),
  candidates: z.array(z.object({ nodeKey: text.max(180), featureKey: text.min(1).max(160), value: addPbomFeatureSchema.shape.value, unit: optional, evidence: z.record(z.unknown()), runId: z.string().uuid(), status: z.enum(['pending', 'accepted', 'rejected']) }).strict()).max(100000)
}).strict()
export const importPbomObjectPackageSchema = z.object({
  requestId: z.string().uuid(),
  targetSuperBomVersionId: z.string().uuid().optional(),
  package: pbomObjectPackageSchema
}).strict()
export async function exportPbomObjectPackage(manager: EntityManager, scope: LifecycleScope, rootId: string) {
  const root = await manager.getRepository(PbomRootEntity).findOneByOrFail(scopedWhere<PbomRootEntity>(scope, { id: rootId }))
  const b = await pbomFeatureBaseline(manager, scope, root)
  const { rootExternalKey, itemNumber, name, description, version, productFamily, sourceType, sourceSystem, sourceRevision, sourceFileName, sourceFileHash, worksheetName } = root
  const strip = (n: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map(k => [k, n[k]]))
  return pbomObjectPackageSchema.parse({ format: 'pbom-object-features', schemaVersion: 2, binding: { versionId: root.superBomVersionId, contentHash: root.superBomContentHash },
    root: { rootExternalKey, itemNumber, name, description, version, productFamily, sourceType, sourceSystem, sourceRevision, sourceFileName, sourceFileHash, worksheetName },
    nodes: b.nodes.map(n => strip({ ...n }, ['nodeKey','parentNodeKey','level','sortIndex','itemNumber','name','quantity','unit','version','referenceDesignator','material','dimension','description','remark','attributes'])),
    features: [...b.values, ...b.nodeValues].map(f => ({ ...strip({ ...f }, ['nodeKey','featureKey','featureName','unit','valueSource','evidence']), value: f.normalizedValue })),
    candidates: b.candidates.map(c => strip({ ...c }, ['nodeKey','featureKey','value','unit','evidence','runId','status'])) })
}
export async function importPbomObjectPackage(manager: EntityManager, scope: LifecycleScope, raw: z.infer<typeof importPbomObjectPackageSchema>) {
  const input = importPbomObjectPackageSchema.parse(raw), pkg = input.package
  const targetVersionId = input.targetSuperBomVersionId ?? pkg.binding.versionId
  const version = await manager.getRepository(SuperBomVersionEntity).findOneBy(scopedWhere<SuperBomVersionEntity>(scope, { id: targetVersionId }))
  if (!version || !version.contentHash || !['published', 'superseded'].includes(version.status)) {
    throw new Error(
      input.targetSuperBomVersionId
        ? '所选超级 BOM 版本不存在或未发布'
        : '当前组织未找到导入包原绑定的超级 BOM 版本，请选择要绑定的已发布超级 BOM 版本'
    )
  }
  const model = parseSuperBomModel(version.model), definitions = getSuperBomFeatures(model)
  const nodes = new Map(pkg.nodes.map(n => [n.nodeKey, n]))
  if (nodes.size !== pkg.nodes.length || pkg.nodes.filter(n => !n.parentNodeKey).length !== 1) throw new Error('PBOM 节点必须唯一且仅有一个根节点')
  for (const n of pkg.nodes) {
    let current: typeof n | undefined = n; let depth = -1; const seen = new Set<string>()
    while (current) {
      depth++
      if (seen.has(current.nodeKey)) throw new Error('PBOM 结构存在循环')
      seen.add(current.nodeKey)
      const parent: string | undefined = current.parentNodeKey
      if (parent && !nodes.has(parent)) throw new Error('PBOM 父节点不存在')
      current = parent ? nodes.get(parent) : undefined
    }
    if (depth !== n.level) throw new Error('PBOM 节点层级与结构不一致')
    const owner = pbomNodeOwner(n)
    if (owner.objectClassRef && !model.objectClasses.some(c => c.key === owner.objectClassRef)) throw new Error('PBOM 对象分类不属于绑定模型')
  }
  const seen = new Set<string>()
  const validate = (f: { nodeKey?: string; featureKey: string; value: unknown; unit?: string }) => {
    const d = definitions.find(d => d.key === f.featureKey), n = f.nodeKey ? nodes.get(f.nodeKey) : undefined
    if (!d || f.nodeKey && !n || !ownsPbomFeature(d, n ? pbomNodeOwner(n) : undefined, model)) throw new Error(`特征归属不匹配：${f.nodeKey || '整机'} / ${f.featureKey}`)
    if ((d.unit ?? '') !== (f.unit ?? '')) throw new Error(`特征单位与模型不一致：${f.featureKey}`)
    if (f.value !== null) validateManualPbomValue(d, addPbomFeatureSchema.shape.value.parse(f.value))
  }
  for (const f of pkg.features) { const key = pbomFactKey(f.nodeKey, f.featureKey); if (seen.has(key)) throw new Error('导入包中存在重复对象特征'); seen.add(key); validate(f) }
  for (const c of pkg.candidates) validate({ ...c, nodeKey: c.nodeKey || undefined })
  const roots = manager.getRepository(PbomRootEntity)
  // Serializes imports for one scoped external identity, including its first revision.
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${scopedColumns(scope).scopeKey}:${pkg.root.rootExternalKey}`])
  const hash = createHash('sha256')
    .update(JSON.stringify(input.targetSuperBomVersionId ? { targetSuperBomVersionId: input.targetSuperBomVersionId, package: pkg } : pkg))
    .digest('hex')
  const replay = await roots.findOneBy(scopedWhere<PbomRootEntity>(scope, { id: input.requestId }))
  if (replay) { if (replay.contentHash !== hash) throw new Error('导入请求标识已被使用'); return { root: replay, replayed: true } }
  const history = await roots.find({ where: scopedWhere<PbomRootEntity>(scope, { rootExternalKey: pkg.root.rootExternalKey }), lock: { mode: 'pessimistic_write' } })
  const root = await roots.save({ ...pkg.root, ...scopedColumns(scope), id: input.requestId, status: 'active', revision: Math.max(0, ...history.map(r => r.revision)) + 1,
    superBomFamilyId: version.familyId, superBomVersionId: version.id, superBomVersion: version.version, superBomContentHash: version.contentHash,
    nodeCount: pkg.nodes.length, featureCount: pkg.features.length, contentHash: hash, importBatchId: input.requestId, importedAt: new Date() })
  await manager.getRepository(PbomNodeEntity).save(pkg.nodes.map(n => ({ ...n, attributes: n.attributes as JsonObject, ...scopedColumns(scope), rootId: root.id })))
  const rootFacts = pkg.features.filter(f => !f.nodeKey).map(({ nodeKey, value, ...f }) => ({ ...f, normalizedValue: value, ...scopedColumns(scope), rootId: root.id }))
  const nodeFacts = pkg.features.filter(f => f.nodeKey).map(({ value, ...f }) => ({ ...f, normalizedValue: value, ...scopedColumns(scope), rootId: root.id }))
  if (rootFacts.length) await manager.getRepository(PbomFeatureValueEntity).save(rootFacts as PbomFeatureValueEntity[])
  if (nodeFacts.length) await manager.getRepository(PbomNodeFeatureEntity).save(nodeFacts as PbomNodeFeatureEntity[])
  if (pkg.candidates.length) await manager.getRepository(PbomFeatureCandidateEntity).save(pkg.candidates.map(c => ({ ...c, evidence: c.evidence as JsonObject, ...scopedColumns(scope), rootId: root.id })))
  for (const h of history.filter(h => h.status === 'active')) { h.status = 'inactive'; await roots.save(h) }
  await manager.getRepository(PbomImportRunEntity).save({ ...scopedColumns(scope), id: input.requestId, rootId: root.id, mode: 'upload', status: 'succeeded', sourceSystem: 'object-feature-package', insertedCount: pkg.nodes.length + pkg.features.length + 1,
    replacedCount: history.filter(h => h.status === 'inactive').length, validationIssues: [], completedAt: new Date() })
  return { root, replayed: false }
}
