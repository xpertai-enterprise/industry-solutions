import { semanticCategoryLabel } from '../../../domain/super-bom-labels'
import { createHash } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import { z } from 'zod/v3'
import { getSuperBomFeatures, parseSuperBomModel, evaluateSuperBomApplicability } from '../../../domain/super-bom-model'
import { ownsPbomFeature, pbomNodeOwner, pbomFactKey } from '../../../domain/pbom-feature-ownership'
import type { LifecycleScope, JsonObject } from '../../../domain/types'
import { PbomClassCandidateEntity, PbomFeatureCandidateEntity, PbomFeatureValueEntity, PbomImportRunEntity, PbomNodeEntity, PbomNodeFeatureEntity, PbomRootEntity, SuperBomVersionEntity } from '../../../infrastructure/entities'
import type { LifecycleScopedEntity } from '../../../infrastructure/entities/base.entity'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { addPbomFeatureSchema, validateManualPbomValue } from './pbom-feature-maintenance'
import { pbomFeatureReferences } from '../../../domain/pbom-feature-targets'
import { buildPbomExtractionPlan } from '../../../domain/pbom-extraction-plan'
import { applyComponentMapping, approvedRootEvidenceKeys, componentMappingWorkspace, currentMappingAttributes, pbomComponentMappingSchema } from '../../../domain/pbom-component-mapping'

export const savePbomFeatureWorkspaceSchema = z.object({
  rootId: z.string().uuid(), requestId: z.string().uuid(), expectedRevision: z.number().int().positive(), expectedContentHash: z.string().min(1).max(160),
  changes: z.array(z.object({ nodeKey: z.string().min(1).max(180).optional(), featureKey: z.string().min(1).max(160),
    value: addPbomFeatureSchema.shape.value.nullable(), candidateId: z.string().uuid().optional() }).strict()).max(2000),
  nodeClasses: z.array(z.object({ nodeKey: z.string().min(1).max(180), objectClassRef: z.string().max(160) }).strict()).max(2000).default([]),
  nodeMappings: z.array(pbomComponentMappingSchema).max(2000).optional(),
  rejectedCandidateIds: z.array(z.string().uuid()).max(2000).default([])
}).strict().refine(v => v.changes.length + v.nodeClasses.length + v.rejectedCandidateIds.length + (v.nodeMappings?.length ?? 0) > 0, '没有需要保存的修改')
export type SavePbomFeatureWorkspace = z.infer<typeof savePbomFeatureWorkspaceSchema>

