jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { LifecycleCustomerService } from './lifecycle-customer.service'
import { LifecycleCustomerEntity } from '../../infrastructure/entities/lifecycle-customer.entity'
import { LifecycleCaseEntity, CustomerKnowledgeFolderEntity } from '../../infrastructure/entities'
import { scopedColumns } from './scope'

const suite = process.env.BOM_CUSTOMER_PG === '1' ? describe : describe.skip
suite('customer registry in PostgreSQL', () => {
  let ds: DataSource, control: DataSource, customers: LifecycleCustomerService
  const schema = `bom_customers_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  beforeAll(async () => {
    const platform = process.env.BOM_PLATFORM_DIR!, require = createRequire(resolve(platform, 'package.json'))
    const env = require('dotenv').parse(readFileSync(resolve(platform, '.env')))
    const options = { type: 'postgres' as const, driver: require('pg'), host: env.DB_HOST, port: Number(env.DB_PORT), username: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME }
    control = await new DataSource(options).initialize()
    await control.query(`CREATE SCHEMA "${schema}"`)
    ds = await new DataSource({ ...options, schema, entities: [LifecycleCustomerEntity, LifecycleCaseEntity, CustomerKnowledgeFolderEntity], synchronize: true }).initialize()
    // Verify the additive migration and its repeatability against the registered entity.
    const runner = control.createQueryRunner(); await runner.connect()
    try {
      await runner.query(`SET search_path TO "${schema}", public`)
      await runner.query('DROP TABLE "plugin_bom_lifecycle_customer"')
      const sql = readFileSync(resolve(__dirname, '../../../../migrations/20260919-lifecycle-customers.sql'), 'utf8')
      await runner.query(sql); await runner.query(sql)
    } finally { await runner.query('SET search_path TO public'); await runner.release() }
    customers = new LifecycleCustomerService(ds)
  }, 30000)
  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy()
    if (control?.isInitialized) { await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await control.destroy() }
  })
  it('persists zero-scenario customers and safely deduplicates simultaneous retries', async () => {
    await Promise.all([customers.create('CUST-001', scope), customers.create('CUST-001', scope)])
    expect(await ds.getRepository(LifecycleCustomerEntity).count()).toBe(1)
    expect(await customers.list(scope)).toEqual([expect.objectContaining({ customerCode: 'CUST-001', caseCount: 0 })])
  })
  it('merges legacy Case and knowledge customers without inflating counts, with scoped search and pagination', async () => {
    await ds.getRepository(LifecycleCaseEntity).save(ds.getRepository(LifecycleCaseEntity).create({ ...scopedColumns(scope), caseNo: 'AUTO-CASE-001', title: '示例汽车电机场景', customerCode: 'CUST-001', caseType: 'bom', flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 1, stage: 'inquiry_draft', status: 'draft' }))
    await ds.getRepository(CustomerKnowledgeFolderEntity).save(ds.getRepository(CustomerKnowledgeFolderEntity).create({ ...scopedColumns(scope), customerCode: 'CUST-001', layer: 'source', folderKind: 'root', knowledgebaseId: 'auto-kb', folderId: 'auto-folder', folderPath: 'customers/CUST-001' }))
    await ds.getRepository(CustomerKnowledgeFolderEntity).save(ds.getRepository(CustomerKnowledgeFolderEntity).create({ ...scopedColumns(scope), customerCode: 'LEGACY-CUSTOMER', layer: 'source', folderKind: 'root', knowledgebaseId: 'auto-kb', folderId: 'legacy-folder', folderPath: 'customers/LEGACY-CUSTOMER' }))
    expect(await customers.list(scope, 1, 20, 'LEGACY')).toEqual([expect.objectContaining({ customerCode: 'LEGACY-CUSTOMER', caseCount: 0 })])
    await customers.create('CUST-002', scope)
    const otherOrg = { ...scope, organizationId: randomUUID() }
    await customers.create('CUST-003', otherOrg)
    expect(await customers.list(scope, 1, 20, 'CUST-001')).toEqual([expect.objectContaining({ customerCode: 'CUST-001', caseCount: 1 })])
    expect((await customers.list(scope, 1, 20, 'CUST-')).map(row => row.customerCode).sort()).toEqual(['CUST-001', 'CUST-002'])
    expect(await customers.list(otherOrg)).toEqual([expect.objectContaining({ customerCode: 'CUST-003', caseCount: 0 })])
    const first = await customers.list(scope, 1, 1, 'CUST-')
    expect(first).toHaveLength(2) // one look-ahead row signals another page
    expect(await customers.list(scope, 2, 1, 'CUST-')).toEqual([first[1]])
    expect(await customers.list({ ...scope, tenantId: randomUUID() })).toEqual([])
  })
})
