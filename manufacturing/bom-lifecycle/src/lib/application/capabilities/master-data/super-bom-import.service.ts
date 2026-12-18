import { createSuperBomModelPackage, parseSuperBomModelPackage } from '../../../domain/super-bom-model-package'
import { importSuperBomModelPackage, type SuperBomPackageImportInput } from './super-bom-model-package-store'
import { validateManualPbomValue } from './pbom-feature-maintenance'
import { z } from 'zod/v3'
import { descriptionCoverageSchema, type DescriptionCoverage } from '../../../domain/super-bom-description'
import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Raw, Repository, type EntityManager } from 'typeorm'
import JSZip from 'jszip'
import { SuperBomImportDatasetEntity, SuperBomSourceFactEntity, SuperBomSemanticFactEntity } from '../../../infrastructure/entities/super-bom-import.entities'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../../infrastructure/entities/master-data.entities'
import { importDigest, parseSuperBomImportPackage } from '../../../domain/super-bom-import-package'
import { jsonObject, modelFromImport, sourceFacts, descriptionCoverage, semanticFacts, semanticSummary } from '../../../domain/super-bom-import-model'
import { superBomModelSchema, getSuperBomFeatures } from '../../../domain/super-bom-model'
import { encodeSuperBomModelV3 } from '../../../domain/super-bom-exchange'
import type { LifecycleScope } from '../../../domain/types'
import { lifecycleScopeKey, scopedColumns, scopedWhere } from '../../core/scope'

@Injectable()
export class SuperBomImportService {
  constructor(@InjectRepository(SuperBomImportDatasetEntity) private readonly datasets: Repository<SuperBomImportDatasetEntity>) {}

  async inspect(buffer: Buffer) {
    const modelPackage = parseSuperBomModelPackage(buffer)
    if (modelPackage) {
      const { model, manifest, packageHash } = modelPackage
      return { sourceFileName: `super-bom-${manifest.metadata.version}.sbom.zip`, packageHash,
        familyCode: manifest.metadata.familyCode, familyName: manifest.metadata.familyName,
        metadata: { version: manifest.metadata.version }, sourceDatasetCount: 0,
        counts: { featureDefinitions: model.featureDefinitions.length, nodes: model.nodes.length,
          sourceFields: 0, configurations: 0, componentMaterials: 0 }, sourceIntegrity: 'verified', semanticStatus: 'model_only' }
    }
    const parsed = await parseSuperBomImportPackage(buffer)
    return { sourceFileName: parsed.envelope.sourceFileName, sourceHash: parsed.manifest.sourceSha256,
      packageHash: parsed.packageHash, familyCode: parsed.manifest.target.familyCode, counts: { ...parsed.manifest.counts,
        sourceFeatureDefinitions: parsed.manifest.counts['featureDefinitions'], featureDefinitions: modelFromImport(parsed, randomUUID()).featureDefinitions.length },
      sourceIntegrity: 'verified', semanticStatus: 'review_required' }
  }

