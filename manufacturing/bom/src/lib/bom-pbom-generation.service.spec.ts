import { BomPbomGenerationService } from './bom-pbom-generation.service'
import type {
  BomContractDocument,
  BomContractProductMatch,
  BomContractReferenceComparison,
  BomContractTechnicalDifferenceEntity,
  BomDocumentIntakeConfig,
  BomGeneratedPbom,
  BomMaterialItem,
  BomProductProfile,
  BomReferenceApplicability,
  BomReferenceEvidence,
  BomReferencePackage,
  BomReferenceRequirement,
  BomReferenceSourceDocument
} from './entities'

describe('BomPbomGenerationService', () => {
  const scope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1',
    assistantId: 'assistant-1'
  }

  function createRepository<T extends Record<string, any>>(initial: T[] = []) {
    const rows = [...initial]
    return {
      rows,
      create: jest.fn((input: Partial<T>) => ({ ...input })),
      findOne: jest.fn(async ({ where, order }: any) => {
        const matches = rows.filter((item) => matchesWhere(item, where))
        return sortRows(matches, order)[0] ?? null
      }),
      find: jest.fn(async ({ where, order, take }: any) => {
        const matches = sortRows(rows.filter((item) => matchesWhere(item, where)), order)
        return typeof take === 'number' ? matches.slice(0, take) : matches
      }),
      save: jest.fn(async (input: T) => {
        const saved = {
          ...input,
          id: input.id ?? `saved-${rows.length + 1}`
        } as T
        rows.push(saved)
        return saved
      })
    }
  }

  function createService(input: {
    contracts?: Partial<BomContractDocument>[]
    matches?: Partial<BomContractProductMatch>[]
    materials?: Partial<BomMaterialItem>[]
    generatedPboms?: Partial<BomGeneratedPbom>[]
    profiles?: Partial<BomProductProfile>[]
    configs?: Partial<BomDocumentIntakeConfig>[]
    referencePackages?: Partial<BomReferencePackage>[]
    referenceSourceDocuments?: Partial<BomReferenceSourceDocument>[]
    referenceRequirements?: Partial<BomReferenceRequirement>[]
    referenceEvidences?: Partial<BomReferenceEvidence>[]
    referenceApplicability?: Partial<BomReferenceApplicability>[]
    technicalDifferences?: Partial<BomContractTechnicalDifferenceEntity>[]
    referenceComparisons?: Partial<BomContractReferenceComparison>[]
  }) {
    const contractRepository = createRepository(input.contracts ?? [])
    const matchRepository = createRepository(input.matches ?? [])
    const materialRepository = createRepository(input.materials ?? [])
    const generatedPbomRepository = createRepository(input.generatedPboms ?? [])
    const productProfileRepository = createRepository(input.profiles ?? [productProfile()])
    const configRepository = createRepository(input.configs ?? [configRow()])
    const hasReferencePackageContract = (input.contracts ?? []).some((contract) => contract.referencePackageId)
    const referencePackageRepository = createRepository(
      input.referencePackages ?? (hasReferencePackageContract ? [activeReferencePackage()] : [])
    )
    const referenceSourceDocumentRepository = createRepository(input.referenceSourceDocuments ?? [referenceSourceDocument()])
    const referenceRequirementRepository = createRepository(input.referenceRequirements ?? [referenceRequirement()])
    const referenceEvidenceRepository = createRepository(input.referenceEvidences ?? [])
    const referenceApplicabilityRepository = createRepository(input.referenceApplicability ?? [])
    const contractProductAttributeRepository = createRepository([])
    const technicalDifferenceRepository = createRepository(input.technicalDifferences ?? [])
    const referenceComparisonRepository = createRepository(input.referenceComparisons ?? [])
    return {
      service: new BomPbomGenerationService(
        contractRepository as any,
        matchRepository as any,
        materialRepository as any,
        generatedPbomRepository as any,
        productProfileRepository as any,
        configRepository as any,
        referencePackageRepository as any,
        referenceSourceDocumentRepository as any,
        referenceRequirementRepository as any,
        referenceEvidenceRepository as any,
        referenceApplicabilityRepository as any,
        contractProductAttributeRepository as any,
        technicalDifferenceRepository as any,
        referenceComparisonRepository as any
      ),
      contractRepository,
      matchRepository,
      materialRepository,
      generatedPbomRepository,
      productProfileRepository,
      configRepository,
      referencePackageRepository,
      referenceRequirementRepository,
      technicalDifferenceRepository,
      referenceComparisonRepository
    }
  }

  it('fails when the contract cannot be found', async () => {
    const { service } = createService({})

    await expect(service.generateContractPbom(scope, { contractId: 'missing' })).rejects.toThrow('Contract was not found')
  })

  it('fails when the contract has no matching run', async () => {
    const { service } = createService({
      contracts: [parsedContract()]
    })

    await expect(service.generateContractPbom(scope, { contractId: 'contract-1' })).rejects.toThrow(
      "Contract 'DEMO-CONTRACT-001' has no PBOM matching run"
    )
  })

  it('fails when the contract has no reference package binding', async () => {
    const { service } = createService({
      contracts: [parsedContract({ referencePackageId: undefined })],
      matches: [
        match({
          reviewStatus: 'accepted',
          selectedRootId: 'root-1',
          selectedCandidateKey: 'local:root-1'
        })
      ]
    })

    await expect(service.generateContractPbom(scope, { contractId: 'contract-1' })).rejects.toThrow(
      '未绑定资料库技术协议包'
    )
  })

  it('fails when the bound reference package is not active', async () => {
    const { service } = createService({
      contracts: [parsedContract()],
      referencePackages: [
        activeReferencePackage({
          status: 'reviewing',
          active: false
        })
      ],
      matches: [
        match({
          reviewStatus: 'accepted',
          selectedRootId: 'root-1',
          selectedCandidateKey: 'local:root-1'
        })
      ]
    })

    await expect(service.generateContractPbom(scope, { contractId: 'contract-1' })).rejects.toThrow(
      '尚未 active'
    )
  })

  it('fails when a contract line has not been accepted', async () => {
    const { service } = createService({
      contracts: [parsedContract()],
      matches: [
        match({
          reviewStatus: 'pending'
        })
      ]
    })

    await expect(service.generateContractPbom(scope, { contractId: 'contract-1' })).rejects.toThrow(
      '尚未人工采纳'
    )
  })

  it('fails when an accepted candidate only has an external root', async () => {
    const { service } = createService({
      contracts: [parsedContract()],
      matches: [
        match({
          reviewStatus: 'accepted',
          selectedCandidateKey: 'external:root-1',
          recommendedCandidateKey: 'external:root-1',
          recommendedRootId: 'external-root-1',
          candidates: [
            {
              rank: 1,
              candidateKey: 'external:root-1',
              externalRootId: 'external-root-1',
              rootId: 'external-root-1',
              score: 0.91,
              confidence: 0.88,
              decision: 'auto_recommended',
              differences: emptyDifference(),
              evidence: []
            }
          ]
        })
      ]
    })

    await expect(service.generateContractPbom(scope, { contractId: 'contract-1' })).rejects.toThrow('外部候选')
  })

  it('fails when technical or agreement differences are still pending', async () => {
    const { service } = createService({
      contracts: [parsedContract()],
      matches: [
        match({
          reviewStatus: 'accepted',
          selectedRootId: 'root-1',
          selectedCandidateKey: 'local:root-1'
        })
      ],
      technicalDifferences: [
        {
          id: 'diff-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          contractId: 'contract-1',
          contractNo: 'DEMO-CONTRACT-001',
          lineNo: '1',
          attributeKey: 'bearing',
          label: '轴承品牌',
          status: 'pending'
        }
      ],
      referenceComparisons: [
        {
          id: 'comparison-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          contractId: 'contract-1',
          contractNo: 'DEMO-CONTRACT-001',
          packageId: 'package-1',
          runId: 'reference-run-1',
          lineNo: '1',
          requirementId: 'requirement-1',
          requirementKey: 'REQ-1',
          product: { lineNo: 1 },
          reviewStatus: 'pending'
        }
      ]
    })

    await expect(service.generateContractPbom(scope, { contractId: 'contract-1' })).rejects.toThrow(
      '尚未处理'
    )
  })

  it('creates a generated PBOM snapshot from accepted local matches', async () => {
    const { service, generatedPbomRepository } = createService({
      contracts: [parsedContract()],
      matches: [
        match({
          reviewStatus: 'accepted',
          selectedRootId: 'root-1',
          selectedCandidateKey: 'local:root-1'
        })
      ],
      materials: [
        material({
          id: 'root-1',
          rootId: 'root-1',
          parentId: null,
          structureLevel: 0,
          itemNumber: 'ROOT'
        }),
        material({
          id: 'child-1',
          rootId: 'root-1',
          parentId: 'root-1',
          structureLevel: 1,
          itemNumber: 'CHILD'
        })
      ]
    })

    const result = await service.generateContractPbom(scope, { contractId: 'contract-1' })

    expect(generatedPbomRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        sourceRunId: 'run-1',
        status: 'generated',
        sourceMatchIds: ['match-1']
      })
    )
    expect(result.pbomNo).toContain('PBOM-DEMO-CONTRACT-001')
    expect(result.snapshot?.products[0]).toEqual(
      expect.objectContaining({
        lineNo: '1',
        selectedRootId: 'root-1',
        sourceMatchId: 'match-1',
        bomItems: expect.arrayContaining([
          expect.objectContaining({
            itemNumber: 'ROOT'
          })
        ])
      })
    )
  })

  it('returns process flow stages, entity cards, edges, and latest generated snapshot', async () => {
    const generated = generatedPbom()
    const { service } = createService({
      contracts: [parsedContract()],
      matches: [
        match({
          reviewStatus: 'accepted',
          selectedRootId: 'root-1',
          selectedCandidateKey: 'local:root-1'
        })
      ],
      generatedPboms: [generated]
    })

    const result = await service.getProcessViewData(scope, { contractId: 'contract-1' })

    expect(result.stages.map((stage: any) => stage.title)).toEqual([
      '属性定义',
      '协议提取',
      '合同提取',
      '检索相近',
      '差异处理',
      '审批创建'
    ])
    expect(result.entityCards.map((card: any) => card.entity)).toEqual(
      expect.arrayContaining([
        'BomProductProfile + BomDocumentIntakeConfig',
        'BomReferencePackage',
        'BomContractDocument',
        'BomContractProductMatch',
        'BomContractProductMatch.candidates',
        'BomGeneratedPbom.snapshot.products[]'
      ])
    )
    expect(result.edges.map((edge: any) => edge.label).join('\n')).toContain('contractId=')
    expect(result.summary).toEqual(expect.objectContaining({ status: 'generated', canGenerate: true }))
    expect(result.generatedPbom?.id).toBe('generated-1')
  })

  it('links process profile cards to the selected contract through matched local root ids', async () => {
    const { service, productProfileRepository } = createService({
      contracts: [parsedContract({ referencePackageId: undefined })],
      matches: [
        match({
          reviewStatus: 'pending',
          recommendedRootId: 'root-1'
        })
      ],
      profiles: [
        productProfile({
          id: 'profile-1',
          rootId: 'root-1',
          status: 'pending'
        }),
        productProfile({
          id: 'profile-2',
          rootId: 'root-other',
          status: 'active'
        })
      ],
      configs: []
    })

    const result = await service.getProcessViewData(scope, { contractId: 'contract-1' })
    const profileCard = result.entityCards.find((card: any) => card.stage === 'profile')

    expect(productProfileRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          rootId: expect.objectContaining({
            _type: 'in',
            _value: expect.arrayContaining(['root-1'])
          })
        })
      })
    )
    expect(profileCard).toEqual(
      expect.objectContaining({
        statusLabel: '待确认',
        count: 1
      })
    )
    expect(profileCard.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'active/confirmed', value: '0' }),
        expect.objectContaining({ label: '合同候选 rootId', value: '1' })
      ])
    )
  })

  it('shows a reference package without bound profile as waiting for profile binding', async () => {
    const { service } = createService({
      contracts: [parsedContract()],
      referencePackages: [activeReferencePackage()],
      profiles: [],
      configs: []
    })

    const result = await service.getProcessViewData(scope, { contractId: 'contract-1' })
    const profileStage = result.stages.find((stage: any) => stage.key === 'profile')
    const profileCard = result.entityCards.find((card: any) => card.stage === 'profile')

    expect(profileStage).toEqual(
      expect.objectContaining({
        status: 'active',
        summary: '协议包已绑定合同，但未指定 BOM 画像'
      })
    )
    expect(profileCard).toEqual(
      expect.objectContaining({
        statusLabel: '待绑定'
      })
    )
    expect(profileCard.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: '绑定来源', value: 'BomReferencePackage' }),
        expect.objectContaining({ label: '协议包画像状态', value: '协议包未绑定 BOM 画像' })
      ])
    )
  })

  it('links process profile cards through contract reference package bound profile first', async () => {
    const { service, productProfileRepository } = createService({
      contracts: [parsedContract()],
      referencePackages: [
        activeReferencePackage({
          boundProductProfileRootId: 'root-1'
        })
      ],
      matches: [
        match({
          reviewStatus: 'pending',
          recommendedRootId: 'root-other'
        })
      ],
      profiles: [
        productProfile({
          id: 'profile-1',
          rootId: 'root-1',
          status: 'active'
        }),
        productProfile({
          id: 'profile-2',
          rootId: 'root-other',
          status: 'active'
        })
      ],
      configs: []
    })

    const result = await service.getProcessViewData(scope, { contractId: 'contract-1' })
    const profileCard = result.entityCards.find((card: any) => card.stage === 'profile')

    expect(productProfileRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          rootId: 'root-1'
        })
      })
    )
    expect(profileCard).toEqual(
      expect.objectContaining({
        statusLabel: '可用',
        count: 1
      })
    )
    expect(profileCard.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: '绑定来源', value: 'BomReferencePackage' }),
        expect.objectContaining({ label: '协议包绑定画像', value: 'rootId=root-1' })
      ])
    )
  })

  it('resolves a reference package bound profile across assistant scope', async () => {
    const { service, productProfileRepository } = createService({
      contracts: [parsedContract()],
      referencePackages: [
        activeReferencePackage({
          boundProductProfileId: 'profile-admin',
          boundProductProfileKey: 'manual:YBX4'
        })
      ],
      profiles: [
        productProfile({
          id: 'profile-admin',
          assistantId: 'reference-library-admin',
          profileKey: 'manual:YBX4',
          status: 'active'
        })
      ],
      configs: []
    })

    const result = await service.getProcessViewData(scope, { contractId: 'contract-1' })
    const profileStage = result.stages.find((stage: any) => stage.key === 'profile')
    const profileCard = result.entityCards.find((card: any) => card.stage === 'profile')

    expect(productProfileRepository.findOne.mock.calls[0][0].where).toEqual(
      expect.not.objectContaining({
        assistantId: 'assistant-1'
      })
    )
    expect(productProfileRepository.findOne.mock.calls[0][0].where).toEqual(
      expect.objectContaining({
        id: 'profile-admin',
        tenantId: 'tenant-1',
        organizationId: 'org-1'
      })
    )
    expect(profileStage).toEqual(
      expect.objectContaining({
        status: 'done',
        summary: '1 个可用画像，0 条配置'
      })
    )
    expect(profileCard).toEqual(
      expect.objectContaining({
        statusLabel: '可用',
        count: 1
      })
    )
  })

  it('binds a product profile to a reference package', async () => {
    const { service, referencePackageRepository } = createService({
      referencePackages: [activeReferencePackage()],
      profiles: [
        productProfile({
          id: 'profile-1',
          rootId: 'root-1',
          profileKey: 'manual:WEX3',
          status: 'active'
        })
      ]
    })

    const result = await service.bindReferencePackageProductProfile(scope, {
      packageId: 'package-1',
      productProfileId: 'profile-1'
    })

    expect(referencePackageRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'package-1',
        boundProductProfileId: 'profile-1',
        boundProductProfileKey: 'manual:WEX3',
        boundProductProfileRootId: 'root-1'
      })
    )
    expect(result.productProfile).toEqual(
      expect.objectContaining({
        id: 'profile-1',
        rootId: 'root-1'
      })
    )
  })

  it('reuses an existing snapshot unless force is true', async () => {
    const existing = {
      id: 'generated-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractId: 'contract-1',
      contractNo: 'DEMO-CONTRACT-001',
      sourceRunId: 'run-1',
      pbomNo: 'PBOM-EXISTING',
      status: 'generated' as const,
      generatedAt: new Date('2026-06-08T00:00:00.000Z'),
      snapshot: {
        schemaVersion: 1,
        generatedAt: '2026-06-08T00:00:00.000Z',
        contract: { id: 'contract-1', contractNo: 'DEMO-CONTRACT-001' },
        sourceRunId: 'run-1',
        products: [],
        statistics: { productCount: 1, bomRootCount: 1, sourceMatchCount: 1 },
        warnings: []
      }
    }
    const { service, generatedPbomRepository } = createService({
      contracts: [parsedContract()],
      matches: [
        match({
          reviewStatus: 'accepted',
          selectedRootId: 'root-1',
          selectedCandidateKey: 'local:root-1'
        })
      ],
      materials: [material({ id: 'root-1', rootId: 'root-1', parentId: null, structureLevel: 0 })],
      generatedPboms: [existing]
    })

    const reused = await service.generateContractPbom(scope, { contractId: 'contract-1' })
    const forced = await service.generateContractPbom(scope, { contractId: 'contract-1', force: true })

    expect(reused.id).toBe('generated-1')
    expect(reused.pbomNo).toBe('PBOM-EXISTING')
    expect(generatedPbomRepository.save).toHaveBeenCalledTimes(1)
    expect(forced.id).not.toBe('generated-1')
  })
})

