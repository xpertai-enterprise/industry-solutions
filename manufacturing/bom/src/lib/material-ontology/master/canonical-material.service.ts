import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import { BomMaterialMaster } from '../../entities'
import type { MaterialNormalizedAttribute, MaterialNormalizedDraft, MaterialScope } from '../contracts'
import {
  MaterialAttributeDefinition,
  MaterialAttributeValue,
  MaterialIdentifier,
  MaterialOutboxEvent
} from '../entities'
import { MaterialCatalogService } from '../catalog/material-catalog.service'
import { MaterialNormalizerService } from '../normalization/material-normalizer.service'
import { MaterialOntologyValidatorService } from '../normalization/material-ontology-validator.service'
import type { CanonicalMaterialProfile } from '../indexing/canonical-embedding-serializer'

@Injectable()
export class CanonicalMaterialService {
  constructor(
    @InjectRepository(BomMaterialMaster)
    private readonly materialRepository: Repository<BomMaterialMaster>,
    @InjectRepository(MaterialIdentifier)
    private readonly identifierRepository: Repository<MaterialIdentifier>,
    @InjectRepository(MaterialAttributeValue)
    private readonly attributeValueRepository: Repository<MaterialAttributeValue>,
    @InjectRepository(MaterialOutboxEvent)
    private readonly outboxRepository: Repository<MaterialOutboxEvent>,
    private readonly catalogService: MaterialCatalogService,
    private readonly normalizer: MaterialNormalizerService,
    private readonly validator: MaterialOntologyValidatorService
  ) {}

  async publishDraft(scope: MaterialScope, input: MaterialNormalizedDraft, materialId?: string): Promise<CanonicalMaterialProfile> {
    const normalized = await this.normalizer.normalize(scope, input)
    const validation = await this.validator.validate(scope, normalized.draft)
    if (!validation.valid) throw new Error(`Material ontology validation failed: ${validation.errors.join(', ')}`)
    const context = await this.catalogService.getPublishedContext(scope)
    const category = context.categories.find((item) => item.code === normalized.draft.primaryCategoryCode)
    if (!category?.id) throw new Error('A leaf primary category is required to publish a canonical material')
    const existing = materialId
      ? await this.materialRepository.findOne({ where: { ...scopeWhere(scope), id: materialId } })
      : null
    if (materialId && !existing) throw new Error('Canonical material was not found')
    if (existing?.normalizedFingerprint === normalized.fingerprint) {
      return this.getProfile(scope, requireId(existing.id, 'canonical material'))
    }
    return this.materialRepository.manager.transaction(async (manager) => {
      const materialRepo = manager.getRepository(BomMaterialMaster)
      const identifierRepo = manager.getRepository(MaterialIdentifier)
      const valueRepo = manager.getRepository(MaterialAttributeValue)
      const outboxRepo = manager.getRepository(MaterialOutboxEvent)
      const material = materialRepo.create({
        ...(existing ?? {}),
        ...scopeEntity(scope),
        materialNo: normalized.draft.materialNo,
        materialName: normalized.draft.canonicalName,
        specification: normalized.draft.specification,
        category: normalized.draft.primaryCategoryCode,
        materialKind: normalized.draft.materialKind,
        primaryCategoryId: category.id,
        primaryCategoryCode: category.code,
        classificationAssignments: normalized.draft.classificationAssignments ?? [],
        unit: normalized.draft.baseUnitCode,
        baseUnitCode: normalized.draft.baseUnitCode,
        aliases: normalized.draft.aliases ?? [],
        characteristics: legacyCharacteristics(normalized.draft),
        status: 'active',
        isStandard: true,
        governanceStatus: 'published',
        ontologyVersion: normalized.ontologyVersion,
        canonicalRevision: (existing?.canonicalRevision ?? 0) + 1,
        normalizedFingerprint: normalized.fingerprint,
        qualityScore: calculateQualityScore(normalized.draft, validation.warnings),
        standardizedById: scope.userId,
        standardizedAt: new Date()
      })
      const saved = await materialRepo.save(material)
      const savedId = requireId(saved.id, 'canonical material')
      await Promise.all([
        identifierRepo.delete({ ...scopeWhere(scope), materialMasterId: savedId }),
        valueRepo.delete({ ...scopeWhere(scope), materialMasterId: savedId })
      ])
      const identifiers = buildIdentifiers(scope, savedId, normalized.draft)
      if (identifiers.length) await identifierRepo.save(identifiers.map((item) => identifierRepo.create(item)))
      const definitionByCode = new Map(context.attributes.map((item) => [item.code, item]))
      const values = (normalized.draft.attributes ?? []).map((item) => {
        const definition = definitionByCode.get(item.attributeCode)
        if (!definition?.id) throw new Error(`Attribute definition ${item.attributeCode} is unavailable`)
        return valueRepo.create({
          ...scopeEntity(scope),
          materialMasterId: savedId,
          attributeDefinitionId: definition.id,
          attributeCode: item.attributeCode,
          valueKind: item.value.kind,
          normalizedValue: item.value,
          ...indexableValue(item.value),
          originalValue: item.originalValue,
          originalUnit: item.originalUnit,
          sourceField: item.sourceField,
          evidenceIds: item.evidenceIds ?? [],
          confidence: 1,
          revision: saved.canonicalRevision ?? 1
        })
      })
      if (values.length) await valueRepo.save(values)
      await outboxRepo.save(outboxRepo.create({
        ...scopeEntity(scope),
        topic: 'canonical_material_changed',
        aggregateId: savedId,
        aggregateRevision: saved.canonicalRevision,
        payload: { materialMasterId: savedId, fingerprint: normalized.fingerprint, ontologyVersion: normalized.ontologyVersion },
        status: 'pending',
        attempts: 0,
        availableAt: new Date()
      }))
      return { material: saved, identifiers, attributes: values }
    })
  }

