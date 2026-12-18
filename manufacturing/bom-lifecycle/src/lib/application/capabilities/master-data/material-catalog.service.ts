import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In, type EntityManager, type SelectQueryBuilder } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import type { ProductMasterPort } from '../../../domain/ports'
import { CATALOG_REMARK_FEATURE_KEY, catalogCoverageComplete, catalogDeclarationSchema, catalogDeclarationTimeIssues, type CatalogMaterial, type CatalogCoverage, type CatalogDeclaration, type CatalogMaterialRecord, type CatalogSearchPage, type CatalogSearchQuery } from '../../../domain/material-catalog'
import { MaterialCatalogFeatureEntity, MaterialCatalogItemEntity, MaterialCatalogSnapshotEntity } from '../../../infrastructure/entities/material-catalog.entities'
import { lifecycleScopeKey, scopedColumns, scopedWhere } from '../../core/scope'
import { inspectMaterialCatalog } from './material-catalog-workbook'

const hash = (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const coverage = (s: MaterialCatalogSnapshotEntity): CatalogCoverage => ({ snapshotId: s.id, contentHash: s.contentHash,
  namespace: s.declaration.namespace, plants: s.declaration.plants, materialClasses: s.declaration.materialClasses,
  complete: s.declaration.complete, exportedAt: s.declaration.exportedAt, validUntil: s.declaration.validUntil, count: s.itemCount })
const snapshotDto = (s: MaterialCatalogSnapshotEntity) => ({ id: s.id, title: s.declaration.title, namespace: s.namespace,
  status: s.status, revision: s.revision, itemCount: s.itemCount, declaration: s.declaration, issues: s.issues,
  contentHash: s.contentHash, fileName: s.fileName, publishedAt: s.publishedAt?.toISOString(), createdAt: s.createdAt?.toISOString() })

@Injectable()
export class MaterialCatalogService implements ProductMasterPort {
  constructor(@InjectDataSource() readonly dataSource: DataSource) {}
  configuration(_scope: LifecycleScope) { return { configured: true, mode: 'internal' as const } }

  async importWorkbook(scope: LifecycleScope, file: { buffer: Buffer; originalname?: string }, declaration: CatalogDeclaration) {
    this.requireOrganization(scope)
    this.assertDeclarationTime(declaration)
    const inspection = inspectMaterialCatalog(file, declaration)
    declaration = inspection.declaration
    const normalized = { ...inspection.declaration, plants: [...declaration.plants].sort(), materialClasses: [...declaration.materialClasses].sort() }
    const importKey = hash({ fileHash: inspection.fileHash, declaration: normalized })
    return this.dataSource.transaction(async manager => {
      await this.lock(manager, scope, declaration.namespace)
      const snapshots = manager.getRepository(MaterialCatalogSnapshotEntity)
      const prior = await snapshots.findOneBy(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { importKey }))
      if (prior) return { snapshot: snapshotDto(prior), unchanged: true }
      const snapshot = await snapshots.save(snapshots.create({ ...scopedColumns(scope), namespace: declaration.namespace, importKey,
        coverageKey: hash({ namespace: declaration.namespace, plants: normalized.plants, classes: normalized.materialClasses }),
        contentHash: hash({ declaration: normalized, materials: inspection.materials }), fileHash: inspection.fileHash,
        fileName: inspection.fileName, status: 'draft', revision: 1, declaration: normalized, itemCount: inspection.materials.length, issues: inspection.issues }))
      await this.saveMaterials(manager, scope, snapshot.id, inspection.materials)
      return { snapshot: snapshotDto(snapshot), unchanged: false }
    })
  }

  async updateSettings(scope: LifecycleScope, input: { snapshotId: string; expectedRevision: number; declaration: CatalogDeclaration }) {
    this.requireOrganization(scope)
    if (!scope.userId) throw new DomainRuleViolation('catalog_human_publication_required', 'catalog_human_publication_required')
    const parsed = catalogDeclarationSchema.parse(input.declaration)
    this.assertDeclarationTime(parsed)
    const declaration = { ...parsed, plants: [...parsed.plants].sort(), materialClasses: [...parsed.materialClasses].sort() }
    return this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(MaterialCatalogSnapshotEntity)
      const first = await repository.findOneByOrFail(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { id: input.snapshotId }))
      await this.lock(manager, scope, first.namespace)
      const snapshot = await repository.findOneOrFail({ where: scopedWhere<MaterialCatalogSnapshotEntity>(scope, { id: input.snapshotId }), lock: { mode: 'pessimistic_write' } })
      if (snapshot.status === 'superseded' || snapshot.revision !== input.expectedRevision) throw new DomainRuleViolation('catalog_revision_stale', 'catalog_revision_stale')
      if (snapshot.namespace !== declaration.namespace) throw new DomainRuleViolation('catalog_namespace_immutable', 'catalog_namespace_immutable')
      const items = await manager.getRepository(MaterialCatalogItemEntity).find({ where: scopedWhere<MaterialCatalogItemEntity>(scope, { snapshotId: snapshot.id }), order: { sourceRow: 'ASC' } })
      const materials: CatalogMaterial[] = []
      for (let offset = 0; offset < items.length; offset += 250) {
        const records = await this.records(manager, scope, items.slice(offset, offset + 250), [snapshot])
        materials.push(...records.map(({ id: _id, snapshotId: _snapshotId, namespace: _namespace, contentHash: _contentHash, ...material }) => material))
      }
      // Only declaration-dependent issues can be resolved without replacing the workbook.
      const issues = snapshot.issues.filter(issue => !['catalog_count_mismatch', 'catalog_item_outside_scope'].includes(issue.code))
      if (materials.length !== declaration.expectedCount) issues.push({ code: 'catalog_count_mismatch', sheet: '物料', row: 1 })
      for (const material of materials) {
        if (!declaration.plants.includes(material.plant) || !declaration.materialClasses.includes(material.materialClass)) issues.push({ code: 'catalog_item_outside_scope', sheet: '物料', row: material.row })
      }
      const importKey = hash({ sourceSnapshotId: snapshot.id, declaration })
      const fields = { declaration, importKey, issues, coverageKey: hash({ namespace: declaration.namespace, plants: declaration.plants, classes: declaration.materialClasses }), contentHash: hash({ declaration, materials }) }
      if (snapshot.status === 'draft') {
        Object.assign(snapshot, fields, { revision: snapshot.revision + 1 })
        await repository.save(snapshot)
        return { snapshot: snapshotDto(snapshot), unchanged: false }
      }
      const prior = await repository.findOneBy(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { importKey }))
      if (prior) return { snapshot: snapshotDto(prior), unchanged: true }
      const draft = await repository.save(repository.create({ ...scopedColumns(scope), ...fields, namespace: snapshot.namespace, fileName: snapshot.fileName, fileHash: snapshot.fileHash, itemCount: snapshot.itemCount, status: 'draft', revision: 1 }))
      await this.saveMaterials(manager, scope, draft.id, materials)
      return { snapshot: snapshotDto(draft), unchanged: false }
    })
  }

  async publish(scope: LifecycleScope, input: { snapshotId: string; expectedRevision: number }) {
    this.requireOrganization(scope)
    if (!scope.userId) throw new DomainRuleViolation('catalog_human_publication_required', 'catalog_human_publication_required')
    return this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(MaterialCatalogSnapshotEntity)
      const first = await repository.findOneByOrFail(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { id: input.snapshotId }))
      await this.lock(manager, scope, first.namespace)
      const snapshot = await repository.findOneOrFail({ where: scopedWhere<MaterialCatalogSnapshotEntity>(scope, { id: input.snapshotId }), lock: { mode: 'pessimistic_write' } })
      if (snapshot.status === 'published' && snapshot.revision === input.expectedRevision + 1) return { snapshot: snapshotDto(snapshot), unchanged: true }
      if (snapshot.status !== 'draft' || snapshot.revision !== input.expectedRevision) throw new DomainRuleViolation('catalog_revision_stale', 'catalog_revision_stale')
      if (snapshot.issues.length || snapshot.itemCount !== snapshot.declaration.expectedCount) throw new DomainRuleViolation('catalog_validation_failed', 'catalog_validation_failed')
      this.assertDeclarationTime(snapshot.declaration)
      const existing = await repository.findBy(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { namespace: snapshot.namespace, status: 'published' }))
      for (const prior of existing) {
        const intersects = prior.declaration.plants.some(p => snapshot.declaration.plants.includes(p)) && prior.declaration.materialClasses.some(c => snapshot.declaration.materialClasses.includes(c))
        if (!intersects) continue
        if (prior.coverageKey !== snapshot.coverageKey) throw new DomainRuleViolation('catalog_coverage_overlap', 'catalog_coverage_overlap')
        prior.status = 'superseded'; await repository.save(prior)
      }
      snapshot.status = 'published'; snapshot.revision++; snapshot.publishedAt = new Date(); snapshot.publishedById = scope.userId
      await repository.save(snapshot)
      return { snapshot: snapshotDto(snapshot), unchanged: false }
    })
  }

  async list(scope: LifecycleScope, offset = 0, limit = 50) {
    const [items, total] = await this.dataSource.getRepository(MaterialCatalogSnapshotEntity).findAndCount({ where: scopedWhere<MaterialCatalogSnapshotEntity>(scope, {}), order: { createdAt: 'DESC', id: 'ASC' }, skip: offset, take: Math.min(100, limit) })
    return { items: items.map(snapshotDto), total }
  }

  async items(scope: LifecycleScope, snapshotId: string, offset = 0, limit = 50, search?: string) {
    await this.dataSource.getRepository(MaterialCatalogSnapshotEntity).findOneByOrFail(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { id: snapshotId }))
    const query = this.dataSource.getRepository(MaterialCatalogItemEntity).createQueryBuilder('item').where(scopedWhere<MaterialCatalogItemEntity>(scope, { snapshotId }))
    if (search) this.applyTextSearch(query, search)
    const [items, total] = await query.orderBy('item.materialNo', 'ASC').addOrderBy('item.id', 'ASC').skip(offset).take(Math.min(200, limit)).getManyAndCount()
    return { items: await this.records(this.dataSource.manager, scope, items), total }
  }

  async searchMaterials(query: CatalogSearchQuery, scope: LifecycleScope): Promise<CatalogSearchPage> {
    return this.searchWithManager(this.dataSource.manager, query, scope)
  }

  async searchWithManager(manager: EntityManager, query: CatalogSearchQuery, scope: LifecycleScope): Promise<CatalogSearchPage> {
    const snapshots = (await manager.getRepository(MaterialCatalogSnapshotEntity).find({ where: scopedWhere<MaterialCatalogSnapshotEntity>(scope, { status: 'published', ...(query.namespace ? { namespace: query.namespace } : {}) }), order: { id: 'ASC' } }))
      .filter(s => (!query.materialClass || s.declaration.materialClasses.includes(query.materialClass)) && (!query.plant || s.declaration.plants.includes(query.plant)))
    const declared = snapshots.map(coverage)
    const completeness = catalogCoverageComplete(declared, query)
    const offset = Math.max(0, query.offset ?? 0), limit = Math.min(500, Math.max(1, query.limit ?? 100))
    if (!snapshots.length) return { items: [], total: 0, offset, limit, nextOffset: null, coverage: [], ...completeness }
    const qb = manager.getRepository(MaterialCatalogItemEntity).createQueryBuilder('item').where(scopedWhere<MaterialCatalogItemEntity>(scope, { snapshotId: In(snapshots.map(s => s.id)), status: 'active', ...(query.materialClass ? { materialClass: query.materialClass } : {}), ...(query.plant ? { plant: query.plant } : {}) }))
    if (query.search) this.applyTextSearch(qb, query.search, true)
    const [items, total] = await qb.orderBy('item.id', 'ASC').skip(offset).take(limit).getManyAndCount()
    const filtered = Boolean(query.search)
    return { items: await this.records(manager, scope, items, snapshots), total, offset, limit, nextOffset: offset + items.length < total ? offset + items.length : null,
      coverage: declared, complete: completeness.complete && !filtered, reasons: [...completeness.reasons, ...(filtered ? ['catalog_text_filtered'] : [])] }
  }

  async assertCurrent(manager: EntityManager, scope: LifecycleScope, refs: Pick<CatalogCoverage, 'snapshotId' | 'contentHash'>[]) {
    for (const ref of refs) {
      const snapshot = await manager.getRepository(MaterialCatalogSnapshotEntity).findOneBy(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { id: ref.snapshotId, status: 'published', contentHash: ref.contentHash }))
      if (!snapshot || Date.parse(snapshot.declaration.validUntil) <= Date.now()) throw new DomainRuleViolation('catalog_snapshot_stale', 'catalog_snapshot_stale')
    }
  }

  async exactIdentity(manager: EntityManager, scope: LifecycleScope, identity: { namespace: string; plant: string; materialNo: string; version: string }) {
    const snapshots = await manager.getRepository(MaterialCatalogSnapshotEntity).findBy(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { namespace: identity.namespace, status: 'published' }))
    const current = snapshots.filter(s => s.declaration.plants.includes(identity.plant) && Date.parse(s.declaration.validUntil) > Date.now() && Date.parse(s.declaration.exportedAt) <= Date.now())
    if (!current.length) return undefined
    const items = await manager.getRepository(MaterialCatalogItemEntity).find({ where: scopedWhere<MaterialCatalogItemEntity>(scope, {
      snapshotId: In(current.map(s => s.id)), plant: identity.plant, materialNo: identity.materialNo, version: identity.version, status: 'active'
    }), take: 2 })
    if (items.length !== 1) return undefined
    return (await this.records(manager, scope, items, current))[0]
  }

  async findMaterial(input: { search?: string; materialNo?: string; characteristics?: JsonObject; limit?: number }, scope: LifecycleScope): Promise<JsonObject[]> {
    const page = await this.searchMaterials({ search: input.materialNo ?? input.search, limit: input.limit }, scope)
    return page.items.filter(m => !input.materialNo || m.materialNo === input.materialNo).map(m => ({ materialNo: m.materialNo, name: m.name, unit: m.unit, aliases: m.aliases, attributes: Object.fromEntries(m.features.map(f => [f.key, f.value])), status: m.status }))
  }
  async submitMaterialRequest(_input: JsonObject, _scope: LifecycleScope, _idempotencyKey: string): Promise<{ externalRequestId: string; status: string; system: string }> {
    throw new DomainRuleViolation('external_material_submission_unavailable', 'Use the local reviewed material request workflow')
  }
  async getMaterialRequest(_externalRequestId: string, _scope: LifecycleScope): Promise<{ externalRequestId: string; status: 'submitted' | 'approved' | 'coded' | 'rejected'; system: string }> {
    throw new DomainRuleViolation('external_material_submission_unavailable', 'Use the local reviewed material request workflow')
  }
  private async records(manager: EntityManager, scope: LifecycleScope, items: MaterialCatalogItemEntity[], snapshots?: MaterialCatalogSnapshotEntity[]): Promise<CatalogMaterialRecord[]> {
    if (!items.length) return []
    const parents = snapshots ?? await manager.getRepository(MaterialCatalogSnapshotEntity).findBy(scopedWhere<MaterialCatalogSnapshotEntity>(scope, { id: In([...new Set(items.map(i => i.snapshotId))]) }))
    const values = await manager.getRepository(MaterialCatalogFeatureEntity).findBy(scopedWhere<MaterialCatalogFeatureEntity>(scope, { itemId: In(items.map(i => i.id)) }))
    return items.map(i => ({ id: i.id, snapshotId: i.snapshotId, namespace: parents.find(s => s.id === i.snapshotId)!.namespace, contentHash: parents.find(s => s.id === i.snapshotId)!.contentHash,
      materialNo: i.materialNo, name: i.name, version: i.version, plant: i.plant, materialClass: i.materialClass, unit: i.unit, status: i.status, row: i.sourceRow, aliases: i.aliases, componentRoles: i.componentRoles,
      features: values.filter(v => v.itemId === i.id).map(v => ({ key: v.featureKey, value: v.value, ...(v.unit ? { unit: v.unit } : {}), row: v.sourceRow })) }))
  }
  private applyTextSearch(query: SelectQueryBuilder<MaterialCatalogItemEntity>, search: string, includeAliases = false) {
    const remark = query.subQuery().select('1').from(MaterialCatalogFeatureEntity, 'remark')
      .where('remark.itemId = item.id').andWhere('remark.snapshotId = item.snapshotId').andWhere('remark.scopeKey = item.scopeKey')
      .andWhere('remark.featureKey = :remarkKey').andWhere("jsonb_typeof(remark.value) = 'string'")
      .andWhere("(remark.value #>> '{}') ILIKE :search").getQuery()
    query.andWhere(`(item.materialNo ILIKE :search OR item.name ILIKE :search${includeAliases ? ' OR CAST(item.aliases AS text) ILIKE :search' : ''} OR EXISTS ${remark})`, {
      search: `%${search.replace(/[\\%_]/g, '\\$&')}%`, remarkKey: CATALOG_REMARK_FEATURE_KEY
    })
  }
  private assertDeclarationTime(declaration: CatalogDeclaration) {
    const issue = catalogDeclarationTimeIssues(declaration)[0]
    if (issue) throw new DomainRuleViolation(issue.code, issue.code, [issue.field])
  }
  private async saveMaterials(manager: EntityManager, scope: LifecycleScope, snapshotId: string, materialsToSave: CatalogMaterial[]) {
    const items = manager.getRepository(MaterialCatalogItemEntity), values = manager.getRepository(MaterialCatalogFeatureEntity)
    for (let offset = 0; offset < materialsToSave.length; offset += 250) {
      const batch = materialsToSave.slice(offset, offset + 250)
      const saved = await items.save(batch.map(({ features: _features, row, ...material }) => items.create({ ...scopedColumns(scope), ...material, snapshotId, sourceRow: row })))
      const featureRows = saved.flatMap((item, i) => batch[i].features.map(f => values.create({ ...scopedColumns(scope), snapshotId, itemId: item.id, featureKey: f.key, value: f.value, unit: f.unit, sourceRow: f.row })))
      if (featureRows.length) await values.save(featureRows, { chunk: 500 })
    }
  }
  private requireOrganization(scope: LifecycleScope) { if (!scope.organizationId) throw new DomainRuleViolation('catalog_organization_required', 'catalog_organization_required') }
  private async lock(manager: EntityManager, scope: LifecycleScope, namespace: string) { await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`material-catalog:${lifecycleScopeKey(scope)}:${namespace}`]) }
}
