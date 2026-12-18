import type { PluginMarketplaceAppConfig } from '@xpert-ai/contracts'
import { SALES_RECONCILIATION_TEMPLATE_KEY } from './reconciliation.templates'

/** Workbooks use Workspace Files; this application does not provision retrieval knowledge bases. */
export const salesReconciliationAppConfig = {
  scope: 'organization',
  assistantTemplateKey: SALES_RECONCILIATION_TEMPLATE_KEY,
  workspace: {
    mode: 'dedicated',
    name: { en_US: 'Sales Reconciliation Workspace', zh_Hans: '销售对账工作空间' },
    description: {
      en_US: 'Private workspace for invoice reconciliation maintainers, exception review and audited exports.',
      zh_Hans: '由维护成员管理的销售发票对账私有工作空间，支持异常复核及审计导出。'
    },
    sharing: 'private'
  },
  knowledgebases: [],
  modelRequirements: { primary: true, embedding: false, vision: false },
  presentation: {
    tagline: { en_US: 'Reconcile SAP and Golden Tax invoices with traceable decisions', zh_Hans: '逐票核对 SAP 与金税发票，让差异与处理决定可追溯' },
    longDescription: {
      en_US: 'Import SAP invoices, Golden Tax details and customer/material master workbooks. Run background reconciliation, inspect invoice and customer summaries, review exceptions, version rules, seal batches and export Excel results with an audit trail.',
      zh_Hans: '导入 SAP 发票、金税明细及客户和物料主数据工作簿，执行后台对账。通过发票明细、客户汇总、异常复核、规则配置和运行记录追踪差异，完成受控封账并导出带审计轨迹的 Excel 结果。'
    },
    developer: 'XpertAI Solutions',
    features: [
      { key: 'workbook-reconciliation', title: { en_US: 'Workbook reconciliation', zh_Hans: '工作簿对账' }, description: { en_US: 'Validate four source workbook types and reconcile invoices in managed background runs.', zh_Hans: '校验四类源工作簿，通过托管后台任务执行逐票核对。' } },
      { key: 'exception-review', title: { en_US: 'Evidence-based review', zh_Hans: '异常证据复核' }, description: { en_US: 'Inspect amount, tax and master-data differences and record human review decisions.', zh_Hans: '检查金额、税额及主数据差异，记录人工复核决定。' } },
      { key: 'rule-governance', title: { en_US: 'Versioned rules and batches', zh_Hans: '规则与批次版本' }, description: { en_US: 'Version rule changes and block sealing while high-risk issues remain unresolved.', zh_Hans: '规则变更保留版本，存在未解决高风险问题时阻止封账。' } },
      { key: 'audited-export', title: { en_US: 'Audited Excel exports', zh_Hans: '审计导出' }, description: { en_US: 'Export invoice details, customer summaries, exception reviews and audit events.', zh_Hans: '导出发票明细、客户汇总、异常复核和审计轨迹。' } }
    ],
    useCases: [
      { en_US: 'Monthly sales invoice reconciliation', zh_Hans: '月度销售发票对账' },
      { en_US: 'Amount and tax discrepancy review', zh_Hans: '金额与税额差异复核' },
      { en_US: 'Period close and audit preparation', zh_Hans: '期间封账与审计准备' }
    ],
    dataScope: {
      en_US: 'The private application workspace is maintained by its owner and explicit members. Business users access the published Assistant through authorized organization groups. Batches and files remain subject to tenant, organization and Workspace Files access controls.',
      zh_Hans: '应用私有工作空间由所有者和维护成员访问；业务用户通过获授权的组织用户组使用已发布助手。对账批次及文件仍受租户、组织和工作空间文件权限控制。'
    },
    initializationSummary: {
      en_US: 'Create a private workspace in the organization and publish the Sales Reconciliation Assistant. An administrator then grants access to user groups before business users import workbooks.',
      zh_Hans: '创建组织内的私有工作空间并发布销售对账助手。管理员分配用户组授权后，业务用户即可导入对账工作簿。'
    },
    initializationSteps: [
      { en_US: 'Create the private application workspace', zh_Hans: '创建应用私有工作空间' },
      { en_US: 'Install the Sales Reconciliation Assistant template', zh_Hans: '安装销售对账助手模板' },
      { en_US: 'Publish the Assistant and open its workbench', zh_Hans: '发布助手并打开对账工作台' }
    ]
  },
  entry: { type: 'assistant-chat' }
} satisfies PluginMarketplaceAppConfig
