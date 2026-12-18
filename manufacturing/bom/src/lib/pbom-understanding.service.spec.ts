import { BomMaterialItem, BomPbomUnderstanding, BomProductProfile } from './entities'
import {
  buildPbomUnderstandingContract,
  extractDeterministicProfile,
  PbomUnderstandingService,
  validatePbomUnderstandingProfile
} from './pbom-understanding.service'
import type { SuperBomService, SuperBomVersionModelDto } from './quick-quotation/super-bom.service'

type ServiceConstructor = ConstructorParameters<typeof PbomUnderstandingService>

function materialRepositoryDouble(repository: object): ServiceConstructor[0] {
  return repository as ServiceConstructor[0]
}

function productProfileRepositoryDouble(repository: object): ServiceConstructor[1] {
  return repository as ServiceConstructor[1]
}

function understandingRepositoryDouble(repository: object): ServiceConstructor[2] {
  return repository as ServiceConstructor[2]
}

function superBomServiceDouble(service: object): SuperBomService {
  return service as SuperBomService
}

function rootItem() {
  return Object.assign(new BomMaterialItem(), {
    id: 'root-1',
    rootId: 'root-1',
    itemNumber: 'MOTOR-001',
    version: 'A'
  })
}

function model(): SuperBomVersionModelDto {
  return {
    family: {
      id: 'family-1',
      code: 'generic_family',
      name: 'Generic family',
      status: 'active'
    },
    version: {
      id: 'version-1',
      familyId: 'family-1',
      version: '7.2.0',
      status: 'published',
      revision: 4
    },
    features: [{
      id: 'feature-1',
      versionId: 'version-1',
      key: 'arbitrary_mode',
      name: 'Arbitrary mode',
      valueType: 'enum',
      required: true,
      matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' },
      position: 10,
      options: [{
        id: 'option-1',
        featureId: 'feature-1',
        code: 'mode_beta',
        label: 'Beta mode',
        value: 'BETA',
        position: 10,
        active: true
      }]
    }],
    featureBindings: [],
    nodes: [
      {
        id: 'node-1',
        versionId: 'version-1',
        nodeKey: 'arbitrary_root',
        nodeType: 'assembly',
        description: 'Arbitrary root role',
        quantity: 1,
        unit: 'SET',
        baseIncluded: true,
        position: 10,
        metadata: {}
      },
      {
        id: 'node-2',
        versionId: 'version-1',
        nodeKey: 'arbitrary_child',
        parentNodeKey: 'arbitrary_root',
        nodeType: 'material',
        description: 'Arbitrary child role',
        quantity: 1,
        unit: 'PC',
        baseIncluded: true,
        position: 20,
        metadata: { cardinality: 'single' }
      }
    ],
    rules: []
  }
}

function publishedModel(versionId = 'version-new'): SuperBomVersionModelDto {
  return {
    family: {
      id: 'family-1',
      code: 'MOTOR',
      name: 'Motor',
      status: 'active',
      activeVersionId: versionId
    },
    version: {
      id: versionId,
      familyId: 'family-1',
      version: '1.2.1',
      status: 'published',
      revision: 3
    },
    features: [],
    featureBindings: [],
    nodes: [],
    rules: []
  }
}

