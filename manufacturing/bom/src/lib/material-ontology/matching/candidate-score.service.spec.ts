import { CandidateScoreService } from './candidate-score.service'

describe('CandidateScoreService', () => {
  const service = new CandidateScoreService()
  const queryCategory = { id: 'category-ring', code: 'MECHANICAL_COMPONENT.RETAINING_RING', analogGroupCode: 'retaining-ring' }
  const diameter = { id: 'attribute-diameter', code: 'nominal_diameter' }
  const policy = {
    categoryId: queryCategory.id,
    attributeDefinitionId: diameter.id,
    matchRole: 'hard_filter' as const,
    operator: 'numeric_tolerance' as const,
    weight: 1,
    missingPolicy: 'block' as const,
    absoluteTolerance: 0.1
  }

  it('filters a candidate before LLM review when a hard attribute conflicts', () => {
    const result = service.score({
      canonicalName: '开口挡圈',
      primaryCategoryCode: queryCategory.code,
      attributes: [{ attributeCode: diameter.code, value: { kind: 'number', value: 6, unitCode: 'mm' } }]
    }, {
      profile: {
        material: { id: 'material-8', materialName: '开口挡圈 8', primaryCategoryId: queryCategory.id, primaryCategoryCode: queryCategory.code },
        identifiers: [],
        attributes: [{ attributeCode: diameter.code, normalizedValue: { kind: 'number', value: 8, unitCode: 'mm' } }]
      },
      identityScore: 0.95,
      specificationScore: 0.95,
      applicationScore: 0.9,
      rrfScore: 0.03,
      lexicalScore: 0.8
    } as never, {
      categories: [queryCategory] as never,
      attributes: [diameter] as never,
      policies: [policy] as never
    })

    expect(result.hardFilterPassed).toBe(false)
    expect(result.differences).toContainEqual(expect.objectContaining({
      attributeCode: 'nominal_diameter', result: 'conflict', hardFilter: true
    }))
  })

  it('rejects candidates outside the configured analog category group', () => {
    const result = service.score({ canonicalName: '开口挡圈', primaryCategoryCode: queryCategory.code }, {
      profile: {
        material: { id: 'material-board', materialName: '控制板', primaryCategoryId: 'category-board', primaryCategoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD' },
        identifiers: [], attributes: []
      },
      identityScore: 1, specificationScore: 1, applicationScore: 1, rrfScore: 0.03, lexicalScore: 1
    } as never, {
      categories: [queryCategory, { id: 'category-board', code: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD', analogGroupCode: 'control-board' }] as never,
      attributes: [diameter] as never,
      policies: []
    })

    expect(result.hardFilterPassed).toBe(false)
    expect(result.warnings).toContain('category_not_in_allowed_analog_group')
  })

  it('keeps a near model variant above review threshold when the vector index is not configured', () => {
    const board = { id: 'category-board', code: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD', analogGroupCode: 'control-board' }
    const model = { id: 'attribute-model', code: 'model' }
    const result = service.score({
      canonicalName: '控制板组件_ZWF278D57B-VER1',
      primaryCategoryCode: board.code,
      attributes: [{ attributeCode: 'model', value: { kind: 'text', value: 'ZWF278D57B-VER1' } }]
    }, {
      profile: {
        material: { id: 'material-board-a', materialName: '控制板组件_ZWF278D57A-VER1', primaryCategoryId: board.id, primaryCategoryCode: board.code },
        identifiers: [],
        attributes: [{ attributeCode: 'model', normalizedValue: { kind: 'text', value: 'ZWF278D57A-VER1' } }]
      },
      identityScore: 0,
      specificationScore: 0,
      applicationScore: 0,
      rrfScore: 0,
      lexicalScore: 0.94,
      vectorAvailable: false
    } as never, {
      categories: [board] as never,
      attributes: [model] as never,
      policies: [{
        categoryId: board.id,
        attributeDefinitionId: model.id,
        matchRole: 'identity',
        operator: 'text_semantic',
        weight: 2,
        missingPolicy: 'penalize'
      }] as never
    })

    expect(result.hardFilterPassed).toBe(true)
    expect(result.structuredScore).toBeGreaterThan(0.8)
    expect(result.score).toBeGreaterThanOrEqual(0.7)
  })
})
