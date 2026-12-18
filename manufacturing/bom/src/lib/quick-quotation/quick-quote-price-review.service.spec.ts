import { QuickQuotePriceReviewService } from './quick-quote-price-review.service'

describe('QuickQuotePriceReviewService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'reviewer-1' }

  it('keeps human quote-analogy confirmation in the selected quick quotation and preserves price provenance', async () => {
    const run = {
      id: 'run-1', tenantId: 'tenant-1', organizationId: 'org-1', projectId: 'project-1',
      technicalBomLineId: 'line-1', purpose: 'price_estimation', status: 'review_required', revision: 4,
      quantity: 10, unitCode: 'KG', currency: 'CNY', pricingDate: '2026-08-01'
    }
    const candidate = {
      id: 'candidate-1', matchRunId: 'run-1', candidateMaterialId: 'material-1',
      candidateRevision: 3, hardFilterPassed: true, differences: []
    }
    const judgement = {
      id: 'judgement-1', matchRunId: 'run-1', candidateMaterialId: 'material-1',
      status: 'agent_proposed', relationType: 'quote_analog', confidence: 0.91, revision: 1
    }
    const price = {
      id: 'price-1', materialMasterId: 'material-1', priceListId: 'list-1', status: 'active',
      currency: 'CNY', unitPrice: 200, priceBaseQuantity: 2, priceUnit: '千克', unit: 'KG', revision: 5
    }
    const decisionRepository = {
      findOne: jest.fn(async () => null),
      find: jest.fn(async () => []),
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => {
        if (!Array.isArray(value) && !value.id) value.id = 'price-decision-1'
        return value
      })
    }
    const service = new QuickQuotePriceReviewService(
      { findOne: jest.fn(async () => run) } as never,
      { findOne: jest.fn(async () => candidate) } as never,
      { findOne: jest.fn(async () => judgement) } as never,
      decisionRepository as never,
      { findOne: jest.fn(async () => price) } as never,
      {} as never,
      {} as never,
      { getProfile: jest.fn(async () => ({ material: { id: 'material-1', canonicalRevision: 3 } })) } as never,
      {} as never
    )

    const result = await service.confirmPriceAnalogy(scope, {
      matchRunId: 'run-1', candidateMaterialId: 'material-1', priceConditionId: 'price-1',
      baseRevision: 4, adjustmentRate: 0.1, comment: '规格相近，增加 10% 风险加成'
    })

    expect(result).toMatchObject({
      id: 'price-decision-1', projectId: 'project-1', technicalBomLineId: 'line-1',
      agentJudgementId: 'judgement-1', priceConditionId: 'price-1', relationType: 'quote_analog',
      sourceUnitPrice: 100, adjustmentRate: 0.1, finalUnitPrice: 110, currency: 'CNY',
      status: 'confirmed', confirmedById: 'reviewer-1', matchRunRevision: 4,
      candidateRevision: 3, priceConditionRevision: 5
    })
  })

  it('allows an optional audited confirmation even when ontology and price eligibility checks only produce warnings', async () => {
    const run = {
      id: 'run-1', projectId: 'project-1', technicalBomLineId: 'line-1', purpose: 'price_estimation',
      revision: 1, quantity: 1, unitCode: 'PC', currency: 'CNY', pricingDate: '2026-08-03'
    }
    const candidate = {
      matchRunId: 'run-1', candidateMaterialId: 'material-1', candidateRevision: 1,
      hardFilterPassed: false, score: 0.04
    }
    const price = {
      id: 'price-1', materialMasterId: 'material-1', status: 'active', currency: 'USD',
      unitPrice: 12, priceBaseQuantity: 1, priceUnit: 'KG', unit: 'KG', minimumQuantity: 100,
      effectiveTo: new Date('2025-01-01T00:00:00.000Z'), revision: 1
    }
    const repository = {
      findOne: jest.fn(async () => null), find: jest.fn(async () => []),
      create: jest.fn((value) => ({ ...value })), save: jest.fn(async (value) => ({ id: 'decision-relaxed', ...value }))
    }
    const service = new QuickQuotePriceReviewService(
      { findOne: jest.fn(async () => run) } as never,
      { findOne: jest.fn(async () => candidate) } as never,
      { findOne: jest.fn(async () => null) } as never,
      repository as never,
      { findOne: jest.fn(async () => price) } as never,
      {} as never,
      {} as never,
      { getProfile: jest.fn(async () => ({ material: { canonicalRevision: 1 } })) } as never,
      {} as never
    )

    const result = await service.confirmPriceAnalogy(scope, {
      matchRunId: 'run-1', candidateMaterialId: 'material-1', priceConditionId: 'price-1',
      baseRevision: 1, adjustmentRate: 0, comment: '人工保留风险说明', confirmationMode: 'manual'
    })

    expect(result).toMatchObject({
      id: 'decision-relaxed', currency: 'USD', finalUnitPrice: 12, matchConfidence: 0.04,
      status: 'confirmed'
    })
  })

  it('allows an audited manual candidate confirmation without waiting for Agent judgement', async () => {
    const run = {
      id: 'run-manual', projectId: 'project-1', technicalBomLineId: 'line-1', purpose: 'price_estimation',
      revision: 2, quantity: 1, unitCode: 'PC', currency: 'CNY', pricingDate: '2026-08-03'
    }
    const candidate = {
      matchRunId: 'run-manual', candidateMaterialId: 'material-1', candidateRevision: 1,
      hardFilterPassed: true, score: 0.12
    }
    const price = {
      id: 'price-1', materialMasterId: 'material-1', status: 'active', currency: 'CNY',
      unitPrice: 12, priceBaseQuantity: 1, priceUnit: 'PC', unit: 'PC', revision: 1
    }
    const repository = {
      findOne: jest.fn(async () => null), find: jest.fn(async () => []),
      create: jest.fn((value) => ({ ...value })), save: jest.fn(async (value) => ({ id: 'decision-manual', ...value }))
    }
    const service = new QuickQuotePriceReviewService(
      { findOne: jest.fn(async () => run) } as never,
      { findOne: jest.fn(async () => candidate) } as never,
      { findOne: jest.fn(async () => null) } as never,
      repository as never,
      { findOne: jest.fn(async () => price) } as never,
      {} as never,
      {} as never,
      { getProfile: jest.fn(async () => ({ material: { canonicalRevision: 1 } })) } as never,
      {} as never
    )

    const result = await service.confirmPriceAnalogy(scope, {
      matchRunId: 'run-manual', candidateMaterialId: 'material-1', priceConditionId: 'price-1',
      baseRevision: 2, adjustmentRate: 0, comment: '人工接受低匹配度暂估风险', confirmationMode: 'manual'
    })

    expect(result).toMatchObject({
      id: 'decision-manual', agentJudgementId: undefined, relationType: 'quote_analog',
      matchConfidence: 0.12, finalUnitPrice: 12, status: 'confirmed'
    })
  })

  it('marks the highest-ranked candidate as the default even when another candidate has the easier price', async () => {
    const run = {
      id: 'run-default', projectId: 'project-1', technicalBomLineId: 'line-1', purpose: 'price_estimation',
      status: 'review_required', revision: 1, normalizedQuery: {}, ontologyVersion: '1.3.0', indexVersion: 'embedding-v1'
    }
    const candidates = [
      {
        matchRunId: 'run-default', candidateMaterialId: 'material-first', candidateRevision: 1,
        rank: 1, score: 0.01, structuredScore: 0.01, hardFilterPassed: false, differences: [], warnings: []
      },
      {
        matchRunId: 'run-default', candidateMaterialId: 'material-priced', candidateRevision: 1,
        rank: 2, score: 0, structuredScore: 0, hardFilterPassed: true, differences: [], warnings: []
      }
    ]
    const service = new QuickQuotePriceReviewService(
      { find: jest.fn(async () => [run]), findOne: jest.fn(async () => run) } as never,
      { find: jest.fn(async () => candidates) } as never,
      { find: jest.fn(async () => []) } as never,
      { find: jest.fn(async () => []) } as never,
      { find: jest.fn(async () => [{
        id: 'price-2', materialMasterId: 'material-priced', priceListId: 'list-1', status: 'active',
        priceType: 'manual_price_list', currency: 'CNY', unitPrice: 12, priceBaseQuantity: 1,
        priceUnit: 'PC', unit: 'PC', revision: 1
      }]) } as never,
      { find: jest.fn(async () => [{ id: 'list-1', name: '价格表', status: 'active' }]) } as never,
      { find: jest.fn(async () => [
        { id: 'material-first', materialNo: 'MAT-1', materialName: '排名第一' },
        { id: 'material-priced', materialNo: 'MAT-2', materialName: '有价格候选' }
      ]) } as never,
      {} as never,
      {} as never
    )

    const [review] = await service.listProjectReviews(scope, 'project-1')

    expect(review.candidates[0]).toMatchObject({
      candidateMaterialId: 'material-first',
      isDefaultProvisional: true,
      priceConditions: []
    })
    expect(review.candidates[1]).toMatchObject({
      candidateMaterialId: 'material-priced',
      isDefaultProvisional: false
    })
  })

  it('repairs UTF-8 price-list names before returning quotation review candidates', async () => {
    const once = Buffer.from('客户价格表.xlsx', 'utf8').toString('latin1')
    const mojibakeName = Buffer.from(once, 'utf8').toString('latin1')
    const run = {
      id: 'run-1', projectId: 'project-1', technicalBomLineId: 'line-1', purpose: 'price_estimation',
      status: 'review_required', revision: 1, normalizedQuery: {}, ontologyVersion: '1.3.0', indexVersion: 'embedding-v1',
      createdAt: new Date('2026-08-01T00:00:00.000Z')
    }
    const service = new QuickQuotePriceReviewService(
      { find: jest.fn(async () => [run]), findOne: jest.fn(async () => run) } as never,
      { find: jest.fn(async () => [{
        matchRunId: 'run-1', candidateMaterialId: 'material-1', candidateRevision: 1,
        rank: 1, score: 0.9, nameScore: 0.72, identityScore: 0.88, specificationScore: 0.81,
        applicationScore: 0.64, structuredScore: 0.9, hardFilterPassed: true, differences: [], warnings: []
      }]) } as never,
      { find: jest.fn(async () => []) } as never,
      { find: jest.fn(async () => []) } as never,
      { find: jest.fn(async () => [{
        id: 'price-1', materialMasterId: 'material-1', priceListId: 'list-1', status: 'active',
        priceType: 'manual_price_list', currency: 'CNY', unitPrice: 12, priceBaseQuantity: 1,
        priceUnit: 'PC', unit: 'PC', revision: 1
      }]) } as never,
      { find: jest.fn(async () => [{ id: 'list-1', name: mojibakeName, status: 'active' }]) } as never,
      { find: jest.fn(async () => [{ id: 'material-1', materialNo: 'MAT-1', materialName: '测试物料' }]) } as never,
      {} as never,
      {} as never
    )

    const [review] = await service.listProjectReviews(scope, 'project-1')

    expect(review.candidates[0].priceConditions[0].priceListName).toBe('客户价格表.xlsx')
    expect(review.candidates[0].provenance).toEqual({
      recallChannels: [
        { type: 'knowledgebase_vector', score: 0.88, indexVersion: 'embedding-v1' },
        { type: 'catalog_lexical', score: 0.72 }
      ],
      ontologyValidation: { passed: true, ontologyVersion: '1.3.0' },
      priceEligibility: {
        type: 'price_list_rule',
        priceListIds: ['list-1'],
        priceListNames: ['客户价格表.xlsx']
      }
    })
  })
})
