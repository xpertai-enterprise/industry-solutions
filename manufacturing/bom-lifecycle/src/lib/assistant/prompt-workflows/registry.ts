import type { TXpertCommandProfile } from '@xpert-ai/contracts'
import { featureConflictWorkflow } from './feature-conflict'
import { featureInvestigationWorkflow } from './feature-investigation'
import { componentChangesWorkflow } from './component-changes'
import { productFeaturesWorkflow, productAnalysisWorkflow, sourceScanWorkflow, productExtractionWorkflows } from './document-extraction'

export function rolePromptWorkflows(role: string) {
  // Product-extraction workflows for the inquiry engineer come from the selection registry so a
  // newly registered document format is embedded into the assistant template by the same path.
  return role === 'inquiry_engineer' ? productExtractionWorkflows.map((entry) => entry.workflow.definition)
    : role === 'bom_engineer' ? [productAnalysisWorkflow.definition, productFeaturesWorkflow.definition, sourceScanWorkflow.definition, featureConflictWorkflow, featureInvestigationWorkflow, componentChangesWorkflow] : []
}
export function roleCommandProfile(role: string): TXpertCommandProfile {
  return { version: 1, enabled: true, commands: rolePromptWorkflows(role).map(workflow => ({ source: 'xpert', enabled: true, ...workflow })) }
}
