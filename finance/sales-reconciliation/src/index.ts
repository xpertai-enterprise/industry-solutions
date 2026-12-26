import { SALES_PROJECT_PROVIDER } from './lib/project-type'
import { z } from 'zod'
import type { PluginTargetAppMetadata } from '@xpert-ai/contracts'
import { salesReconciliationAppConfig } from './lib/reconciliation-app'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import {
  SALES_RECONCILIATION_APP_KEY,
  SALES_RECONCILIATION_ARTIFACT_NAMESPACE,
  SALES_RECONCILIATION_AUTOMATION_FEATURE,
  SALES_RECONCILIATION_FEATURE,
  SALES_RECONCILIATION_ICON,
  SALES_RECONCILIATION_MIDDLEWARE_NAME,
  SALES_RECONCILIATION_PLUGIN_NAME,
  SALES_RECONCILIATION_PROVIDER_KEY,
  SALES_RECONCILIATION_TOOL_NAMES,
  SALES_RECONCILIATION_VIEW_KEY
} from './lib/constants'
import { SalesReconciliationPlugin } from './lib/reconciliation.plugin'
import { salesReconciliationTemplates } from './lib/reconciliation.templates'
import { salesReconciliationAppRoles } from './lib/reconciliation-roles'

export const salesReconciliationTargetMeta = {
  types: ['workbench-view', 'assistant-tool', 'business-app', 'assistant-template'],
  capabilities: [SALES_RECONCILIATION_FEATURE, SALES_RECONCILIATION_AUTOMATION_FEATURE],
  marketplace: {
    contents: [
      {
        type: 'app',
        name: SALES_RECONCILIATION_APP_KEY,
        appRoles: salesReconciliationAppRoles,
        displayName: { en_US: 'Sales Reconciliation', zh_Hans: '销售对账' },
        appConfig: salesReconciliationAppConfig,
        projectTypes: [{ key: 'reconciliation', title: { en_US: 'Sales reconciliation project', zh_Hans: '销售对账项目' },
          binding: { kind: 'entity', providerKey: SALES_PROJECT_PROVIDER } }],
        description: { en_US: 'Auditable SAP and Golden Tax reconciliation, review, rule governance and Excel export.', zh_Hans: 'SAP 与金税发票对账、异常复核、规则治理及审计导出。' },
        icon: {
          type: 'svg',
          value: SALES_RECONCILIATION_ICON,
          color: '#0f766e'
        },
        operations: [
          {
            name: 'read-reconciliation',
            displayName: 'Read reconciliation',
            description: 'Read batches, invoice matches, summaries, runs and audit events.',
            access: 'read'
          },
          {
            name: 'run-reconciliation',
            displayName: 'Run reconciliation',
            description: 'Import scoped source files and execute managed reconciliation.',
            access: 'write'
          },
          {
            name: 'govern-reconciliation',
            displayName: 'Govern reconciliation',
            description: 'Review exceptions, version rules, seal batches and export results.',
            access: 'admin'
          }
        ]
      },
      {
        type: 'view',
        name: SALES_RECONCILIATION_VIEW_KEY,
        displayName: 'Sales Reconciliation Workbench',
        description: 'Six-module finance workbench for overview, invoices, customers, exceptions, rules and runs.'
      },
      {
        type: 'tool',
        name: SALES_RECONCILIATION_MIDDLEWARE_NAME,
        displayName: 'Sales Reconciliation Agent Tools',
        description: 'Strict, auditable tools for the complete sales reconciliation workflow.',
        operations: SALES_RECONCILIATION_TOOL_NAMES.map((name) => ({
          name,
          description: `Execute ${name.replace('sales_reconciliation_', '').replace(/_/g, ' ')}.`,
          access: name.includes('get_') || name.includes('list_') ? 'read' : 'write'
        }))
      }
    ],
    category: 'finance'
  },
  runtime: {
    middlewareProviders: [SALES_RECONCILIATION_MIDDLEWARE_NAME],
    viewProviders: [SALES_RECONCILIATION_PROVIDER_KEY]
  }
} satisfies PluginTargetAppMetadata

const ConfigSchema = z.object({}).strict()

const plugin: XpertPlugin<z.infer<typeof ConfigSchema>> = {
  meta: {
    name: SALES_RECONCILIATION_PLUGIN_NAME,
    version: '0.1.1',
    artifactNamespace: SALES_RECONCILIATION_ARTIFACT_NAMESPACE,
    level: 'system',
    targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: salesReconciliationTargetMeta,
      'data-xpert': salesReconciliationTargetMeta
    },
    category: 'middleware',
    icon: {
      type: 'svg',
      value: SALES_RECONCILIATION_ICON,
      color: '#0f766e'
    },
    displayName: '销售对账 / Sales Reconciliation',
    description: '对 SAP 与金税发票进行自动对账，并提供受控复核、规则治理、封账导出与审计闭环。',
    keywords: ['finance', 'reconciliation', 'sap', 'golden-tax', 'workbench'],
    author: 'XpertAI Solutions'
  },
  config: {
    schema: ConfigSchema,
    defaults: {}
  },
  templates: salesReconciliationTemplates,
  register(ctx) {
    ctx.logger.log('register sales reconciliation plugin')
    return { module: SalesReconciliationPlugin, global: true }
  },
  onStart(ctx) {
    ctx.logger.log('sales reconciliation plugin started')
  },
  onStop(ctx) {
    ctx.logger.log('sales reconciliation plugin stopped')
  }
}

export default plugin
export { SalesReconciliationService } from './lib/reconciliation.service'
export { computeReconciliation } from './lib/reconciliation-engine'
