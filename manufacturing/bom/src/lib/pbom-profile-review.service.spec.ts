import { BadRequestException } from '@nestjs/common'
import { BomProductProfile } from './entities'
import { PbomProfileReviewService, getPendingRequiredAttributeKeys } from './pbom-profile-review.service'

type ServiceConstructor = ConstructorParameters<typeof PbomProfileReviewService>

function profile(overrides: Partial<BomProductProfile> = {}) {
  return Object.assign(new BomProductProfile(), {
    id: 'profile-1',
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    rootId: 'root-1',
    profileSource: 'imported_bom',
    status: 'pending',
    profileVersion: 3,
    superBomVersionId: 'version-1',
    superBomContract: {
      target: {
        familyId: 'family-1',
        familyCode: 'MOTOR',
        familyName: 'Motor',
        versionId: 'version-1',
        version: '1.0.0',
        label: 'MOTOR / 1.0.0'
      },
      features: [
        { key: 'rated_power', name: 'Rated power', valueType: 'number', required: true, matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' }, options: [] },
        { key: 'protection_grade', name: 'Protection grade', valueType: 'string', required: false, matchPolicy: { mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'ignore' }, options: [] }
      ],
      featureBindings: [],
      roles: [],
      rules: [],
      createdAt: '2026-07-23T00:00:00.000Z'
    },
    mappingValidation: {
      complete: true,
      requiredFeatureCount: 1,
      matchedFeatureCount: 1,
      requiredRoleCount: 0,
      matchedRoleCount: 0,
      missingFeatureKeys: [],
      missingRoleKeys: [],
      invalidFeatureKeys: [],
      invalidRoleKeys: [],
      ambiguousRoleKeys: [],
      missingSourceItemIds: [],
      checkedAt: '2026-07-23T00:00:00.000Z'
    },
    basicAttributes: [
      { key: 'rated_power', value: '120', normalizedValue: '120', status: 'pending' },
      { key: 'protection_grade', value: 'IP44', status: 'confirmed' }
    ],
    ...overrides
  })
}

describe('PbomProfileReviewService', () => {
  const repository = {
    findOne: jest.fn(),
    save: jest.fn(async (value: BomProductProfile) => value)
  }
  const understandingService = {
    validateAndPersist: jest.fn(async () => ({ complete: true }))
  }
  const service = new PbomProfileReviewService(
    repository as unknown as ServiceConstructor[0],
    understandingService as unknown as ServiceConstructor[1]
  )

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('confirms only selected attributes and refreshes the bound understanding snapshot', async () => {
    repository.findOne.mockResolvedValue(profile())

    const result = await service.reviewAttributes(
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      { rootId: 'root-1', attributeKeys: ['rated_power'], decision: 'confirmed' }
    )

    expect(repository.findOne).toHaveBeenCalledWith({
      where: expect.objectContaining({ rootId: 'root-1', profileSource: 'imported_bom', tenantId: 'tenant-1', organizationId: 'org-1' })
    })
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
      profileVersion: 4,
      basicAttributes: [
        expect.objectContaining({ key: 'rated_power', status: 'confirmed' }),
        expect.objectContaining({ key: 'protection_grade', status: 'confirmed' })
      ]
    }))
    expect(understandingService.validateAndPersist).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1' }),
      'root-1'
    )
    expect(result).toEqual(expect.objectContaining({ reviewedKeys: ['rated_power'], pendingRequiredKeys: [] }))
  })

  it('deactivates an active profile when an attribute is returned to pending', async () => {
    repository.findOne.mockResolvedValue(profile({ status: 'active' }))

    const result = await service.reviewAttributes(undefined, {
      rootId: 'root-1',
      attributeKeys: ['protection_grade'],
      decision: 'pending'
    })

    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending' }))
    expect(result.status).toBe('pending')
  })

  it('requires every required contract attribute to be confirmed before activation', async () => {
    repository.findOne.mockResolvedValue(profile())

    await expect(service.activateProfile(undefined, 'root-1')).rejects.toThrow(BadRequestException)
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('activates a complete profile after required attributes are confirmed', async () => {
    repository.findOne.mockResolvedValue(profile({
      basicAttributes: [
        { key: 'rated_power', value: '120', status: 'confirmed' },
        { key: 'protection_grade', value: 'IP44', status: 'pending' }
      ]
    }))

    const result = await service.activateProfile(undefined, 'root-1')

    expect(understandingService.validateAndPersist).toHaveBeenCalledWith(undefined, 'root-1', true)
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'active', profileVersion: 4 }))
    expect(result).toEqual(expect.objectContaining({ status: 'active', pendingRequiredKeys: [] }))
  })

  it('reports only unconfirmed required contract attributes', () => {
    expect(getPendingRequiredAttributeKeys(profile())).toEqual(['rated_power'])
  })
})
