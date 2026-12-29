import {
  planErpPipelineRecovery,
  type ErpPipelineRecoveryPlan,
  type ErpPipelineRecoveryRequest,
} from '@xpert-ai/erp-core'

/**
 * Runtime facade for the recovery contract. It deliberately delegates to the
 * pure Core planner and does not become a scheduler or a persistence layer.
 */
export class ErpPipelineRecoveryPlanner {
  plan(input: ErpPipelineRecoveryRequest): ErpPipelineRecoveryPlan {
    return planErpPipelineRecovery(input)
  }
}
