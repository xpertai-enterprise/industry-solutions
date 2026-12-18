import { BadRequestException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IsNull, Repository } from 'typeorm'
import type { BomMaterialItemScope } from './bom-material-item.service'
import { BomProductProfile } from './entities'
import { PbomUnderstandingService } from './pbom-understanding.service'

export type PbomProfileAttributeReviewDecision = 'confirmed' | 'pending'

export interface PbomProfileReviewResult {
  rootId: string
  productProfileId: string
  status: string
  profileVersion: number
  reviewedKeys: string[]
  pendingRequiredKeys: string[]
}

@Injectable()
export class PbomProfileReviewService {
  constructor(
    @InjectRepository(BomProductProfile)
    private readonly productProfileRepository: Repository<BomProductProfile>,
    private readonly pbomUnderstandingService: PbomUnderstandingService
  ) {}

  async reviewAttributes(
    scope: BomMaterialItemScope | undefined,
    input: {
      rootId: string
      attributeKeys: string[]
      decision: PbomProfileAttributeReviewDecision
    }
  ): Promise<PbomProfileReviewResult> {
    const rootId = requireText(input.rootId, 'Standard PBOM root id is required')
    if (input.decision !== 'confirmed' && input.decision !== 'pending') {
      throw new BadRequestException("Attribute review decision must be 'confirmed' or 'pending'")
    }
    const requestedKeys = uniqueNormalizedKeys(input.attributeKeys)
    if (!requestedKeys.length) {
      throw new BadRequestException('Select at least one basic attribute to review')
    }

    const profile = await this.requireImportedProfile(scope, rootId)
    const attributes = profile.basicAttributes ?? []
    const availableKeys = new Map(attributes.map((attribute) => [normalizeKey(attribute.key), attribute.key]))
    const unknownKeys = requestedKeys.filter((key) => !availableKeys.has(normalizeKey(key)))
    if (unknownKeys.length) {
      throw new BadRequestException(`Unknown basic attributes: ${unknownKeys.join(', ')}`)
    }
    const selected = new Set(requestedKeys.map(normalizeKey))
    profile.basicAttributes = attributes.map((attribute) => selected.has(normalizeKey(attribute.key))
      ? { ...attribute, status: input.decision }
      : attribute)
    if (input.decision === 'pending' && (profile.status === 'active' || profile.status === 'confirmed')) {
      profile.status = 'pending'
    }
    profile.profileVersion = (profile.profileVersion ?? 0) + 1
    const saved = await this.productProfileRepository.save(profile)
    await this.pbomUnderstandingService.validateAndPersist(scope, rootId)
    return toReviewResult(saved, requestedKeys)
  }

  async activateProfile(
    scope: BomMaterialItemScope | undefined,
    rootIdInput: string
  ): Promise<PbomProfileReviewResult> {
    const rootId = requireText(rootIdInput, 'Standard PBOM root id is required')
    await this.pbomUnderstandingService.validateAndPersist(scope, rootId, true)
    const profile = await this.requireImportedProfile(scope, rootId)
    const pendingRequiredKeys = getPendingRequiredAttributeKeys(profile)
    if (pendingRequiredKeys.length) {
      throw new BadRequestException(
        `Confirm all required basic attributes before activating this profile: ${pendingRequiredKeys.join(', ')}`
      )
    }
    profile.status = 'active'
    profile.profileVersion = (profile.profileVersion ?? 0) + 1
    return toReviewResult(await this.productProfileRepository.save(profile), [])
  }

  private async requireImportedProfile(scope: BomMaterialItemScope | undefined, rootId: string) {
    const profile = await this.productProfileRepository.findOne({
      where: {
        rootId,
        profileSource: 'imported_bom',
        ...scopeWhere(scope)
      }
    })
    if (!profile) {
      throw new BadRequestException(`Imported Standard PBOM profile '${rootId}' was not found`)
    }
    if (!profile.superBomVersionId || !profile.superBomContract) {
      throw new BadRequestException('Select a published Super BOM version before reviewing this Standard PBOM')
    }
    return profile
  }
}

export function getPendingRequiredAttributeKeys(profile: BomProductProfile) {
  const attributes = new Map(
    (profile.basicAttributes ?? []).map((attribute) => [normalizeKey(attribute.key), attribute])
  )
  return (profile.superBomContract?.features ?? [])
    .filter((feature) => feature.required)
    .filter((feature) => attributes.get(normalizeKey(feature.key))?.status !== 'confirmed')
    .map((feature) => feature.key)
}

function toReviewResult(profile: BomProductProfile, reviewedKeys: string[]): PbomProfileReviewResult {
  return {
    rootId: profile.rootId ?? '',
    productProfileId: profile.id ?? '',
    status: profile.status ?? 'pending',
    profileVersion: profile.profileVersion ?? 0,
    reviewedKeys,
    pendingRequiredKeys: getPendingRequiredAttributeKeys(profile)
  }
}

function uniqueNormalizedKeys(values: string[] | undefined) {
  const result: string[] = []
  const seen = new Set<string>()
  for (const value of values ?? []) {
    const key = value?.trim()
    const normalized = normalizeKey(key)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(key)
  }
  return result
}

function normalizeKey(value: string | undefined) {
  return value?.trim().toLocaleLowerCase() ?? ''
}

function requireText(value: string | undefined, message: string) {
  const normalized = value?.trim()
  if (!normalized) throw new BadRequestException(message)
  return normalized
}

function scopeWhere(scope?: BomMaterialItemScope) {
  return {
    ...(scope?.tenantId ? { tenantId: scope.tenantId } : {}),
    ...(scope?.organizationId !== undefined ? { organizationId: scope.organizationId ?? IsNull() } : {})
  }
}
