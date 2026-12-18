jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { LifecycleCaseEntity, OutboxEventEntity } from '../../infrastructure/entities'
import { DocumentBomCaseEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity } from '../../document-bom/runtime/document-bom.entities'
import { DocumentBomStore } from '../../document-bom/runtime/document-bom.store'
import { DOCUMENT_BOM_BLUEPRINTS } from '../../document-bom/blueprints'
import { DOCUMENT_BOM_INTAKE_FEATURE } from '../../document-bom/runtime/capability-contracts'
import type { DocumentActor } from '../../document-bom/runtime/contracts'
import { LifecycleStore } from '../../application/core/lifecycle-store.service'
import { scopedColumns } from '../../application/core/scope'
import { BomPipelineRefreshEntity } from './bom-pipeline.entity'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('BOM business mutation and pipeline refresh transaction', () => {
  const schema = `bom_mutation_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const actor: DocumentActor = { surface: 'view', agentKey: 'Agent_InquiryEngineer', features: [DOCUMENT_BOM_INTAKE_FEATURE], scope }
  const entities = [LifecycleCaseEntity, OutboxEventEntity, DocumentBomCaseEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity, BomPipelineRefreshEntity]
  let db: DataSource, entity: LifecycleCaseEntity
  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false })
    await db.initialize()
    const runner = db.createQueryRunner()
    try {
      await runner.createSchema(schema, true)
      for (const entity of entities) await runner.createTable(Table.create(db.getMetadata(entity), db.driver), false, false, false)
    } finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  beforeEach(async () => {
    const blueprint = DOCUMENT_BOM_BLUEPRINTS[0]
    entity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(),
      title: 'Automotive component pipeline acceptance', flowTemplateKey: blueprint.templateKey, flowTemplateVersion: blueprint.version,
      workspaceProjectId: randomUUID(), projectProvisioningStatus: 'ready' })
    await db.getRepository(DocumentBomCaseEntity).save({ ...scopedColumns(scope), caseId: entity.id, kind: blueprint.kind })
  })
  const refreshes = () => db.getRepository(BomPipelineRefreshEntity).findBy({ caseId: entity.id })
  const input = () => ({ caseId: entity.id, expectedRevision: 1, operationId: randomUUID() })
  const confirm = async (request = input()) => new DocumentBomStore(db).mutate(actor, 'confirm_products', request, async tx => {
    tx.documentCase.productsConfirmed = true
    return { status: 'confirmed' }
  })
  it('commits a human decision and refresh obligation once across request replay', async () => {
    const request = input(), receipt = await confirm(request)
    expect(await confirm(request)).toEqual(receipt)
    expect(await refreshes()).toEqual([expect.objectContaining({ projectId: entity.workspaceProjectId, status: 'pending', createdById: scope.userId })])
    expect(await db.getRepository(DocumentBomOperationEntity).countBy({ caseId: entity.id })).toBe(1)
    expect(await db.getRepository(DocumentBomCaseEntity).findOneByOrFail({ caseId: entity.id })).toMatchObject({ productsConfirmed: true, revision: 2 })
  })
  it('rolls back decision, revisions and receipt when the durable projection obligation cannot be saved', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'projection outbox unavailable'; END $$`)
    await db.query(`CREATE TRIGGER reject_refresh BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_pipeline_refresh FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_refresh()`)
    try { await expect(confirm()).rejects.toThrow('projection outbox unavailable') }
    finally { await db.query(`DROP TRIGGER reject_refresh ON "${schema}".plugin_bom_lifecycle_pipeline_refresh`) }
    expect(await db.getRepository(DocumentBomCaseEntity).findOneByOrFail({ caseId: entity.id })).toMatchObject({ productsConfirmed: false, revision: 1 })
    expect(await db.getRepository(LifecycleCaseEntity).findOneByOrFail({ id: entity.id })).toMatchObject({ revision: 1 })
    expect(await db.getRepository(DocumentBomOperationEntity).countBy({ caseId: entity.id })).toBe(0)
    expect(await refreshes()).toHaveLength(0)
  })
  it('records the legacy domain event and projection obligation in the same transaction', async () => {
    const store = new LifecycleStore(db, {} as never, { reconcile: async () => [] } as never)
    const record = (manager: import('typeorm').EntityManager) => store.record(manager, { caseId: entity.id, scope,
      eventType: 'TechnicalEvidenceAccepted', aggregateType: 'LifecycleCase', aggregateId: entity.id, idempotencyKey: randomUUID(),
      receipt: store.receipt(entity, 'LifecycleCase', entity.id, 'reviewing') })
    await expect(db.transaction(async manager => { await record(manager); throw new Error('abort') })).rejects.toThrow('abort')
    expect(await refreshes()).toHaveLength(0)
    expect(await db.getRepository(OutboxEventEntity).countBy({ caseId: entity.id })).toBe(0)
    await db.transaction(record)
    expect(await refreshes()).toHaveLength(1)
    expect(await db.getRepository(OutboxEventEntity).countBy({ caseId: entity.id })).toBe(1)
  })
  it('keeps unbound legacy Cases compatible without creating an unscoped refresh', async () => {
    await db.getRepository(LifecycleCaseEntity).update(entity.id, { workspaceProjectId: null, projectProvisioningStatus: 'pending' })
    await confirm()
    expect(await refreshes()).toHaveLength(0)
  })
})