  async apply(scope: LifecycleScope, buffer: Buffer, input: SuperBomPackageImportInput) {
    const modelPackage = parseSuperBomModelPackage(buffer)
    if (modelPackage) return importSuperBomModelPackage(this.datasets.manager, scope, modelPackage, input)
    const parsed = await parseSuperBomImportPackage(buffer)
    const coverage = descriptionCoverage(parsed)
    const code = (input.familyCode || parsed.manifest.target.familyCode).trim().toUpperCase()
    return this.datasets.manager.transaction(async manager => {
      const families = manager.getRepository(SuperBomFamilyEntity), versions = manager.getRepository(SuperBomVersionEntity)
      const datasets = manager.getRepository(SuperBomImportDatasetEntity), facts = manager.getRepository(SuperBomSourceFactEntity)
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`super-bom-import:${lifecycleScopeKey(scope)}:${input.targetVersionId || code}`])
      let target = input.targetVersionId ? await versions.findOne({ where: scopedWhere(scope, { id: input.targetVersionId }), lock: { mode: 'pessimistic_write' } }) : null
      if (input.targetVersionId && !target) throw new Error('super_bom_version_not_found')
      let family = await families.findOne({ where: scopedWhere(scope, target ? { id: target.familyId } : { code }), lock: { mode: 'pessimistic_write' } })
      if (target && !family) throw new Error('super_bom_family_not_found')
      if (family) {
        const previous = await datasets.findOne({ where: scopedWhere(scope, { familyId: family.id, packageHash: parsed.packageHash }) })
        if (previous) {
          if (target && previous.importedVersionId !== target.id) throw new Error('import_package_already_applied_to_other_version')
          return { datasetId: previous.id, versionId: previous.importedVersionId, reused: true, ...previous.summary }
        }
      }
      if (target && (target.status !== 'draft' || input.expectedRevision !== target.revision)) throw new Error('import_target_revision_conflict')
      if (!family) family = await families.save(families.create({ ...scopedColumns(scope), code, name: input.familyName?.trim() || code, status: 'active' }))
      const datasetId = randomUUID(), model = modelFromImport(parsed, datasetId)
      if (target && superBomModelSchema.parse(target.model).importDatasetRefs.length) throw new Error('import_target_contains_dataset_create_revision_instead')
      if (!target) {
        const version = input.version?.trim() || `import-${parsed.packageHash.slice(0, 12)}`
        if (await versions.findOne({ where: scopedWhere(scope, { familyId: family.id, version }) })) throw new Error('super_bom_version_exists')
        target = versions.create({ ...scopedColumns(scope), id: randomUUID(), familyId: family.id, version, status: 'draft', revision: 1, model: jsonObject(model) })
      } else { target.model = jsonObject(model); target.revision += 1 }
      target = await versions.save(target)
      const summary = jsonObject({ counts: parsed.manifest.counts, sourceIntegrity: 'verified',
        ...semanticSummary(coverage) })
      await datasets.save(datasets.create({ ...scopedColumns(scope), id: datasetId, familyId: family.id, importedVersionId: target.id,
        sourceHash: parsed.manifest.sourceSha256, packageHash: parsed.packageHash, sourceFileName: parsed.envelope.sourceFileName,
        profileId: parsed.manifest.profileId, packageBytes: buffer, status: 'imported_review_required', summary }))
      let batch: SuperBomSourceFactEntity[] = []
      for (const fact of sourceFacts(parsed)) {
        batch.push(facts.create({ ...scopedColumns(scope), datasetId, ...fact }))
        if (batch.length === 300) { await facts.save(batch, { reload: false }); batch = [] }
      }
      if (batch.length) await facts.save(batch, { reload: false })
      await this.storeSemantics(manager, scope, target.id, datasetId, parsed, coverage, model)
      return { datasetId, versionId: target.id, revision: target.revision, reused: false, ...summary }
    })
  }

  async query(scope: LifecycleScope, input: { versionId: string; datasetId?: string; kind?: string; configurationId?: string; key?: string; definitionRef?: string; state?: string; page?: number; pageSize?: number }) {
    const version = await this.datasets.manager.getRepository(SuperBomVersionEntity).findOne({ where: scopedWhere(scope, { id: input.versionId }) })
    if (!version) throw new Error('super_bom_version_not_found')
    const parsedModel = superBomModelSchema.parse(version.model)
    const refs = parsedModel.importDatasetRefs
    if (input.definitionRef && !parsedModel.featureDefinitions.some(d => d.key === input.definitionRef)) throw new Error('super_bom_feature_unknown')
    if (!input.datasetId) {
      const items = []
      for (const ref of refs) {
        const dataset = await this.datasets.findOne({ where: scopedWhere(scope, { id: ref.datasetId, familyId: version.familyId }) })
        if (!dataset || dataset.sourceHash !== ref.sourceHash || dataset.packageHash !== ref.packageHash) throw new Error('super_bom_dataset_reference_invalid')
        const semantics = await this.readCoverage(scope, version.id, dataset.id)
        const persisted = await this.datasets.manager.getRepository(SuperBomSourceFactEntity).createQueryBuilder('fact')
          .select('fact.kind', 'kind').addSelect('COUNT(*)', 'count').where(scopedWhere(scope, { datasetId: dataset.id })).groupBy('fact.kind').getRawMany<{ kind: string; count: string }>()
        const persistedCounts = Object.fromEntries(persisted.map(row => [row.kind, Number(row.count)]))
        items.push({ ...dataset, summary: { ...dataset.summary,
          counts: { ...(dataset.summary['counts'] as Record<string, unknown>), sourceFields: persistedCounts['field'] ?? 0, records: persistedCounts['record'] ?? 0,
            configurations: persistedCounts['configuration'] ?? 0, nodes: persistedCounts['node'] ?? 0, materials: persistedCounts['material'] ?? 0 },
          persistedCounts, ...(semantics.length ? semanticSummary(semantics) : {}), semanticInitialized: semantics.length > 0 } })
      }
      return { items, total: items.length, page: 1, pageSize: 100 }
    }
    if (!refs.some(ref => ref.datasetId === input.datasetId)) throw new Error('super_bom_dataset_outside_version')
    if (input.kind === 'feature_summary') {
      const source = await this.datasets.manager.getRepository(SuperBomSourceFactEntity).createQueryBuilder('fact')
        .select("fact.payload ->> 'definitionRef'", 'definitionRef').addSelect('COUNT(*)', 'total')
        .where(scopedWhere(scope, {datasetId:input.datasetId,kind:'value'})).groupBy("fact.payload ->> 'definitionRef'").getRawMany<{definitionRef:string;total:string}>()
      const semantic = await this.datasets.manager.getRepository(SuperBomSemanticFactEntity).createQueryBuilder('fact')
        .select("fact.payload ->> 'definitionRef'", 'definitionRef').addSelect('COUNT(*)', 'total')
        .addSelect("COUNT(*) FILTER (WHERE fact.payload ->> 'valueState' = 'derived')", 'pending')
        .where(scopedWhere(scope, {versionId:version.id,datasetId:input.datasetId,kind:'atomic_value'})).groupBy("fact.payload ->> 'definitionRef'").getRawMany<{definitionRef:string;total:string;pending:string}>()
      const items = parsedModel.featureDefinitions.map(definition=>({definitionRef:definition.key,
        total:Number(source.find(row=>row.definitionRef===definition.key)?.total || 0)+Number(semantic.find(row=>row.definitionRef===definition.key)?.total || 0),
        pending:Number(semantic.find(row=>row.definitionRef===definition.key)?.pending || 0)}))
      return {items,total:items.length,page:1,pageSize:items.length}
    }
    if (!['record', 'configuration', 'node', 'material', 'value', 'description', 'atomic_value', 'field'].includes(input.kind || '')) throw new Error('super_bom_source_kind_invalid')
    const page = Math.max(1, Math.floor(input.page ?? 1)), pageSize = Math.min(100, Math.max(1, Math.floor(input.pageSize ?? 30)))
    const stateField = input.kind === 'node' ? 'quantityState' : input.kind === 'description' ? 'status' : input.kind === 'value' || input.kind === 'atomic_value' ? 'valueState' : undefined
    const payloadClauses: string[] = []
    const payloadParameters: Record<string, string> = {}
    if (input.state && stateField) { payloadClauses.push(`PAYLOAD ->> '${stateField}' = :sourceState`); payloadParameters['sourceState'] = input.state }
    if (input.definitionRef) {
      payloadClauses.push(input.kind === 'description'
        ? "(PAYLOAD ->> 'definitionRef' = :definitionRef OR PAYLOAD -> 'fragments' @> CAST(:featureFragment AS jsonb))"
        : "PAYLOAD ->> 'definitionRef' = :definitionRef")
      payloadParameters['definitionRef'] = input.definitionRef
      payloadParameters['featureFragment'] = JSON.stringify([{definitionRef:input.definitionRef}])
    }
    const stateFilter = payloadClauses.length ? {payload:Raw(alias => payloadClauses.map(clause=>clause.split('PAYLOAD').join(alias)).join(' AND '),payloadParameters)} : {}
    if (input.kind === 'description' || input.kind === 'atomic_value') {
      const [items, total] = await this.datasets.manager.getRepository(SuperBomSemanticFactEntity).findAndCount({ where: scopedWhere(scope, {
        versionId: version.id, datasetId: input.datasetId, kind: input.kind, ...stateFilter, ...(input.configurationId ? { configurationId: input.configurationId } : {}), ...(input.key ? { key: input.key } : {}) }),
        order: { key: 'ASC' }, skip: (page - 1) * pageSize, take: pageSize })
      return { items: items.map(item => ({ id: item.id, key: item.key, ...item.payload })), total, page, pageSize }
    }
    const [items, total] = await this.datasets.manager.getRepository(SuperBomSourceFactEntity).findAndCount({ where: scopedWhere(scope, {
      datasetId: input.datasetId, kind: input.kind as SuperBomSourceFactEntity['kind'], ...stateFilter, ...(input.configurationId ? { configurationId: input.configurationId } : {}), ...(input.key ? { key: input.key } : {}) }),
      order: { key: 'ASC' }, skip: (page - 1) * pageSize, take: pageSize })
    return { items: items.map(item => ({ id: item.id, key: item.key, ...item.payload })), total, page, pageSize }
  }

  private async readCoverage(scope: LifecycleScope, versionId: string, datasetId: string) {
    const facts = await this.datasets.manager.getRepository(SuperBomSemanticFactEntity).find({ where: scopedWhere(scope, { versionId, datasetId, kind: 'description' }), order: { key: 'ASC' } })
    return facts.map(fact => descriptionCoverageSchema.parse(fact.payload))
  }

  private async storeSemantics(manager: EntityManager, scope: LifecycleScope, versionId: string, datasetId: string,
    parsed: Awaited<ReturnType<typeof parseSuperBomImportPackage>>, coverage: DescriptionCoverage[], model: ReturnType<typeof superBomModelSchema.parse>) {
    const repository = manager.getRepository(SuperBomSemanticFactEntity)
    await repository.delete(scopedWhere(scope, { versionId, datasetId }))
    let batch: SuperBomSemanticFactEntity[] = []
    for (const fact of semanticFacts(parsed, coverage, model)) {
      batch.push(repository.create({ ...scopedColumns(scope), versionId, datasetId, ...fact }))
      if (batch.length === 300) { await repository.save(batch, { reload: false }); batch = [] }
    }
    if (batch.length) await repository.save(batch, { reload: false })
  }

  /** Reproducible initial interpretation; never marks an engineering review as completed. */
  async prepareSemantics(scope: LifecycleScope, input: { versionId: string; datasetId: string; expectedRevision: number }) {
    return this.datasets.manager.transaction(async manager => {
      const versions = manager.getRepository(SuperBomVersionEntity)
      const version = await versions.findOne({ where: scopedWhere(scope, { id: input.versionId }), lock: { mode: 'pessimistic_write' } })
      if (!version || version.status !== 'draft' || version.revision !== input.expectedRevision) throw new Error('super_bom_draft_revision_conflict')
      const model = superBomModelSchema.parse(version.model), ref = model.importDatasetRefs.find(r => r.datasetId === input.datasetId)
      if (!ref) throw new Error('super_bom_dataset_outside_version')
      const dataset = await manager.getRepository(SuperBomImportDatasetEntity).createQueryBuilder('dataset').addSelect('dataset.packageBytes')
        .where(scopedWhere(scope, { id: input.datasetId, familyId: version.familyId })).getOne()
      if (!dataset || dataset.sourceHash !== ref.sourceHash || dataset.packageHash !== ref.packageHash) throw new Error('super_bom_dataset_reference_invalid')
      const repository = manager.getRepository(SuperBomSemanticFactEntity)
      if (await repository.count({ where: scopedWhere(scope, { versionId: version.id, datasetId: dataset.id, kind: 'description' }) })) throw new Error('description_coverage_already_prepared')
      const parsed = await parseSuperBomImportPackage(dataset.packageBytes), coverage = descriptionCoverage(parsed)
      version.model = jsonObject(modelFromImport({ ...parsed, model }, dataset.id))
      await this.storeSemantics(manager, scope, version.id, dataset.id, parsed, coverage, superBomModelSchema.parse(version.model))
      if (dataset.importedVersionId === version.id) {
        const facts = manager.getRepository(SuperBomSourceFactEntity)
        for (const kind of ['value', 'field'] as const) {
          await facts.delete(scopedWhere(scope, { datasetId: dataset.id, kind }))
          const values = [...sourceFacts(parsed)].filter(f => f.kind === kind)
          for (let i = 0; i < values.length; i += 300) await facts.save(values.slice(i, i + 300).map(f => facts.create({ ...scopedColumns(scope), datasetId: dataset.id, ...f })), { reload: false })
        }
      }
      version.revision += 1
      await versions.save(version)
      return { versionId: version.id, revision: version.revision, ...semanticSummary(coverage) }
    })
  }

  /** Actor identity is taken from authenticated scope. Source text, count and hash cannot be edited. */
  async reviewDescription(scope: LifecycleScope, raw: unknown) {
    const input = z.object({ versionId: z.string().uuid(), datasetId: z.string().uuid(), expectedRevision: z.number().int().positive(),
      descriptionKey: z.string().min(1), fragments: z.array(descriptionCoverageSchema.innerType().shape.fragments.element).min(1).max(1000),
      objectClassRef: z.string().min(1), componentRoleRef: z.string().min(1).optional(), note: z.string().trim().min(1).max(4000),
      complete: z.boolean() }).strict().parse(raw)
    if (!scope.userId) throw new Error('description_review_actor_required')
    return this.datasets.manager.transaction(async manager => {
      const versions = manager.getRepository(SuperBomVersionEntity), facts = manager.getRepository(SuperBomSemanticFactEntity)
      const version = await versions.findOne({ where: scopedWhere(scope, { id: input.versionId }), lock: { mode: 'pessimistic_write' } })
      if (!version || version.status !== 'draft' || version.revision !== input.expectedRevision) throw new Error('super_bom_draft_revision_conflict')
      const model = superBomModelSchema.parse(version.model)
      if (!model.importDatasetRefs.some(ref => ref.datasetId === input.datasetId)) throw new Error('super_bom_dataset_outside_version')
      if (!model.objectClasses.some(c => c.key === input.objectClassRef) || input.componentRoleRef && !model.componentRoles.some(r => r.key === input.componentRoleRef)) throw new Error('description_class_role_reference_invalid')
      const rows = await facts.find({ where: scopedWhere(scope, { versionId: version.id, datasetId: input.datasetId, kind: 'description' }), order: { key: 'ASC' } })
      const found = rows.find(row => row.key === input.descriptionKey)
      if (!found) throw new Error('description_review_not_found')
      const previous = descriptionCoverageSchema.parse(found.payload)
      const updated = descriptionCoverageSchema.parse({ ...previous, fragments: input.fragments, objectClassRef: input.objectClassRef,
        componentRoleRef: input.componentRoleRef, status: input.complete ? 'reviewed' : 'review_required',
        review: { actorId: scope.userId, reviewedAt: new Date().toISOString(), note: input.note } })
      if (input.complete && input.objectClassRef === 'source_object') throw new Error('description_engineering_class_required')
      const classClosure = new Set<string>(); let currentClass: string | undefined = input.objectClassRef
      while (currentClass && !classClosure.has(currentClass)) { classClosure.add(currentClass); currentClass = model.objectClasses.find(c => c.key === currentClass)?.parentClassId }
      const role = model.componentRoles.find(r => r.key === input.componentRoleRef)
      if (role && !role.allowedClassRefs.some(ref => classClosure.has(ref))) throw new Error('description_role_class_mismatch')
      for (const fragment of updated.fragments) if (fragment.definitionRef) {
        const feature = getSuperBomFeatures(model).find(f => f.key === (fragment.assignmentRef ?? fragment.definitionRef) && f.definitionRef === fragment.definitionRef)
        if (!feature) throw new Error('description_definition_assignment_required')
        if (feature.ownerKind === 'object_class' && feature.ownerRef !== 'source_object' && !classClosure.has(feature.ownerRef)) throw new Error('description_feature_owner_mismatch')
        if (['structured', 'identifier'].includes(fragment.status)) validateManualPbomValue(feature, fragment.value!)
      }
      const dataset = await manager.getRepository(SuperBomImportDatasetEntity).createQueryBuilder('dataset').addSelect('dataset.packageBytes').where(scopedWhere(scope, { id: input.datasetId })).getOneOrFail()
      const parsed = await parseSuperBomImportPackage(dataset.packageBytes)
      const coverage = rows.map(row => row.key === updated.key ? updated : descriptionCoverageSchema.parse(row.payload))
      // Rewrite this text and all its occurrences atomically, retaining all other review decisions.
      await facts.delete(scopedWhere(scope, { versionId: version.id, datasetId: input.datasetId, descriptionKey: updated.key }))
      const batch = [...semanticFacts(parsed, coverage, model)].filter(f => f.descriptionKey === updated.key)
      for (let i = 0; i < batch.length; i += 300) await facts.save(batch.slice(i, i + 300).map(f => facts.create({ ...scopedColumns(scope), versionId: version.id, datasetId: input.datasetId, ...f })), { reload: false })
      for (const ref of model.importDatasetRefs) delete ref.semanticHash
      version.model = jsonObject(model)
      version.revision += 1; version.contentHash = undefined
      await versions.save(version)
      return { versionId: version.id, revision: version.revision, description: updated, ...semanticSummary(coverage) }
    })
  }

  async exportPackage(scope: LifecycleScope, versionId: string) {
    const version = await this.datasets.manager.getRepository(SuperBomVersionEntity).findOne({ where: scopedWhere(scope, { id: versionId }) })
    if (!version) throw new Error('super_bom_version_not_found')
    const model = superBomModelSchema.parse(version.model)
    if (!model.importDatasetRefs.length) {
      const family = await this.datasets.manager.getRepository(SuperBomFamilyEntity).findOne({ where: scopedWhere(scope, { id: version.familyId }) })
      if (!family) throw new Error('super_bom_family_not_found')
      const buffer = await createSuperBomModelPackage(model, { familyCode: family.code, familyName: family.name,
        version: version.version, revision: version.revision, status: version.status })
      return { buffer, fileName: `super-bom-${version.version}.sbom.zip` }
    }
    if (model.importDatasetRefs.length > 1) throw new Error('当前版本关联多个来源数据集，暂不支持合并导出；未生成不完整的数据包。')
    const ref = model.importDatasetRefs[0]
    const dataset = await this.datasets.createQueryBuilder('dataset').addSelect('dataset.packageBytes')
      .where({ ...scopedWhere(scope, { id: ref.datasetId, familyId: version.familyId }) }).getOne()
    if (!dataset || dataset.sourceHash !== ref.sourceHash || dataset.packageHash !== ref.packageHash) throw new Error('super_bom_dataset_reference_invalid')
    const parsed = await parseSuperBomImportPackage(dataset.packageBytes)
    const files = new Map(parsed.files)
    const coverage = await this.readCoverage(scope, version.id, dataset.id)
    if (coverage.length) files.set('description-coverage.json', Buffer.from(JSON.stringify(coverage), 'utf8'))
    files.set('model.json', Buffer.from(JSON.stringify(encodeSuperBomModelV3(model)), 'utf8'))
    const manifest = { ...parsed.manifest, status: 'exported', files: [...files].filter(([name]) => name !== 'manifest.json')
      .map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: importDigest(bytes) })) }
    files.set('manifest.json', Buffer.from(JSON.stringify(manifest), 'utf8'))
    const archive = new JSZip()
    for (const [name, bytes] of files) archive.file(name, bytes)
    return { buffer: await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), fileName: `super-bom-${version.version}.sbom.zip` }
  }
}
