jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as XLSX from 'xlsx'
import { MaterialCatalogService } from './material-catalog.service'
import { MATERIAL_CATALOG_ENTITIES, MaterialCatalogSnapshotEntity } from '../../../infrastructure/entities/material-catalog.entities'
import { ComponentSelectionService } from '../../../document-bom/runtime/component-selection.service'
import { autoDeclaration, automotiveWorkbook } from './material-catalog.fixtures'
import { engineeringConstraintSchema } from '../../../domain/component-constraints'
import { materialDecisionSchema } from '../../../document-bom/runtime/component-change-contracts'

const suite = process.env.BOM_CATALOG_PG === '1' ? describe : describe.skip
suite('material catalog and exhaustive selection in PostgreSQL', () => {
  let ds: DataSource, control: DataSource, catalog: MaterialCatalogService, selection: ComponentSelectionService
  const schema = `bom_catalog_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  beforeAll(async () => {
    const platform = process.env.BOM_PLATFORM_DIR!, require = createRequire(resolve(platform, 'package.json'))
    const env = require('dotenv').parse(readFileSync(resolve(platform, '.env')))
    const options = { type: 'postgres' as const, driver: require('pg'), host: env.DB_HOST, port: Number(env.DB_PORT), username: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME }
    control = await new DataSource(options).initialize(); await control.query(`CREATE SCHEMA "${schema}"`)
    const runner = control.createQueryRunner(); await runner.connect()
    try {
      await runner.query(`SET search_path TO "${schema}", public`)
      await runner.query('CREATE TABLE "plugin_bom_lifecycle_pbom_search_projection" (id uuid PRIMARY KEY, "indexVersion" varchar)')
      const migration = readFileSync(resolve(__dirname, '../../../../../migrations/0.13.0-material-catalog.sql'), 'utf8')
      await runner.query(migration); await runner.query(migration)
    } finally { await runner.query('SET search_path TO public'); await runner.release() }
    ds = await new DataSource({ ...options, schema, entities: MATERIAL_CATALOG_ENTITIES, synchronize: false }).initialize()
    catalog = new MaterialCatalogService(ds); selection = new ComponentSelectionService(catalog)
  }, 30000)
  afterAll(async () => { if (ds?.isInitialized) await ds.destroy(); if (control?.isInitialized) { await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await control.destroy() } })
  const scan = (bore: number, taskScope = scope) => ds.transaction(manager => selection.evaluate(manager, taskScope, {
    investigations: [{ id: 'structure_node:front-bearing', featureKeys: ['bore'], ownerKind: 'structure_node', ownerRef: 'front-bearing', nodeKeys: [], constraints: [], unresolved: [], catalogScope: { namespace: autoDeclaration.namespace, plant: 'AUTO-PLANT', materialClass: 'bearing', componentRole: 'front-bearing' } }],
    constraints: [engineeringConstraintSchema.parse({ key: 'bore', value: bore, unit: 'mm', source: 'requirement', sourceRef: 'bore' })], candidates: [], search: '前桥轮端轴承', limit: 5
  }))
  it('imports idempotently, publishes atomically, scans beyond the first 250 materials and retains paged rejection evidence', async () => {
    const file = automotiveWorkbook(401, '20'), book = XLSX.read(file.buffer, { type: 'buffer' })
    book.Sheets['物料特征']['E402'] = { t: 's', v: '10' }
    file.buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
    const declaration = { ...autoDeclaration, expectedCount: 401 }
    const [a,b] = await Promise.all([catalog.importWorkbook(scope, file, declaration), catalog.importWorkbook(scope, file, declaration)])
    expect(a.snapshot.id).toBe(b.snapshot.id); expect(a.unchanged !== b.unchanged).toBe(true)
    expect((await scan(10)).materialDecision.status).toBe('needs_verification')
    await catalog.publish(scope, { snapshotId: a.snapshot.id, expectedRevision: 1 })
    expect((await catalog.publish(scope, { snapshotId: a.snapshot.id, expectedRevision: 1 })).unchanged).toBe(true)
    const result = await scan(10)
    expect(() => materialDecisionSchema.parse(result.materialDecision)).not.toThrow()
    expect(result.materialDecision).toMatchObject({ status: 'existing_material_available', evaluated: 401, total: 401, compatible: 1, unknown: 0, complete: true })
    expect(result.candidates[0]).toMatchObject({ materialNo: 'AUTO-B-400', status: 'compatible' })
    expect((await selection.page(ds.manager, scope, result.selectionId, 300, 50)).items).toHaveLength(50)
    expect((await scan(12)).materialDecision).toMatchObject({ status: 'new_code_required', evaluated: 401, complete: true })
    const alias = await catalog.searchMaterials({ namespace: declaration.namespace, plant: 'AUTO-PLANT', materialClass: 'bearing', search: '前桥轴承' }, scope)
    expect(alias.items[0].materialNo).toBe('AUTO-B-0'); expect(alias.complete).toBe(false)
    const other = { ...scope, organizationId: randomUUID() }
    expect((await scan(10, other)).materialDecision.status).toBe('needs_verification')
    expect((await catalog.list(other)).total).toBe(0)
    await expect(catalog.publish(other, { snapshotId: a.snapshot.id, expectedRevision: 1 })).rejects.toThrow()
    const replacement = await catalog.importWorkbook(scope, automotiveWorkbook(1, ''), autoDeclaration)
    await catalog.publish(scope, { snapshotId: replacement.snapshot.id, expectedRevision: 1 })
    await expect(selection.assertCurrent(ds.manager, scope, result.candidates[0])).rejects.toMatchObject({ code: 'catalog_snapshot_stale' })
    expect((await scan(12)).materialDecision).toMatchObject({ status: 'needs_verification', unknown: 1 })
    expect((await catalog.list(scope)).items.some(s => s.status === 'superseded')).toBe(true)
  }, 30000)
  it('blocks invalid counts and overlapping scope; incomplete or expired catalogs cannot prove absence', async () => {
    const invalid = await catalog.importWorkbook(scope, automotiveWorkbook(), { ...autoDeclaration, expectedCount: 2 })
    await expect(catalog.publish(scope, { snapshotId: invalid.snapshot.id, expectedRevision: 1 })).rejects.toMatchObject({ code: 'catalog_validation_failed' })
    const overlap = await catalog.importWorkbook(scope, automotiveWorkbook(), { ...autoDeclaration, plants: ['AUTO-PLANT', 'OTHER'] })
    await expect(catalog.publish(scope, { snapshotId: overlap.snapshot.id, expectedRevision: 1 })).rejects.toMatchObject({ code: 'catalog_coverage_overlap' })
    const partial = await catalog.importWorkbook(scope, automotiveWorkbook(), { ...autoDeclaration, complete: false })
    await catalog.publish(scope, { snapshotId: partial.snapshot.id, expectedRevision: 1 })
    expect((await scan(12)).materialDecision).toMatchObject({ status: 'needs_verification', complete: false })
    expect((await scan(10)).materialDecision.status).toBe('existing_material_available')
    // Simulate elapsed validity in this disposable schema; production publication never mutates catalog facts.
    await ds.getRepository(MaterialCatalogSnapshotEntity).update({ id: partial.snapshot.id }, { declaration: { ...autoDeclaration, complete: false, validUntil: '2026-01-02T00:00:00Z' } })
    expect((await scan(10)).materialDecision.status).toBe('needs_verification')
  })
  it('validates settings, repairs draft declarations and republishes copies without modifying published evidence', async () => {
    const declaration = { ...autoDeclaration, namespace: 'automotive-settings' }
    const future = new Date(Date.now() + 3600000).toISOString()
    await expect(catalog.importWorkbook(scope, automotiveWorkbook(), { ...declaration, exportedAt: future })).rejects.toMatchObject({ code: 'catalog_exported_in_future' })
    await expect(catalog.importWorkbook(scope, automotiveWorkbook(), { ...declaration, validUntil: '2026-01-02T00:00:00Z' })).rejects.toMatchObject({ code: 'catalog_expired' })
    const imported = await catalog.importWorkbook(scope, automotiveWorkbook(), { ...declaration, expectedCount: 2, plants: ['OTHER-AUTO-PLANT'] })
    const input = { snapshotId: imported.snapshot.id, expectedRevision: 1, declaration }
    await expect(catalog.updateSettings(scope, { ...input, declaration: { ...declaration, exportedAt: future } })).rejects.toMatchObject({ code: 'catalog_exported_in_future' })
    await expect(catalog.updateSettings({ ...scope, organizationId: randomUUID() }, input)).rejects.toThrow()
    await expect(catalog.updateSettings({ ...scope, userId: undefined }, input)).rejects.toMatchObject({ code: 'catalog_human_publication_required' })
    await expect(catalog.updateSettings(scope, { ...input, declaration: { ...declaration, namespace: 'another-auto-source' } })).rejects.toMatchObject({ code: 'catalog_namespace_immutable' })
    const corrected = await catalog.updateSettings(scope, input)
    expect(corrected.snapshot).toMatchObject({ id: imported.snapshot.id, revision: 2, status: 'draft', issues: [] })
    await expect(catalog.updateSettings(scope, input)).rejects.toMatchObject({ code: 'catalog_revision_stale' })
    const published = await catalog.publish(scope, { snapshotId: corrected.snapshot.id, expectedRevision: 2 })
    const sourceItems = await catalog.items(scope, published.snapshot.id)
    const changed = { snapshotId: published.snapshot.id, expectedRevision: 3, declaration: { ...declaration, title: 'Automotive catalog updated', validUntil: '2098-12-31T00:00:00Z' } }
    const [copy, retry] = await Promise.all([catalog.updateSettings(scope, changed), catalog.updateSettings(scope, changed)])
    expect(copy.snapshot.id).toBe(retry.snapshot.id)
    expect(copy.snapshot.id).not.toBe(published.snapshot.id)
    expect(copy.snapshot).toMatchObject({ status: 'draft', revision: 1, issues: [] })
    const source = await ds.getRepository(MaterialCatalogSnapshotEntity).findOneByOrFail({ id: published.snapshot.id })
    expect(source).toMatchObject({ status: 'published', revision: 3, contentHash: published.snapshot.contentHash, declaration })
    const copyItems = await catalog.items(scope, copy.snapshot.id)
    expect(copyItems.items[0]).toMatchObject({ materialNo: sourceItems.items[0].materialNo, aliases: sourceItems.items[0].aliases, componentRoles: sourceItems.items[0].componentRoles, features: sourceItems.items[0].features })
    expect(copyItems.items[0].id).not.toBe(sourceItems.items[0].id)
    await catalog.publish(scope, { snapshotId: copy.snapshot.id, expectedRevision: 1 })
    expect(await ds.getRepository(MaterialCatalogSnapshotEntity).findOneByOrFail({ id: published.snapshot.id })).toMatchObject({ status: 'superseded', contentHash: published.snapshot.contentHash })
    await expect(catalog.updateSettings(scope, changed)).rejects.toMatchObject({ code: 'catalog_revision_stale' })
  })
  it('keeps workbook errors when settings are edited', async () => {
    const file = automotiveWorkbook(), book = XLSX.read(file.buffer, { type: 'buffer' })
    book.Sheets['物料特征']['E2'] = { t: 's', v: 'invalid json' }
    file.buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
    const declaration = { ...autoDeclaration, namespace: 'automotive-settings-invalid' }
    const imported = await catalog.importWorkbook(scope, file, declaration)
    const edited = await catalog.updateSettings(scope, { snapshotId: imported.snapshot.id, expectedRevision: 1, declaration: { ...declaration, title: 'Automotive revised draft' } })
    expect(edited.snapshot.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'catalog_feature_value_invalid' })]))
    await expect(catalog.publish(scope, { snapshotId: edited.snapshot.id, expectedRevision: 2 })).rejects.toMatchObject({ code: 'catalog_validation_failed' })
  })
  it('reports distinct publication time errors for previously saved drafts', async () => {
    const declaration = { ...autoDeclaration, namespace: 'automotive-time-validation' }
    const imported = await catalog.importWorkbook(scope, automotiveWorkbook(), declaration)
    const input = { snapshotId: imported.snapshot.id, expectedRevision: 1 }
    const repository = ds.getRepository(MaterialCatalogSnapshotEntity)
    // Simulate a legacy draft in the disposable test schema.
    await repository.update({ id: input.snapshotId }, { declaration: { ...declaration, exportedAt: new Date(Date.now() + 3600000).toISOString() } })
    await expect(catalog.publish(scope, input)).rejects.toMatchObject({ code: 'catalog_exported_in_future' })
    await repository.update({ id: input.snapshotId }, { declaration: { ...declaration, validUntil: '2026-01-02T00:00:00Z' } })
    await expect(catalog.publish(scope, input)).rejects.toMatchObject({ code: 'catalog_expired' })
    const repaired = await catalog.updateSettings(scope, { ...input, declaration })
    await expect(catalog.publish(scope, { ...input, expectedRevision: repaired.snapshot.revision })).resolves.toMatchObject({ snapshot: { status: 'published' } })
  })
  it('searches original remark text with literal wildcards, correct pagination and scope isolation', async () => {
    const file = automotiveWorkbook(3), book = XLSX.read(file.buffer, { type: 'buffer' })
    const remarks = ['Sealed automotive bearing\nTolerance 10%_A\\B; quote "front"', 'Sealed rear automotive bearing', 'General automotive bearing']
    XLSX.utils.sheet_add_aoa(book.Sheets['物料特征'], remarks.map((text, i) => [`AUTO-B-${i}`, 'R1', 'AUTO-PLANT', 'source_remark', JSON.stringify(text), '']), { origin: -1 })
    file.buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
    const declaration = { ...autoDeclaration, namespace: 'automotive-remarks', expectedCount: 3 }
    const imported = await catalog.importWorkbook(scope, file, declaration)
    const first = await catalog.items(scope, imported.snapshot.id, 0, 1, 'sealed')
    expect(first.total).toBe(2); expect(first.items).toHaveLength(1)
    expect((await catalog.items(scope, imported.snapshot.id, 1, 1, 'SEALED')).items[0].materialNo).toBe('AUTO-B-1')
    expect((await catalog.items(scope, imported.snapshot.id, 0, 50, '10%_A\\B')).items[0].materialNo).toBe('AUTO-B-0')
    expect((await catalog.items(scope, imported.snapshot.id, 0, 50, 'quote "front"')).total).toBe(1)
    expect(first.items[0].features.find(f => f.key === 'source_remark')?.value).toBe(remarks[0])
    const otherDraft = await catalog.importWorkbook(scope, automotiveWorkbook(), { ...autoDeclaration, namespace: 'automotive-no-remarks' })
    expect((await catalog.items(scope, otherDraft.snapshot.id, 0, 50, 'sealed')).total).toBe(0)
    await catalog.publish(scope, { snapshotId: imported.snapshot.id, expectedRevision: 1 })
    const query = { namespace: declaration.namespace, plant: 'AUTO-PLANT', materialClass: 'bearing', search: 'sealed', limit: 1 }
    const result = await catalog.searchMaterials(query, scope)
    expect(result).toMatchObject({ total: 2, nextOffset: 1, complete: false, reasons: ['catalog_text_filtered'] })
    expect(result.items).toHaveLength(1)
    expect((await catalog.searchMaterials(query, { ...scope, organizationId: randomUUID() })).total).toBe(0)
  })
  it('promotes structural evidence only when namespace, plant, material code and version identify the formal material', async () => {
    const imported = await catalog.importWorkbook(scope, automotiveWorkbook(301, '10'), { ...autoDeclaration, expectedCount: 301 })
    await catalog.publish(scope, { snapshotId: imported.snapshot.id, expectedRevision: 1 })
    const compare = (namespace: string) => ds.transaction(manager => selection.evaluate(manager, scope, {
      investigations: [{ id: 'structure_node:front', featureKeys: ['bore'], ownerKind: 'structure_node', ownerRef: 'front', nodeKeys: [], constraints: [], unresolved: [], catalogScope: { namespace: autoDeclaration.namespace, plant: 'AUTO-PLANT', materialClass: 'bearing', componentRole: 'front-bearing' } }],
      constraints: [engineeringConstraintSchema.parse({ key: 'bore', value: 10, unit: 'mm', source: 'requirement', sourceRef: 'bore' })],
      candidates: [{ id: 'neutral-structural-occurrence', source: 'pbom_library', materialNo: 'AUTO-B-300', name: 'Alternative bearing', unit: 'EA', retrieval: ['structure'],
        attributes: { materialNamespace: namespace, sourcePlant: 'AUTO-PLANT', materialVersion: 'R1', objectClassRef: 'bearing', bore: 10, bore_unit: 'mm' },
        structureEvidence: { rootId: randomUUID(), nodeKey: 'front', revision: 1, contentHash: 'neutral', score: 90, matched: ['role', 'parentClass'], unknown: [], descriptor: { ancestorPath: [], siblingRoles: {}, complete: true } } }], search: 'neutral structural alternative', limit: 5
    }))
    const linked = await compare(autoDeclaration.namespace)
    expect(linked.candidates[0]).toMatchObject({ materialNo: 'AUTO-B-300', source: 'material_master', status: 'compatible', retrieval: ['material_master', 'structure'], structureEvidence: { score: 90 } })
    const unlinked = await compare('another-source')
    expect(unlinked.candidates.every(c => !c.structureEvidence)).toBe(true)
    expect(linked.materialDecision).toMatchObject({ evaluated: 301, compatible: 301, unknown: 0, complete: true, status: 'existing_material_available' })
  })
})