function parsedContract(override: Partial<BomContractDocument> = {}): Partial<BomContractDocument> {
  return {
    id: 'contract-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    contractNo: 'DEMO-CONTRACT-001',
    status: 'parsed',
    documentName: 'contract.pdf',
    referencePackageId: 'package-1',
    referencePackageCode: 'REF-001',
    referencePackageVersion: 'v1',
    referencePackageName: '示例技术协议包',
    sourceDocuments: [{ role: 'contract', name: 'contract.pdf' }],
    products: [
      {
        lineNo: 1,
        model: 'YBX4',
        frameSize: '180M',
        technicalDifferences: []
      }
    ],
    updatedAt: new Date('2026-06-08T00:00:00.000Z'),
    ...override
  }
}

function match(override: Partial<BomContractProductMatch> = {}): Partial<BomContractProductMatch> {
  return {
    id: 'match-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    runId: 'run-1',
    contractNo: 'DEMO-CONTRACT-001',
    lineNo: '1',
    product: { lineNo: 1, model: 'YBX4' },
    reviewStatus: 'accepted',
    selectedRootId: 'root-1',
    selectedCandidateKey: 'local:root-1',
    recommendedRootId: 'root-1',
    recommendedCandidateKey: 'local:root-1',
    candidates: [
      {
        rank: 1,
        candidateKey: 'local:root-1',
        localRootId: 'root-1',
        rootId: 'root-1',
        itemNumber: 'ROOT',
        score: 0.91,
        confidence: 0.88,
        decision: 'auto_recommended',
        differences: emptyDifference(),
        evidence: []
      }
    ],
    differences: emptyDifference(),
    createdAt: new Date('2026-06-08T00:00:00.000Z'),
    ...override
  }
}

