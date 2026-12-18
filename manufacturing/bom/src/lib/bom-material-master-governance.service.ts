import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  BomMaterialMaster,
  BomMaterialMasterMergeEvent,
  BomMaterialMasterMergeMapping
} from './entities'
import type {
  BomDocumentScope,
  BomMaterialCharacteristic,
  BomMaterialMasterMergeEventPayload,
  BomMaterialMasterMergeSource,
  BomMaterialMasterProfilePatch,
  BomMaterialMasterStandardResolution,
  ConfirmBomMaterialMasterMergeInput,
  GetBomMaterialMasterMergeGroupInput,
  ResolveBomMaterialMasterStandardInput,
  SearchBomMaterialMasterInput,
  UnmergeBomMaterialMasterInput
} from './types'

export interface BomMaterialMasterStandardResolutionResult {
  material?: BomMaterialMaster
  standardMaterial?: BomMaterialMaster
  mapping?: BomMaterialMasterMergeMapping
  resolution: BomMaterialMasterStandardResolution
}

export interface BomMaterialMasterMergeGroupResult {
  standardMaterial: BomMaterialMaster
  mappings: BomMaterialMasterMergeMapping[]
  materials: BomMaterialMaster[]
  events: BomMaterialMasterMergeEvent[]
}

@Injectable()
export class BomMaterialMasterGovernanceService {
  constructor(
    @InjectRepository(BomMaterialMaster)
    private readonly materialMasterRepository: Repository<BomMaterialMaster>,
    @InjectRepository(BomMaterialMasterMergeMapping)
    private readonly mappingRepository: Repository<BomMaterialMasterMergeMapping>,
    @InjectRepository(BomMaterialMasterMergeEvent)
    private readonly eventRepository: Repository<BomMaterialMasterMergeEvent>
  ) {}

  async confirmMerge(
    scope: BomDocumentScope,
    input: ConfirmBomMaterialMasterMergeInput
  ): Promise<BomMaterialMasterMergeGroupResult> {
    const standard = await this.findRequiredMaterial(scope, {
      materialId: input.standardMaterialMasterId,
      materialNo: input.standardMaterialNo
    })
    if (!standard.id) {
      throw new BadRequestException('standardMaterialMasterId is required')
    }

    const materials = await this.loadMergeMaterials(scope, standard, input)
    const now = new Date()
    const savedStandard = await this.materialMasterRepository.save(
      this.materialMasterRepository.create({
        ...standard,
        ...applyProfilePatch(standard, input.profilePatch),
        isStandard: true,
        standardizedAt: standard.standardizedAt ?? now,
        standardizedById: standard.standardizedById ?? scope.userId ?? undefined
      })
    )

    const mappings: BomMaterialMasterMergeMapping[] = []
    for (const material of materials) {
      const mapping = await this.upsertActiveMapping(scope, savedStandard, material, input.source, input.reviewComment)
      mappings.push(mapping)
    }

    await this.saveEvent(scope, {
      eventType: 'confirm_merge',
      standardMaterialMasterId: savedStandard.id,
      materialMasterId: savedStandard.id,
      payload: {
        eventType: 'confirm_merge',
        standardMaterialMasterId: savedStandard.id,
        materialMasterIds: mappings.map((item) => item.materialMasterId).filter((id): id is string => Boolean(id)),
        materialNos: mappings.map((item) => item.materialNo).filter((no): no is string => Boolean(no)),
        profilePatch: normalizeProfilePatch(input.profilePatch),
        source: normalizeMergeSource(input.source),
        reviewComment: normalizeOptionalString(input.reviewComment)
      }
    })

    return this.getMergeGroup(scope, {
      standardMaterialMasterId: savedStandard.id
    })
  }