export async function pbomFeatureBaseline(manager: EntityManager, scope: LifecycleScope, root: PbomRootEntity) {
  const [version, nodes, values, nodeValues, candidates] = await Promise.all([
    manager.getRepository(SuperBomVersionEntity).findOneBy(scopedWhere<SuperBomVersionEntity>(scope, { id: root.superBomVersionId })),
    manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId: root.id }), order: { sortIndex: 'ASC', nodeKey: 'ASC' } }),
    manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: root.id }) }),
    manager.getRepository(PbomNodeFeatureEntity).find({ where: scopedWhere<PbomNodeFeatureEntity>(scope, { rootId: root.id }) }),
    manager.getRepository(PbomFeatureCandidateEntity).find({ where: scopedWhere<PbomFeatureCandidateEntity>(scope, { rootId: root.id }), order: { createdAt: 'ASC' } })
  ])
  if (!version || !['published', 'superseded'].includes(version.status) || !version.contentHash || version.contentHash !== root.superBomContentHash) throw new Error('绑定的超级 BOM 版本不可用或内容已变化')
  let model: ReturnType<typeof parseSuperBomModel>
  try { model = parseSuperBomModel(version.model) } catch { throw new Error('此 PBOM 绑定旧格式超级 BOM，请先转换模型并重新绑定版本') }
  for (const node of nodes) node.attributes = currentMappingAttributes(node.attributes, root.superBomContentHash)
  return { model, version, nodes, values, nodeValues, candidates, definitions: getSuperBomFeatures(model) }
}
export async function pbomFeatureWorkspace(manager: EntityManager, scope: LifecycleScope, root: PbomRootEntity) {
  const b = await pbomFeatureBaseline(manager, scope, root)
  const classCandidates = await manager.getRepository(PbomClassCandidateEntity).findBy(scopedWhere<PbomClassCandidateEntity>(scope, { rootId: root.id, status: 'pending' }))
  // A definition too large for extraction must not disable manual maintenance of the workspace.
  let extractionPlan: ReturnType<typeof buildPbomExtractionPlan>['summary'] | { error: string }
  try { extractionPlan = buildPbomExtractionPlan({ root, model: b.model, nodes: b.nodes, values: [...b.values, ...b.nodeValues], candidates: b.candidates }).summary }
  catch (error) { extractionPlan = { error: error instanceof Error ? error.message : '无法生成提取清单，请检查超级 BOM 特征定义' } }
  return { definitions: b.definitions.map(f => ({ ...f, categoryName: semanticCategoryLabel(f.categoryKey) !== f.categoryKey ? semanticCategoryLabel(f.categoryKey) : b.model.requirementCategories.find(c => c.code === f.categoryKey)?.name || (/[^\x00-\x7F]/.test(f.categoryKey) ? f.categoryKey : '其他特征') })), objectClasses: b.model.objectClasses, componentRoles: b.model.componentRoles,
    extractionRules: b.model.featureBindings, requirementCategories: b.model.requirementCategories, modelStatus: b.version.status,
    nodeFeatureKeys: b.nodes.map(node => ({ nodeKey: node.nodeKey, featureKeys: b.definitions.filter(f => ownsPbomFeature(f, pbomNodeOwner(node), b.model)).map(f => f.key) })),
    proposedNodeFeatureKeys: classCandidates.map(c => {
      const node = b.nodes.find(n => n.nodeKey === c.nodeKey)
      return { nodeKey: c.nodeKey, featureKeys: node ? b.definitions.filter(f => ownsPbomFeature(f, { ...pbomNodeOwner(node), objectClassRef: c.objectClassRef }, b.model)).map(f => f.key) : [] }
    }),
    featureReferences: pbomFeatureReferences(b.model, b.nodes, [...b.values, ...b.nodeValues]),
    componentMapping: componentMappingWorkspace(b.model, b.nodes, root.superBomContentHash),
    extractionPlan,
    classCandidates, candidates: b.candidates, modelReady: true }
}