  async getProfile(scope: MaterialScope, materialId: string): Promise<CanonicalMaterialProfile> {
    const material = await this.materialRepository.findOne({ where: { ...scopeWhere(scope), id: materialId } })
    if (!material) throw new Error('Canonical material was not found')
    const [identifiers, attributes] = await Promise.all([
      this.identifierRepository.find({ where: { ...scopeWhere(scope), materialMasterId: materialId, status: 'approved' } }),
      this.attributeValueRepository.find({ where: { ...scopeWhere(scope), materialMasterId: materialId } })
    ])
    return { material, identifiers, attributes }
  }

  /**
   * Applies an explicitly approved source record as an enrichment of an existing
   * Canonical Material. Existing identifiers and typed attributes are retained;
   * approved incoming attribute codes replace the same code and advance the
   * Canonical revision through the normal publish path.
   */
  async enrichFromApprovedSource(
    scope: MaterialScope,
    materialId: string,
    sourceDraft: MaterialNormalizedDraft
  ): Promise<CanonicalMaterialProfile> {
    const profile = await this.getProfile(scope, materialId)
    return this.publishDraft(scope, mergeCanonicalProfile(profile, sourceDraft), materialId)
  }

  async getProfiles(scope: MaterialScope, materialIds: string[]): Promise<CanonicalMaterialProfile[]> {
    const ids = [...new Set(materialIds)].filter(Boolean)
    if (!ids.length) return []
    const [materials, identifiers, attributes] = await Promise.all([
      this.materialRepository.find({ where: { ...scopeWhere(scope), id: In(ids) } }),
      this.identifierRepository.find({ where: { ...scopeWhere(scope), materialMasterId: In(ids), status: 'approved' } }),
      this.attributeValueRepository.find({ where: { ...scopeWhere(scope), materialMasterId: In(ids) } })
    ])
    return materials.map((material) => ({
      material,
      identifiers: identifiers.filter((item) => item.materialMasterId === material.id),
      attributes: attributes.filter((item) => item.materialMasterId === material.id)
    }))
  }

  async resolveExact(scope: MaterialScope, input: { materialId?: string; materialNo?: string; sourceSystemId?: string }) {
    if (input.materialId) {
      return this.materialRepository.findOne({ where: { ...scopeWhere(scope), id: input.materialId, governanceStatus: 'published' } })
    }
    if (!input.materialNo?.trim()) return null
    const normalizedValue = normalizeIdentifier(input.materialNo)
    const identifiers = await this.identifierRepository.find({
      where: {
        ...scopeWhere(scope),
        type: 'material_no',
        normalizedValue,
        status: 'approved',
        ...(input.sourceSystemId ? { sourceSystemId: input.sourceSystemId } : {})
      },
      order: { primary: 'DESC', updatedAt: 'DESC' },
      take: 3
    })
    const identifierMaterialIds = [...new Set(identifiers.map((item) => item.materialMasterId))]
    if (identifierMaterialIds.length === 1) {
      return this.materialRepository.findOne({
        where: { ...scopeWhere(scope), id: identifierMaterialIds[0], governanceStatus: 'published' }
      })
    }
    if (identifierMaterialIds.length > 1) return null
    const matches = await this.materialRepository.find({
      where: { ...scopeWhere(scope), materialNo: input.materialNo.trim(), governanceStatus: 'published' },
      take: 2
    })
    return matches.length === 1 ? matches[0] : null
  }

