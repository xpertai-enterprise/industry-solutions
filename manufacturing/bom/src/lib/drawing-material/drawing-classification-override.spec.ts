import {
  appendModelClassificationEvidence,
  buildHumanClassificationOverrideEvidence,
  isHumanClassificationOverride,
  readHumanClassificationOverrideComment,
  readModelClassificationEvidence
} from './drawing-classification-override'

describe('drawing classification override evidence', () => {
  it('keeps the human correction reason separate from later model evidence', () => {
    const initial = buildHumanClassificationOverrideEvidence('原分类属性画像不符合标题栏物料名称')
    const combined = appendModelClassificationEvidence(initial, '标题栏：引出线组件')

    expect(isHumanClassificationOverride({
      categoryCode: 'lead_wire_assembly',
      classificationEvidenceText: combined
    })).toBe(true)
    expect(readHumanClassificationOverrideComment(combined)).toBe('原分类属性画像不符合标题栏物料名称')
    expect(readModelClassificationEvidence(combined)).toBe('标题栏：引出线组件')
  })

  it('leaves ordinary model classification evidence unchanged', () => {
    expect(appendModelClassificationEvidence('普通证据', '新的普通证据')).toBe('新的普通证据')
    expect(readModelClassificationEvidence('普通证据')).toBe('普通证据')
  })
})
