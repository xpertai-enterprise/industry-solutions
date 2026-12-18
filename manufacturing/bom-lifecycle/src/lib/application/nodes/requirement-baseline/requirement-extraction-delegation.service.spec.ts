import {
  REQUIREMENT_DELEGATION_MAX_FIELDS,
  RequirementExtractionDelegationService
} from './requirement-extraction-delegation.service'

describe('RequirementExtractionDelegationService', () => {
  const fields = Array.from({ length: 42 }, (_, index) => ({
    key: `feature_${index + 1}`,
    name: `Feature ${index + 1}`,
    position: index,
    category: index < 21 ? 'electrical' : 'mechanical',
    authority: ['inquiry_form', 'technical_agreement']
  }))
  const contract = {
    fields,
    visualExtractionRules: [{ id: 'visual-rule-1', featureKey: 'feature_42' }]
  }
  const run = { kind: 'initial', targetRequirementKeys: [] }
  const sources = [
    { id: 'source-1', sourceType: 'inquiry_form', createdAt: new Date('2026-01-01') },
    { id: 'source-2', sourceType: 'technical_agreement', createdAt: new Date('2026-01-02') }
  ]

  it('plans all 42 contract fields with bounded, typed text and visual groups', () => {
    const plan = new RequirementExtractionDelegationService().build({
      run: run as never,
      contract: contract as never,
      sources: sources as never,
      sourceStates: []
    })

    expect(plan.targetRequirementKeys).toHaveLength(42)
    expect(plan.remainingPairCount).toBe(84)
    expect(new Set(plan.groups.flatMap((group) => group.targetRequirementKeys))).toEqual(
      new Set(fields.map((field) => field.key))
    )
    expect(plan.groups.every((group) =>
      group.targetRequirementKeys.length <= REQUIREMENT_DELEGATION_MAX_FIELDS
      && Array.isArray(group.sourceDocumentIds)
      && group.sourceDocumentIds.length <= 2
      && group.maxSearchCalls <= 3
      && group.maxSourceDocuments <= 2
    )).toBe(true)
    expect(plan.groups.find((group) => group.targetRequirementKeys.includes('feature_42'))).toMatchObject({
      reason: 'visual_confirmation_required',
      maxVisualCalls: 2
    })
    expect(plan.groups
      .filter((group) => !group.targetRequirementKeys.includes('feature_42'))
      .every((group) => group.reason === 'coverage_missing' && group.maxVisualCalls === 0)).toBe(true)
    // Text fields are packed across display categories so the coordinator retains
    // enough recursion budget to resolve and finalize after all specialist calls.
    expect(plan.groups).toHaveLength(7)
  })

  it('does not fragment text delegation merely because fields use many display categories', () => {
    const categoryHeavyContract = {
      ...contract,
      fields: fields.map((field, index) => ({ ...field, category: `category_${index}` }))
    }
    const plan = new RequirementExtractionDelegationService().build({
      run: run as never,
      contract: categoryHeavyContract as never,
      sources: sources as never,
      sourceStates: []
    })

    expect(plan.groups).toHaveLength(7)
    expect(plan.groups.filter((group) => group.reason === 'coverage_missing')).toHaveLength(6)
    expect(plan.groups.filter((group) => group.reason === 'visual_confirmation_required')).toHaveLength(1)
  })

  it('uses exact-source searchedRequirementKeys and ignores legacy gap-search markers', () => {
    const searched = fields.map((field) => field.key)
    const plan = new RequirementExtractionDelegationService().build({
      run: run as never,
      contract: contract as never,
      sources: sources as never,
      sourceStates: [
        { sourceDocumentId: 'source-1', status: 'completed', searchedRequirementKeys: searched, gapSearchRequirementKeys: [] },
        { sourceDocumentId: 'source-2', status: 'completed', searchedRequirementKeys: [], gapSearchRequirementKeys: searched }
      ] as never
    })

    expect(plan.remainingPairCount).toBe(42)
    expect(plan.groups.every((group) => group.sourceDocumentIds.length === 1 && group.sourceDocumentIds[0] === 'source-2')).toBe(true)
  })
})
