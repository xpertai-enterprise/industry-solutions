import { ILike, In, type EntityManager } from 'typeorm'
import type { LifecycleScope } from '../../domain/types'
import { scopedWhere } from '../../application/core/scope'
import { SuperBomFamilyEntity, SuperBomVersionEntity, PbomRootEntity, PbomNodeEntity, TechnicalBomLineEntity } from '../../infrastructure/entities'
import { MaterialCatalogItemEntity, MaterialCatalogSnapshotEntity } from '../../infrastructure/entities/material-catalog.entities'
import { superBomModelSchema } from '../../domain/super-bom-model'
import { compareNumericVersions } from '../../domain/super-bom-version'
import type { PolicyOption, PolicyMaterialOption, PolicyFamilyOptions } from '../../domain/component-substitution-options'

export async function substitutionFamilies(manager: EntityManager, scope: LifecycleScope): Promise<PolicyOption[]> {
  const rows = await manager.getRepository(SuperBomFamilyEntity).find({ where: scopedWhere<SuperBomFamilyEntity>(scope, { status: 'active' }), order: { name: 'ASC' } })
  return rows.map(row => ({ value: row.code, label: `${row.code} · ${row.name}` }))
}

export async function requireSubstitutionFamily(manager: EntityManager, scope: LifecycleScope, code: string) {
  const family = await manager.getRepository(SuperBomFamilyEntity).findOne({ where: scopedWhere<SuperBomFamilyEntity>(scope, { code, status: 'active' }) })
  if (!family) throw new Error('产品族不存在或已停用，请重新选择')
  return family
}

export async function substitutionFamilyOptions(manager: EntityManager, scope: LifecycleScope, code: string): Promise<PolicyFamilyOptions> {
  const family = await requireSubstitutionFamily(manager, scope, code)
  const versions = await manager.getRepository(SuperBomVersionEntity).find({ where: scopedWhere<SuperBomVersionEntity>(scope, { familyId: family.id, status: In(['published', 'superseded']) }) })
  const classes = new Map<string, string>(), roles = new Map<string, string>()
  const types = new Map<string, string>([['assembly', '总成'], ['material', '物料'], ['operation', '工序']])
  for (const version of versions) {
    const model = superBomModelSchema.safeParse(version.model)
    if (!model.success) continue
    for (const value of model.data.objectClasses) classes.set(value.key, value.name)
    for (const value of model.data.componentRoles) roles.set(value.key, value.name)
    for (const node of model.data.nodes) types.set(node.nodeType, types.get(node.nodeType) ?? node.nodeType)
  }
  const options = (values: Map<string, string>) => [...values].map(([value, name]) => ({ value, label: `${name} · ${value}` }))
  return { versions: versions.sort((a, b) => compareNumericVersions(a.version, b.version) ?? a.version.localeCompare(b.version)).map(v => ({ value: v.version, label: v.version })),
    materialClasses: options(classes), componentRoles: options(roles), nodeTypes: options(types) }
}

/** Search only persisted formal materials. Exact lookups are reused on save and publish. */
export async function substitutionMaterials(manager: EntityManager, scope: LifecycleScope, familyCode: string,
  query: { search?: string; materialNo?: string; usage?: 'source' | 'target' } = {}): Promise<PolicyMaterialOption[]> {
  const family = await requireSubstitutionFamily(manager, scope, familyCode)
  const roots = await manager.getRepository(PbomRootEntity).find({ where: scopedWhere<PbomRootEntity>(scope, { superBomFamilyId: family.id, ...(query.usage === 'source' ? {} : { status: 'active' }) }), select: ['id'] })
  const snapshots = (await manager.getRepository(MaterialCatalogSnapshotEntity).find({ where: scopedWhere<MaterialCatalogSnapshotEntity>(scope, { status: 'published' }) }))
    .filter(s => !s.declaration.validUntil || new Date(s.declaration.validUntil).getTime() > Date.now())
  const search = query.search?.trim().slice(0, 80)
  const where = (base: Record<string, unknown>, number: string, name: string) => query.materialNo
    ? scopedWhere(scope, { ...base, [number]: query.materialNo })
    : search ? [scopedWhere(scope, { ...base, [number]: ILike(`%${search}%`) }), scopedWhere(scope, { ...base, [name]: ILike(`%${search}%`) })] : scopedWhere(scope, base)
  const [nodes, catalog, lines] = await Promise.all([
    roots.length ? manager.getRepository(PbomNodeEntity).find({ where: where({ rootId: In(roots.map(r => r.id)) }, 'itemNumber', 'name'), select: ['itemNumber', 'name'], order: { itemNumber: 'ASC' }, take: 100 }) : [],
    snapshots.length ? manager.getRepository(MaterialCatalogItemEntity).find({ where: where({ snapshotId: In(snapshots.map(s => s.id)), ...(query.usage === 'source' ? {} : { status: 'active' }) }, 'materialNo', 'name'), select: ['materialNo', 'name'], order: { materialNo: 'ASC' }, take: 100 }) : [],
    manager.getRepository(TechnicalBomLineEntity).find({ where: where({ materialReferenceStatus: 'formal', ...(query.usage === 'source' ? {} : { status: 'active' }) }, 'materialNo', 'materialName'), select: ['materialNo', 'materialName'], order: { materialNo: 'ASC' }, take: 100 })
  ])
  const values = new Map<string, PolicyMaterialOption>()
  for (const item of [...nodes.map(n => ({ value: n.itemNumber, name: n.name })), ...lines.map(l => ({ value: l.materialNo, name: l.materialName })), ...catalog.map(c => ({ value: c.materialNo, name: c.name }))]) {
    if (item.value) values.set(item.value, { value: item.value, name: item.name || item.value, label: `${item.value} · ${item.name || item.value}` })
  }
  return [...values.values()].sort((a,b) => a.value.localeCompare(b.value)).slice(0, 100)
}
