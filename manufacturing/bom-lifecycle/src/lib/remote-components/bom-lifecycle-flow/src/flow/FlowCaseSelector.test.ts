import type { CaseSelectorItem } from '../../../shared/case-selector-model'
import { caseStatusPresentation, sortCasesByUpdatedAt, resolveFlowTemplates } from './flow-case-navigation'

describe('FlowCaseSelector', () => {
  it('sorts Cases by modification time descending with a stable label fallback', () => {
    const cases: CaseSelectorItem[] = [
      { id: 'case-older', caseNo: 'CASE-002', title: 'Older', updatedAt: '2026-08-11T07:30:00.000Z' },
      { id: 'case-newer', caseNo: 'CASE-001', title: 'Newer', updatedAt: '2026-08-11T08:30:00.000Z' },
      { id: 'case-without-date', caseNo: 'CASE-003', title: 'No date' }
    ]

    expect(sortCasesByUpdatedAt(cases).map((item) => item['id'])).toEqual([
      'case-newer',
      'case-older',
      'case-without-date'
    ])
  })

  it('maps Case statuses to localized badge keys and semantic tones', () => {
    expect(caseStatusPresentation('reviewing')).toEqual(expect.objectContaining({
      messageKey: 'caseStatus.reviewing',
      tone: expect.stringContaining('sky')
    }))
    expect(caseStatusPresentation('failed')).toEqual(expect.objectContaining({
      messageKey: 'caseStatus.failed',
      tone: expect.stringContaining('destructive')
    }))
    expect(caseStatusPresentation('unexpected')).toEqual(expect.objectContaining({
      messageKey: 'caseStatus.unknown'
    }))
  })
})

it('preserves available empty templates and resolves historical Case groups without adding unrelated Cases', () => {
  const cases = [
    { id: 'case-1', caseNo: 'CASE-001', title: '汽车电机', flowTemplateKey: 'contract', flowTemplateVersion: 1 },
    { id: 'case-2', caseNo: 'CASE-002', title: '汽车电机变更', flowTemplateKey: 'historical', flowTemplateVersion: 2, flowTemplateTitle: '历史通知单' }
  ]
  const active = { key: 'contract', version: 1, title: '合同' }
  const groups = resolveFlowTemplates(cases, [active, { key: 'sales', version: 1, title: '销售订单' }], active)
  expect(groups.map(item => [item.key, item.caseCount])).toEqual([['contract', 1], ['sales', 0], ['historical', 1]])
  expect(groups[2]).toMatchObject({ title: '历史通知单', version: 2 })
})
