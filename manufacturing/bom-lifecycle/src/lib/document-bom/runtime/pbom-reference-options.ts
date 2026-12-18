import { ILike, type EntityManager } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { PbomRootEntity } from '../../infrastructure/entities'

export async function pbomReferenceOptions(manager: EntityManager, scope: LifecycleScope, input: { search?: string; itemNumber?: string; familyId?: string }) {
  const base = { status: 'active' as const, ...(input.familyId ? { superBomFamilyId: input.familyId } : {}) }
  const search = input.search?.trim().slice(0, 80)
  const rows = await manager.getRepository(PbomRootEntity).find({
    where: input.itemNumber ? scopedWhere<PbomRootEntity>(scope, { ...base, itemNumber: input.itemNumber })
      : search ? [scopedWhere<PbomRootEntity>(scope, { ...base, itemNumber: ILike(`%${search}%`) }), scopedWhere<PbomRootEntity>(scope, { ...base, name: ILike(`%${search}%`) })]
        : scopedWhere<PbomRootEntity>(scope, base),
    select: ['itemNumber', 'name', 'version', 'revision', 'productFamily'],
    order: { itemNumber: 'ASC', revision: 'DESC' },
    ...(input.itemNumber ? {} : { take: 200 })
  })
  const values = new Map<string, { value: string; label: string; description: string; versions: string[] }>()
  for (const row of rows) {
    const item = values.get(row.itemNumber) ?? { value: row.itemNumber, label: `${row.itemNumber} · ${row.name}`, description: row.productFamily, versions: [] }
    if (!item.versions.includes(row.version)) item.versions.push(row.version)
    values.set(row.itemNumber, item)
  }
  return [...values.values()]
}