  async unmerge(
    scope: BomDocumentScope,
    input: UnmergeBomMaterialMasterInput
  ): Promise<BomMaterialMasterMergeMapping> {
    const mapping = await this.findRequiredActiveMapping(scope, input)
    if (mapping.relationType === 'self') {
      throw new BadRequestException('self mapping for a standard material cannot be removed')
    }
    const saved = await this.mappingRepository.save(
      this.mappingRepository.create({
        ...mapping,
        status: 'removed',
        removedAt: new Date(),
        removedById: scope.userId ?? undefined,
        reviewComment: normalizeOptionalString(input.reviewComment) ?? mapping.reviewComment
      })
    )
    await this.saveEvent(scope, {
      eventType: 'unmerge',
      standardMaterialMasterId: mapping.standardMaterialMasterId,
      materialMasterId: mapping.materialMasterId,
      mappingId: mapping.id,
      payload: {
        eventType: 'unmerge',
        standardMaterialMasterId: mapping.standardMaterialMasterId,
        materialMasterIds: mapping.materialMasterId ? [mapping.materialMasterId] : [],
        materialNos: mapping.materialNo ? [mapping.materialNo] : [],
        removedMappingId: mapping.id,
        reviewComment: normalizeOptionalString(input.reviewComment)
      }
    })
    return saved
  }

  async resolveStandardMaterial(
    scope: BomDocumentScope,
    input: ResolveBomMaterialMasterStandardInput
  ): Promise<BomMaterialMasterStandardResolutionResult> {
    const material = await this.findOptionalMaterial(scope, {
      materialId: input.materialMasterId,
      materialNo: input.materialNo
    })
    if (!material?.id) {
      return {
        resolution: {
          materialNo: normalizeOptionalString(input.materialNo),
          method: 'none'
        }
      }
    }

    const mapping = await this.findActiveMappingByMaterialId(scope, material.id)
    if (mapping?.standardMaterialMasterId) {
      const standardMaterial = await this.findOptionalMaterial(scope, {
        materialId: mapping.standardMaterialMasterId
      })
      if (standardMaterial?.id) {
        return {
          material,
          standardMaterial,
          mapping,
          resolution: {
            materialMasterId: material.id,
            materialNo: material.materialNo,
            standardMaterialMasterId: standardMaterial.id,
            standardMaterialNo: standardMaterial.materialNo,
            mappingId: mapping.id,
            relationType: mapping.relationType,
            method: 'material_master_merge_mapping'
          }
        }
      }
    }

    if (material.isStandard === true) {
      return {
        material,
        standardMaterial: material,
        resolution: {
          materialMasterId: material.id,
          materialNo: material.materialNo,
          standardMaterialMasterId: material.id,
          standardMaterialNo: material.materialNo,
          method: 'self_standard'
        }
      }
    }

    return {
      material,
      resolution: {
        materialMasterId: material.id,
        materialNo: material.materialNo,
        method: 'none'
      }
    }
  }

  async getMergeGroup(
    scope: BomDocumentScope,
    input: GetBomMaterialMasterMergeGroupInput
  ): Promise<BomMaterialMasterMergeGroupResult> {
    const standardMaterial = await this.resolveGroupStandardMaterial(scope, input)
    if (!standardMaterial?.id) {
      throw new NotFoundException('standard material master was not found')
    }
    const mappings = await this.mappingRepository.find({
      where: {
        ...this.mappingScopeWhere(scope),
        standardMaterialMasterId: standardMaterial.id,
        status: 'active'
      },
      order: {
        relationType: 'ASC',
        materialNo: 'ASC'
      },
      take: 500
    })
    const materialIds = uniqueStrings(mappings.map((item) => item.materialMasterId))
    const materials = materialIds.length
      ? await this.materialMasterRepository.find({
          where: {
            ...this.materialScopeWhere(scope),
            id: In(materialIds)
          },
          order: {
            materialNo: 'ASC'
          }
        })
      : []
    const events = await this.eventRepository.find({
      where: {
        ...this.eventScopeWhere(scope),
        standardMaterialMasterId: standardMaterial.id
      },
      order: {
        createdAt: 'DESC'
      },
      take: 100
    })
    return {
      standardMaterial,
      mappings,
      materials,
      events
    }
  }

