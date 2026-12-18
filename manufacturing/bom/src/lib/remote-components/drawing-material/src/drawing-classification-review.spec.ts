import {
  readDrawingCategoryOptions,
  readDrawingClassificationSnapshot
} from './drawing-classification-review'

describe('drawing classification review model', () => {
  it('exposes the selected category, audit source, evidence, and ranked candidates', () => {
    const snapshot = readDrawingClassificationSnapshot({
      categoryCode: 'lead_wire_assembly',
      categoryName: '引出线组件',
      registryVersion: '1.2.0',
      classificationSource: 'human',
      classificationConfidence: 1,
      classificationCandidates: [
        { categoryCode: 'shock_absorbing_ring', categoryName: '减震圈', confidence: 0.3 },
        { categoryCode: 'lead_wire_assembly', categoryName: '引出线组件', confidence: 1 }
      ],
      classificationEvidenceText: '标题栏名称为引出线组件',
      classificationEvidenceLocator: { page: 1, box: { x: 0.1, y: 0.8, width: 0.2, height: 0.05 } },
      classificationCorrectionComment: '原结果误用了减震圈属性画像'
    })

    expect(snapshot).toMatchObject({
      categoryCode: 'lead_wire_assembly',
      categoryName: '引出线组件',
      registryVersion: '1.2.0',
      source: 'human',
      confidence: 1,
      correctionComment: '原结果误用了减震圈属性画像'
    })
    expect(snapshot.candidates.map((candidate) => candidate.categoryCode)).toEqual([
      'lead_wire_assembly',
      'shock_absorbing_ring'
    ])
  })

  it('reads active category options from the Remote View response envelope', () => {
    expect(readDrawingCategoryOptions({
      data: {
        meta: {
          table: {
            items: [
              { code: 'lead_wire_assembly', name: '引出线组件', activeVersion: '1.2.0' },
              { code: 'shock_absorbing_ring', name: '减震圈', activeVersion: '1.1.0' }
            ]
          }
        }
      }
    })).toEqual([
      { code: 'lead_wire_assembly', name: '引出线组件', activeVersion: '1.2.0' },
      { code: 'shock_absorbing_ring', name: '减震圈', activeVersion: '1.1.0' }
    ])
  })
})
