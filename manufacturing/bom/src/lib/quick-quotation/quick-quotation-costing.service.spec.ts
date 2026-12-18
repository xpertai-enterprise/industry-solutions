import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import type { QuickQuotationScope } from './quick-quotation.types'

describe('QuickQuotationCostingService costing preview', () => {
  const scope: QuickQuotationScope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1'
  }

  it('returns price-list, effective-price and calculated-cost details without persisting a revision', async () => {
    const projectRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: 'project-1',
        quantity: 2,
        currentTechnicalRevisionId: 'technical-1'
      })
    }
    const technicalLineRepository = {
      find: jest.fn().mockResolvedValue([{
        id: 'line-1',
        materialNo: 'MAT-001',
        description: 'Bearing',
        quantity: 3,
        unit: 'PC'
      }])
    }
    const costingRepository = { manager: { transaction: jest.fn() } }
    const quotationPriceMatchService = {
      resolveLines: jest.fn().mockResolvedValue(new Map([['line-1', {
        technicalBomLineId: 'line-1',
        pricingStatus: 'priced_exact',
        priceConditionId: 'price-entry-1',
        priceListId: 'price-list-1',
        priceListName: Buffer.from('客户价格表', 'utf8').toString('latin1'),
        priceSourceType: 'manual_price_list',
        sourceUnitPrice: 12.5,
        unitPrice: 12.5,
        adjustmentRate: 0
      }]]))
    }
    const projectService = { requireLockedTechnicalRevision: jest.fn().mockResolvedValue({ id: 'technical-1' }) }
    const service = new QuickQuotationCostingService(
      projectRepository as never,
      technicalLineRepository as never,
      costingRepository as never,
      {} as never,
      {} as never,
      quotationPriceMatchService as never,
      projectService as never
    )

    const preview = await service.previewCostingRevision(scope, 'project-1', {
      assumptions: {
        currency: 'cny',
        scrapRate: 0.1,
        laborCost: 5,
        taxRate: 0.13
      }
    })

    expect(projectService.requireLockedTechnicalRevision).toHaveBeenCalledWith(scope, 'technical-1')
    expect(preview.lines).toEqual([expect.objectContaining({
      materialNo: 'MAT-001',
      quantity: 6,
      matchedUnitPrice: 12.5,
      effectiveUnitPrice: 12.5,
      priceListName: '客户价格表',
      priceSourceType: 'manual_price_list',
      pricingStatus: 'priced_exact'
    })])
    expect(preview.summary).toMatchObject({
      materialCost: 75,
      scrapCost: 7.5,
      manufacturingCost: 87.5,
      subtotal: 87.5,
      taxAmount: 11.375,
      total: 98.875,
      unpricedLineCount: 0
    })
    expect(costingRepository.manager.transaction).not.toHaveBeenCalled()
  })

  it('treats the default first-candidate estimate as priced without requiring confirmation', async () => {
    const service = new QuickQuotationCostingService(
      { findOne: jest.fn().mockResolvedValue({ id: 'project-1', quantity: 1, currentTechnicalRevisionId: 'technical-1' }) } as never,
      { find: jest.fn().mockResolvedValue([{
        id: 'line-1', materialNo: 'MAT-001', description: '默认候选物料', quantity: 2, unit: 'PC'
      }]) } as never,
      { manager: { transaction: jest.fn() } } as never,
      {} as never,
      {} as never,
      { resolveLines: jest.fn().mockResolvedValue(new Map([['line-1', {
        technicalBomLineId: 'line-1', pricingStatus: 'estimated_pending',
        matchedReferenceMaterialId: 'candidate-1', unitPrice: 12.5, sourceUnitPrice: 12.5,
        matchScore: 0.08, adjustmentRate: 0
      }]])) } as never,
      { requireLockedTechnicalRevision: jest.fn().mockResolvedValue({ id: 'technical-1' }) } as never
    )

    const preview = await service.previewCostingRevision(scope, 'project-1', {})

    expect(preview.summary).toMatchObject({
      unpricedLineCount: 0,
      estimatedPendingLineCount: 1,
      materialCost: 25
    })
  })

  it('still reports a genuinely missing numeric price even when a candidate was recalled', async () => {
    const service = new QuickQuotationCostingService(
      { findOne: jest.fn().mockResolvedValue({ id: 'project-1', quantity: 1, currentTechnicalRevisionId: 'technical-1' }) } as never,
      { find: jest.fn().mockResolvedValue([{
        id: 'line-1', materialNo: 'MAT-001', description: '已召回但无价格的物料', quantity: 2, unit: 'PC'
      }]) } as never,
      { manager: { transaction: jest.fn() } } as never,
      {} as never,
      {} as never,
      { resolveLines: jest.fn().mockResolvedValue(new Map([['line-1', {
        technicalBomLineId: 'line-1', pricingStatus: 'estimated_pending',
        matchedReferenceMaterialId: 'candidate-without-price', matchScore: 0
      }]])) } as never,
      { requireLockedTechnicalRevision: jest.fn().mockResolvedValue({ id: 'technical-1' }) } as never
    )

    const preview = await service.previewCostingRevision(scope, 'project-1', {})

    expect(preview.summary).toMatchObject({
      unpricedLineCount: 1,
      estimatedPendingLineCount: 1,
      materialCost: 0
    })
  })

  it('owns the locked quotation export-chain invariant for every caller', async () => {
    const project = lockedProject()
    const costingRepository = { findOne: jest.fn().mockResolvedValue(lockedCosting()) }
    const quotationRepository = { findOne: jest.fn().mockResolvedValue(lockedQuotation()) }
    const projectService = { getProject: jest.fn().mockResolvedValue(project) }
    const service = new QuickQuotationCostingService(
      {} as never,
      {} as never,
      costingRepository as never,
      {} as never,
      quotationRepository as never,
      {} as never,
      projectService as never
    )

    await expect(service.requireLockedQuotationExportChain(scope, 'project-1')).resolves.toEqual({
      project,
      costing: expect.objectContaining({ id: 'costing-1', status: 'locked' }),
      quotation: expect.objectContaining({ id: 'quotation-1', status: 'locked' })
    })
  })

  it('rejects a locked quotation that does not belong to the locked costing revision', async () => {
    const service = new QuickQuotationCostingService(
      {} as never,
      {} as never,
      { findOne: jest.fn().mockResolvedValue(lockedCosting()) } as never,
      {} as never,
      { findOne: jest.fn().mockResolvedValue({ ...lockedQuotation(), costingRevisionId: 'other-costing' }) } as never,
      {} as never,
      { getProject: jest.fn().mockResolvedValue(lockedProject()) } as never
    )

    await expect(service.requireLockedQuotationExportChain(scope, 'project-1'))
      .rejects.toThrow('consistent locked revision chain')
  })

  it('runs the ontology quality gate before opening the quotation transaction', async () => {
    const project = {
      id: 'project-1',
      projectNo: 'QQ-001',
      revision: 7,
      customerName: 'Customer A',
      currentCostingRevisionId: 'costing-1'
    }
    const costing = {
      ...lockedCosting(),
      assumptions: {
        currency: 'CNY',
        taxRate: 0,
        scrapRate: 0,
        laborCost: 0,
        depreciationCost: 0,
        energyCost: 0,
        otherManufacturingCost: 0,
        salesCost: 0,
        materialPriceLocked: true
      }
    }
    const quotationRepository = {
      findOne: jest.fn(),
      manager: { transaction: jest.fn() }
    }
    const ontologyQueryService = {
      isConfigured: jest.fn(() => true),
      evaluateQuotationQualityGate: jest.fn(async () => ({
        passed: false,
        resourceId: 'bom-quick-quotation-dataset',
        partitionKey: 'project-1',
        checks: [{
          code: 'snapshot_stale',
          status: 'blocked',
          message: '语义快照不是项目当前修订，请重新发布。'
        }]
      }))
    }
    const service = new QuickQuotationCostingService(
      { findOne: jest.fn().mockResolvedValue(project) } as never,
      {} as never,
      { findOne: jest.fn().mockResolvedValue(costing) } as never,
      {} as never,
      quotationRepository as never,
      {} as never,
      { getProject: jest.fn().mockResolvedValue({ ...project, technicalBom: { id: 'technical-1' } }) } as never,
      ontologyQueryService as never
    )

    await expect(service.createQuotationRevision(scope, 'project-1'))
      .rejects.toThrow('语义快照不是项目当前修订')

    expect(ontologyQueryService.evaluateQuotationQualityGate).toHaveBeenCalledWith(
      scope,
      expect.objectContaining({
        resourceId: 'bom-quick-quotation-dataset',
        partitionKey: 'project-1',
        project: expect.objectContaining({ id: 'project-1', revision: 7 }),
        costing: expect.objectContaining({ id: 'costing-1', status: 'locked' })
      })
    )
    expect(quotationRepository.findOne).not.toHaveBeenCalled()
    expect(quotationRepository.manager.transaction).not.toHaveBeenCalled()
  })
})

function lockedProject() {
  return {
    id: 'project-1',
    status: 'closed',
    currentTechnicalRevisionId: 'technical-1',
    currentCostingRevisionId: 'costing-1',
    currentQuotationRevisionId: 'quotation-1',
    technicalBom: { id: 'technical-1', status: 'locked' }
  }
}

function lockedCosting() {
  return {
    id: 'costing-1',
    projectId: 'project-1',
    technicalBomRevisionId: 'technical-1',
    revisionNo: 1,
    status: 'locked',
    assumptions: { currency: 'CNY' },
    summary: {
      materialCost: 100,
      scrapCost: 0,
      manufacturingCost: 100,
      salesCost: 0,
      subtotal: 100,
      taxAmount: 0,
      total: 100,
      grossMarginAmount: 0,
      grossMarginRate: 0,
      unpricedLineCount: 0
    }
  }
}

function lockedQuotation() {
  return {
    id: 'quotation-1',
    projectId: 'project-1',
    costingRevisionId: 'costing-1',
    quotationNo: 'QT-001',
    revisionNo: 1,
    status: 'locked',
    currency: 'CNY',
    amount: 100,
    taxAmount: 0,
    total: 100,
    grossMarginRate: 0
  }
}
