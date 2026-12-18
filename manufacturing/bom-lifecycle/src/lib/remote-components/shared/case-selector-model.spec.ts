import { caseProgressSummary, caseStatusPresentation, resolveFlowTemplates, type CaseSelectorItem } from './case-selector-model'
import { caseSelectorMessages, type CaseSelectorI18n } from './case-selector-messages'

describe('Case selector template groups', () => {
  const contract = { key: 'contract_document_to_bom', version: 1, title: '合同/订单BOM工作台' }
  const order = { key: 'sales_order_to_bom', version: 1, title: contract.title }
  const group = { ...contract, includedTemplateKeys: [order.key] }
  const cases: CaseSelectorItem[] = [
    { id: 'case-contract', caseNo: 'CASE-001', title: '汽车电机合同', flowTemplateKey: contract.key },
    { id: 'case-order', caseNo: 'CASE-002', title: '汽车电机订单', flowTemplateKey: order.key }
  ]

  it('counts contract and order Cases in one group even when an order Case is active', () => {
    expect(resolveFlowTemplates(cases, [group], order)).toEqual([{ ...group, caseCount: 2 }])
    expect(cases.map(item => item.flowTemplateKey)).toEqual([contract.key, order.key])
  })

  it('shows one empty group when opened through either document entry', () => {
    for (const active of [contract, order]) {
      expect(resolveFlowTemplates([], [group], active)).toEqual([{ ...group, caseCount: 0 }])
    }
  })

  it('preserves unrelated historical templates even when their titles match', () => {
    const historical = { id: 'case-history', caseNo: 'CASE-003', title: '汽车电机历史通知单',
      flowTemplateKey: 'historical_notice', flowTemplateVersion: 2, flowTemplateTitle: contract.title }
    const resolved = resolveFlowTemplates([...cases, historical], [group], contract)
    expect(resolved.map(item => [item.key, item.caseCount])).toEqual([[contract.key, 2], ['historical_notice', 1]])
    expect(resolved[1]).toMatchObject({ version: 2, title: contract.title })
  })
})

it('labels document workflow progress separately from generic review states', () => {
  expect(caseStatusPresentation('active').messageKey).toBe('caseStatus.active')
  expect(caseStatusPresentation('completed').messageKey).toBe('caseStatus.completed')
  expect(caseStatusPresentation('reviewing').messageKey).toBe('caseStatus.reviewing')
  const i18n: Pick<CaseSelectorI18n, 't'> = { t: (key, values) => Object.entries(values ?? {}).reduce((text, [key, value]) => text.replace(`{${key}}`, String(value)), String(caseSelectorMessages[key].zh_Hans)) }
  expect(caseProgressSummary({ status: 'active', stage: 'features', productCount: 4, completedProductCount: 1 }, i18n)).toBe('特征处理中 · 已完成 1/4 个产品')
  expect(caseProgressSummary({ status: 'draft', stage: 'sources', productCount: 0, completedProductCount: 0 }, i18n)).toBe('待添加资料')
})
