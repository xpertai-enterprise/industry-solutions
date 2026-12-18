import { validateSuperBomValueConstraints } from '../../../domain/super-bom-characteristics'
import { getSuperBomFeatures } from '../../../domain/super-bom-model'
import { copyNodeFeatures } from './pbom-document/copy-node-features'
import { createHash, randomUUID } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import { z } from 'zod/v3'
import { parseSuperBomModel, type SuperBomFeature } from '../../../domain/super-bom-model'
import type { LifecycleScope } from '../../../domain/types'
import { PbomFeatureCandidateEntity, PbomFeatureValueEntity, PbomImportRunEntity, PbomNodeEntity, PbomRootEntity, SuperBomVersionEntity } from '../../../infrastructure/entities'
import type { LifecycleScopedEntity } from '../../../infrastructure/entities/base.entity'
import { scopedColumns, scopedWhere } from '../../core/scope'

export const addPbomFeatureSchema = z.object({
  rootId: z.string().uuid(),
  expectedRevision: z.number().int().positive(),
  featureKey: z.string().trim().min(1).max(160),
  value: z.union([z.string().trim().min(1).max(8000), z.number().finite(), z.boolean(), z.array(z.string().trim().min(1).max(1000)).min(1).max(100)])
}).strict()
export type AddPbomFeatureInput = z.infer<typeof addPbomFeatureSchema>

export function selectablePbomFeature(feature: SuperBomFeature) {
  return {
    key: feature.key, name: feature.name, valueType: feature.valueType, unit: feature.unit ?? '',
    options: feature.options.filter(option => option['active'] !== false).flatMap(option => {
      const value = option['value'] ?? option['code']
      return typeof value === 'string' && value.trim() ? [{ value, label: typeof option['label'] === 'string' ? option['label'] : value }] : []
    })
  }
}

export async function unusedPbomFeatures(manager: EntityManager, scope: LifecycleScope, rootId: string) {
  const root = await manager.getRepository(PbomRootEntity).findOne({ where: scopedWhere<PbomRootEntity>(scope, { id: rootId }) })
  if (!root) throw new Error('标准 PBOM 不存在')
  const [version, values] = await Promise.all([
    boundPbomVersion(manager, scope, root.superBomVersionId),
    manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId }) })
  ])
  const used = new Set(values.map(value => value.featureKey))
  return { rootId, revision: root.revision, items: root.status === 'active' ? getSuperBomFeatures(parseSuperBomModel(version.model)).filter(feature => feature.ownerKind === 'root' && !used.has(feature.key)).map(selectablePbomFeature) : [] }
}

