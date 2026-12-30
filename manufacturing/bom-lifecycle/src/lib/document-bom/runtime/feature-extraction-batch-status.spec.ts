jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, PluginJobProcessor: () => () => undefined }))

import { DataSource, type SelectQueryBuilder } from 'typeorm'
import { FeatureExtractionBatchService } from './feature-extraction-batch.service'
import { FeatureExtractionBatchEntity } from './feature-extraction-batch.entity'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import type { DocumentActor } from './contracts'

const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'] }
const caseId = '10000000-0000-4000-8000-000000000001'
const productId = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`
class MetadataDataSource extends DataSource { async prepareMetadata() { await this.buildMetadatas() } }

async function fixture(confirmed = true, failureCount = 23) {
  const db = new MetadataDataSource({ type: 'postgres', entities: [LifecycleCaseProductEntity, FeatureExtractionBatchEntity] })
  await db.prepareMetadata()
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { caseId, productsConfirmed: confirmed })
  const batch = Object.assign(new FeatureExtractionBatchEntity(), { caseId, status: 'completed', state: {
    operationId: 'batch-auto-1', userId: 'user', requesterXpertId: 'assistant', requesterAgentKey: actor.agentKey,
    items: Array.from({ length: failureCount + 1 }, (_, i) => ({ productLineId: productId(i + 1), operationId: `product-operation-${i + 1}`, revision: 2,
      status: i < failureCount ? 'failed' : 'completed', reason: i < failureCount ? 'feature_extraction_incomplete' : undefined }))
  } })
  const lookup = jest.spyOn(db.getRepository(FeatureExtractionBatchEntity), 'findOneBy').mockResolvedValue(batch)
  const products = db.getRepository(LifecycleCaseProductEntity)
  const unboundedRead = jest.spyOn(products, 'findBy').mockRejectedValue(new Error('Status must not hydrate all products'))
  const createQueryBuilder = products.createQueryBuilder.bind(products)
  const countQueries: SelectQueryBuilder<LifecycleCaseProductEntity>[] = [], labelQueries: SelectQueryBuilder<LifecycleCaseProductEntity>[] = []
  jest.spyOn(products, 'createQueryBuilder').mockImplementation(alias => {
    const query = createQueryBuilder(alias)
    jest.spyOn(query, 'getCount').mockImplementation(async () => { countQueries.push(query); return 7 })
    jest.spyOn(query, 'getRawMany').mockImplementation(async () => {
      labelQueries.push(query)
      return (query.getParameters()['ids'] as string[]).map(id => ({ id, lineNo: String(Number(id.slice(-12))), name: '汽车驱动电机' })) as never
    })
    return query
  })
  const requireCase = jest.fn(async () => ({ documentCase }))
  const service = new FeatureExtractionBatchService({ dataSource: db, requireCase } as never, undefined!, undefined!, undefined!, undefined!, undefined!)
  return { service, requireCase, countQueries, labelQueries, unboundedRead, batch, lookup }
}

it('shows no batch operation for a new case without querying product eligibility', async () => {
  const f = await fixture()
  f.lookup.mockResolvedValueOnce(null)
  const result = await f.service.status(actor, caseId)
  expect(result).toMatchObject({ status: 'idle', eligible: 0 })
  expect(result).not.toHaveProperty('resumeOperationId')
  expect(f.countQueries).toHaveLength(0)
  expect(f.labelQueries).toHaveLength(0)
})

it('offers only the paused original batch to its owner', async () => {
  const f = await fixture(true, 0)
  f.batch.status = 'paused'
  expect(await f.service.status(actor, caseId)).toMatchObject({ resumeOperationId: 'batch-auto-1' })
  expect(await f.service.status({ ...actor, scope: { ...actor.scope, userId: 'another' } }, caseId)).not.toHaveProperty('resumeOperationId')
  f.batch.status = 'running'
  expect(await f.service.status(actor, caseId)).not.toHaveProperty('resumeOperationId')
})

it('returns aggregate counts and only the requested failed-product page with readable labels', async () => {
  const f = await fixture()
  const result = await f.service.status(actor, caseId, 2)
  expect(result).toMatchObject({ status: 'completed', eligible: 7, failed: 23, completed: 1, total: 24, page: 2, pageSize: 20, totalPages: 2 })
  expect(result.items).toEqual([21, 22, 23].map(n => ({ productLineId: productId(n), status: 'failed', reason: 'feature_extraction_incomplete', lineNo: String(n), name: '汽车驱动电机' })))
  expect(f.unboundedRead).not.toHaveBeenCalled()
  const labelQuery = f.labelQueries[0]
  expect(labelQuery.getParameters()).toEqual(expect.objectContaining({ ids: [21, 22, 23].map(productId) }))
  const sql = labelQuery.getQuery()
  expect(sql).toContain('"product"."caseId"')
  expect(sql).toContain('"product"."tenantId"')
  expect(sql).toContain('"product"."organizationId"')
  expect(sql.slice(0, sql.indexOf(' FROM '))).not.toMatch(/observations|artifacts|changeIntents|blockers/)
})

it('counts only confirmed-list products satisfying the extraction eligibility predicate in the database', async () => {
  const f = await fixture()
  await f.service.status(actor, caseId)
  const count = f.countQueries[0]
  expect(Object.values(count.getParameters())).toEqual(expect.arrayContaining([caseId, 'tenant', 'org', 'features_draft', false]))
  expect(count.getQuery()).toContain(`NULLIF(product.artifacts->>'context', '') IS NOT NULL`)
  expect(count.getQuery()).toContain(`jsonb_array_elements("product"."observations")`)
  expect(count.getQuery()).toContain(`observation->'humanReview' <> 'null'::jsonb`)
  expect(f.labelQueries[0].getParameters()['ids']).toHaveLength(20)
})

it('does not count unconfirmed products or fetch labels when no products failed', async () => {
  const f = await fixture(false, 0)
  expect(await f.service.status(actor, caseId)).toMatchObject({ eligible: 0, failed: 0, items: [] })
  expect(f.countQueries).toHaveLength(0)
  expect(f.labelQueries).toHaveLength(0)
  expect(f.unboundedRead).not.toHaveBeenCalled()
})

it('rejects an unauthorized actor before reading task or product data', async () => {
  const f = await fixture()
  await expect(f.service.status({ ...actor, agentKey: 'Agent_SalesInquiry' }, caseId)).rejects.toMatchObject({ code: 'document_action_forbidden' })
  expect(f.requireCase).not.toHaveBeenCalled()
  expect(f.countQueries).toHaveLength(0)
})
