import type { Locale } from '../domain/types.js'
import type { FinanceRole } from '../lib/roles.js'
import type { Page } from './view-types.js'

const homePages = {
  director: 'overview',
  accountant: 'journal',
  reviewer: 'review',
  analyst: 'analysis'
} as const satisfies Record<FinanceRole, Page>

/** The Assistant suggests a starting page. The signed-in user's grants are independent. */
export function roleHome(role: FinanceRole): Page {
  return homePages[role]
}

export const roleGuidance = {
  director: {
    'zh-CN': '先看资金走势，再对照应收和应付余额，确定本期优先跟进的回款。',
    'en-US': 'Check cash movements against receivables and payables to decide which collections to follow up first.'
  },
  accountant: {
    'zh-CN': '从已退回和草稿凭证开始，逐笔核对日期、科目、借贷金额和辅助项。',
    'en-US':
      'Start with returned and draft vouchers. Check the date, accounts, debits, credits and dimensions on each one.'
  },
  reviewer: {
    'zh-CN': '逐笔核对待复核凭证的依据和借贷方向。遇到更正时，一并检查原凭证、冲回和重制分录。',
    'en-US':
      'Check the evidence and debit or credit side of each pending voucher. For corrections, compare the original, reversal and replacement.'
  },
  analyst: {
    'zh-CN': '在分月经营中对比利润和现金净变动，再用多栏透视按项目或科目查找差异。',
    'en-US':
      'Compare profit and cash changes in Monthly performance. Use the Pivot table to trace differences by project or account.'
  }
} as const satisfies Record<FinanceRole, Record<Locale, string>>
