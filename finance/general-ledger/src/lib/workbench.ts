import { ASSISTANT_COMPOSER_APPEND_REFERENCES_COMMAND } from '@xpert-ai/contracts'
import type { I18nObject, IconDefinition, XpertExtensionViewManifest } from '@xpert-ai/contracts'

export const PLUGIN = '@xpert-ai/plugin-finance'
export const PROVIDER = 'finance'
export const FEATURE = 'finance-ledger'
export const VIEW = 'finance-workbench'
export const ENTRY = 'finance'
export const SLOT = 'agent.workbench'
export const TITLE: I18nObject = { zh_Hans: 'Xpert Finance · 专业总账', en_US: 'Xpert Finance · General ledger' }
export const DESCRIPTION: I18nObject = {
  zh_Hans: '四位财务助手协同核算、复核、月结与经营分析。',
  en_US: 'Financial accounting, review, month-end closing and analysis with four specialized Assistants.'
}
// Static Book02Icon from @hugeicons/core-free-icons for the host SVG contract. Verified against the UI asset.
export const ICON: IconDefinition = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><path d="M15.5 7H8.5M12.499 11H8.49902" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path><path d="M20 22H6C4.89543 22 4 21.1046 4 20M4 20C4 18.8954 4.89543 18 6 18H20V6C20 4.11438 20 3.17157 19.4142 2.58579C18.8284 2 17.8856 2 16 2H10C7.17157 2 5.75736 2 4.87868 2.87868C4 3.75736 4 5.17157 4 8V20Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path><path d="M19.5 18C19.5 18 18.5 18.7628 18.5 20C18.5 21.2372 19.5 22 19.5 22" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path></svg>',
  color: '#0f766e'
}

/** Newer hosts request the unified slot. Older hosts request the fixed slot only. */
export function workbenchManifests(hostType: string, slot: string): XpertExtensionViewManifest[] {
  if (hostType !== 'agent' || (slot !== SLOT && slot !== 'agent.workbench.fixed')) return []
  return [
    {
      key: VIEW,
      hostType,
      slot,
      title: TITLE,
      description: DESCRIPTION,
      icon: ICON,
      order: 32,
      refreshable: true,
      clientCommands: [
        { key: 'assistant.chat.send_message', label: { zh_Hans: '请助手分析', en_US: 'Request analysis' } },
        { key: 'assistant.composer.insert', label: { zh_Hans: '继续讨论', en_US: 'Discuss' } },
        { key: 'workbench.navigation.open', label: { zh_Hans: '查看月结流水线', en_US: 'Open pipeline' } },
        { key: 'project.create.open', label: { zh_Hans: '新建月结项目', en_US: 'Create close project' } },
        { key: 'event-subscription.open', label: { zh_Hans: '管理订阅授权', en_US: 'Manage subscription access' } },
        { key: ASSISTANT_COMPOSER_APPEND_REFERENCES_COMMAND, label: { zh_Hans: '引用到对话', en_US: 'Quote in chat' } }
      ],
      actions: [
        { key: 'readInsights', actionType: 'invoke', label: { zh_Hans: '查看财务建议', en_US: 'Read insights' } },
        { key: 'insightDecision', actionType: 'invoke', label: { zh_Hans: '处理财务建议', en_US: 'Review insight' } },
        {
          key: 'bindCloseProject',
          actionType: 'invoke',
          label: { zh_Hans: '启用月结项目', en_US: 'Enable monthly close' }
        },
        {
          key: 'reconcileFollowUps',
          actionType: 'invoke',
          label: { zh_Hans: '核查并生成整改任务', en_US: 'Check and create follow-ups' }
        },
        { key: 'briefRecovery', actionType: 'invoke', label: { zh_Hans: '核对简报交付', en_US: 'Check brief delivery' } },
        { key: 'supplementBrief', actionType: 'invoke', label: { zh_Hans: '真人补交经营简报', en_US: 'Submit a human brief' } },
        { key: 'claimFollowUp', actionType: 'invoke', label: { zh_Hans: '认领整改任务', en_US: 'Claim follow-up' } },
        { key: 'startMonthClose', actionType: 'invoke', label: { zh_Hans: '启动月结', en_US: 'Start monthly close' } },
        {
          key: 'inspectBook',
          actionType: 'invoke',
          label: { zh_Hans: '核对版本、回执和导出权限', en_US: 'Check version, receipt and export permission' }
        },
        {
          key: 'listSubscriptions',
          actionType: 'invoke',
          label: { zh_Hans: '查看业务订阅', en_US: 'List subscriptions' }
        },
        {
          key: 'prepareSubscription',
          actionType: 'invoke',
          label: { zh_Hans: '准备业务事件订阅', en_US: 'Prepare event subscription' }
        },
        { key: 'quote', actionType: 'invoke', label: { zh_Hans: '核对总账引用', en_US: 'Resolve ledger reference' } },
        {
          key: 'createBook',
          actionType: 'invoke',
          label: { zh_Hans: '新建演练账簿', en_US: 'Create practice ledger' }
        },
        { key: 'runCommand', actionType: 'invoke', label: { zh_Hans: '处理账务', en_US: 'Apply ledger command' } }
      ],
      source: { provider: PROVIDER, plugin: PLUGIN },
      activation: { requiredFeatures: [FEATURE] },
      workbench: {
        fixed: true,
        menu: { enabled: true, label: TITLE, icon: ICON, order: 32 }
      },
      view: {
        type: 'remote_component',
        runtime: 'react',
        protocolVersion: 1,
        component: { isolation: 'iframe', entry: ENTRY },
        dataSource: { mode: 'platform' }
      },
      dataSource: {
        mode: 'platform',
        querySchema: { supportsSelection: true, supportsParameters: true },
        cache: { enabled: false }
      }
    }
  ]
}
