jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PbomRootEntity, PbomNodeEntity, PbomNodeFeatureEntity } from '../../../infrastructure/entities'
import { scopedColumns } from '../../core/scope'
import { recallStructuralComponents, chooseStructuralCandidates } from './pbom-structure-recall'
import { engineeringConstraintSchema } from '../../../domain/component-constraints'
import { describeStructure } from '../../../domain/component-structure'

const suite = process.env.BOM_CATALOG_PG === '1' ? describe : describe.skip
suite('structure-first component retrieval in PostgreSQL', () => {
  let ds: DataSource, control: DataSource, correct: PbomRootEntity
  const schema = `bom_structure_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID() }
  const a = { objectClassRef: 'bearing', componentRole: 'front-bearing', bore: 10, bore_unit: 'mm', materialNamespace: 'automotive-test', sourcePlant: 'AUTO-PLANT', materialVersion: 'R1' }
  const target = describeStructure([{ nodeKey: 'root', attributes: { objectClassRef: 'wheel-hub' } }, { nodeKey: 'front', parentNodeKey: 'root', attributes: a }], 'AUTO-WHEEL').get('front')!
  const constraints = [engineeringConstraintSchema.parse({ key: 'bore', value: 10, unit: 'mm', source: 'requirement', sourceRef: 'contract:front-bore' })]
  beforeAll(async () => {
    const platform = process.env.BOM_PLATFORM_DIR!, require = createRequire(resolve(platform, 'package.json'))
    const env = require('dotenv').parse(readFileSync(resolve(platform, '.env')))
    const options = { type: 'postgres' as const, driver: require('pg'), host: env.DB_HOST, port: Number(env.DB_PORT), username: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME }
    control = await new DataSource(options).initialize(); await control.query(`CREATE SCHEMA "${schema}"`)
    ds = await new DataSource({ ...options, schema, entities: [PbomRootEntity, PbomNodeEntity, PbomNodeFeatureEntity], synchronize: true }).initialize()
    const runner = ds.createQueryRunner(); await runner.connect()
    try { await runner.query(`SET search_path TO "${schema}", public`); const sql = readFileSync(resolve(__dirname, '../../../../../migrations/0.14.0-structure-recall.sql'), 'utf8'); await runner.query(sql); await runner.query(sql) } finally { await runner.query('SET search_path TO public'); await runner.release() }
    const roots = ds.getRepository(PbomRootEntity), nodes = ds.getRepository(PbomNodeEntity)
    for (let i = 0; i < 62; i++) {
      const root = await roots.save(roots.create({ ...scopedColumns(scope), id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, rootExternalKey: `AUTO-${String(i).padStart(3,'0')}`, itemNumber: `AUTO-HUB-${i}`, name: 'Automotive wheel assembly', productFamily: 'AUTO-WHEEL', sourceType: 'agent', sourceSystem: 'neutral-test', superBomFamilyId: randomUUID(), superBomVersionId: randomUUID(), superBomVersion: 'R1', superBomContentHash: 'model', contentHash: `hash-${i}`, importedAt: new Date() }))
      if (i === 61) correct = root
      await nodes.save(nodes.create({ ...scopedColumns(scope), rootId: root.id, nodeKey: 'root', level: 0, itemNumber: root.itemNumber, name: root.name, attributes: { objectClassRef: i === 61 ? 'wheel-hub' : 'accessory-carrier' } }))
      const count = i === 0 ? 1001 : 1
      await nodes.save(Array.from({ length: count }, (_,n) => nodes.create({ ...scopedColumns(scope), rootId: root.id, nodeKey: `front-${n}`, parentNodeKey: 'root', level: 1, itemNumber: i === 61 ? 'AUTO-B-CORRECT' : 'AUTO-A-HUB', name: 'Bearing', attributes: a })), { chunk: 250 })
    }
  }, 30000)
  afterAll(async () => { if (ds?.isInitialized) await ds.destroy(); if (control?.isInitialized) { await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await control.destroy() } })
  it('ranks an alternative code beyond root 50 ahead of 1,000 same-material occurrences', async () => {
    const result = await recallStructuralComponents(ds.manager, scope, { target, constraints })
    expect(result.diagnostics).toMatchObject({ complete: true, roots: 62, scanned: 1124, eligible: 1062 })
    expect(result.diagnostics.pages).toBe(3)
    expect(result.candidates[0].node.itemNumber).toBe('AUTO-B-CORRECT')
    expect(result.candidates[0].root.id).toBe(correct.id)
    expect(result.candidates.filter(c => c.node.itemNumber === 'AUTO-A-HUB').length).toBeLessThanOrEqual(4)
    expect(chooseStructuralCandidates([...result.candidates].reverse().map(c => ({ ...c, node: Object.assign(new PbomNodeEntity(), c.node, { id: randomUUID() }) })))[0].node.itemNumber).toBe('AUTO-B-CORRECT')
    const oldRoots = await ds.getRepository(PbomRootEntity).find({ order: { id: 'ASC' }, take: 50 })
    expect(oldRoots.some(r => r.id === correct.id)).toBe(false)
    await ds.query(`UPDATE "${schema}"."plugin_bom_lifecycle_pbom_node" SET id = gen_random_uuid()`)
    expect((await recallStructuralComponents(ds.manager, scope, { target, constraints })).candidates[0].node.itemNumber).toBe('AUTO-B-CORRECT')
  })
  it('checks target engineering values before top-K, preserves unknowns and never guesses missing roles', async () => {
    await ds.getRepository(PbomNodeEntity).update({ rootId: correct.id, nodeKey: 'front-0' }, { attributes: { ...a, bore: 8 } })
    const rejected = await recallStructuralComponents(ds.manager, scope, { target, constraints })
    expect(rejected.candidates.some(c => c.root.id === correct.id)).toBe(false)
    expect(rejected.diagnostics.rejected).toBe(1)
    await ds.getRepository(PbomNodeEntity).update({ rootId: correct.id, nodeKey: 'front-0' }, { attributes: { ...a, bore: null, componentRole: null } })
    const unknown = await recallStructuralComponents(ds.manager, scope, { target, constraints })
    expect(unknown.candidates.find(c => c.root.id === correct.id)?.uncertain).toBe(true)
    await ds.getRepository(PbomNodeEntity).update({ rootId: correct.id, nodeKey: 'front-0' }, { attributes: a })
  })
  it('reports budget exhaustion and isolates organizations', async () => {
    expect((await recallStructuralComponents(ds.manager, scope, { target, constraints }, 501)).diagnostics).toMatchObject({ complete: false, scanned: 501, warnings: ['structure_scan_budget_exhausted'] })
    expect((await recallStructuralComponents(ds.manager, { ...scope, organizationId: randomUUID() }, { target, constraints })).candidates).toHaveLength(0)
  })
  it('invalidates results if the active PBOM manifest changes during the scan', async () => {
    const repository = ds.getRepository(PbomRootEntity), read = repository.find.bind(repository); let calls = 0
    const spy = jest.spyOn(repository, 'find').mockImplementation(async options => { const roots = await read(options); if (++calls === 2) roots[0].contentHash = 'changed'; return roots })
    try { const result = await recallStructuralComponents(ds.manager, scope, { target, constraints }); expect(result.candidates).toEqual([]); expect(result.diagnostics.warnings).toContain('structure_sources_changed') } finally { spy.mockRestore() }
  })
})
