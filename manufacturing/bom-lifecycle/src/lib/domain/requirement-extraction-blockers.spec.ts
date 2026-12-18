import { unresolvedExtractionBlockingIssues } from './requirement-extraction-blockers'

describe('unresolvedExtractionBlockingIssues', () => {
  it('keeps extraction blockers until a human-reviewed requirement resolves them', () => {
    const issues = [
      { code: 'required_field_missing', target: 'case:quantity' },
      { code: 'requirement_conflict', target: 'case:explosion_protection' }
    ]

    expect(unresolvedExtractionBlockingIssues(issues, [])).toEqual(issues)
    expect(unresolvedExtractionBlockingIssues(issues, [{
      scopeId: 'case', requirementKey: 'quantity', status: 'confirmed', evidence: [{ sourceType: 'human' }]
    }])).toEqual([issues[1]])
  })

  it('accepts confirmed or rejected human conflict decisions but not untouched Agent candidates', () => {
    const issue = { code: 'requirement_conflict', target: 'case:explosion_protection' }

    expect(unresolvedExtractionBlockingIssues([issue], [{
      scopeId: 'case', requirementKey: 'explosion_protection', status: 'confirmed', evidence: [{ sourceType: 'human' }]
    }])).toEqual([])
    expect(unresolvedExtractionBlockingIssues([issue], [{
      scopeId: 'case', requirementKey: 'explosion_protection', status: 'rejected', reviewedAt: new Date()
    }])).toEqual([])
    expect(unresolvedExtractionBlockingIssues([issue], [{
      scopeId: 'case', requirementKey: 'explosion_protection', status: 'confirmed', evidence: [{ sourceType: 'datasheet' }]
    }])).toEqual([issue])
  })
})
