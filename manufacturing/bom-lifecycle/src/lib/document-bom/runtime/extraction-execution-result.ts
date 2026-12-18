import { readSourceCoverage } from './source-coverage'
import { SOURCE_SCAN_WORKFLOW_KEY, PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../workflow-keys'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { LifecycleCaseProductEntity } from './document-bom.entities'
import { scopedWhere } from '../../application/core/scope'
import type { DocumentActor } from './contracts'
import type { DocumentBomStore } from './document-bom.store'
import type { DocumentToolFailure } from './document-tool-failures'

/** Conversation completion and a completed business extraction are separate outcomes. */
export async function recordExtractionExecutionResult(store: DocumentBomStore, actor: DocumentActor, failure?: DocumentToolFailure) {
  const task = actor.execution
  if (task?.nodeKey !== 'product-features' || !task.productLineId) return
  const product = await store.dataSource.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: task.productLineId, caseId: task.caseId }))
  const repository = store.dataSource.getRepository(LifecycleAgentExecutionEntity)
  const execution = await repository.findOne({ where: scopedWhere<LifecycleAgentExecutionEntity>(actor.scope, { caseId: task.caseId, productLineId: task.productLineId, operationId: task.operationId, nodeKey: task.nodeKey }) })
  if (!execution) return
  if ([SOURCE_SCAN_WORKFLOW_KEY, PRODUCT_ANALYSIS_WORKFLOW_KEY].includes(execution.executionProfileKey ?? '')) {
    const { caseEntity, documentCase } = await store.requireCase(store.dataSource.manager, task.caseId, actor.scope)
    const coverage = await readSourceCoverage({ manager: store.dataSource.manager, caseEntity, documentCase, product, actor })
    if (!coverage.pending.length && !coverage.unavailableSourceIds.length) {
      if (execution.executionProfileKey === SOURCE_SCAN_WORKFLOW_KEY || product.extractionComplete) return
    } else {
      execution.errorMessage = `source_scan_partial: reviewed=${coverage.reviewed}/${coverage.total}, pending=${coverage.pending.length}, unavailable=${coverage.unavailableSourceIds.length}${failure ? `; ${failure.code}` : ''}`
      await repository.save(execution)
      return
    }
  }
  if (product.extractionComplete) return
  execution.errorMessage = `feature_extraction_incomplete${failure ? `: ${failure.code}: ${failure.message.slice(0, 1600)}` : ''}`
  await repository.save(execution)
}
