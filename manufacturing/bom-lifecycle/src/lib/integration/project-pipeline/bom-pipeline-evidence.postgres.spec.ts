jest.mock('@xpert-ai/plugin-sdk', () => ({
  ProjectPipelineRuntimeAdapterProvider: () => () => {}, ProjectAccessRuntimeCapability: { key: 'platform.project.access' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
import { LifecycleCaseProductEntity, DocumentBomArtifactEntity } from '../../document-bom/runtime/document-bom.entities'
import { documentHash } from '../../document-bom/runtime/document-bom.store'
import { scopedColumns } from '../../application/core/scope'
import { BomPipelineEvidenceAdapter, BomValidationEvidenceSchema, BomContentEvidenceSchema } from './bom-pipeline-evidence'
import { BOM_PIPELINE_EVIDENCE } from './constants'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('BOM public evidence authorization and immutable content', () => {
  const schema = `bom_evidence_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const context = { projectId: randomUUID(), actor: scope }
  const listReadable = jest.fn()
  let db: DataSource, service: BomPipelineEvidenceAdapter, artifact: DocumentBomArtifactEntity
  beforeAll(async () => {
    const entities = [LifecycleCaseEntity, LifecycleCaseProductEntity, DocumentBomArtifactEntity]
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false }); await db.initialize()
    const runner = db.createQueryRunner()
    try { await runner.createSchema(schema, true); for (const entity of entities) await runner.createTable(Table.create(db.getMetadata(entity), db.driver), false, false, false) }
    finally { await runner.release() }
    service = new BomPipelineEvidenceAdapter(db, { require: () => ({ listReadable }) } as never)
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  beforeEach(async () => {
    listReadable.mockReset().mockResolvedValue([{ projectId: context.projectId }])
    const entity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(), title: '汽车组件证据验收',
      flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1, workspaceProjectId: context.projectId, projectProvisioningStatus: 'ready' })
    const product = await db.getRepository(LifecycleCaseProductEntity).save({ ...scopedColumns(scope), caseId: entity.id, lineNo: '1',
      input: { lineNo: '1', name: '汽车电动机', orderQuantity: 1, unit: '台', sourceReferences: [] }, artifacts: {} })
    const payload = { bomArtifactId: randomUUID(), bomContentHash: 'a'.repeat(64), planId: randomUUID(), issues: [], validatedAt: new Date().toISOString() }
    artifact = await db.getRepository(DocumentBomArtifactEntity).save({ ...scopedColumns(scope), caseId: entity.id, productLineId: product.id,
      kind: 'validation', revision: 1, payload, contentHash: documentHash(payload), inputArtifacts: {} })
  })
  const reference = () => ({ resolverRef: BOM_PIPELINE_EVIDENCE, objectKey: artifact.id, version: '1', digest: artifact.contentHash, schemaRef: 'bom_lifecycle.validation@1' })
  it('reads immutable historical evidence without requiring it to remain the current product pointer', async () => {
    expect(await service.read(context, reference())).toEqual(artifact.payload)
    expect(listReadable).toHaveBeenCalledWith({ actor: scope, projectIds: [context.projectId] })
    expect(new BomValidationEvidenceSchema().parse(artifact.payload)).toEqual(artifact.payload)
  })
  it.each(['tenant', 'organization', 'project', 'product'])('rejects cross-%s evidence even when project permission is granted', async kind => {
    if (kind === 'product') await db.getRepository(DocumentBomArtifactEntity).update(artifact.id, { productLineId: randomUUID() })
    const changed = { projectId: kind === 'project' ? randomUUID() : context.projectId,
      actor: { ...scope, tenantId: kind === 'tenant' ? randomUUID() : scope.tenantId, organizationId: kind === 'organization' ? randomUUID() : scope.organizationId } }
    listReadable.mockResolvedValue([{ projectId: changed.projectId }])
    await expect(service.read(changed, reference())).rejects.toMatchObject({ status: 403 })
  })
  it('rechecks revoked membership and refuses a different readable project', async () => {
    listReadable.mockResolvedValue([])
    await expect(service.read(context, reference())).rejects.toMatchObject({ status: 403 })
    listReadable.mockResolvedValue([{ projectId: randomUUID() }])
    await expect(service.read(context, reference())).rejects.toMatchObject({ status: 403 })
  })
  it.each(['version', 'digest', 'schema', 'resolver', 'payload'])('rejects mismatched %s rather than returning another revision', async kind => {
    const ref = reference()
    if (kind === 'version') ref.version = '2'
    if (kind === 'digest') ref.digest = 'b'.repeat(64)
    if (kind === 'schema') ref.schemaRef = 'bom_lifecycle.bom@1'
    if (kind === 'resolver') ref.resolverRef = 'unrelated.artifact@1'
    if (kind === 'payload') await db.getRepository(DocumentBomArtifactEntity).update(artifact.id, { payload: { ...artifact.payload, issues: ['changed'] } })
    await expect(service.read(context, ref)).rejects.toMatchObject({ status: 403 })
  })
  it('checks actual evidence shape, including the human lock receipt', async () => {
    const content = { lines: [], planId: randomUUID(), technicalBomId: randomUUID(), lockedById: scope.userId, lockedAt: new Date().toISOString() }
    expect(new BomContentEvidenceSchema().parse(content)).toEqual(content)
    expect(() => new BomValidationEvidenceSchema().parse({ ...artifact.payload, issues: 'passed' })).toThrow()
  })
})
