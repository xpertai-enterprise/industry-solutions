import type { XpertAppRoleDefinition } from '@xpert-ai/contracts'
import {
  SALES_RECONCILIATION_AUTOMATION_FEATURE,
  SALES_RECONCILIATION_FEATURE,
  SALES_RECONCILIATION_MIDDLEWARE_NAME,
  SALES_RECONCILIATION_PROVIDER_KEY,
  SALES_RECONCILIATION_TOOL_NAMES,
  SALES_RECONCILIATION_VIEW_KEY
} from './constants'

const workbenchViewKey = `${SALES_RECONCILIATION_PROVIDER_KEY}__${SALES_RECONCILIATION_VIEW_KEY}`

/** The single operator responsibility shared by the sales reconciliation Assistant. */
export const salesReconciliationAppRoles: readonly XpertAppRoleDefinition[] = [{
  key: 'operator',
  title: { en_US: 'Sales reconciliation operator', zh_Hans: '销售对账经办人' },
  requiredFeatures: [SALES_RECONCILIATION_FEATURE, SALES_RECONCILIATION_AUTOMATION_FEATURE],
  access: {
    tools: SALES_RECONCILIATION_TOOL_NAMES.map((toolName) => ({
      provider: SALES_RECONCILIATION_MIDDLEWARE_NAME,
      toolName,
      operations: ['call'],
      projection: 'sales_reconciliation.operator.v1'
    })),
    views: [{
      viewKey: workbenchViewKey,
      pages: [{
        pageKey: SALES_RECONCILIATION_VIEW_KEY,
        projection: 'sales_reconciliation.workbench.v1',
        actions: [
          'refresh',
          'create_batch',
          'open_project',
          'create_revision',
          'validate_sources',
          'start_run',
          'save_invoice_drafts',
          'submit_exception_review',
          'upsert_rule',
          'set_rule_status',
          'seal_batch',
          'export_batch'
        ].map((actionKey) => ({ actionKey, operations: ['call'] }))
      }]
    }],
    landing: { viewKey: workbenchViewKey, pageKey: SALES_RECONCILIATION_VIEW_KEY }
  }
}]
