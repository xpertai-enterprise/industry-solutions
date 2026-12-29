import {
  buildErpPipelineOperationalAcceptanceReport,
  type ErpPipelineOperationalAcceptanceInput,
  type ErpPipelineOperationalAcceptanceReport,
} from '@xpert-ai/erp-core'

/** Runtime facade for local Project Pipeline acceptance evidence. */
export class ErpProjectPipelineOperationalAcceptance {
  evaluate(input: ErpPipelineOperationalAcceptanceInput): ErpPipelineOperationalAcceptanceReport {
    return buildErpPipelineOperationalAcceptanceReport(input)
  }
}