  async searchStandardMaterialMasters(scope: BomDocumentScope, input: SearchBomMaterialMasterInput = {}) {
    const limit = clampInteger(input.limit, 1, 100, 20)
    const query = normalizeOptionalString([input.query, input.materialNo, input.materialName].filter(Boolean).join(' '))
    const queryTokens = tokenize(query)
    const materials = await this.materialMasterRepository.find({
      where: {
        ...this.materialScopeWhere(scope),
        status: input.status === 'inactive' ? 'inactive' : 'active',
        isStandard: true
      },
      order: {
        updatedAt: 'DESC',
        materialNo: 'ASC'
      },
      take: 500
    })
    return materials
      .map((material) => {
        const scored = scoreMaterialForSearch(material, queryTokens)
        return {
          ...material,
          matchScore: scored.score,
          matchReason: scored.reason
        }
      })
      .filter((material) => !queryTokens.length || (material.matchScore ?? 0) > 0)
      .sort((left, right) => (right.matchScore ?? 0) - (left.matchScore ?? 0))
      .slice(0, limit)
  }

  private async resolveGroupStandardMaterial(scope: BomDocumentScope, input: GetBomMaterialMasterMergeGroupInput) {
    if (input.standardMaterialMasterId || input.standardMaterialNo) {
      return this.findRequiredMaterial(scope, {
        materialId: input.standardMaterialMasterId,
        materialNo: input.standardMaterialNo
      })
    }
    const resolution = await this.resolveStandardMaterial(scope, {
      materialMasterId: input.materialMasterId,
      materialNo: input.materialNo
    })
    return resolution.standardMaterial
  }

  private async loadMergeMaterials(
    scope: BomDocumentScope,
    standard: BomMaterialMaster,
    input: ConfirmBomMaterialMasterMergeInput
  ) {
    const byId = uniqueStrings([standard.id, ...(input.mergeMaterialMasterIds ?? [])])
    const byNo = uniqueStrings(input.mergeMaterialNos ?? [])
    const materialsById = new Map<string, BomMaterialMaster>()
    const materialsByNo = new Map<string, BomMaterialMaster>()

    if (byId.length) {
      const materials = await this.materialMasterRepository.find({
        where: {
          ...this.materialScopeWhere(scope),
          id: In(byId)
        }
      })
      materials.forEach((material) => {
        if (material.id) {
          materialsById.set(material.id, material)
        }
        if (material.materialNo) {
          materialsByNo.set(material.materialNo, material)
        }
      })
    }
    if (byNo.length) {
      const materials = await this.materialMasterRepository.find({
        where: {
          ...this.materialScopeWhere(scope),
          materialNo: In(byNo)
        }
      })
      materials.forEach((material) => {
        if (material.id) {
          materialsById.set(material.id, material)
        }
        if (material.materialNo) {
          materialsByNo.set(material.materialNo, material)
        }
      })
    }

    const missingIds = byId.filter((id) => !materialsById.has(id))
    if (missingIds.length) {
      throw new NotFoundException(`material master ids not found: ${missingIds.join(', ')}`)
    }
    const missingNos = byNo.filter((no) => !materialsByNo.has(no))
    if (missingNos.length) {
      throw new NotFoundException(`material master numbers not found: ${missingNos.join(', ')}`)
    }
    return uniqueMaterials([...materialsById.values(), ...materialsByNo.values()])
  }

  private async upsertActiveMapping(
    scope: BomDocumentScope,
    standard: BomMaterialMaster,
    material: BomMaterialMaster,
    source?: BomMaterialMasterMergeSource,
    reviewComment?: string
  ) {
    if (!standard.id || !material.id) {
      throw new BadRequestException('standard and merged material ids are required')
    }
    const existing = await this.findActiveMappingByMaterialId(scope, material.id)
    if (existing && existing.standardMaterialMasterId !== standard.id) {
      throw new BadRequestException(
        `material '${material.materialNo ?? material.id}' is already merged into another standard material`
      )
    }
    const sourceFields = normalizeMergeSource(source)
    return this.mappingRepository.save(
      this.mappingRepository.create({
        ...(existing ?? {}),
        tenantId: scope.tenantId,
        organizationId: scope.organizationId ?? undefined,
        assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
        createdById: existing?.createdById ?? scope.userId ?? undefined,
        standardMaterialMasterId: standard.id,
        materialMasterId: material.id,
        materialNo: material.materialNo,
        materialName: material.materialName,
        standardMaterialNo: standard.materialNo,
        standardMaterialName: standard.materialName,
        relationType: standard.id === material.id ? 'self' : 'merged',
        status: 'active',
        mergedById: existing?.mergedById ?? scope.userId ?? undefined,
        technicalNoticeLineId: sourceFields?.technicalNoticeLineId ?? existing?.technicalNoticeLineId,
        contractMatchId: sourceFields?.contractMatchId ?? existing?.contractMatchId,
        candidateKey: sourceFields?.candidateKey ?? existing?.candidateKey,
        reviewComment: normalizeOptionalString(reviewComment) ?? sourceFields?.reviewComment ?? existing?.reviewComment
      })
    )
  }

