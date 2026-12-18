import { validateSuperBomModelReferences } from './super-bom.service'
import { randomUUID } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import type { ParsedSuperBomModelPackage } from '../../../domain/super-bom-model-package'
import type { LifecycleScope } from '../../../domain/types'
import { jsonObject } from '../../../domain/super-bom-import-model'
import { superBomModelSchema } from '../../../domain/super-bom-model'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../../infrastructure/entities/master-data.entities'
import { lifecycleScopeKey, scopedColumns, scopedWhere } from '../../core/scope'

export interface SuperBomPackageImportInput {
  familyCode?: string; familyName?: string; version?: string; targetVersionId?: string; expectedRevision?: number
}

/** Import always creates/updates a draft; a package cannot confer published status. */
export async function importSuperBomModelPackage(manager: EntityManager, scope: LifecycleScope,
  parsed: ParsedSuperBomModelPackage, input: SuperBomPackageImportInput) {
  validateSuperBomModelReferences(parsed.model)
  const metadata = parsed.manifest.metadata
  const code = (input.familyCode?.trim() || metadata.familyCode).toUpperCase()
  return manager.transaction(async tx => {
    const families = tx.getRepository(SuperBomFamilyEntity), versions = tx.getRepository(SuperBomVersionEntity)
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`super-bom-import:${lifecycleScopeKey(scope)}:${input.targetVersionId || code}`])
    let target = input.targetVersionId ? await versions.findOne({ where: scopedWhere(scope, { id: input.targetVersionId }), lock: { mode: 'pessimistic_write' } }) : null
    if (input.targetVersionId && !target) throw new Error('super_bom_version_not_found')
    let family = await families.findOne({ where: scopedWhere(scope, target ? { id: target.familyId } : { code }), lock: { mode: 'pessimistic_write' } })
    if (target && !family) throw new Error('super_bom_family_not_found')
    if (target && (target.status !== 'draft' || target.revision !== input.expectedRevision)) throw new Error('import_target_revision_conflict')
    if (target && superBomModelSchema.parse(target.model).importDatasetRefs.length) throw new Error('import_target_contains_dataset_create_revision_instead')
    if (!family) family = await families.save(families.create({ ...scopedColumns(scope), code, name: input.familyName?.trim() || metadata.familyName, status: 'active' }))
    if (!target) {
      const version = input.version?.trim() || metadata.version
      if (await versions.findOne({ where: scopedWhere(scope, { familyId: family.id, version }) })) throw new Error('super_bom_version_exists')
      target = versions.create({ ...scopedColumns(scope), id: randomUUID(), familyId: family.id, version,
        status: 'draft', revision: 1, model: jsonObject(parsed.model) })
    } else { target.model = jsonObject(parsed.model); target.revision += 1 }
    target = await versions.save(target)
    return { versionId: target.id, revision: target.revision, sourceDatasetCount: 0, reused: false }
  })
}
