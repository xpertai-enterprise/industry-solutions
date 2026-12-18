import { BomContractTechnicalAnalysisService } from './bom-contract-technical-analysis.service'
import { BomContractDocument } from './entities'

describe('BomContractTechnicalAnalysisService', () => {
  const scope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1',
    assistantId: 'assistant-1'
  }

  function createRepository(initial: any[] = []) {
    const rows = [...initial]
    return {
      find: jest.fn(async () => rows),
      delete: jest.fn(async () => {
        rows.splice(0, rows.length)
        return { affected: 0 }
      }),
      create: jest.fn((input: any) => ({ ...input })),
      save: jest.fn(async (items: any) =>
        Array.isArray(items)
          ? items.map((item, index) => {
              const saved = { ...item, id: item.id ?? `saved-${index + 1}` }
              rows.push(saved)
              return saved
            })
          : (() => {
              const saved = { ...items, id: items.id ?? 'saved-1' }
              rows.push(saved)
              return saved
            })()
      )
    }
  }

  it('persists an Agent-provided pending conflict when remark and agreement values differ', async () => {
    const attributeRepository = createRepository()
    const differenceRepository = createRepository()
    const service = new BomContractTechnicalAnalysisService(attributeRepository as any, differenceRepository as any)
    const contract: BomContractDocument = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      products: [
        {
          lineNo: 1,
          model: 'YBX4',
          remark: '附技术协议，SKF轴承',
          technicalAgreement: '技术协议签订：NSK轴承',
          technicalAttributes: [
            {
              key: 'bearingBrand',
              value: 'SKF',
              sourceRole: 'contract',
              sourceDocumentName: '合同.xlsx',
              page: '报价明细',
              sourceLocation: '第1行备注',
              evidenceText: '备注：SKF轴承'
            },
            {
              key: 'bearingBrand',
              value: 'NSK',
              sourceRole: 'technical_agreement',
              sourceDocumentName: '第1项技术协议.pdf',
              page: 3,
              sourceLocation: '第2.1条',
              evidenceText: '技术协议签订：NSK轴承'
            }
          ],
          technicalDifferences: [
            {
              attributeKey: 'bearingBrand',
              label: '轴承品牌',
              differenceType: 'value_conflict',
              severity: 'error',
              status: 'pending',
              remarkValue: 'SKF',
              agreementValue: 'NSK',
              evidence: ['备注：SKF轴承', '技术协议签订：NSK轴承']
            }
          ]
        }
      ]
    }

    const summary = await service.rebuildForContract(scope, contract)
    const savedDifferences = differenceRepository.save.mock.calls[0][0]

    expect(summary.attributeCount).toBe(2)
    expect(summary.differenceCount).toBe(1)
    expect(savedDifferences[0]).toEqual(
      expect.objectContaining({
        lineNo: '1',
        attributeKey: 'bearingBrand',
        differenceType: 'value_conflict',
        status: 'pending',
        remarkValue: 'SKF',
        agreementValue: 'NSK',
        remarkAttribute: expect.objectContaining({
          sourceRole: 'contract',
          sourceDocumentName: '合同.xlsx',
          page: '报价明细',
          sourceLocation: '第1行备注',
          evidenceText: '备注：SKF轴承'
        }),
        agreementAttributes: [
          expect.objectContaining({
            sourceRole: 'technical_agreement',
            sourceDocumentName: '第1项技术协议.pdf',
            page: '3',
            sourceLocation: '第2.1条',
            evidenceText: '技术协议签订：NSK轴承'
          })
        ]
      })
    )
  })

  it('does not synthesize differences when the Agent did not provide them', async () => {
    const attributeRepository = createRepository()
    const differenceRepository = createRepository()
    const service = new BomContractTechnicalAnalysisService(attributeRepository as any, differenceRepository as any)
    const contract: BomContractDocument = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      products: [
        {
          lineNo: 1,
          remark: 'RAL7035',
          technicalAgreement: '油漆颜色 RAL7035',
          technicalAttributes: [
            {
              key: 'paintColor',
              value: 'RAL7035',
              sourceRole: 'contract'
            },
            {
              key: 'paintColor',
              value: 'RAL7035',
              sourceRole: 'technical_agreement'
            }
          ]
        }
      ]
    }

    const summary = await service.rebuildForContract(scope, contract)

    expect(summary.attributeCount).toBe(2)
    expect(summary.differenceCount).toBe(0)
    expect(differenceRepository.save).not.toHaveBeenCalled()
  })

  it('binds technical agreement attributes to the line range from the source document name', async () => {
    const attributeRepository = createRepository()
    const differenceRepository = createRepository()
    const service = new BomContractTechnicalAnalysisService(attributeRepository as any, differenceRepository as any)
    const contract: BomContractDocument = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      products: [
        {
          lineNo: 1,
          technicalAttributes: [
            {
              key: 'bearingBrand',
              value: 'SKF',
              sourceRole: 'technical_agreement',
              sourceDocumentName: '第1至4项技术协议.pdf'
            }
          ]
        },
        { lineNo: 2 },
        { lineNo: 3 },
        { lineNo: 4 },
        { lineNo: 5 }
      ]
    }

    await service.rebuildForContract(scope, contract)
    const savedAttributes = attributeRepository.save.mock.calls[0][0]

    expect(savedAttributes.map((item) => item.lineNo)).toEqual(['1', '2', '3', '4'])
  })

  it('binds drawing attributes to the drawing item number', async () => {
    const attributeRepository = createRepository()
    const differenceRepository = createRepository()
    const service = new BomContractTechnicalAnalysisService(attributeRepository as any, differenceRepository as any)
    const contract: BomContractDocument = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      products: [
        { lineNo: 1 },
        {
          lineNo: 19,
          technicalAttributes: [
            {
              key: 'terminalBoxPosition',
              value: '顶右',
              sourceRole: 'drawing',
              sourceDocumentName: '第19行图纸.pdf'
            }
          ]
        }
      ]
    }

    await service.rebuildForContract(scope, contract)
    const savedAttributes = attributeRepository.save.mock.calls[0][0]

    expect(savedAttributes).toHaveLength(1)
    expect(savedAttributes[0]).toEqual(expect.objectContaining({ lineNo: '19', attributeKey: 'terminalBoxPosition' }))
  })

  it('preserves existing differences for untouched lines during incremental rebuild', async () => {
    const attributeRepository = createRepository()
    const differenceRepository = createRepository([
      {
        id: 'difference-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        lineNo: '1',
        attributeKey: 'bearingBrand',
        differenceType: 'value_conflict',
        severity: 'error',
        status: 'pending',
        remarkValue: 'SKF',
        agreementValue: 'NSK'
      }
    ])
    const service = new BomContractTechnicalAnalysisService(attributeRepository as any, differenceRepository as any)
    const contract: BomContractDocument = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      products: [
        { lineNo: 1 },
        {
          lineNo: 2,
          technicalDifferences: [
            {
              attributeKey: 'paintColor',
              differenceType: 'missing_in_remark',
              severity: 'warning',
              status: 'pending',
              agreementValue: 'RAL7035'
            }
          ]
        }
      ]
    }

    const summary = await service.rebuildForContract(scope, contract, {
      preserveExistingDifferences: true,
      replaceDifferenceLineNos: ['2']
    })
    const savedDifferences = differenceRepository.save.mock.calls[0][0]

    expect(summary.differenceCount).toBe(2)
    expect(savedDifferences).toEqual([
      expect.objectContaining({ lineNo: '1', attributeKey: 'bearingBrand' }),
      expect.objectContaining({ lineNo: '2', attributeKey: 'paintColor' })
    ])
  })

  it('clears existing differences for a line explicitly replaced with an empty differences array', async () => {
    const attributeRepository = createRepository()
    const differenceRepository = createRepository([
      {
        id: 'difference-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        lineNo: '1',
        attributeKey: 'bearingBrand',
        differenceType: 'value_conflict',
        severity: 'error',
        status: 'pending',
        remarkValue: 'SKF',
        agreementValue: 'NSK'
      }
    ])
    const service = new BomContractTechnicalAnalysisService(attributeRepository as any, differenceRepository as any)
    const contract: BomContractDocument = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      products: [{ lineNo: 1, technicalDifferences: [] }]
    }

    const summary = await service.rebuildForContract(scope, contract, {
      preserveExistingDifferences: true,
      replaceDifferenceLineNos: ['1']
    })

    expect(summary.differenceCount).toBe(0)
    expect(differenceRepository.save).not.toHaveBeenCalled()
  })

  it('keeps an existing review status when rebuilding the same difference fingerprint', async () => {
    const attributeRepository = createRepository()
    const differenceRepository = createRepository([
      {
        id: 'difference-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        lineNo: '1',
        attributeKey: 'bearingBrand',
        differenceType: 'value_conflict',
        severity: 'error',
        status: 'confirmed',
        remarkValue: 'SKF',
        agreementValue: 'NSK',
        reviewComment: 'Confirmed by reviewer'
      }
    ])
    const service = new BomContractTechnicalAnalysisService(attributeRepository as any, differenceRepository as any)
    const contract: BomContractDocument = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      products: [
        {
          lineNo: 1,
          technicalDifferences: [
            {
              attributeKey: 'bearingBrand',
              differenceType: 'value_conflict',
              severity: 'error',
              status: 'pending',
              remarkValue: 'SKF',
              agreementValue: 'NSK'
            }
          ]
        }
      ]
    }

    await service.rebuildForContract(scope, contract)
    const savedDifferences = differenceRepository.save.mock.calls[0][0]

    expect(savedDifferences[0]).toEqual(
      expect.objectContaining({
        status: 'confirmed',
        reviewComment: 'Confirmed by reviewer'
      })
    )
  })
})
