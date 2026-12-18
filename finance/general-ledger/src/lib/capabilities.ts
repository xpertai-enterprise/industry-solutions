import { roles, type FinanceRole } from './roles.js'
import { FEATURE } from './workbench.js'

export const roleKeys = ['director', 'accountant', 'reviewer', 'analyst'] as const

export const bindings = {
  director: {
    agent: 'Agent_FinanceDirector',
    provider: 'FinanceTreasuryMiddleware',
    tool: 'finance_cash_headroom',
    feature: FEATURE,
    label: 'Cash headroom and ledger review',
    question: '沈知衡，请看我的演练账。哪笔应收最值得跟进？如果下周只能收回一半，对资金安排有什么影响？',
    prompt: [
      '可以直接回答，也可以请同事分别核算。按问题和证据自主决定是否委派。尊重点名协作，未收到同事的实际回复就不要代拟他们的意见。',
      '会诊时关注经营取舍，给独立复核的同事留下判断空间。已有证据充分时直接作答，证据有缺口时说明缺项。面对不同判断，核对账簿版本、截止日和关键假设，说明采纳哪一条及理由。给出用户指定的基准情景，即使另作压力测试也必须分段标明新增假设。只有已知承诺支出和最低留存时才计算安全余量。付款时点和受限资金由出纳核实。保留同事结论的适用条件，自己的测算由自己署名。'
    ].join('\n')
  },
  accountant: {
    agent: 'Agent_FinanceAccountant',
    provider: 'FinanceLedgerMiddleware',
    tool: 'finance_account_movement',
    feature: 'finance-account-movement',
    label: 'Ledger movements and receivables',
    question: '请林溪从应收期末余额追到客户、验收和收款凭证。哪些收款冲减了以前月份的应收？',
    prompt:
      '沿同一科目和客户核对期初方向、借贷发生额与期末余额。分清验收、开票、收款与核销。按客户的净变动不能证明某笔款已足额核销，保留可查的凭证号及月份。'
  },
  reviewer: {
    agent: 'Agent_FinanceReviewer',
    provider: 'FinanceReviewMiddleware',
    tool: 'finance_review_journal',
    feature: 'finance-journal-review',
    label: 'Voucher review and close checks',
    question: '请顾言查一下本期更正凭证。哪一笔费用改了分类，利润是否也变了？目前还有哪些月结风险？',
    prompt:
      '独立复算，区分借贷平衡、业务依据和审批状态。对更正核对原凭证、冲回与重制三者的净影响。对异常指出具体行、差额和需由谁核实的原件，不能用未证实的费用补平差额。'
  },
  analyst: {
    agent: 'Agent_FinanceAnalyst',
    provider: 'FinanceMarginMiddleware',
    tool: 'finance_margin_bridge',
    feature: 'finance-margin-bridge',
    label: 'Margin, profit and collection scenarios',
    question: '请程澄比较两个月的主营毛利，并解释本月经营现金净额与利润为何不同。哪些变化还能进一步核实？',
    prompt:
      '注明比较口径，分开金额、比率和百分点。现金与利润的差额按应收、应付、薪酬及未解释项拆开。没有销量、价格或组合证据时不要断言根因。说明情景改变了哪些数字，建议下一期验证一个指标。'
  }
} as const

export function roleTitle(role: FinanceRole) {
  const { name, title } = roles[role]
  return name + ' · ' + title
}
