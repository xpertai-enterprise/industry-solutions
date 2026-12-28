import { createHash, randomUUID } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import { z } from 'zod/v3'
import type { LifecycleScope } from '../../../domain/types'
import { PbomImportRunEntity, PbomRootEntity } from '../../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { importPbomObjectPackage, pbomObjectPackageSchema } from './pbom-object-exchange'

export const pbomObjectBatchSchema = z.object({
  format: z.literal('pbom-object-features-batch'),
  schemaVersion: z.literal(1),
  packages: z.array(pbomObjectPackageSchema).min(1)
}).strict().superRefine((batch, ctx) => {
  const identities = new Set<string>()
  for (const [index, pkg] of batch.packages.entries()) {
    if (identities.has(pkg.root.rootExternalKey)) ctx.addIssue({ code: 'custom', path: ['packages', index, 'root', 'rootExternalKey'], message: `批次中存在重复 PBOM：${pkg.root.rootExternalKey}` })
    identities.add(pkg.root.rootExternalKey)
  }
  // A batch shares the existing single-package row budget.
  for (const [key, limit] of [['nodes', 40000], ['features', 100000], ['candidates', 100000]] as const) {
    if (batch.packages.reduce((total, pkg) => total + pkg[key].length, 0) > limit) {
      ctx.addIssue({ code: 'custom', path: ['packages'], message: `批次 ${key} 总数不能超过 ${limit}` })
    }
  }
})

export const importPbomObjectDataSchema = z.object({
  requestId: z.string().uuid(),
  targetSuperBomVersionId: z.string().uuid().optional(),
  package: z.union([pbomObjectPackageSchema, pbomObjectBatchSchema])
}).strict()

/** The caller owns the transaction so a failed product rolls back the whole batch. */
export async function importPbomObjectData(manager: EntityManager, scope: LifecycleScope, raw: z.infer<typeof importPbomObjectDataSchema>) {
  const input = importPbomObjectDataSchema.parse(raw)
  if (input.package.format === 'pbom-object-features') {
    return importPbomObjectPackage(manager, scope, {
      requestId: input.requestId,
      targetSuperBomVersionId: input.targetSuperBomVersionId,
      package: input.package
    })
  }
  const packages = input.package.packages
  const hash = createHash('sha256')
    .update(JSON.stringify(input.targetSuperBomVersionId ? { targetSuperBomVersionId: input.targetSuperBomVersionId, package: input.package } : input.package))
    .digest('hex')
  const scoped = scopedColumns(scope)
  const runs = manager.getRepository(PbomImportRunEntity)
  const roots = manager.getRepository(PbomRootEntity)
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${scoped.scopeKey}:pbom-package-batch:${input.requestId}`])
  const receipt = await runs.findOneBy(scopedWhere<PbomImportRunEntity>(scope, { id: input.requestId }))
  if (receipt) {
    if (receipt.sourceSystem !== 'object-feature-batch' || receipt.sourceRevision !== hash || receipt.status !== 'succeeded') throw new Error('导入请求标识已被使用，请重新选择数据包')
    const saved = await roots.findBy(scopedWhere<PbomRootEntity>(scope, { importBatchId: input.requestId }))
    const ordered = packages.map(pkg => saved.find(root => root.rootExternalKey === pkg.root.rootExternalKey))
    if (saved.length !== packages.length || ordered.some(root => !root)) throw new Error('批量导入回执不完整，请检查导入记录')
    return { roots: ordered as PbomRootEntity[], replayed: true }
  }
  // Lock shared identities in one order, even if two uploaded batches use different orders.
  for (const key of packages.map(pkg => pkg.root.rootExternalKey).sort()) {
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${scoped.scopeKey}:${key}`])
  }
  const saved: PbomRootEntity[] = []
  let replacedCount = 0
  for (const [index, pkg] of packages.entries()) {
    try {
      const childRequestId = randomUUID()
      const result = await importPbomObjectPackage(manager, scope, {
        requestId: childRequestId,
        targetSuperBomVersionId: input.targetSuperBomVersionId,
        package: pkg
      })
      result.root.importBatchId = input.requestId
      saved.push(await roots.save(result.root))
      const run = await runs.findOneByOrFail(scopedWhere<PbomImportRunEntity>(scope, { id: childRequestId }))
      replacedCount += run.replacedCount
    } catch (error) {
      throw new Error(`第 ${index + 1} 个产品「${pkg.root.name}」导入失败：${error instanceof Error ? error.message : '数据无效'}；本批次未保存`)
    }
  }
  await runs.save({ ...scoped, id: input.requestId, mode: 'upload', status: 'succeeded', sourceSystem: 'object-feature-batch',
    sourceRevision: hash, insertedCount: packages.reduce((sum, pkg) => sum + pkg.nodes.length + pkg.features.length + 1, 0),
    replacedCount, validationIssues: [], completedAt: new Date() })
  return { roots: saved, replayed: false }
}
