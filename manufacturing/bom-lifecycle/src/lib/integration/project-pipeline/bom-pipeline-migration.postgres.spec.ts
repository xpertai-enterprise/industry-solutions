jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DataSource, Table } from 'typeorm'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { BomPipelineProjectionEntity, BomPipelineRefreshEntity } from './bom-pipeline.entity'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite.each(['empty', 'orm-precreated'])('BOM pipeline production migration (%s)', layout => {
  const schema = `bom_migration_${randomUUID().replaceAll('-', '')}`
  const entities = [LifecycleCaseEntity, LifecycleAgentExecutionEntity, BomPipelineProjectionEntity, BomPipelineRefreshEntity]
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const sql = readFileSync(join(process.cwd(), 'migrations/20261018-project-pipeline.sql'), 'utf8')
  let db: DataSource, entity: LifecycleCaseEntity
  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false, extra: { options: `-c search_path=${schema},public` } })
    await db.initialize()
    const runner = db.createQueryRunner()
    try {
      await runner.createSchema(schema, true)
      for (const entity of layout === 'empty' ? entities.slice(0, 2) : entities) {
        await runner.createTable(Table.create(db.getMetadata(entity), db.driver))
      }
    } finally { await runner.release() }
    await db.query(sql)
    await db.query(sql)
    entity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(), title: 'Automotive component acceptance', flowTemplateKey: 'automotive-acceptance', flowTemplateVersion: 1 })
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  const refresh = () => ({ ...scopedColumns(scope), caseId: entity.id, projectId: randomUUID(), status: 'pending' as const })
  it('keeps all migration-owned scope and state constraints validated', async () => {
    const result = await db.query("SELECT count(*)::int AS count FROM pg_constraint WHERE connamespace = to_regnamespace($1) AND conname IN ('bom_pipeline_projection_scope','bom_pipeline_refresh_scope','bom_pipeline_refresh_status') AND convalidated", [schema])
    expect(result[0].count).toBe(3)
    await db.getRepository(BomPipelineRefreshEntity).insert(refresh())
  })
  it('rejects cross-Case scope and restores a missing foreign key on rerun', async () => {
    await expect(db.getRepository(BomPipelineRefreshEntity).insert({ ...refresh(), scopeKey: randomUUID() })).rejects.toMatchObject({ driverError: { code: '23503' } })
    await db.query('ALTER TABLE plugin_bom_lifecycle_pipeline_refresh DROP CONSTRAINT bom_pipeline_refresh_scope')
    await db.query(sql)
    await expect(db.getRepository(BomPipelineRefreshEntity).insert({ ...refresh(), scopeKey: randomUUID() })).rejects.toMatchObject({ driverError: { code: '23503' } })
  })
  it('rejects invalid refresh states even for ORM-created tables', async () => {
    const row = await db.getRepository(BomPipelineRefreshEntity).save(refresh())
    await expect(db.query('UPDATE plugin_bom_lifecycle_pipeline_refresh SET status = $1 WHERE id = $2', ['invalid', row.id])).rejects.toMatchObject({ driverError: { code: '23514' } })
  })
})