  private async findRequiredActiveMapping(scope: BomDocumentScope, input: UnmergeBomMaterialMasterInput) {
    const mappingId = normalizeOptionalString(input.mappingId)
    if (mappingId) {
      const mapping = await this.mappingRepository.findOne({
        where: {
          ...this.mappingScopeWhere(scope),
          id: mappingId,
          status: 'active'
        }
      })
      if (!mapping) {
        throw new NotFoundException(`active material merge mapping '${mappingId}' was not found`)
      }
      return mapping
    }
    const material = await this.findRequiredMaterial(scope, {
      materialId: input.materialMasterId,
      materialNo: input.materialNo
    })
    if (!material.id) {
      throw new BadRequestException('materialMasterId is required')
    }
    const mapping = await this.findActiveMappingByMaterialId(scope, material.id)
    if (!mapping) {
      throw new NotFoundException(`active material merge mapping for '${material.materialNo ?? material.id}' was not found`)
    }
    return mapping
  }

  private async findActiveMappingByMaterialId(scope: BomDocumentScope, materialMasterId: string) {
    return this.mappingRepository.findOne({
      where: {
        ...this.mappingScopeWhere(scope),
        materialMasterId,
        status: 'active'
      },
      order: {
        updatedAt: 'DESC'
      }
    })
  }

  private async findRequiredMaterial(
    scope: BomDocumentScope,
    input: { materialId?: string; materialNo?: string }
  ): Promise<BomMaterialMaster> {
    const material = await this.findOptionalMaterial(scope, input)
    if (!material) {
      throw new NotFoundException('material master was not found')
    }
    return material
  }

  private async findOptionalMaterial(
    scope: BomDocumentScope,
    input: { materialId?: string; materialNo?: string }
  ): Promise<BomMaterialMaster | null> {
    const materialId = normalizeOptionalString(input.materialId)
    const materialNo = normalizeOptionalString(input.materialNo)
    if (materialId) {
      return this.materialMasterRepository.findOne({
        where: {
          ...this.materialScopeWhere(scope),
          id: materialId
        }
      })
    }
    if (materialNo) {
      return this.materialMasterRepository.findOne({
        where: {
          ...this.materialScopeWhere(scope),
          materialNo
        }
      })
    }
    return null
  }

  private async saveEvent(
    scope: BomDocumentScope,
    input: {
      eventType: NonNullable<BomMaterialMasterMergeEvent['eventType']>
      standardMaterialMasterId?: string
      materialMasterId?: string
      mappingId?: string
      payload: BomMaterialMasterMergeEventPayload
    }
  ) {
    return this.eventRepository.save(
      this.eventRepository.create({
        tenantId: scope.tenantId,
        organizationId: scope.organizationId ?? undefined,
        assistantId: scope.assistantId ?? undefined,
        createdById: scope.userId ?? undefined,
        eventType: input.eventType,
        standardMaterialMasterId: input.standardMaterialMasterId,
        materialMasterId: input.materialMasterId,
        mappingId: input.mappingId,
        payload: input.payload
      })
    )
  }

  private materialScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private mappingScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private eventScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }
}

function applyProfilePatch(material: BomMaterialMaster, patch: BomMaterialMasterProfilePatch | undefined) {
  const normalized = normalizeProfilePatch(patch)
  return {
    materialName: normalized?.materialName ?? material.materialName,
    specification: normalized?.specification ?? material.specification,
    category: normalized?.category ?? material.category,
    unit: normalized?.unit ?? material.unit,
    aliases: normalized?.aliases ?? material.aliases,
    keywords: normalized?.keywords ?? material.keywords,
    characteristics: normalized?.characteristics ?? material.characteristics,
    description: normalized?.description ?? material.description,
    sourceNote: normalized?.sourceNote ?? material.sourceNote
  }
}

