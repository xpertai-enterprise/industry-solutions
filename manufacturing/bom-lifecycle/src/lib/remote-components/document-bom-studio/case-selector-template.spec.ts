import { documentBomBlueprint } from '../../document-bom/blueprints'
import { flowTemplateIncludes, resolveFlowTemplates, sortCasesByUpdatedAt, type CaseSelectorItem } from '../shared/case-selector-model'
import { documentCaseSelectorTemplate } from './case-selector-template'

describe('Document BOM Case selector', () => {
  it.each(['contract', 'sales_order'] as const)('combines both Case types when opened from %s', kind => {
    const group = documentCaseSelectorTemplate(kind, text => text.zh_Hans)
    const active = documentBomBlueprint(kind)
    const cases: CaseSelectorItem[] = [
      { id: 'case-contract', caseNo: 'CASE-001', title: '汽车电机合同', flowTemplateKey: 'contract_document_to_bom', updatedAt: '2026-09-20T08:00:00Z' },
      { id: 'case-order', caseNo: 'CASE-002', title: '汽车电机订单', flowTemplateKey: 'sales_order_to_bom', updatedAt: '2026-09-21T08:00:00Z' }
    ]
    const templates = resolveFlowTemplates(cases, [group], { key: active.templateKey, version: active.version, title: active.title.zh_Hans })
    expect(templates).toHaveLength(1)
    expect(templates[0]).toMatchObject({ title: '合同/订单BOM工作台', caseCount: 2 })
    const selected = templates.find(template => flowTemplateIncludes(template, cases[1].flowTemplateKey!))!
    expect(selected.key).toBe(group.key)
    expect(sortCasesByUpdatedAt(cases).filter(item => flowTemplateIncludes(selected, item.flowTemplateKey!)).map(item => item.id))
      .toEqual(['case-order', 'case-contract'])
    expect(cases[1].flowTemplateKey).toBe('sales_order_to_bom')
  })

  it('keeps the technical notice workbench separate', () => {
    const group = documentCaseSelectorTemplate('technical_notice', text => text.zh_Hans)
    expect(group.title).toBe('通知单 BOM 工作台')
    expect(flowTemplateIncludes(group, 'technical_notice_bom_change')).toBe(true)
    expect(flowTemplateIncludes(group, 'contract_document_to_bom')).toBe(false)
    expect(flowTemplateIncludes(group, 'sales_order_to_bom')).toBe(false)
  })

  it('localizes the unified title', () => {
    expect(documentCaseSelectorTemplate('sales_order', text => text.en_US).title).toBe('Contract / Order BOM Studio')
  })
})
