import type { XpertProjectTypeRef } from '@xpert-ai/contracts'
import { SALES_RECONCILIATION_APP_KEY, SALES_RECONCILIATION_PLUGIN_NAME, SALES_RECONCILIATION_PROVIDER_KEY, SALES_RECONCILIATION_VIEW_KEY, reconciliationArtifactName } from './constants'

export const SALES_PROJECT_TYPE: XpertProjectTypeRef = {
  applicationKey: `${SALES_RECONCILIATION_PLUGIN_NAME}:${SALES_RECONCILIATION_APP_KEY}`,
  projectTypeKey: 'reconciliation'
}
export const SALES_PROJECT_PROVIDER = reconciliationArtifactName('project_provider')
export const SALES_PROJECT_VIEW = `${SALES_RECONCILIATION_PROVIDER_KEY}__${SALES_RECONCILIATION_VIEW_KEY}`
export type ReconciliationPeriod = { companyCode: string; companyName: string; fiscalYear: number; period: number }
export function reconciliationProjectName(project: ReconciliationPeriod) {
  return `${project.companyName} · ${project.fiscalYear}-${String(project.period).padStart(2, '0')} 销售对账`.slice(0, 240)
}
