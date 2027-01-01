jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  AssistantTaskRuntimeCapability: { key: 'assistant' }, XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'),
  GLOBAL_ORGANIZATION_SCOPE: 'global', MANAGED_QUEUE_SERVICE_TOKEN: Symbol('queue'), PluginJobProcessor: () => () => undefined
}))
jest.mock('./document-match-search', () => ({ searchDocumentReferences: jest.fn() }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { scopedColumns } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { LifecycleCaseEntity, OutboxEventEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import { BomPipelineRefreshEntity } from '../../integration/project-pipeline/bom-pipeline.entity'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { DocumentBomStore, documentHash, documentPayload } from './document-bom.store'
import { DocumentEngineeringService } from './document-engineering.service'
import { ReferenceMatchRecoveryService } from './reference-match-recovery.service'
import { ReferenceMatchRecoveryScanner, ReferenceMatchRecoveryProcessor } from './reference-match-recovery.processor'
import { REFERENCE_MATCH_EVENT, referenceMatchKey } from './reference-match-outbox'
import { searchDocumentReferences } from './document-match-search'
import type { DocumentActor } from './contracts'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('durable confirmed-feature reference matching', () => {
  const schema = `reference_match_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }
  const actor: DocumentActor = { scope, surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'] }
  const entities = [LifecycleCaseEntity, OutboxEventEntity, SuperBomVersionEntity, DocumentBomCaseEntity,
    DocumentBomArtifactEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity, BomPipelineRefreshEntity]
  let db: DataSource, store: DocumentBomStore, engineering: DocumentEngineeringService, recovery: ReferenceMatchRecoveryService
  let subject: LifecycleCaseEntity, product: LifecycleCaseProductEntity
  const access = jest.fn(), published = jest.fn(), enqueue = jest.fn()
  const capabilities = { require: () => ({ getPublishedContext: published }) }
  const plugin = { tenantId: scope.tenantId, organizationId: 'global', scopeKey: `tenant:${scope.tenantId}:global` }
  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false })
    await db.initialize(); const runner = db.createQueryRunner()
    try { await runner.createSchema(schema, true); for (const target of entities) await runner.createTable(Table.create(db.getMetadata(target), db.driver), false, false, false) }
    finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  beforeEach(async () => {
    for (const target of entities) await db.getRepository(target).clear()
    for (const mock of [access, published, enqueue, jest.mocked(searchDocumentReferences)]) mock.mockReset()
    access.mockResolvedValue(randomUUID()); enqueue.mockResolvedValue({})
    published.mockResolvedValue({ primaryAgentKey: actor.agentKey, features: actor.features, templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME } })
    jest.mocked(searchDocumentReferences).mockResolvedValue({ selectedRootId: null, rootContentHash: null, candidates: [],
      features: [], lines: [], algorithm: 'feature-contract-v1', evaluatedAt: new Date().toISOString() })
    store = new DocumentBomStore(db); engineering = new DocumentEngineeringService(store)
    recovery = new ReferenceMatchRecoveryService(store, engineering, { executionProject: access }, capabilities as never)
    subject = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(), title: '汽车电机参考匹配恢复',
      flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 2, workspaceProjectId: randomUUID(), projectProvisioningStatus: 'ready' })
    await db.getRepository(DocumentBomCaseEntity).save({ ...scopedColumns(scope), caseId: subject.id, kind: 'contract', productsConfirmed: true })
    const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: [
      { revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'drive', definitionRevision: 1, ownerKind: 'root',
        ownerRef: 'root', key: 'drive', name: '驱动方式', requirementCategoryCode: 'auto', valueType: 'string', required: true }
    ], nodes: [], rules: [], featureBindings: [] }))
    const version = await db.getRepository(SuperBomVersionEntity).save({ ...scopedColumns(scope), familyId: randomUUID(), version: '1',
      status: 'published', contentHash: 'automotive-model', model: documentPayload(model) })
    product = await db.getRepository(LifecycleCaseProductEntity).save({ ...scopedColumns(scope), caseId: subject.id, lineNo: '1',
      input: { lineNo: '1', name: '汽车驱动电机', sourceReferences: [] }, artifacts: {}, phase: 'features_draft', extractionComplete: true })
    const context = await db.getRepository(DocumentBomArtifactEntity).save({ ...scopedColumns(scope), caseId: subject.id,
      productLineId: product.id, kind: 'context', revision: 1, contentHash: 'automotive-context', inputArtifacts: {},
      payload: { model: documentPayload(model), versionId: version.id, familyId: version.familyId, contentHash: version.contentHash!, version: '1' } })
    product.artifacts.context = context.id; await db.getRepository(LifecycleCaseProductEntity).save(product)
  })
  const events = () => db.getRepository(OutboxEventEntity).findBy({ caseId: subject.id, eventType: REFERENCE_MATCH_EVENT })
  const confirm = (operationId = randomUUID(), legacy = false) => store.mutate(actor, 'confirm_features', { caseId: subject.id,
    productLineId: product.id, expectedRevision: 1, operationId }, async tx => {
    const artifact = await store.artifact(tx, 'features', { observations: [{ featureKey: 'drive', value: '电驱', confidence: 1, evidence: [],
      humanReview: { artifactId: randomUUID(), reviewedById: scope.userId, reviewedAt: new Date().toISOString(), reason: '汽车产品人工确认' } }],
      intents: [], reviewedById: scope.userId, reviewedAt: new Date().toISOString() })
    tx.product!.artifacts.features = artifact.id; tx.product!.phase = 'features_confirmed'
    if (legacy) {
      // Seed an intent accepted by the previous plugin version, including its original operation identity.
      await tx.manager.getRepository(OutboxEventEntity).save({ ...scopedColumns(scope), caseId: subject.id,
        eventType: REFERENCE_MATCH_EVENT, aggregateType: 'document_product', aggregateId: product.id,
        idempotencyKey: referenceMatchKey(product.id, artifact.id), status: 'pending', attemptCount: 0, availableAt: new Date(),
        payload: { featuresId: artifact.id, contextId: product.artifacts.context!, expectedRevision: 2,
          operationId: documentHash({ confirmedFeatures: artifact.id, productLineId: product.id }), agentKey: actor.agentKey } })
    }
    return { artifactId: artifact.id }
  })
  it('keeps a new confirmation idle across retries and scans until explicit matching', async () => {
    const operationId = randomUUID(), confirmed = await confirm(operationId)
    expect(await confirm(operationId)).toEqual(confirmed)
    await new ReferenceMatchRecoveryScanner(db, { enqueue } as never, plugin as never).recover()
    expect(await events()).toEqual([])
    expect(await recovery.status(actor, subject.id, product.id)).toEqual({ status: 'idle' })
    expect(enqueue).not.toHaveBeenCalled()
    expect(searchDocumentReferences).not.toHaveBeenCalled()
    const request = { caseId: subject.id, productLineId: product.id, expectedRevision: confirmed.revision, operationId: randomUUID() }
    const receipt = await engineering.match(actor, request)
    expect(await engineering.match(actor, request)).toEqual(receipt)
    expect(searchDocumentReferences).toHaveBeenCalledTimes(1)
    expect(await events()).toEqual([])
  })
  const legacyConfirmation = (operationId = randomUUID()) => confirm(operationId, true)
  it('recovers a previously accepted matching request after request loss', async () => {
    const operationId = randomUUID(), confirmed = await legacyConfirmation(operationId)
    expect(await confirm(operationId)).toEqual(confirmed)
    expect(await events()).toEqual([expect.objectContaining({ status: 'pending', createdById: scope.userId,
      payload: expect.objectContaining({ featuresId: confirmed.artifactId, expectedRevision: confirmed.revision }) })])
    const scanner = new ReferenceMatchRecoveryScanner(db, { enqueue } as never, plugin as never)
    await scanner.recover()
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ userId: scope.userId, organizationId: scope.organizationId,
      payload: { eventId: (await events())[0].id }, attempts: 3, backoffMs: 5000 }))
    const receipt = await recovery.process(scope, (await events())[0].id)
    expect(receipt.status).toBe('no_reference_pbom')
    expect((await events())[0]).toMatchObject({ status: 'published', payload: { outcome: 'ready', candidateArtifactId: receipt.artifactId } })
    expect((await db.getRepository(LifecycleCaseProductEntity).findOneByOrFail({ id: product.id })).artifacts.match).toBeUndefined()
  })
  it('rolls back confirmation, artifact and intent if a later transaction write fails', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refresh write failed'; END $$`)
    await db.query(`CREATE TRIGGER reject_refresh BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_pipeline_refresh FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_refresh()`)
    try { await expect(legacyConfirmation()).rejects.toThrow('refresh write failed') }
    finally { await db.query(`DROP TRIGGER reject_refresh ON "${schema}".plugin_bom_lifecycle_pipeline_refresh`) }
    expect(await events()).toEqual([])
    expect(await db.getRepository(DocumentBomArtifactEntity).countBy({ kind: 'features', productLineId: product.id })).toBe(0)
    expect((await db.getRepository(LifecycleCaseProductEntity).findOneByOrFail({ id: product.id })).phase).toBe('features_draft')
  })
  it('runs one calculation for concurrent foreground/background requests and replays a lost receipt', async () => {
    const confirmed = await legacyConfirmation(), event = (await events())[0]
    const receipts = await Promise.all([recovery.matchConfirmed(actor, confirmed), recovery.process(scope, event.id)])
    expect(receipts[0]).toEqual(receipts[1]); expect(searchDocumentReferences).toHaveBeenCalledTimes(1)
    const rebuilt = new ReferenceMatchRecoveryService(store, engineering, { executionProject: access }, capabilities as never)
    expect(await rebuilt.process(scope, event.id)).toEqual(receipts[0])
    expect(searchDocumentReferences).toHaveBeenCalledTimes(1)
  })
  it('returns the committed matching receipt when the response is lost after commit', async () => {
    const confirmed = await legacyConfirmation()
    const responseLost = new ReferenceMatchRecoveryService(store, { match: async (currentActor, input) => {
      await engineering.match(currentActor, input)
      throw new Error('matching response transport lost')
    } }, { executionProject: access }, capabilities as never)
    const receipt = await responseLost.matchConfirmed(actor, confirmed)
    expect(receipt.status).toBe('no_reference_pbom')
    expect((await events())[0].status).toBe('published')
    expect(searchDocumentReferences).toHaveBeenCalledTimes(1)
  })
  it('reports a newer manual match without replaying the old automatic candidate notification', async () => {
    const confirmed = await legacyConfirmation(), automatic = await recovery.matchConfirmed(actor, confirmed)
    const manual = await engineering.match(actor, { caseId: subject.id, productLineId: product.id,
      expectedRevision: automatic.revision, operationId: randomUUID() })
    expect(manual.artifactId).not.toBe(automatic.artifactId)
    expect(await recovery.status(actor, subject.id, product.id)).toMatchObject({ status: 'ready',
      featuresId: confirmed.artifactId, candidateArtifactId: manual.artifactId })
    expect(await recovery.process(scope, (await events())[0].id)).toEqual(automatic)
    expect(searchDocumentReferences).toHaveBeenCalledTimes(2)
  })
  it('retains durable work when queue notification fails and the next scan retries it', async () => {
    await legacyConfirmation(); enqueue.mockRejectedValueOnce(new Error('queue unavailable'))
    const scanner = new ReferenceMatchRecoveryScanner(db, { enqueue } as never, plugin as never)
    await scanner.recover()
    expect((await events())[0].status).toBe('pending')
    await scanner.recover()
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(enqueue.mock.calls[0][0].jobId).toBe(enqueue.mock.calls[1][0].jobId)
    expect(searchDocumentReferences).not.toHaveBeenCalled()
  })
  it('rejects an outdated product revision even when the feature pointers did not change', async () => {
    await legacyConfirmation(); await db.getRepository(LifecycleCaseProductEntity).update(product.id, { revision: 3 })
    await expect(recovery.process(scope, (await events())[0].id)).rejects.toMatchObject({ code: 'document_revision_conflict' })
    expect((await events())[0]).toMatchObject({ status: 'published', payload: { outcome: 'superseded' } })
    expect(searchDocumentReferences).not.toHaveBeenCalled()
  })
  it('marks superseded confirmation without writing against changed product inputs', async () => {
    await legacyConfirmation(); await db.getRepository(LifecycleCaseProductEntity).update(product.id, { revision: 3, artifacts: { context: product.artifacts.context } })
    await expect(recovery.process(scope, (await events())[0].id)).rejects.toMatchObject({ code: 'reference_match_superseded' })
    expect((await events())[0]).toMatchObject({ status: 'published', payload: { outcome: 'superseded' } })
    expect(searchDocumentReferences).not.toHaveBeenCalled()
  })
  it.each(['permission', 'publication', 'capability'])('does not write after %s is revoked', async reason => {
    await legacyConfirmation()
    if (reason === 'permission') access.mockRejectedValue(new DomainRuleViolation('case_project_forbidden', '无权访问汽车案例'))
    if (reason === 'publication') published.mockResolvedValue(null)
    if (reason === 'capability') published.mockResolvedValue({ primaryAgentKey: actor.agentKey, features: [], templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME } })
    await expect(recovery.process(scope, (await events())[0].id)).rejects.toThrow()
    expect((await events())[0].status).toBe('failed'); expect(searchDocumentReferences).not.toHaveBeenCalled()
    expect(await recovery.status(actor, subject.id, product.id)).toMatchObject({ status: 'failed', message: expect.any(String) })
  })
  it('keeps business failure for manual retry and completes the original intent after a successful manual match', async () => {
    const confirmed = await legacyConfirmation(), event = (await events())[0]
    jest.mocked(searchDocumentReferences).mockRejectedValueOnce(new DomainRuleViolation('reference_catalog_invalid', '汽车参考目录需修正'))
    await expect(recovery.process(scope, event.id)).rejects.toMatchObject({ code: 'reference_catalog_invalid' })
    await expect(recovery.process(scope, event.id)).rejects.toMatchObject({ code: 'reference_catalog_invalid' })
    expect(searchDocumentReferences).toHaveBeenCalledTimes(1)
    const receipt = await engineering.match(actor, { caseId: subject.id, productLineId: product.id, expectedRevision: confirmed.revision, operationId: randomUUID() })
    expect(await recovery.process(scope, event.id)).toEqual(receipt)
    expect(searchDocumentReferences).toHaveBeenCalledTimes(2)
  })
  it('retains pending on transient errors and fails durably when existing queue retries are exhausted', async () => {
    await legacyConfirmation(); const event = (await events())[0]
    access.mockRejectedValue(new Error('permission service temporarily unavailable'))
    await expect(recovery.process(scope, event.id)).rejects.toThrow('temporarily unavailable')
    expect((await events())[0].status).toBe('pending')
    const processor = new ReferenceMatchRecoveryProcessor(recovery)
    await expect(processor.handle({ data: { eventId: event.id }, attemptsMade: 2, opts: { attempts: 3 } } as never, scope as never)).rejects.toThrow()
    expect((await events())[0].status).toBe('failed')
    expect(searchDocumentReferences).not.toHaveBeenCalled()
  })
  it('does not dispatch a foreign installation or read another Case product status', async () => {
    await legacyConfirmation()
    await new ReferenceMatchRecoveryScanner(db, { enqueue } as never, { ...plugin, tenantId: randomUUID() } as never).recover()
    expect(enqueue).not.toHaveBeenCalled()
    await expect(recovery.process({ ...scope, userId: randomUUID() }, (await events())[0].id)).rejects.toMatchObject({ code: 'reference_match_actor_mismatch' })
    await expect(recovery.status(actor, randomUUID(), product.id)).rejects.toThrow()
    expect(searchDocumentReferences).not.toHaveBeenCalled()
  })
})
