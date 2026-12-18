jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
jest.mock('./source-coverage', () => ({ readSourceCoverage: jest.fn() }))
import { readSourceCoverage } from './source-coverage'
import { SOURCE_SCAN_WORKFLOW_KEY, PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../workflow-keys'
import { DataSource } from 'typeorm'
import { recordExtractionExecutionResult } from './extraction-execution-result'
import { documentExecutionView } from './execution-view'
import { DocumentBomStore } from './document-bom.store'
import { LifecycleCaseProductEntity, DocumentBomCaseEntity } from './document-bom.entities'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import type { DocumentActor } from './contracts'

function fixture(complete: boolean) {
  const dataSource = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(dataSource)
  const actor: DocumentActor = { surface: 'agent', agentKey: 'Agent_BomEngineer', scope: { tenantId: 'tenant', organizationId: 'org' }, execution: { caseId: 'automotive-case', productLineId: 'motor-1', nodeKey: 'product-features', operationId: 'extraction-1' } }
  const product = Object.assign(new LifecycleCaseProductEntity(), { extractionComplete: complete })
  const execution = Object.assign(new LifecycleAgentExecutionEntity(), { id: 'execution-1', status: 'succeeded', createdAt: new Date(), updatedAt: new Date() })
  const productRead = jest.spyOn(dataSource.getRepository(LifecycleCaseProductEntity), 'findOneByOrFail').mockResolvedValue(product)
  const repository = dataSource.getRepository(LifecycleAgentExecutionEntity)
  const executionRead = jest.spyOn(repository, 'findOne').mockResolvedValue(execution)
  const save = jest.spyOn(repository, 'save').mockImplementation(async value => Object.assign(execution, value))
  return { store, actor, execution, productRead, executionRead, save }
}
it('records an incomplete business result even when the host conversation succeeded', async () => {
  const f = fixture(false)
  await recordExtractionExecutionResult(f.store, f.actor, { code: 'source_revision_stale', message: 'Refresh source version', recovery: 'Read source' })
  expect(f.save).toHaveBeenCalledTimes(1)
  expect(documentExecutionView(f.execution)).toMatchObject({ status: 'succeeded', businessStatus: 'incomplete', errorMessage: expect.stringContaining('source_revision_stale') })
  expect(f.productRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'motor-1', caseId: 'automotive-case', tenantId: 'tenant', organizationId: 'org' }))
  expect(f.executionRead).toHaveBeenCalledWith({ where: expect.objectContaining({ operationId: 'extraction-1', productLineId: 'motor-1', nodeKey: 'product-features' }) })
})
it('does not label a recovered complete extraction as failed because of an earlier tool error', async () => {
  const f = fixture(true)
  await recordExtractionExecutionResult(f.store, f.actor, { code: 'document_revision_conflict', message: 'Earlier conflict', recovery: 'Read context' })
  expect(f.save).not.toHaveBeenCalled()
  expect(documentExecutionView(f.execution).businessStatus).toBeUndefined()
})
it('does not infer a product extraction outcome for unrelated nodes', async () => {
  const f = fixture(false)
  await recordExtractionExecutionResult(f.store, { ...f.actor, execution: { ...f.actor.execution!, nodeKey: 'bom-matching' } })
  expect(f.productRead).not.toHaveBeenCalled()
})


it('records bounded scans as resumable progress instead of failed feature extraction', async () => {
  const f = fixture(false)
  f.execution.executionProfileKey = SOURCE_SCAN_WORKFLOW_KEY
  jest.spyOn(f.store, 'requireCase').mockResolvedValue({ caseEntity: new LifecycleCaseEntity(), documentCase: new DocumentBomCaseEntity() })
  jest.mocked(readSourceCoverage).mockResolvedValue({ productLineId: 'motor-1', total: 26, reviewed: 14, missingChunkIds: ['pending'], pending: [{ sourceId: 'source', sourceRevision: 'R1', chunkId: 'pending', offset: 14 }], unavailableSourceIds: [] })
  await recordExtractionExecutionResult(f.store, f.actor)
  expect(documentExecutionView(f.execution)).toMatchObject({ status: 'succeeded', businessStatus: 'partial', workflowKey: SOURCE_SCAN_WORKFLOW_KEY })
  f.save.mockClear()
  jest.mocked(readSourceCoverage).mockResolvedValue({ productLineId: 'motor-1', total: 26, reviewed: 26, missingChunkIds: [], pending: [], unavailableSourceIds: [] })
  await recordExtractionExecutionResult(f.store, f.actor)
  expect(f.save).not.toHaveBeenCalled()
})


it('keeps combined analysis resumable when source scanning is incomplete', async () => {
  const f = fixture(false)
  f.execution.executionProfileKey = PRODUCT_ANALYSIS_WORKFLOW_KEY
  jest.spyOn(f.store, 'requireCase').mockResolvedValue({ caseEntity: new LifecycleCaseEntity(), documentCase: new DocumentBomCaseEntity() })
  jest.mocked(readSourceCoverage).mockResolvedValue({ productLineId: 'motor-1', total: 2, reviewed: 1, missingChunkIds: ['pending'], pending: [{ sourceId: 'source', sourceRevision: 'R1', chunkId: 'pending', offset: 1 }], unavailableSourceIds: [] })
  await recordExtractionExecutionResult(f.store, f.actor)
  expect(documentExecutionView(f.execution)).toMatchObject({ businessStatus: 'partial', workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY })
  jest.mocked(readSourceCoverage).mockResolvedValue({ productLineId: 'motor-1', total: 2, reviewed: 2, missingChunkIds: [], pending: [], unavailableSourceIds: [] })
  await recordExtractionExecutionResult(f.store, f.actor)
  expect(documentExecutionView(f.execution).businessStatus).toBe('incomplete')
})
