import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import {
  SALES_RECONCILIATION_ARTIFACT_NAMESPACE,
  reconciliationArtifactClassName,
  reconciliationArtifactName,
  reconciliationArtifactSlug
} from './artifact-names'

export * from './artifact-names'
export { SALES_RECONCILIATION_ICON } from './reconciliation-icon'

export function reconciliationTableName(key: string) {
  return pluginArtifactTableName(SALES_RECONCILIATION_ARTIFACT_NAMESPACE, key)
}

export const SALES_RECONCILIATION_PLUGIN_NAME = '@xpert-ai/plugin-sales-reconciliation'
export const SALES_RECONCILIATION_PROVIDER_KEY = reconciliationArtifactName('workbench_provider')
export const SALES_RECONCILIATION_VIEW_KEY = reconciliationArtifactSlug('workbench')
export const SALES_RECONCILIATION_REMOTE_ENTRY = reconciliationArtifactSlug('workbench-app')
export const SALES_RECONCILIATION_APP_KEY = reconciliationArtifactSlug('app')
export const SALES_RECONCILIATION_FEATURE = reconciliationArtifactName('workbench')
export const SALES_RECONCILIATION_AUTOMATION_FEATURE = reconciliationArtifactName('automation')
export const SALES_RECONCILIATION_MIDDLEWARE_NAME = reconciliationArtifactClassName('Middleware')
export const SALES_RECONCILIATION_QUEUE = reconciliationArtifactSlug('jobs')
export const SALES_RECONCILIATION_RUN_JOB = reconciliationArtifactSlug('run')
export const SALES_RECONCILIATION_EXPORT_FOLDER = reconciliationArtifactSlug('exports')
export const AGENT_WORKBENCH_MAIN_SLOT = 'agent.workbench.main'
export const AGENT_WORKBENCH_FIXED_SLOT = 'agent.workbench.fixed'
export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const MAX_IMPORT_FILE_BYTES = 15 * 1024 * 1024

export const SALES_RECONCILIATION_TOOL_NAMES = [
  reconciliationArtifactName('get_current_project'),
  reconciliationArtifactName('attach_source'),
  reconciliationArtifactName('validate_sources'),
  reconciliationArtifactName('start_run'),
  reconciliationArtifactName('get_run_status'),
  reconciliationArtifactName('get_summary'),
  reconciliationArtifactName('list_invoices'),
  reconciliationArtifactName('list_exceptions'),
  reconciliationArtifactName('save_invoice_drafts'),
  reconciliationArtifactName('submit_exception_review'),
  reconciliationArtifactName('upsert_rule'),
  reconciliationArtifactName('seal_batch'),
  reconciliationArtifactName('export_batch')
] as const
