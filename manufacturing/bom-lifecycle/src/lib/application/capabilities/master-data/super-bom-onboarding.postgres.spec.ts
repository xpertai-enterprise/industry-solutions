jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { SuperBomService } from './super-bom.service'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../../infrastructure/entities/master-data.entities'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw Error('Dedicated test database required')
const suite = url ? describe : describe.skip
suite('Super BOM first draft onboarding', () => {
  const schema = `sbom_onboarding_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  let db: DataSource, service: SuperBomService
  beforeAll(async () => {
    db = await new DataSource({ type: 'postgres', url, schema, entities: [SuperBomFamilyEntity, SuperBomVersionEntity] }).initialize()
    await db.query(`CREATE SCHEMA "${schema}"`)
    await db.synchronize()
    service = new SuperBomService(db.getRepository(SuperBomFamilyEntity), db.getRepository(SuperBomVersionEntity))
  })
  afterAll(async () => {
    if (db?.isInitialized) { await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await db.destroy() }
  })

  it('creates a selected importable 1.0 draft together with its family', async () => {
    const result = await service.createFamily(scope, { code: 'motor', name: 'Motor' })
    expect(result.version).toMatchObject({ version: '1.0', status: 'draft', revision: 1 })
    expect((await service.getVersion(scope, result.version!.id)).family.id).toBe(result.id)
    await expect(service.createFamily(scope, { code: 'motor', name: 'Duplicate' })).rejects.toThrow('已存在')
    expect(await db.getRepository(SuperBomVersionEntity).countBy({ familyId: result.id })).toBe(1)
  })

  it('rolls back the family if creating its first version fails', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_version() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'draft write failed'; END $$`)
    await db.query(`CREATE TRIGGER reject_version BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_super_bom_version FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_version()`)
    try { await expect(service.createFamily(scope, { code: 'rollback', name: 'Rollback' })).rejects.toThrow('draft write failed') }
    finally { await db.query(`DROP TRIGGER reject_version ON "${schema}".plugin_bom_lifecycle_super_bom_version`) }
    expect(await db.getRepository(SuperBomFamilyEntity).countBy({ code: 'ROLLBACK' })).toBe(0)
  })

  it('repairs an empty family once under concurrent upload preparation', async () => {
    const family = await service.createFamily(scope, { code: 'legacy', name: 'Legacy' }, { initialDraft: false })
    expect(family.version).toBeUndefined()
    const [first, second] = await Promise.all([service.ensureInitialDraft(scope, family.id), service.ensureInitialDraft(scope, family.id)])
    expect(first.version.id).toBe(second.version.id)
    expect(await db.getRepository(SuperBomVersionEntity).countBy({ familyId: family.id })).toBe(1)
    await expect(service.ensureInitialDraft({ ...scope, organizationId: randomUUID() }, family.id)).rejects.toThrow()
  })

  it('does not replace a released version or guess among multiple versions', async () => {
    const family = await service.createFamily(scope, { code: 'released', name: 'Released' })
    await db.getRepository(SuperBomVersionEntity).update(family.version!.id, { status: 'published' })
    await expect(service.ensureInitialDraft(scope, family.id)).rejects.toThrow('已有版本')
    expect(await db.getRepository(SuperBomVersionEntity).countBy({ familyId: family.id })).toBe(1)
    const multiple = await service.createFamily(scope, { code: 'multiple', name: 'Multiple' })
    await service.createDraft(scope, { familyId: multiple.id })
    await expect(service.ensureInitialDraft(scope, multiple.id)).rejects.toThrow('已有版本')
  })
})
