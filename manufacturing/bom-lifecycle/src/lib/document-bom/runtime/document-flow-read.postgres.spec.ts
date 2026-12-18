jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, In, Table } from 'typeorm'
import { scopedColumns } from '../../application/core/scope'
import { FlowCaseProjectionService } from '../../application/flow/flow-case-projection.service'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { bomPipelineInputDigest } from '../../integration/project-pipeline/bom-pipeline-input'
import { bomPipelineDefinition, bomPipelineSnapshot } from '../../integration/project-pipeline/bom-pipeline.mapping'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { documentHash } from './document-bom.store'
import { projectDocumentProducts } from './document-flow-projection'
import { loadDocumentFlowArtifacts } from './document-flow-read'
import { productSteps } from './document-stage-progress'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('compact document flow reads', () => {
  const schema = `bom_flow_read_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  let db: DataSource
  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, schema, entities: [DocumentBomArtifactEntity], synchronize: false })
    await db.initialize()
    const runner = db.createQueryRunner()
    try { await runner.createSchema(schema, true); await runner.createTable(Table.create(db.getMetadata(DocumentBomArtifactEntity), db.driver), false, false, false) }
    finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })

  it.each(['validated', 'locked', 'reused'])('preserves %s status, routes and immutable evidence without loading histories or BOM bodies', async phase => {
    const caseId = randomUUID(), productId = randomUUID(), planId = randomUUID(), bomId = randomUUID(), matchId = randomUUID()
    const document = Object.assign(new DocumentBomCaseEntity(), { caseId, kind: 'contract', productsConfirmed: true })
    const products = [Object.assign(new LifecycleCaseProductEntity(), { id: productId, caseId, lineNo: '1', revision: 7,
      phase, extractionComplete: true, blockers: [], input: { name: '汽车驱动电机' },
      artifacts: { context: randomUUID(), features: randomUUID(), match: matchId, matchSearch: randomUUID(), plan: planId,
        bom: bomId, validation: randomUUID(), ...(phase === 'reused' ? { reuse: randomUUID() } : {}) } })]
    const pointers = products[0].artifacts
    const payloads = {
      context: { model: { nodes: ['model-body'] } }, features: { observations: ['evidence-body'] }, match: { lines: ['reference-tree-body'] },
      matchSearch: { selectedRootId: null, rootContentHash: null, candidates: [], lines: [], features: [], evaluatedAt: '2026-12-03', algorithm: 'feature-contract-v1' },
      plan: { approvedById: scope.userId, evaluationComplete: true, blockers: [], operations: ['operation-body'] },
      bom: { planId, technicalBomId: randomUUID(), lines: ['bom-tree-body'], ...(phase === 'locked' ? { lockedById: scope.userId } : {}) },
      validation: { planId, bomArtifactId: bomId, issues: [] }, reuse: { planId, matchId, confirmedById: scope.userId }
    }
    await db.getRepository(DocumentBomArtifactEntity).save(Object.entries(pointers).map(([key, id]) => ({
      ...scopedColumns(scope), id, caseId, productLineId: productId, kind: key === 'matchSearch' ? 'match_search' : key,
      revision: 3, payload: payloads[key], contentHash: documentHash(payloads[key]), inputArtifacts: {}
    })))
    await db.getRepository(DocumentBomArtifactEntity).save({ ...scopedColumns(scope), caseId, productLineId: productId,
      kind: 'bom', revision: 1, payload: { lines: ['old-tree-body'] }, contentHash: 'old', inputArtifacts: {} })
    const full = await db.getRepository(DocumentBomArtifactEntity).find({
      where: { caseId, id: In(Object.values(pointers)) }, order: { id: 'ASC' }
    })
    const compact = await loadDocumentFlowArtifacts(db.manager, scope, caseId, products)
    expect(compact).toHaveLength(full.length)
    expect(compact.find(item => item.id === bomId)?.payload).not.toHaveProperty('lines')
    expect(compact.find(item => item.id === planId)?.payload).not.toHaveProperty('operations')
    expect(compact.find(item => item.id === pointers.context)?.payload).toEqual({})
    expect(compact.find(item => item.id === pointers.matchSearch)?.payload).toEqual(payloads.matchSearch)
    for (const artifact of compact) expect(artifact.contentHash).toBe(full.find(item => item.id === artifact.id)!.contentHash)
    const data = { document, products, requests: [] }
    expect(productSteps(products[0], { ...data, artifacts: compact })).toEqual(productSteps(products[0], { ...data, artifacts: full }))
    const source = { id: caseId, caseNo: 'AUTO-FLOW-001', caseType: 'bom' as const, stage: 'inquiry_draft' as const,
      revision: 1, flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 2,
      counts: { sourceCount: 0, requirementCount: 0, bomLineCount: 0, openMaterialRequestCount: 0 }, references: {}, artifacts: {} }
    expect(bomPipelineInputDigest(source, [], products, compact)).toBe(bomPipelineInputDigest(source, [], products, full))
    const registry = new FlowTemplateRegistry(), projector = new FlowCaseProjectionService(registry)
    const snapshot = (artifacts: DocumentBomArtifactEntity[]) => {
      const flow = projector.project({ ...source, documentBom: projectDocumentProducts(document, products, [], [], artifacts, undefined, true) })
      return bomPipelineSnapshot({ caseId, title: source.caseNo, flow, definition: bomPipelineDefinition(registry, flow),
        inputDigest: bomPipelineInputDigest(source, [], products, artifacts), executions: [], document: { ...data, artifacts } })
    }
    expect(snapshot(compact).nodes).toEqual(snapshot(full).nodes)
    expect(await loadDocumentFlowArtifacts(db.manager, { ...scope, organizationId: randomUUID() }, caseId, products)).toEqual([])
  })
})
