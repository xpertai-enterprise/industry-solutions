import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { XpertTypeEnum } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import {
  SALES_RECONCILIATION_APP_KEY,
  SALES_RECONCILIATION_AUTOMATION_FEATURE,
  SALES_RECONCILIATION_FEATURE,
  SALES_RECONCILIATION_ICON,
  SALES_RECONCILIATION_PLUGIN_NAME
} from './constants'

export const SALES_RECONCILIATION_TEMPLATE_KEY = 'sales-reconciliation-assistant'
const TEMPLATE_FILE = 'xpert-sales-reconciliation-assistant.yaml'

export const salesReconciliationTemplates: XpertTemplateContribution[] = [{
  key: SALES_RECONCILIATION_TEMPLATE_KEY,
  name: 'Sales Reconciliation Assistant',
  title: '销售对账助手',
  description: '导入 SAP、金税与主数据，执行销售对账、异常复核、封账和结果导出的业务助手。',
  category: 'Finance',
  type: XpertTypeEnum.Agent,
  targetApps: ['xpert', 'data-xpert'],
  targetAppMeta: {
    xpert: {
      types: ['business-assistant'],
      capabilities: [SALES_RECONCILIATION_FEATURE, SALES_RECONCILIATION_AUTOMATION_FEATURE],
      requiredPlugins: [SALES_RECONCILIATION_PLUGIN_NAME]
    },
    'data-xpert': {
      types: ['business-assistant'],
      capabilities: [SALES_RECONCILIATION_FEATURE, SALES_RECONCILIATION_AUTOMATION_FEATURE],
      requiredPlugins: [SALES_RECONCILIATION_PLUGIN_NAME],
      defaultConfig: {
        assistantKind: 'business-assistant',
        businessDomain: SALES_RECONCILIATION_APP_KEY,
        managedBy: 'data-xpert'
      }
    }
  },
  icon: {
    type: 'svg',
    value: SALES_RECONCILIATION_ICON,
    color: '#0f766e'
  },
  dslContent: readTemplateDsl(),
  order: 20,
  default: false,
  startPrompts: [
    '请读取当前销售对账项目，并导入这四个工作簿。',
    '请执行当前批次对账，完成后汇总高风险异常。',
    '请导出当前批次的发票明细、客户汇总、异常复核和审计轨迹。'
  ]
}]

function readTemplateDsl() {
  const runtimeDir = typeof __dirname === 'string' ? __dirname : process.cwd()
  const candidates = [
    join(runtimeDir, '..', TEMPLATE_FILE),
    join(runtimeDir, TEMPLATE_FILE),
    join(process.cwd(), 'finance/sales-reconciliation/src', TEMPLATE_FILE)
  ]
  const path = candidates.find((candidate) => existsSync(candidate))
  if (!path) throw new Error(`Sales reconciliation assistant template not found: ${TEMPLATE_FILE}`)
  return readFileSync(path, 'utf8')
}
