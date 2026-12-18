import { QuotationPriceMatchService } from './quotation-price-match.service'

describe('Quick quotation QuotationPriceMatchService', () => {
  it('accepts equivalent Chinese pricing units and repairs UTF-8 price-list provenance', async () => {
    const once = Buffer.from('客户物料价格表.xlsx', 'utf8').toString('latin1')
    const mojibakeName = Buffer.from(once, 'utf8').toString('latin1')
    const price = {
      id: 'price-1', materialMasterId: 'material-1', materialNo: 'MAT-1', priceListId: 'list-1',
      status: 'active', currency: 'CNY', unitPrice: 100, priceBaseQuantity: 1, priceUnit: 'KG',
      unit: 'KG', priceType: 'manual_price_list', revision: 1
    }
    const queryBuilder = {
      where: jest.fn(), andWhere: jest.fn(), getMany: jest.fn(async () => [price])
    }
    queryBuilder.where.mockReturnValue(queryBuilder)
    queryBuilder.andWhere.mockReturnValue(queryBuilder)
    const service = new QuotationPriceMatchService(
      { find: jest.fn(async () => [{ id: 'list-1', name: mojibakeName, status: 'active', currency: 'CNY' }]) } as never,
      { createQueryBuilder: jest.fn(() => queryBuilder) } as never,
      { find: jest.fn(async () => []) } as never,
      { resolveExact: jest.fn(async () => ({ id: 'material-1', materialNo: 'MAT-1' })) } as never,
      { listConfirmedForTechnicalLines: jest.fn(async () => new Map()), listDefaultCandidatesForTechnicalLines: jest.fn(async () => new Map()) } as never,
      { match: jest.fn() } as never
    )

    const result = await service.resolveLines({}, [{
      id: 'line-1', materialNo: 'MAT-1', description: '测试物料', quantity: 2, unit: '千克'
    }], { projectId: 'project-1', currency: 'CNY', pricingDate: new Date('2026-08-01T00:00:00.000Z') })

    expect(result.get('line-1')).toMatchObject({
      pricingStatus: 'priced_exact',
      unitPrice: 100,
      priceListName: '客户物料价格表.xlsx',
      pricingEvidence: { priceListName: '客户物料价格表.xlsx' }
    })
  })

  it('starts ontology matching for an unresolved Technical BOM line and returns zero-price pending state', async () => {
    const match = jest.fn(async () => ({
      runId: 'run-1', queryFingerprint: 'hash-1', candidates: [{ candidateMaterialId: 'candidate-1' }],
      status: 'review_required', ontologyVersion: '1.0.0', indexVersion: 'material-ontology:v2'
    }))
    const service = new QuotationPriceMatchService(
      { find: jest.fn(async () => []) } as never,
      {} as never,
      { find: jest.fn(async () => []) } as never,
      { resolveExact: jest.fn(async () => null) } as never,
      { listConfirmedForTechnicalLines: jest.fn(async () => new Map()), listDefaultCandidatesForTechnicalLines: jest.fn(async () => new Map()) } as never,
      { match } as never
    )

    const result = await service.resolveLines({}, [{
      id: 'line-1',
      materialNo: 'UNKNOWN-001',
      description: '深沟球轴承',
      specification: '6002ZZ',
      quantity: 2,
      unit: 'PC'
    }], { projectId: 'project-1', currency: 'CNY', pricingDate: new Date('2026-08-01T00:00:00.000Z') })

    expect(result.get('line-1')).toEqual({
      technicalBomLineId: 'line-1',
      canonicalMaterialId: undefined,
      pricingStatus: 'estimated_pending'
    })
    expect(match).toHaveBeenCalledWith({}, expect.objectContaining({
      purpose: 'price_estimation',
      projectId: 'project-1',
      technicalBomLineId: 'line-1',
      topK: 20,
      minimumScore: 0,
      ignoreHardFilters: true,
      normalizedDraft: expect.objectContaining({ canonicalName: '深沟球轴承 · 6002ZZ' })
    }))
  })

  it('starts technical-substitution matching when the Canonical Material has no usable price', async () => {
    const match = jest.fn(async () => ({
      runId: 'run-2', queryFingerprint: 'hash-2', candidates: [{ candidateMaterialId: 'analog-1' }],
      status: 'review_required', ontologyVersion: '1.0.0', indexVersion: 'material-ontology:v2'
    }))
    const service = new QuotationPriceMatchService(
      { find: jest.fn(async () => []) } as never,
      {} as never,
      { find: jest.fn(async () => []) } as never,
      { resolveExact: jest.fn(async () => ({ id: 'canonical-1', materialNo: 'BRG-6002' })) } as never,
      { listConfirmedForTechnicalLines: jest.fn(async () => new Map()), listDefaultCandidatesForTechnicalLines: jest.fn(async () => new Map()) } as never,
      { match } as never
    )

    const result = await service.resolveLines({}, [{
      id: 'line-2',
      materialNo: 'BRG-6002',
      description: '深沟球轴承',
      quantity: 20,
      unit: 'PC'
    }], { projectId: 'project-1', currency: 'CNY', pricingDate: new Date('2026-08-01T00:00:00.000Z') })

    expect(result.get('line-2')).toEqual({
      technicalBomLineId: 'line-2',
      canonicalMaterialId: 'canonical-1',
      pricingStatus: 'estimated_pending'
    })
    expect(match).toHaveBeenCalledWith({}, expect.objectContaining({
      purpose: 'technical_substitution',
      projectId: 'project-1',
      queryMaterialId: 'canonical-1',
      topK: 20,
      minimumScore: 0,
      ignoreHardFilters: true,
      technicalBomLineId: 'line-2'
    }))
  })

  it('does not restrict an explicit quotation analogy search to price-bearing materials', async () => {
    const match = jest.fn(async () => ({
      runId: 'run-3', queryFingerprint: 'hash-3', candidates: [], status: 'not_found',
      ontologyVersion: '1.0.0', indexVersion: 'material-ontology:v2'
    }))
    const service = new QuotationPriceMatchService(
      {} as never,
      {} as never,
      {} as never,
      { resolveExact: jest.fn(async () => null) } as never,
      {} as never,
      { match } as never
    )

    await service.startPriceMatch({}, {
      id: 'line-3', materialNo: 'UNKNOWN-003', description: '磁瓦', quantity: 4, unit: 'PC'
    }, { projectId: 'project-1', currency: 'CNY', pricingDate: new Date('2026-08-03T00:00:00.000Z') })

    expect(match).toHaveBeenCalledWith({}, expect.objectContaining({
      purpose: 'price_estimation',
      topK: 20,
      minimumScore: 0,
      ignoreHardFilters: true,
      projectId: 'project-1',
      technicalBomLineId: 'line-3'
    }))
    expect(match.mock.calls[0]?.[1]).not.toHaveProperty('candidateMaterialIds')
  })

  it('uses the highest-ranked valid candidate price as a provisional live estimate regardless of score', async () => {
    const price = {
      id: 'price-low-score', materialMasterId: 'analog-low-score', materialNo: 'ANALOG-LOW', priceListId: 'list-1',
      status: 'active', currency: 'CNY', unitPrice: 80, priceBaseQuantity: 2, priceUnit: 'PC',
      unit: 'PC', priceType: 'manual_price_list', revision: 1
    }
    const queryBuilder = { where: jest.fn(), andWhere: jest.fn(), getMany: jest.fn(async () => [price]) }
    queryBuilder.where.mockReturnValue(queryBuilder)
    queryBuilder.andWhere.mockReturnValue(queryBuilder)
    const service = new QuotationPriceMatchService(
      { find: jest.fn(async () => [{ id: 'list-1', name: '客户价格表', status: 'active', currency: 'CNY' }]) } as never,
      { createQueryBuilder: jest.fn(() => queryBuilder) } as never,
      { find: jest.fn(async () => [{ id: 'run-1', technicalBomLineId: 'line-1', status: 'review_required' }]) } as never,
      { resolveExact: jest.fn(async () => null) } as never,
      {
        listConfirmedForTechnicalLines: jest.fn(async () => new Map()),
        listDefaultCandidatesForTechnicalLines: jest.fn(async () => new Map([['line-1', {
          run: { id: 'run-1' },
          candidate: { candidateMaterialId: 'analog-low-score', score: 0.08 }
        }]]))
      } as never,
      { match: jest.fn() } as never
    )

    const result = await service.resolveLines({}, [{ id: 'line-1', description: '低分候选测试', quantity: 1, unit: 'PC' }], {
      projectId: 'project-1', currency: 'CNY', pricingDate: new Date('2026-08-03T00:00:00.000Z')
    })

    expect(result.get('line-1')).toMatchObject({
      pricingStatus: 'estimated_pending',
      matchedReferenceMaterialId: 'analog-low-score',
      matchScore: 0.08,
      sourceUnitPrice: 40,
      unitPrice: 40,
      priceConditionId: 'price-low-score'
    })
  })

  it('uses the first candidate price provisionally even when currency, validity, MOQ, and unit checks warn', async () => {
    const price = {
      id: 'price-relaxed', materialMasterId: 'analog-first', materialNo: 'ANALOG-FIRST', priceListId: 'list-usd',
      status: 'active', currency: 'USD', unitPrice: 12, priceBaseQuantity: 1, priceUnit: 'KG',
      unit: 'KG', minimumQuantity: 100, effectiveTo: new Date('2025-01-01T00:00:00.000Z'),
      priceType: 'manual_price_list', revision: 1
    }
    const queryBuilder = { where: jest.fn(), andWhere: jest.fn(), getMany: jest.fn(async () => [price]) }
    queryBuilder.where.mockReturnValue(queryBuilder)
    queryBuilder.andWhere.mockReturnValue(queryBuilder)
    const service = new QuotationPriceMatchService(
      { find: jest.fn(async () => [{ id: 'list-usd', name: 'Legacy USD prices', status: 'active', currency: 'USD' }]) } as never,
      { createQueryBuilder: jest.fn(() => queryBuilder) } as never,
      { find: jest.fn(async () => [{ id: 'run-relaxed', technicalBomLineId: 'line-relaxed', status: 'review_required' }]) } as never,
      { resolveExact: jest.fn(async () => null) } as never,
      {
        listConfirmedForTechnicalLines: jest.fn(async () => new Map()),
        listDefaultCandidatesForTechnicalLines: jest.fn(async () => new Map([['line-relaxed', {
          run: { id: 'run-relaxed' },
          candidate: { candidateMaterialId: 'analog-first', score: 0 }
        }]]))
      } as never,
      { match: jest.fn() } as never
    )

    const result = await service.resolveLines({}, [{
      id: 'line-relaxed', description: '无硬筛选暂估', quantity: 1, unit: 'PC'
    }], {
      projectId: 'project-1', currency: 'CNY', pricingDate: new Date('2026-08-03T00:00:00.000Z')
    })

    expect(result.get('line-relaxed')).toMatchObject({
      pricingStatus: 'estimated_pending',
      matchedReferenceMaterialId: 'analog-first',
      matchScore: 0,
      unitPrice: 12,
      priceConditionId: 'price-relaxed',
      pricingEvidence: {
        comment: expect.stringContaining('currency USD')
      }
    })
    expect(result.get('line-relaxed')?.pricingEvidence?.comment).toContain('expired')
    expect(result.get('line-relaxed')?.pricingEvidence?.comment).toContain('MOQ 100')
    expect(result.get('line-relaxed')?.pricingEvidence?.comment).toContain('pricing unit KG')
  })
})