/** One transaction, one immutable revision; facts are scoped to an actual occurrence. */
export async function savePbomFeatureWorkspace(manager: EntityManager, scope: LifecycleScope, raw: SavePbomFeatureWorkspace) {
  const input = savePbomFeatureWorkspaceSchema.parse(raw)
  const roots = manager.getRepository(PbomRootEntity)
  const source = await roots.findOne({ where: scopedWhere<PbomRootEntity>(scope, { id: input.rootId }), lock: { mode: 'pessimistic_write' } })
  if (!source) throw new Error('标准 PBOM 不存在')
  const contentHash = createHash('sha256').update(JSON.stringify({ base: source.contentHash, input })).digest('hex')
  const replay = await roots.findOneBy(scopedWhere<PbomRootEntity>(scope, { id: input.requestId }))
  if (replay) {
    if (replay.contentHash !== contentHash || replay.rootExternalKey !== source.rootExternalKey) throw new Error('保存请求标识已被使用')
    return { root: replay, previousRootId: source.id, replayed: true }
  }
  if (source.status !== 'active' || source.revision !== input.expectedRevision || source.contentHash !== input.expectedContentHash) throw new Error('PBOM 修订已变化，请刷新后重新编辑；本次修改未写入')
  const b = await pbomFeatureBaseline(manager, scope, source)
  const classCandidates = await manager.getRepository(PbomClassCandidateEntity).findBy(scopedWhere<PbomClassCandidateEntity>(scope, { rootId: source.id }))
  const nodeMap = new Map(b.nodes.map(n => [n.nodeKey, n]))
  const seenMappings = new Set<string>()
  for (const item of input.nodeMappings ?? []) {
    const node = nodeMap.get(item.nodeKey)
    if (!node || seenMappings.has(item.nodeKey)) throw new Error('组件不存在或重复提交映射')
    seenMappings.add(item.nodeKey)
    node.attributes = applyComponentMapping(b.model, node, item, source.superBomContentHash, new Date().toISOString())
    const classEdit = input.nodeClasses.find(c => c.nodeKey === item.nodeKey)
    if (classEdit && classEdit.objectClassRef !== node.attributes['objectClassRef']) throw new Error('组件映射与对象分类不一致，请分开确认')
  }
  const seenClasses = new Set<string>()
  for (const item of input.nodeClasses) {
    const n = nodeMap.get(item.nodeKey)
    if (!n || seenClasses.has(item.nodeKey)) throw new Error('对象不存在或重复提交分类')
    seenClasses.add(item.nodeKey)
    if (item.objectClassRef && !b.model.objectClasses.some(c => c.key === item.objectClassRef)) throw new Error('对象分类不属于当前超级 BOM')
    const mapped = b.model.nodes.find(t => t.nodeKey === n.attributes['superBomNodeKey'])
    if (mapped?.objectClassRef && mapped.objectClassRef !== item.objectClassRef) throw new Error('分类与已保存的组件对应关系不一致，请先修改对应关系')
    n.attributes = { ...n.attributes, objectClassRef: item.objectClassRef }
    for (const c of classCandidates.filter(c => c.nodeKey === n.nodeKey && c.status === 'pending')) {
      c.status = c.objectClassRef === item.objectClassRef ? 'accepted' : 'rejected'
      if (c.status === 'accepted') n.attributes['classificationEvidence'] = { ...c.evidence, runId: c.runId, candidateId: c.id, reviewedAt: new Date().toISOString() }
    }
  }
  // Do not carry a pending routed candidate into a revision that revoked its evidence route.
  for (const candidate of b.candidates.filter(c => c.status === 'pending' && !c.nodeKey)) {
    const sourceKeys = [candidate.evidence['sourceNodeKey'], ...(Array.isArray(candidate.evidence['supportingEvidence']) ? candidate.evidence['supportingEvidence'].flatMap(e => e && typeof e === 'object' && !Array.isArray(e) ? [e['sourceNodeKey']] : []) : [])]
      .filter((key): key is string => typeof key === 'string' && !!key)
    if (sourceKeys.some(key => { const n = nodeMap.get(key); return !n || !approvedRootEvidenceKeys(b.model, n, source.superBomContentHash).includes(candidate.featureKey) })) candidate.status = 'rejected'
  }
  const facts = new Map<string, { nodeKey?: string; featureKey: string; featureName: string; normalizedValue: unknown; unit?: string; valueSource: string; evidence?: unknown }>([
    ...b.values.map(v => [pbomFactKey(undefined, v.featureKey), copyPbomData(v)] as const),
    ...b.nodeValues.map(v => [pbomFactKey(v.nodeKey, v.featureKey), copyPbomData(v)] as const)
  ])
  const seen = new Set<string>()
  for (const item of input.changes) {
    const identity = pbomFactKey(item.nodeKey, item.featureKey)
    if (seen.has(identity)) throw new Error('同一对象的特征不能重复提交')
    seen.add(identity)
    const f = b.definitions.find(f => f.key === item.featureKey), n = item.nodeKey ? nodeMap.get(item.nodeKey) : undefined
    if (!f || (item.nodeKey && !n) || !ownsPbomFeature(f, n ? pbomNodeOwner(n) : undefined, b.model)) throw new Error('特征定义与本节点对象归属不匹配')
    if (item.value === null) {
      if (f.required || item.candidateId) throw new Error('必填特征不能删除，候选值不能作为删除操作')
      facts.delete(identity); continue
    }
    const { value } = validateManualPbomValue(f, item.value)
    const candidate = item.candidateId ? b.candidates.find(c => c.id === item.candidateId) : undefined
    if (item.candidateId && (!candidate || candidate.status !== 'pending' || candidate.nodeKey !== (item.nodeKey ?? '') || candidate.featureKey !== item.featureKey || JSON.stringify(candidate.value) !== JSON.stringify(value))) throw new Error('候选值或对象已变化，请重新复核')
    if (candidate) candidate.status = 'accepted'
    facts.set(identity, { ...(item.nodeKey ? { nodeKey: item.nodeKey } : {}), featureKey: f.key, featureName: f.name,
      normalizedValue: value, unit: f.unit, valueSource: candidate ? 'agent:reviewed' : 'manual',
      evidence: candidate ? { ...candidate.evidence, candidateId: candidate.id, reviewedAt: new Date().toISOString() } : undefined })
  }
  for (const id of input.rejectedCandidateIds) {
    const c = b.candidates.find(c => c.id === id)
    if (!c || c.status !== 'pending') throw new Error('候选记录不存在或已处理')
    c.status = 'rejected'
  }
  // Classification edits must not silently orphan existing values.
  for (const f of facts.values()) {
    const d = b.definitions.find(d => d.key === f.featureKey), n = f.nodeKey ? nodeMap.get(f.nodeKey) : undefined
    if (!d || (f.nodeKey && !n) || !ownsPbomFeature(d, n ? pbomNodeOwner(n) : undefined, b.model)) throw new Error('分类变更会使已有特征失去归属，请先处理相关取值')
  }
  for (const change of input.changes.filter(c => c.value !== null)) {
    const definition = b.definitions.find(f => f.key === change.featureKey)!
    const context: Record<string, string | number | boolean | null> = {}
    for (const fact of facts.values()) if (!fact.nodeKey || fact.nodeKey === change.nodeKey) {
      const value = fact.normalizedValue
      if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') context[fact.featureKey] = value
    }
    if (evaluateSuperBomApplicability(definition.applicability, context) !== 'applicable') throw new Error('特征适用条件未满足或依赖值缺失，请先补齐条件')
  }
  const history = await roots.find({ where: scopedWhere<PbomRootEntity>(scope, { rootExternalKey: source.rootExternalKey }) })
  const rootId = input.requestId
  const root = await roots.save({ ...copyPbomData(source), ...scopedColumns(scope), id: rootId,
    revision: Math.max(source.revision, ...history.map(r => r.revision)) + 1, featureCount: facts.size, contentHash, importBatchId: input.requestId })
  if (b.nodes.length) await manager.getRepository(PbomNodeEntity).save(b.nodes.map(n => ({ ...copyPbomData(n), ...scopedColumns(scope), rootId })))
  const all = [...facts.values()].map(f => ({ ...f, ...scopedColumns(scope), rootId }))
  const rootFacts = all.filter(f => !f.nodeKey).map(({ nodeKey, ...f }) => f)
  const nodeFacts = all.filter(f => f.nodeKey)
  // The two repositories have distinct evidence schemas at their historical boundaries; JSON is preserved verbatim.
  if (rootFacts.length) await manager.getRepository(PbomFeatureValueEntity).save(rootFacts as PbomFeatureValueEntity[])
  if (nodeFacts.length) await manager.getRepository(PbomNodeFeatureEntity).save(nodeFacts as PbomNodeFeatureEntity[])
  if (b.candidates.length) await manager.getRepository(PbomFeatureCandidateEntity).save(b.candidates.map(c => ({ ...copyPbomData(c), ...scopedColumns(scope), rootId })))
  if (classCandidates.length) await manager.getRepository(PbomClassCandidateEntity).save(classCandidates.map(c => ({ ...copyPbomData(c), ...scopedColumns(scope), rootId })))
  source.status = 'inactive'; await roots.save(source)
  await manager.getRepository(PbomImportRunEntity).save({ ...scopedColumns(scope), id: input.requestId, mode: source.sourceType,
    status: 'succeeded', rootId, sourceSystem: 'object-feature-editor', sourceRevision: source.id,
    insertedCount: b.nodes.length + facts.size + 1, replacedCount: 1, validationIssues: [], completedAt: new Date() })
  return { root, previousRootId: source.id, replayed: false }
}
export function copyPbomData<T extends LifecycleScopedEntity>(entity: T) {
  const { id, createdAt, updatedAt, tenantId, organizationId, scopeKey, createdById, xpertId, conversationId, ...data } = entity
  return data
}
