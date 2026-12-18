import { DRAWING_SAMPLE_GROUND_TRUTH } from './drawing-sample-ground-truth.fixture'

describe('drawing sample ground-truth fixture', () => {
  it('covers all nine PDFs with a 3/6 category split and mandatory evidence', () => {
    expect(DRAWING_SAMPLE_GROUND_TRUTH).toHaveLength(9)
    expect(DRAWING_SAMPLE_GROUND_TRUTH.filter((item) => item.expectedCategory === 'shock_absorbing_ring')).toHaveLength(
      3
    )
    expect(DRAWING_SAMPLE_GROUND_TRUTH.filter((item) => item.expectedCategory === 'lead_wire_assembly')).toHaveLength(6)
    expect(DRAWING_SAMPLE_GROUND_TRUTH.every((item) => item.evidenceRequired)).toBe(true)
  })

  it('does not encode Excel-only external business context', () => {
    const serialized = JSON.stringify(DRAWING_SAMPLE_GROUND_TRUTH)
    expect(serialized).not.toContain('factory')
    expect(serialized).not.toContain('owner')
    expect(serialized).not.toContain('createdAt')
  })
})
