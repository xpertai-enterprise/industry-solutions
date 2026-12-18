import { pbomLocation, pbomLocationQuery, samePbomLocation } from './location'
describe('PBOM URL location', () => {
  it('restores a selected record and feature tab and round-trips through scalar query parameters', () => {
    const location = pbomLocation({ selectionId: 'AUTO-MOTOR-001', parameters: { section: 'library', tab: 'features' } })
    expect(location).toEqual({ selectionId: 'AUTO-MOTOR-001', section: 'library', tab: 'features' })
    expect(pbomLocation(pbomLocationQuery(location))).toEqual(location)
  })
  it('ignores conversation and transport fields in repeated init messages', () => {
    const query = { selectionId: 'AUTO-MOTOR-001', parameters: { tab: 'features' } }
    expect(samePbomLocation(pbomLocation(query), pbomLocation({ ...query, conversationId: 'run-2', page: 2 }))).toBe(true)
  })
  it('allows overview with a retained selection and normalizes invalid tabs', () => {
    expect(pbomLocation({ selectionId: 'AUTO-MOTOR-001', parameters: { section: 'overview', tab: 'invalid' } })).toEqual({ selectionId: 'AUTO-MOTOR-001', section: 'overview', tab: 'structure' })
    expect(pbomLocation({ parameters: 'invalid' })).toEqual({ selectionId: '', section: 'overview', tab: 'structure' })
  })
})