function material(override: Partial<BomMaterialItem>): Partial<BomMaterialItem> {
  return {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    ...override
  }
}

function productProfile(override: Partial<BomProductProfile> = {}): Partial<BomProductProfile> {
  return {
    id: 'profile-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    rootId: 'root-1',
    profileSource: 'imported_bom',
    status: 'active',
    title: 'YBX4 成品画像',
    updatedAt: new Date('2026-06-08T00:00:00.000Z'),
    ...override
  }
}

function configRow(override: Partial<BomDocumentIntakeConfig> = {}): Partial<BomDocumentIntakeConfig> {
  return {
    id: 'config-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    configKey: 'matching',
    yaml: 'matching: {}',
    updatedAt: new Date('2026-06-08T00:00:00.000Z'),
    ...override
  }
}

function activeReferencePackage(override: Partial<BomReferencePackage> = {}): Partial<BomReferencePackage> {
  return {
    id: 'package-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    packageCode: 'REF-001',
    name: '示例技术协议包',
    version: 'v1',
    status: 'active',
    active: true,
    requirementCount: 1,
    sourceDocumentCount: 1,
    ...override
  }
}

function referenceSourceDocument(override: Partial<BomReferenceSourceDocument> = {}): Partial<BomReferenceSourceDocument> {
  return {
    id: 'source-doc-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    packageId: 'package-1',
    role: 'technical_spec',
    fileName: 'technical-agreement.pdf',
    parseStatus: 'parsed',
    ...override
  }
}