  async resolveExactMany(scope: MaterialScope, materialNos: string[]) {
    const normalizedValues = [...new Set(materialNos.map(normalizeIdentifier).filter(Boolean))]
    if (!normalizedValues.length) return new Map<string, BomMaterialMaster>()
    const identifiers = await this.identifierRepository.find({
      where: {
        ...scopeWhere(scope),
        type: 'material_no',
        normalizedValue: In(normalizedValues),
        status: 'approved'
      },
      order: { primary: 'DESC', updatedAt: 'DESC' }
    })
    const materialIds = [...new Set(identifiers.map((item) => item.materialMasterId))]
    const materials = materialIds.length
      ? await this.materialRepository.find({
          where: { ...scopeWhere(scope), id: In(materialIds), governanceStatus: 'published', status: 'active' }
        })
      : []
    const materialById = new Map(materials.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const grouped = new Map<string, Set<string>>()
    for (const identifier of identifiers) {
      const ids = grouped.get(identifier.normalizedValue) ?? new Set<string>()
      if (materialById.has(identifier.materialMasterId)) ids.add(identifier.materialMasterId)
      grouped.set(identifier.normalizedValue, ids)
    }
    const resolved = new Map<string, BomMaterialMaster>()
    for (const [normalizedValue, ids] of grouped) {
      if (ids.size !== 1) continue
      const material = materialById.get([...ids][0]!)
      if (material) resolved.set(normalizedValue, material)
    }
    return resolved
  }

  async listPublished(scope: MaterialScope, categoryCode?: string, limit = 10_000) {
    return this.materialRepository.find({
      where: {
        ...scopeWhere(scope),
        governanceStatus: 'published',
        status: 'active',
        ...(categoryCode ? { primaryCategoryCode: categoryCode } : {})
      },
      order: { updatedAt: 'DESC' },
      take: Math.min(100_000, Math.max(1, limit))
    })
  }
}

export function mergeCanonicalProfile(
  profile: CanonicalMaterialProfile,
  sourceDraft: MaterialNormalizedDraft
): MaterialNormalizedDraft {
  const attributes = new Map<string, MaterialNormalizedAttribute>(profile.attributes.map((item) => [item.attributeCode, {
    attributeCode: item.attributeCode,
    value: item.normalizedValue,
    originalValue: item.originalValue,
    originalUnit: item.originalUnit,
    sourceField: item.sourceField,
    evidenceIds: [...(item.evidenceIds ?? [])]
  }]))
  for (const attribute of sourceDraft.attributes ?? []) attributes.set(attribute.attributeCode, attribute)

  const identifiers = [
    ...profile.identifiers.map((item) => ({
      type: item.type,
      value: item.value,
      sourceSystemId: item.sourceSystemId,
      primary: item.primary
    })),
    ...(sourceDraft.identifiers ?? [])
  ]
  const classificationAssignments = new Map([
    ...(profile.material.classificationAssignments ?? []),
    ...(sourceDraft.classificationAssignments ?? [])
  ].map((item) => [`${item.scheme}:${item.version ?? ''}:${item.code}`, item]))
  const identifier = (type: (typeof identifiers)[number]['type']) => identifiers.find((item) => item.type === type)?.value
  const textAttribute = (code: string) => {
    const value = attributes.get(code)?.value
    return value?.kind === 'text' ? value.value : undefined
  }

  return {
    materialKind: sourceDraft.materialKind ?? profile.material.materialKind,
    primaryCategoryCode: sourceDraft.primaryCategoryCode ?? profile.material.primaryCategoryCode,
    canonicalName: sourceDraft.canonicalName || profile.material.materialName || sourceDraft.materialNo || 'Canonical material',
    aliases: [...new Set([...(profile.material.aliases ?? []), ...(sourceDraft.aliases ?? [])])],
    materialNo: profile.material.materialNo ?? sourceDraft.materialNo,
    specification: sourceDraft.specification ?? profile.material.specification,
    brand: sourceDraft.brand ?? textAttribute('brand'),
    model: sourceDraft.model ?? identifier('model') ?? textAttribute('model'),
    manufacturerPartNo: sourceDraft.manufacturerPartNo ?? identifier('manufacturer_part_no'),
    drawingNo: sourceDraft.drawingNo ?? identifier('drawing_no'),
    identifiers,
    baseUnitCode: sourceDraft.baseUnitCode ?? profile.material.baseUnitCode ?? profile.material.unit,
    functionUseContext: sourceDraft.functionUseContext ?? textAttribute('function_use_context'),
    manufacturingProcess: sourceDraft.manufacturingProcess,
    classificationAssignments: [...classificationAssignments.values()],
    attributes: [...attributes.values()]
  }
}

function buildIdentifiers(scope: MaterialScope, materialMasterId: string, draft: MaterialNormalizedDraft) {
  const values: Array<{ type: MaterialIdentifier['type']; value?: string; sourceSystemId?: string; primary?: boolean }> = [
    { type: 'material_no', value: draft.materialNo },
    { type: 'manufacturer_part_no', value: draft.manufacturerPartNo },
    { type: 'drawing_no', value: draft.drawingNo },
    { type: 'model', value: draft.model },
    ...(draft.identifiers ?? [])
  ]
  const unique = new Map(values.flatMap((item) => item.value?.trim() ? [[
    `${item.type}:${item.sourceSystemId ?? ''}:${normalizeIdentifier(item.value)}`,
    item
  ] as const] : []))
  return [...unique.values()].flatMap((item) => item.value?.trim() ? [{
    ...scopeEntity(scope),
    materialMasterId,
    type: item.type,
    value: item.value.trim(),
    normalizedValue: normalizeIdentifier(item.value),
    sourceSystemId: item.sourceSystemId,
    primary: item.primary ?? item.type === 'material_no',
    status: 'approved' as const
  }] : [])
}

function indexableValue(value: MaterialAttributeValue['normalizedValue']) {
  switch (value.kind) {
    case 'text': return { textValue: value.value }
    case 'number': return { numberValue: value.value, unitCode: value.unitCode }
    case 'boolean': return { booleanValue: value.value }
    case 'enum': return { enumCode: value.code }
    case 'range': return { rangeMin: value.min, rangeMax: value.max, unitCode: value.unitCode }
    case 'tolerance': return { numberValue: value.nominal, rangeMin: value.nominal - value.minus, rangeMax: value.nominal + value.plus, unitCode: value.unitCode }
    case 'list': return {}
  }
}

function legacyCharacteristics(draft: MaterialNormalizedDraft) {
  return (draft.attributes ?? []).map((item) => ({
    key: item.attributeCode,
    value: displayValue(item.value),
    ...(item.value.kind === 'number' || item.value.kind === 'range' || item.value.kind === 'tolerance'
      ? { unit: item.value.unitCode }
      : {})
  }))
}

function displayValue(value: MaterialAttributeValue['normalizedValue']): string {
  switch (value.kind) {
    case 'text': return value.value
    case 'number': return `${value.value}${value.unitCode ? ` ${value.unitCode}` : ''}`
    case 'boolean': return value.value ? 'true' : 'false'
    case 'enum': return value.code
    case 'range': return `${value.min ?? ''}..${value.max ?? ''}${value.unitCode ? ` ${value.unitCode}` : ''}`
    case 'tolerance': return `${value.nominal} +${value.plus}/-${value.minus} ${value.unitCode}`
    case 'list': return value.items.map(displayValue).join(', ')
  }
}

function calculateQualityScore(draft: MaterialNormalizedDraft, warnings: string[]) {
  let score = 1
  if (!draft.materialNo) score -= 0.1
  if (!draft.baseUnitCode) score -= 0.1
  if (!draft.materialKind) score -= 0.1
  score -= Math.min(0.3, warnings.length * 0.05)
  return Math.max(0, Number(score.toFixed(3)))
}

export function normalizeIdentifier(value: string) {
  return value.trim().toLocaleUpperCase().replace(/[\s_\-./]+/g, '')
}

export function scopeWhere(scope: MaterialScope) {
  return { tenantId: scope.tenantId ?? IsNull(), organizationId: scope.organizationId ?? IsNull() }
}

export function scopeEntity(scope: MaterialScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, createdById: scope.userId }
}

export function requireId(id: string | undefined, label: string) {
  if (!id) throw new Error(`${label} id is unavailable`)
  return id
}
