import {
  canonicalizeRecognitionBox,
  fitNormalizedEvidenceBox,
  validateNormalizedBox
} from './drawing-coordinate'

describe('canonicalizeRecognitionBox', () => {
  const recognitionBox = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }

  it.each([
    [0, { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }],
    [90, { x: 0.2, y: 0.6, width: 0.4, height: 0.3 }],
    [180, { x: 0.6, y: 0.4, width: 0.3, height: 0.4 }],
    [270, { x: 0.4, y: 0.1, width: 0.4, height: 0.3 }]
  ] as const)('maps a %i degree recognition box to the canonical page', (rotation, expected) => {
    expect(canonicalizeRecognitionBox(recognitionBox, rotation)).toEqual(expected)
  })

  it('maps the upright drawing-number box from the sideways sample back to its vertical title-block location', () => {
    expect(
      canonicalizeRecognitionBox({ x: 0.75, y: 0.77, width: 0.19, height: 0.05 }, 90)
    ).toEqual({ x: 0.77, y: 0.06, width: 0.05, height: 0.19 })
  })
})

describe('normalized evidence boxes', () => {
  it('shifts a minor bottom overflow inside while preserving the evidence size', () => {
    expect(fitNormalizedEvidenceBox({ x: 0.35, y: 0.99, width: 0.2, height: 0.03 })).toEqual({
      box: { x: 0.35, y: 0.97, width: 0.2, height: 0.03 },
      adjustment: {
        original: { x: 0.35, y: 0.99, width: 0.2, height: 0.03 },
        adjusted: { x: 0.35, y: 0.97, width: 0.2, height: 0.03 },
        shiftedEdges: ['bottom'],
        reason: 'minor_normalized_page_overflow'
      }
    })
  })

  it('rejects a material bottom overflow with exact correction limits', () => {
    expect(() =>
      fitNormalizedEvidenceBox({ x: 0.35, y: 0.8, width: 0.2, height: 0.4 })
    ).toThrow(
      'bottom edge is 1.200000 because y=0.800000 + height=0.400000; it exceeds 1 by 0.200000. Keep height=0.400000 and move y to <=0.600000, or keep y=0.800000 and reduce height to <=0.200000.'
    )
  })

  it('keeps the persistence validator strict and tells an agent not to retry unchanged', () => {
    expect(() => validateNormalizedBox({ x: 0.9, y: 0.1, width: 0.2, height: 0.1 })).toThrow(
      'Do not retry the unchanged box.'
    )
  })
})