describe('PBOM dynamic understanding contract', () => {
  it('extracts arbitrary contract features and roles without motor-specific keys', () => {
    const contract = buildPbomUnderstandingContract(model())
    const items: BomMaterialItem[] = [
      {
        id: 'root-row',
        rootId: 'root-row',
        structureLevel: 0,
        itemNumber: 'ROOT-001',
        remark: 'arbitrary_mode=Beta mode; role=arbitrary_root'
      },
      {
        id: 'child-row',
        rootId: 'root-row',
        parentId: 'root-row',
        structureLevel: 1,
        itemNumber: 'CHILD-001',
        remark: 'role=arbitrary_child'
      }
    ]

    const extracted = extractDeterministicProfile(items, contract)
    const validation = validatePbomUnderstandingProfile(
      extracted,
      contract,
      new Set(['root-row', 'child-row'])
    )

    expect(extracted.basicAttributes).toEqual([
      expect.objectContaining({ key: 'arbitrary_mode', normalizedValue: 'BETA', status: 'confirmed' })
    ])
    expect(extracted.componentRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceItemId: 'root-row', roleKey: 'arbitrary_root' }),
      expect.objectContaining({ sourceItemId: 'child-row', roleKey: 'arbitrary_child' })
    ]))
    expect(validation).toEqual(expect.objectContaining({
      complete: true,
      missingFeatureKeys: [],
      missingRoleKeys: []
    }))
  })

  it('reports exact missing contract keys instead of accepting partial mappings', () => {
    const contract = buildPbomUnderstandingContract(model())
    const validation = validatePbomUnderstandingProfile(
      { basicAttributes: [], componentRows: [] },
      contract,
      new Set()
    )

    expect(validation.complete).toBe(false)
    expect(validation.missingFeatureKeys).toEqual(['arbitrary_mode'])
    expect(validation.missingRoleKeys).toEqual(['arbitrary_root', 'arbitrary_child'])
  })

  it('leaves natural-language and item-number inference to the Agent instead of hardcoding it', () => {
    const contract = buildPbomUnderstandingContract(model())
    const items: BomMaterialItem[] = [
      {
        id: 'root-row',
        rootId: 'root-row',
        structureLevel: 0,
        itemNumber: 'PBOM-BETA-001',
        name: 'Beta mode finished assembly',
        chineseDescription: 'Beta 模式成品总装'
      }
    ]

    const extracted = extractDeterministicProfile(items, contract)

    expect(extracted.basicAttributes).toEqual([])
  })
})

describe('PbomUnderstandingService published target binding', () => {
  it('blocks switching an existing binding without explicit rebind confirmation', async () => {
    const existing = Object.assign(new BomProductProfile(), {
      id: 'profile-1',
      rootId: 'root-1',
      superBomVersionId: 'version-old'
    })
    const productProfileRepository = {
      findOne: jest.fn(async () => existing)
    }
    const superBomService = {
      requirePublishedVersion: jest.fn(async () => publishedModel()),
      getVersionModel: jest.fn(async () => publishedModel())
    }
    const service = new PbomUnderstandingService(
      materialRepositoryDouble({}),
      productProfileRepositoryDouble(productProfileRepository),
      understandingRepositoryDouble({}),
      superBomServiceDouble(superBomService)
    )

    await expect(service.bindPublishedTarget(
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      rootItem(),
      [rootItem()],
      'version-new'
    )).rejects.toThrow("Set allowRebind=true only after the user confirms switching to 'version-new'")

    expect(superBomService.requirePublishedVersion).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'version-new'
    )
    expect(superBomService.getVersionModel).not.toHaveBeenCalled()
  })

  it('persists the selected version and contract after an explicitly allowed rebind', async () => {
    const existing = Object.assign(new BomProductProfile(), {
      id: 'profile-1',
      rootId: 'root-1',
      superBomVersionId: 'version-old',
      profileVersion: 4
    })
    const productProfileRepository = {
      findOne: jest.fn(async () => existing),
      create: jest.fn((value) => Object.assign(new BomProductProfile(), value)),
      save: jest.fn(async (value: BomProductProfile) => value)
    }
    const understandingRepository = {
      findOne: jest.fn(async () => null),
      create: jest.fn((value) => Object.assign(new BomPbomUnderstanding(), value)),
      save: jest.fn(async (value: BomPbomUnderstanding) => value)
    }
    const superBomService = {
      requirePublishedVersion: jest.fn(async () => publishedModel()),
      getVersionModel: jest.fn(async () => publishedModel())
    }
    const service = new PbomUnderstandingService(
      materialRepositoryDouble({}),
      productProfileRepositoryDouble(productProfileRepository),
      understandingRepositoryDouble(understandingRepository),
      superBomServiceDouble(superBomService)
    )

    const result = await service.bindPublishedTarget(
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      rootItem(),
      [rootItem()],
      'version-new',
      { allowRebind: true }
    )

    expect(productProfileRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      rootId: 'root-1',
      superBomFamilyId: 'family-1',
      superBomVersionId: 'version-new',
      superBomContract: expect.objectContaining({
        target: expect.objectContaining({ versionId: 'version-new', version: '1.2.1' })
      }),
      profileVersion: 5
    }))
    expect(result.validation.complete).toBe(true)
    expect(result.contract.target.versionId).toBe('version-new')
  })
})