function referenceRequirement(override: Partial<BomReferenceRequirement> = {}): Partial<BomReferenceRequirement> {
  return {
    id: 'requirement-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    packageId: 'package-1',
    sourceDocumentId: 'source-doc-1',
    requirementKey: 'REQ-1',
    title: '轴承品牌',
    content: '轴承应满足技术协议要求',
    status: 'active',
    ...override
  }
}

function generatedPbom(override: Partial<BomGeneratedPbom> = {}): Partial<BomGeneratedPbom> {
  return {
    id: 'generated-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    contractId: 'contract-1',
    contractNo: 'DEMO-CONTRACT-001',
    sourceRunId: 'run-1',
    pbomNo: 'PBOM-DEMO-CONTRACT-001-20260608000000',
    status: 'generated',
    generatedAt: new Date('2026-06-08T00:00:00.000Z'),
    snapshot: {
      schemaVersion: 1,
      generatedAt: '2026-06-08T00:00:00.000Z',
      contract: { id: 'contract-1', contractNo: 'DEMO-CONTRACT-001' },
      sourceRunId: 'run-1',
      products: [],
      statistics: { productCount: 1, bomRootCount: 1, sourceMatchCount: 1 },
      warnings: []
    },
    ...override
  }
}

function emptyDifference() {
  return {
    baseSpecifications: { missing: [], conflicts: [], matched: [], requested: [], uncertain: [] },
    protocolFeatures: { missing: [], conflicts: [], matched: [], requested: [], uncertain: [] },
    bomComponents: { missing: [], conflicts: [], matched: [], requested: [], uncertain: [] },
    summary: { missingCount: 0, conflictCount: 0, matchedCount: 0, uncertainCount: 0 }
  }
}

function matchesWhere(item: Record<string, any>, where: Record<string, any>) {
  return Object.entries(where || {}).every(([key, value]) => {
    if (isInOperator(value)) {
      return (value as { _value: unknown[] })._value.includes(item[key])
    }
    return item[key] === value
  })
}

function isInOperator(value: unknown) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      ((value as { _type?: string })._type === 'in' || (value as { type?: string }).type === 'in') &&
      Array.isArray((value as { _value?: unknown[] })._value)
  )
}

function sortRows<T extends Record<string, any>>(rows: T[], order: Record<string, 'ASC' | 'DESC'> | undefined) {
  const entries = Object.entries(order || {})
  if (!entries.length) {
    return rows
  }
  return [...rows].sort((left, right) => {
    for (const [key, direction] of entries) {
      const leftValue = left[key] instanceof Date ? left[key].getTime() : left[key]
      const rightValue = right[key] instanceof Date ? right[key].getTime() : right[key]
      if (leftValue === rightValue) {
        continue
      }
      const comparison = leftValue > rightValue ? 1 : -1
      return direction === 'DESC' ? -comparison : comparison
    }
    return 0
  })
}
