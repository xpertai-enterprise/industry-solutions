jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DataSource } from 'typeorm'
import { DocumentBomArtifactEntity } from './document-bom.entities'
import { DOCUMENT_FLOW_ARTIFACT_PAYLOAD, loadDocumentFlowArtifacts } from './document-flow-read'

it('reads only referenced immutable artifacts with scoped status projections and original evidence digests', async () => {
  const db = new DataSource({ type: 'postgres', driver: {} })
  const raw = { id: 'bom-current', caseId: 'case', productLineId: 'product', kind: 'bom', revision: 4, contentHash: 'original-full-body-hash', payload: { technicalBomId: 'technical-bom', lockedById: 'reviewer' } }
  const query = { select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => [raw]) }
  jest.spyOn(db.manager.getRepository(DocumentBomArtifactEntity), 'createQueryBuilder').mockReturnValue(query as never)
  const result = await loadDocumentFlowArtifacts(db.manager, { tenantId: 'tenant', organizationId: 'org' }, 'case',
    [{ artifacts: { bom: 'bom-current', context: 'model-current' } }])
  expect(query.where).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant', organizationId: 'org', caseId: 'case' }))
  expect(query.andWhere).toHaveBeenCalledWith('artifact.id IN (:...ids)', { ids: ['bom-current', 'model-current'] })
  expect(query.addSelect).toHaveBeenCalledWith(DOCUMENT_FLOW_ARTIFACT_PAYLOAD, 'payload')
  expect(query.select).not.toHaveBeenCalledWith('artifact')
  expect(result).toEqual([expect.objectContaining(raw)])
  expect(result[0].payload).not.toHaveProperty('lines')
})

it('does not scan artifact history when products have no current artifacts', async () => {
  const db = new DataSource({ type: 'postgres', driver: {} })
  const query = jest.spyOn(db.manager.getRepository(DocumentBomArtifactEntity), 'createQueryBuilder')
  expect(await loadDocumentFlowArtifacts(db.manager, {}, 'case', [{ artifacts: {} }])).toEqual([])
  expect(query).not.toHaveBeenCalled()
})
