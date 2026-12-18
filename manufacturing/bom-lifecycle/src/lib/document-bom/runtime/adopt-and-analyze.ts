import type { DocumentActor } from './contracts'
import type { DocumentRuntimeService } from './document-runtime.service'
import type { DocumentExecutionService } from './document-execution.service'
import { DOCUMENT_ACTION_SCHEMAS } from './actions'
import { PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../workflow-keys'
import { assertDocumentAuthority } from './document-bom.store'
import { z } from 'zod/v3'

const receiptSchema = z.object({ caseId: z.string(), productLineId: z.string(), revision: z.number() }).passthrough()

/** Adoption is committed first. A failed dispatch must never be presented as a failed adoption. */
export async function adoptAndAnalyze(runtime: Pick<DocumentRuntimeService, 'execute'>, executions: Pick<DocumentExecutionService, 'startFromWorkbench' | 'workbenchRound'>, actor: DocumentActor, raw: unknown, roundId?: string) {
  const input = DOCUMENT_ACTION_SCHEMAS.adopt_feature_model.parse(raw)
  assertDocumentAuthority(actor, 'put_feature')
  if (roundId) await executions.workbenchRound(actor, input.caseId, roundId)
  const receipt = await runtime.execute(actor, 'adopt_feature_model', input)
  const adopted = receiptSchema.parse(receipt)
  try {
    const submitted = await executions.startFromWorkbench(actor, { caseId: adopted.caseId, productLineId: adopted.productLineId, expectedRevision: adopted.revision,
      operationId: `adopt-analysis:${input.operationId}`, nodeKey: 'product-features', workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY })
    return { receipt, ...submitted }
  } catch (error) {
    return { receipt, followUp: { status: 'needs_extraction' as const, error: error instanceof Error ? error.message : 'analysis_dispatch_failed' } }
  }
}
