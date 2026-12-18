import { readWorkbenchEvidenceLocator } from './evidence-preview'

describe('drawing evidence preview', () => {
  it('keeps the canonical normalized box contract', () => {
    expect(readWorkbenchEvidenceLocator({
      page: 2,
      coordinateSpace: 'image_normalized_0_1',
      box: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }
    })).toEqual({
      page: 2,
      coordinateSpace: 'image_normalized_0_1',
      box: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }
    })
  })

  it('converts legacy [left, top, right, bottom] bbox evidence', () => {
    expect(readWorkbenchEvidenceLocator({
      page: 1,
      bbox: [0.62, 0.72, 0.98, 0.76]
    })).toEqual({
      page: 1,
      box: { x: 0.62, y: 0.72, width: 0.36, height: 0.04 }
    })
  })

  it('rejects malformed or inverted legacy bounding boxes', () => {
    expect(readWorkbenchEvidenceLocator({ bbox: [0.8, 0.2, 0.1, 0.4] })).toBeUndefined()
    expect(readWorkbenchEvidenceLocator({ bbox: [0.1, 0.2, 0.3] })).toBeUndefined()
  })
})