function normalizeProfilePatch(patch: BomMaterialMasterProfilePatch | undefined): BomMaterialMasterProfilePatch | undefined {
  if (!patch) {
    return undefined
  }
  const normalized: BomMaterialMasterProfilePatch = {
    materialName: normalizeOptionalString(patch.materialName),
    specification: normalizeOptionalString(patch.specification),
    category: normalizeOptionalString(patch.category),
    unit: normalizeOptionalString(patch.unit),
    aliases: normalizeStringArray(patch.aliases),
    keywords: normalizeStringArray(patch.keywords),
    characteristics: normalizeCharacteristics(patch.characteristics),
    description: normalizeOptionalString(patch.description),
    sourceNote: normalizeOptionalString(patch.sourceNote)
  }
  return hasProfilePatchValue(normalized) ? normalized : undefined
}

function hasProfilePatchValue(patch: BomMaterialMasterProfilePatch) {
  return Boolean(
    patch.materialName ||
      patch.specification ||
      patch.category ||
      patch.unit ||
      patch.aliases?.length ||
      patch.keywords?.length ||
      patch.characteristics?.length ||
      patch.description ||
      patch.sourceNote
  )
}

function normalizeMergeSource(source: BomMaterialMasterMergeSource | undefined): BomMaterialMasterMergeSource | undefined {
  if (!source) {
    return undefined
  }
  const normalized: BomMaterialMasterMergeSource = {
    technicalNoticeLineId: normalizeOptionalString(source.technicalNoticeLineId),
    contractMatchId: normalizeOptionalString(source.contractMatchId),
    candidateKey: normalizeOptionalString(source.candidateKey),
    reviewComment: normalizeOptionalString(source.reviewComment)
  }
  return normalized.technicalNoticeLineId || normalized.contractMatchId || normalized.candidateKey || normalized.reviewComment
    ? normalized
    : undefined
}

function normalizeCharacteristics(value: BomMaterialCharacteristic[] | undefined): BomMaterialCharacteristic[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const items = value
    .map((item) => ({
      key: normalizeOptionalString(item.key) ?? '',
      label: normalizeOptionalString(item.label),
      value: normalizeOptionalString(item.value) ?? '',
      unit: normalizeOptionalString(item.unit),
      category: normalizeOptionalString(item.category),
      source: normalizeOptionalString(item.source)
    }))
    .filter((item) => item.key && item.value)
  return items.length ? items : undefined
}

function normalizeStringArray(value: string[] | undefined): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const next = value.map((item) => normalizeOptionalString(item)).filter((item): item is string => Boolean(item))
  return next.length ? uniqueStrings(next) : undefined
}

function normalizeOptionalString(value: string | undefined | null): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function uniqueMaterials(materials: BomMaterialMaster[]) {
  const byId = new Map<string, BomMaterialMaster>()
  materials.forEach((material) => {
    if (material.id) {
      byId.set(material.id, material)
    }
  })
  return [...byId.values()]
}

function uniqueStrings(values: Array<string | undefined | null>) {
  return [...new Set(values.map((item) => normalizeOptionalString(item)).filter((item): item is string => Boolean(item)))]
}

function tokenize(value: string | undefined): string[] {
  return normalizeOptionalString(value)
    ? String(value)
        .toLowerCase()
        .split(/[\s,，;；/|()（）\[\]【】:_-]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    : []
}

function scoreMaterialForSearch(material: BomMaterialMaster, tokens: string[]) {
  if (!tokens.length) {
    return { score: 1, reason: 'standard material' }
  }
  const haystack = [
    material.materialNo,
    material.materialName,
    material.specification,
    material.category,
    material.unit,
    material.description,
    ...(material.aliases ?? []),
    ...(material.keywords ?? []),
    ...(material.characteristics ?? []).flatMap((item) => [item.key, item.label, item.value, item.category])
  ]
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .join(' ')
    .toLowerCase()
  const matched = tokens.filter((token) => haystack.includes(token))
  return {
    score: matched.length / tokens.length,
    reason: matched.length ? `matched ${matched.join(', ')}` : undefined
  }
}

function clampInteger(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.min(max, Math.max(min, Math.trunc(value)))
}