/** Add one fact to a new revision. Existing PBOM and Case snapshots remain immutable. */
export async function addPbomFeature(manager: EntityManager, scope: LifecycleScope, input: AddPbomFeatureInput) {
  input = addPbomFeatureSchema.parse(input)
  const roots = manager.getRepository(PbomRootEntity)
  const source = await roots.findOne({ where: scopedWhere<PbomRootEntity>(scope, { id: input.rootId }), lock: { mode: 'pessimistic_write' } })
  if (!source) throw new Error('标准 PBOM 不存在')
  if (source.status !== 'active' || source.revision !== input.expectedRevision) throw new Error('PBOM 修订已变化或已停用，请刷新后重新添加')
  const [version, nodes, values, history] = await Promise.all([
    boundPbomVersion(manager, scope, source.superBomVersionId),
    manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId: source.id }), order: { sortIndex: 'ASC', nodeKey: 'ASC' } }),
    manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: source.id }), order: { featureKey: 'ASC' } }),
    roots.find({ where: scopedWhere<PbomRootEntity>(scope, { rootExternalKey: source.rootExternalKey }), order: { revision: 'DESC' } })
  ])
  const definition = getSuperBomFeatures(parseSuperBomModel(version.model)).find(feature => feature.key === input.featureKey)
  if (!definition || definition.ownerKind !== 'root') throw new Error('请选择当前 PBOM 关联的超级 BOM 中定义的特征')
  if (values.some(value => value.featureKey === definition.key)) throw new Error('此特征已在当前 PBOM 中使用，请刷新列表')
  const { value, customOption } = validateManualPbomValue(definition, input.value)
  const feature = { featureKey: definition.key, featureName: definition.name, normalizedValue: value, unit: definition.unit, valueSource: 'manual' }
  const rootId = randomUUID()
  const nodeCopies = nodes.map(node => ({ ...copyData(node), ...scopedColumns(scope), rootId }))
  const featureCopies = [...values.map(item => ({ ...copyData(item), ...scopedColumns(scope), rootId })), { ...feature, ...scopedColumns(scope), rootId }]
  // The previous content hash covers the complete immutable baseline; the new fact extends it.
  const contentHash = createHash('sha256').update(JSON.stringify({ base: source.contentHash, feature })).digest('hex')
  const root = await roots.save({ ...copyData(source), ...scopedColumns(scope), id: rootId,
    revision: Math.max(source.revision, ...history.map(item => item.revision)) + 1,
    contentHash, featureCount: featureCopies.length, nodeCount: nodeCopies.length, importBatchId: randomUUID() })
  const componentCount = await copyNodeFeatures(manager, scope, source.id, rootId)
  if (componentCount) { root.featureCount += componentCount; await roots.save(root) }
  const candidateRepository = manager.getRepository(PbomFeatureCandidateEntity)
  const candidates = await candidateRepository.findBy(scopedWhere<PbomFeatureCandidateEntity>(scope, { rootId: source.id }))
  if (candidates.length) await candidateRepository.save(candidates.map(c => ({ ...copyData(c), ...scopedColumns(scope), rootId })))
  await manager.getRepository(PbomNodeEntity).save(nodeCopies)
  await manager.getRepository(PbomFeatureValueEntity).save(featureCopies)
  source.status = 'inactive'
  await roots.save(source)
  await manager.getRepository(PbomImportRunEntity).save({
    ...scopedColumns(scope), mode: source.sourceType, status: 'succeeded', rootId, sourceSystem: 'manual-feature',
    sourceRevision: source.id, insertedCount: nodeCopies.length + featureCopies.length + 1, replacedCount: 1,
    validationIssues: customOption ? [{ code: 'pbom_feature_option_custom', severity: 'warning', target: definition.key, message: '已保留人工填写的枚举外值' }] : [], completedAt: new Date()
  })
  return { root, previousRootId: source.id, feature, customOption }
}

export function validateManualPbomValue(feature: SuperBomFeature, value: AddPbomFeatureInput['value']) {
  const valid = feature.valueType === 'number' ? typeof value === 'number' && Number.isFinite(value)
    : feature.valueType === 'boolean' ? typeof value === 'boolean'
    : feature.valueType === 'multi_enum' ? Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string' && item.trim())
    : typeof value === 'string' && Boolean(value.trim())
  if (!valid) throw new Error('值类型不正确，请按特征类型填写；多选特征需提交值列表')
  const options = selectablePbomFeature(feature).options
  const normalize = (text: string) => options.find(option => option.value === text.trim() || option.label === text.trim())?.value ?? text.trim()
  const normalized = Array.isArray(value) ? [...new Set(value.map(normalize))] : typeof value === 'string' ? normalize(value) : value
  validateSuperBomValueConstraints(feature, normalized)
  const members = Array.isArray(normalized) ? normalized : [normalized]
  const customOption = ['enum', 'multi_enum'].includes(feature.valueType) && members.some(member => !options.some(option => option.value === member))
  return { value: normalized, customOption }
}

async function boundPbomVersion(manager: EntityManager, scope: LifecycleScope, versionId: string) {
  const version = await manager.getRepository(SuperBomVersionEntity).findOne({ where: scopedWhere<SuperBomVersionEntity>(scope, { id: versionId }) })
  // Existing PBOMs keep their immutable model binding after a newer version is published.
  if (!version?.contentHash || !['published', 'superseded'].includes(version.status)) throw new Error('关联的已发布超级 BOM 不可用')
  return version
}

function copyData<T extends LifecycleScopedEntity>(entity: T) {
  const { id, createdAt, updatedAt, tenantId, organizationId, scopeKey, createdById, xpertId, conversationId, ...data } = entity
  return data
}
