/** Round-trip regression in a disposable schema, never in the application's tables. */
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../../infrastructure/entities/master-data.entities'
import { SuperBomImportDatasetEntity, SuperBomSourceFactEntity, SuperBomSemanticFactEntity } from '../../../infrastructure/entities/super-bom-import.entities'
import { emptySuperBomModel } from '../../../domain/super-bom-model'
import { parseSuperBomModelPackage } from '../../../domain/super-bom-model-package'
import { parseSuperBomImportPackage } from '../../../domain/super-bom-import-package'
import { SuperBomImportService } from './super-bom-import.service'
import { scopedColumns } from '../../core/scope'

const suite = process.env.SUPER_BOM_EXPORT_PG === '1' ? describe : describe.skip
suite('Super BOM version export/import transactions', () => {
  let ds: DataSource, control: DataSource, service: SuperBomImportService, version: SuperBomVersionEntity
  const schema = `sbom_export_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  beforeAll(async () => {
    const platform = process.env.BOM_PLATFORM_DIR!
    const require = createRequire(resolve(platform, 'package.json')), env = require('dotenv').parse(readFileSync(resolve(platform, '.env')))
    const options = { type: 'postgres' as const, driver: require('pg'), host: env.DB_HOST, port: Number(env.DB_PORT), username: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME }
    control = await new DataSource(options).initialize()
    await control.query(`CREATE SCHEMA "${schema}"`)
    ds = await new DataSource({ ...options, schema, synchronize: true, entities: [SuperBomFamilyEntity, SuperBomVersionEntity, SuperBomImportDatasetEntity, SuperBomSourceFactEntity, SuperBomSemanticFactEntity] }).initialize()
    service = new SuperBomImportService(ds.getRepository(SuperBomImportDatasetEntity))
    const family = await ds.getRepository(SuperBomFamilyEntity).save({ ...scopedColumns(scope), code: 'AUTO-MOTOR', name: '汽车电动机', status: 'active' })
    const model = emptySuperBomModel()
    model.terminology = [{ canonicalTerm: '额定功率', aliases: ['电机功率'] }]
    version = await ds.getRepository(SuperBomVersionEntity).save({ ...scopedColumns(scope), familyId: family.id, version: '1.0', status: 'published', revision: 3, model })
  }, 30000)
  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy()
    if (control?.isInitialized) { await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await control.destroy() }
  })

  it('exports a source-free published version and restores the complete model as a draft', async () => {
    const output = await service.exportPackage(scope, version.id)
    expect(parseSuperBomModelPackage(output.buffer)?.model).toEqual(version.model)
    expect(await service.inspect(output.buffer)).toMatchObject({ familyCode: 'AUTO-MOTOR', sourceDatasetCount: 0, metadata: { version: '1.0' } })
    const imported = await service.apply(scope, output.buffer, { version: 'round-trip' })
    const restored = await ds.getRepository(SuperBomVersionEntity).findOneByOrFail({ id: imported.versionId })
    expect(restored).toMatchObject({ status: 'draft', revision: 1, model: version.model })
    expect(await ds.getRepository(SuperBomImportDatasetEntity).count()).toBe(0)
    await expect(service.apply(scope, output.buffer, { targetVersionId: version.id, expectedRevision: 3 })).rejects.toThrow('revision_conflict')
    await expect(service.apply(scope, output.buffer, { targetVersionId: restored.id, expectedRevision: 99 })).rejects.toThrow('revision_conflict')
    await service.apply(scope, output.buffer, { targetVersionId: restored.id, expectedRevision: 1 })
    expect((await ds.getRepository(SuperBomVersionEntity).findOneByOrFail({ id: restored.id })).revision).toBe(2)
    await expect(service.exportPackage({ ...scope, organizationId: randomUUID() }, version.id)).rejects.toThrow('not_found')
    await expect(service.apply({ ...scope, organizationId: randomUUID() }, output.buffer, { targetVersionId: restored.id, expectedRevision: 2 })).rejects.toThrow('not_found')
  })

  it('imports a model into the selected draft and ignores package and request identity metadata', async () => {
    const families = ds.getRepository(SuperBomFamilyEntity), versions = ds.getRepository(SuperBomVersionEntity)
    const family = await families.save({ ...scopedColumns(scope), code: 'AUTO-TARGET', name: '目标汽车产品族', status: 'active' })
    const target = await versions.save({ ...scopedColumns(scope), familyId: family.id, version: 'target-0.1', status: 'draft', revision: 1, model: emptySuperBomModel() })
    const beforeCount = await versions.count(), output = await service.exportPackage(scope, version.id)
    const imported = await service.apply(scope, output.buffer, { targetVersionId: target.id, expectedRevision: 1,
      familyCode: 'IGNORED-CODE', familyName: 'Ignored name', version: 'ignored-version' })
    expect(imported.versionId).toBe(target.id)
    expect(await versions.findOneByOrFail({ id: target.id })).toMatchObject({ familyId: family.id, version: 'target-0.1', status: 'draft', revision: 2, model: version.model })
    expect(await families.findOneByOrFail({ id: family.id })).toMatchObject({ code: family.code, name: family.name })
    expect(await versions.count()).toBe(beforeCount)
    await expect(service.apply(scope, output.buffer, { targetVersionId: target.id, expectedRevision: 1 })).rejects.toThrow('revision_conflict')
    expect((await versions.findOneByOrFail({ id: target.id })).revision).toBe(2)
    expect(await versions.findOneByOrFail({ id: version.id })).toMatchObject({ revision: 3, status: 'published', model: version.model })
  })

  it('still exports source bytes and semantics for a version with one imported dataset', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'auto-sbom-export-'))
    try {
      execFileSync('python3', ['-c', `import sys\nfrom pathlib import Path\nsys.path.insert(0, sys.argv[1])\nfrom test_dynamic_bom_report import DynamicReportTests\nf=DynamicReportTests(); f.setUp(); f.output=Path(sys.argv[2]); f.write([f.row()]); f.run_conversion(); f.temp.cleanup()`, resolve('scripts/super-bom-import'), directory])
      const bytes = readFileSync(join(directory, readdirSync(directory).find(name => name.endsWith('.sbom.zip'))!))
      const input = await parseSuperBomImportPackage(bytes)
      const imported = await service.apply(scope, bytes, { familyCode: 'AUTO-SOURCE', version: 'source-1' })
      const output = await service.exportPackage(scope, imported.versionId), parsed = await parseSuperBomImportPackage(output.buffer)
      expect(parsed.records).toEqual(input.records)
      expect(parsed.nodes).toEqual(input.nodes)
      expect(parsed.descriptionCoverage?.length).toBeGreaterThan(0)
      const targetFamily = await ds.getRepository(SuperBomFamilyEntity).save({ ...scopedColumns(scope), code: 'AUTO-SOURCE-TARGET', name: '汽车来源导入目标', status: 'active' })
      const target = await ds.getRepository(SuperBomVersionEntity).save({ ...scopedColumns(scope), familyId: targetFamily.id, version: 'target-0.2', status: 'draft', revision: 1, model: emptySuperBomModel() })
      const copied = await service.apply(scope, output.buffer, { targetVersionId: target.id, expectedRevision: 1 })
      expect(copied.versionId).toBe(target.id)
      expect(await ds.getRepository(SuperBomVersionEntity).findOneByOrFail({ id: target.id })).toMatchObject({ familyId: targetFamily.id, version: 'target-0.2', revision: 2, status: 'draft' })
      const copiedOutput = await service.exportPackage(scope, target.id)
      expect((await parseSuperBomImportPackage(copiedOutput.buffer)).records).toEqual(input.records)
      const modelOnly = await service.exportPackage(scope, version.id)
      await expect(service.apply(scope, modelOnly.buffer, { familyCode: 'AUTO-SOURCE', targetVersionId: imported.versionId, expectedRevision: 1 })).rejects.toThrow('contains_dataset')
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }, 30000)
})
