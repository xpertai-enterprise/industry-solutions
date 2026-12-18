import { BadRequestException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IsNull, Repository } from 'typeorm'
import { BomMaterialItem, BomPbomUnderstanding, BomProductProfile } from './entities'
import type {
  BomProductProfileBasicAttribute,
  BomProductProfileComponentRow
} from './types'
import type { BomMaterialItemScope } from './bom-material-item.service'
import { SuperBomService, type SuperBomVersionModelDto } from './quick-quotation/super-bom.service'
import type {
  PbomUnderstandingContractSnapshot,
  PbomUnderstandingFeatureContract,
  PbomUnderstandingRoleContract,
  PbomUnderstandingTargetOption,
  PbomUnderstandingValidation
} from './pbom-understanding.types'

export interface BoundPbomUnderstandingContract {
  profile: BomProductProfile
  contract: PbomUnderstandingContractSnapshot
  validation: PbomUnderstandingValidation
}

@Injectable()
export class PbomUnderstandingService {
  constructor(
    @InjectRepository(BomMaterialItem)
    private readonly materialItemRepository: Repository<BomMaterialItem>,
    @InjectRepository(BomProductProfile)
    private readonly productProfileRepository: Repository<BomProductProfile>,
    @InjectRepository(BomPbomUnderstanding)
    private readonly understandingRepository: Repository<BomPbomUnderstanding>,
    private readonly superBomService: SuperBomService
  ) {}

  async listPublishedTargets(scope?: BomMaterialItemScope): Promise<PbomUnderstandingTargetOption[]> {
    const families = await this.superBomService.listLibrary(toQuickQuotationScope(scope))
    return families
      .filter((family) => family.status === 'active')
      .flatMap((family) => family.versions
        .filter((version) => version.status === 'published')
        .map((version) => ({
          familyId: family.id,
          familyCode: family.code,
          familyName: family.name,
          versionId: version.id,
          version: version.version,
          label: `${family.code} · ${family.name} / ${version.version}`
        })))
  }

  async bindPublishedTarget(
    scope: BomMaterialItemScope | undefined,
    root: BomMaterialItem,
    items: BomMaterialItem[],
    superBomVersionId: string,
    options: { allowRebind?: boolean } = {}
  ): Promise<BoundPbomUnderstandingContract> {
    const versionId = requireText(superBomVersionId, 'Published Super BOM version is required')
    await this.superBomService.requirePublishedVersion(toQuickQuotationScope(scope), versionId)
    const rootId = requireText(root.id ?? root.rootId, 'Standard PBOM root id is required')
    const existing = await this.findProfile(scope, rootId)
    if (
      existing?.superBomVersionId &&
      existing.superBomVersionId !== versionId &&
      options.allowRebind !== true
    ) {
      throw new BadRequestException(
        `Standard PBOM '${rootId}' is already bound to Super BOM version '${existing.superBomVersionId}'. ` +
        `Set allowRebind=true only after the user confirms switching to '${versionId}'.`
      )
    }
    const model = await this.superBomService.getVersionModel(toQuickQuotationScope(scope), versionId)
    const contract = buildPbomUnderstandingContract(model)
    const savedUnderstanding = await this.understandingRepository.findOne({
      where: {
        rootId,
        superBomVersionId: versionId,
        ...understandingScopeWhere(scope)
      }
    })
    const deterministic = extractDeterministicProfile(items, contract)
    const retainedAttributes = removeContractAttributes(existing?.basicAttributes, existing?.superBomContract)
    const retainedRows = removeContractRows(existing?.componentRows, existing?.superBomContract)
    const basicAttributes = mergeAttributes(
      mergeAttributes(retainedAttributes, savedUnderstanding?.basicAttributes ?? []),
      deterministic.basicAttributes
    )
    const componentRows = mergeRows(
      mergeRows(retainedRows, savedUnderstanding?.componentRows ?? []),
      deterministic.componentRows
    )
    const validation = validatePbomUnderstandingProfile(
      { basicAttributes, componentRows },
      contract,
      new Set(items.flatMap((item) => item.id ? [item.id] : []))
    )
    const profile = this.productProfileRepository.create({
      ...(existing ?? {}),
      tenantId: scope?.tenantId,
      organizationId: scope?.organizationId ?? undefined,
      assistantId: scope?.assistantId ?? existing?.assistantId,
      rootId,
      itemNumber: root.itemNumber,
      version: root.version,
      productCode: root.productCode,
      profileSource: 'imported_bom',
      status: 'pending',
      basicAttributes: basicAttributes.length ? basicAttributes : undefined,
      componentRows: componentRows.length ? componentRows : undefined,
      superBomFamilyId: contract.target.familyId,
      superBomVersionId: contract.target.versionId,
      superBomContract: contract,
      mappingValidation: validation,
      profileVersion: (existing?.profileVersion ?? 0) + 1
    })
    const understanding = this.understandingRepository.create({
      ...(savedUnderstanding ?? {}),
      tenantId: scope?.tenantId,
      organizationId: scope?.organizationId ?? undefined,
      rootId,
      superBomFamilyId: contract.target.familyId,
      superBomVersionId: contract.target.versionId,
      contract,
      basicAttributes: basicAttributes.length ? basicAttributes : undefined,
      componentRows: componentRows.length ? componentRows : undefined,
      validation,
      status: validation.complete ? 'complete' : 'pending'
    })
    await this.understandingRepository.save(understanding)
    return {
      profile: await this.productProfileRepository.save(profile),
      contract,
      validation
    }
  }

  async normalizeAttributeForBoundContract(
    scope: BomMaterialItemScope | undefined,
    rootId: string,
    attribute: BomProductProfileBasicAttribute
  ): Promise<BomProductProfileBasicAttribute> {
    const profile = await this.requireBoundProfile(scope, rootId)
    const feature = findFeature(profile.superBomContract, attribute.key)
    if (!feature) {
      throw new BadRequestException(`Feature '${attribute.key}' is not defined by the selected Super BOM version`)
    }
    const normalizedValue = normalizeFeatureValue(feature, attribute.normalizedValue ?? attribute.value)
    if (normalizedValue === undefined) {
      throw new BadRequestException(`Value '${attribute.value}' is invalid for Super BOM feature '${feature.key}'`)
    }
    return {
      ...attribute,
      key: feature.key,
      label: attribute.label ?? feature.name,
      normalizedValue,
      status: attribute.status ?? 'pending'
    }
  }

  async normalizeRoleForBoundContract(
    scope: BomMaterialItemScope | undefined,
    rootId: string,
    row: BomProductProfileComponentRow & { sourceItemId: string; roleKey: string }
  ): Promise<BomProductProfileComponentRow & { sourceItemId: string; roleKey: string }> {
    const profile = await this.requireBoundProfile(scope, rootId)
    const role = findRole(profile.superBomContract, row.roleKey)
    if (!role) {
      throw new BadRequestException(`Role '${row.roleKey}' is not defined by the selected Super BOM version`)
    }
    const sourceExists = await this.materialItemRepository.exist({
      where: {
        id: row.sourceItemId,
        rootId,
        ...materialScopeWhere(scope)
      }
    })
    if (!sourceExists) {
      throw new BadRequestException(`PBOM source item '${row.sourceItemId}' does not belong to root '${rootId}'`)
    }
    return {
      ...row,
      roleKey: role.roleKey,
      roleCardinality: role.cardinality,
      materialRole: row.materialRole ?? role.description
    }
  }

  async validateAndPersist(
    scope: BomMaterialItemScope | undefined,
    rootId: string,
    requireComplete = false
  ): Promise<PbomUnderstandingValidation> {
    const profile = await this.requireBoundProfile(scope, rootId)
    const sourceItems = await this.materialItemRepository.find({
      where: { rootId, ...materialScopeWhere(scope) },
      select: { id: true }
    })
    const validation = validatePbomUnderstandingProfile(
      profile,
      profile.superBomContract,
      new Set(sourceItems.flatMap((item) => item.id ? [item.id] : []))
    )
    await this.productProfileRepository.update(
      { id: profile.id, ...profileScopeWhere(scope) },
      { mappingValidation: validation }
    )
    await this.understandingRepository.update(
      {
        rootId,
        superBomVersionId: profile.superBomVersionId,
        ...understandingScopeWhere(scope)
      },
      {
        contract: profile.superBomContract,
        basicAttributes: profile.basicAttributes,
        componentRows: profile.componentRows,
        validation,
        status: validation.complete ? 'complete' : 'pending'
      }
    )
    if (requireComplete && !validation.complete) {
      throw new BadRequestException(buildIncompleteMessage(validation))
    }
    return validation
  }

  private async requireBoundProfile(
    scope: BomMaterialItemScope | undefined,
    rootId: string
  ): Promise<BomProductProfile & { superBomContract: PbomUnderstandingContractSnapshot }> {
    const profile = await this.findProfile(scope, requireText(rootId, 'Standard PBOM root id is required'))
    if (!profile?.superBomVersionId || !profile.superBomContract) {
      throw new BadRequestException('Select a published Super BOM version before mapping this Standard PBOM')
    }
    return profile as BomProductProfile & { superBomContract: PbomUnderstandingContractSnapshot }
  }

  private findProfile(scope: BomMaterialItemScope | undefined, rootId: string) {
    return this.productProfileRepository.findOne({
      where: { rootId, ...profileScopeWhere(scope) }
    })
  }
}

export function buildPbomUnderstandingContract(model: SuperBomVersionModelDto): PbomUnderstandingContractSnapshot {
  const target: PbomUnderstandingTargetOption = {
    familyId: model.family.id,
    familyCode: model.family.code,
    familyName: model.family.name,
    versionId: model.version.id,
    version: model.version.version,
    label: `${model.family.code} · ${model.family.name} / ${model.version.version}`
  }
  return {
    target,
    features: model.features.map((feature) => ({
      key: feature.key,
      name: feature.name,
      description: feature.description,
      valueType: feature.valueType,
      required: feature.required || feature.matchPolicy.requiredForMatch,
      matchPolicy: feature.matchPolicy,
      options: feature.options.filter((option) => option.active).map((option) => ({
        code: option.code,
        label: option.label,
        value: option.value
      }))
    })),
    featureBindings: model.featureBindings.filter((binding) => binding.active).map((binding) => ({
      featureKey: binding.featureKey,
      sourceKind: binding.sourceKind,
      sourceCategoryCode: binding.sourceCategoryCode,
      sourceAttributeCode: binding.sourceAttributeCode,
      priority: binding.priority,
      confirmationPolicy: binding.confirmationPolicy
    })),
    roles: model.nodes
      .filter((node) => node.nodeType !== 'operation' && node.metadata?.['pbomRole'] !== false)
      .map((node) => ({
        roleKey: node.nodeKey,
        parentRoleKey: node.parentNodeKey,
        nodeType: node.nodeType,
        description: node.description,
        required: typeof node.metadata?.['required'] === 'boolean'
          ? node.metadata['required']
          : node.baseIncluded,
        cardinality: node.metadata?.['cardinality'] === 'repeatable' || node.metadata?.['repeatable'] === true
          ? 'repeatable'
          : 'single'
      })),
    rules: model.rules.filter((rule) => rule.active).map((rule) => ({
      code: rule.code,
      name: rule.name,
      priority: rule.priority,
      targetRoleKey: rule.targetNodeKey,
      action: rule.action,
      condition: rule.condition,
      payload: rule.payload,
      explanation: rule.explanation
    })),
    createdAt: new Date().toISOString()
  }
}

export function extractDeterministicProfile(
  items: BomMaterialItem[],
  contract: PbomUnderstandingContractSnapshot
): { basicAttributes: BomProductProfileBasicAttribute[]; componentRows: BomProductProfileComponentRow[] } {
  const featuresByKey = new Map(contract.features.map((feature) => [normalizeKey(feature.key), feature]))
  const rolesByKey = new Map(contract.roles.map((role) => [normalizeKey(role.roleKey), role]))
  const attributes: BomProductProfileBasicAttribute[] = []
  const rows: BomProductProfileComponentRow[] = []
  for (const item of items) {
    const evidenceValues = materialEvidenceValues(item)
    for (const evidence of evidenceValues) {
      for (const pair of parseKeyValueAnnotations(evidence.text)) {
        const feature = featuresByKey.get(normalizeKey(pair.key))
        if (feature) {
          const normalizedValue = normalizeFeatureValue(feature, pair.value)
          if (normalizedValue !== undefined) {
            attributes.push({
              key: feature.key,
              label: feature.name,
              value: pair.value,
              normalizedValue,
              source: item.structureLevel === 0 ? 'root_description' : 'bom_row',
              status: 'confirmed',
              description: feature.description,
              evidenceText: `${evidence.field}: ${pair.evidence}`,
              confidence: 1
            })
          }
        }
        if (normalizeKey(pair.key) === 'role') {
          const role = rolesByKey.get(normalizeKey(pair.value))
          if (role && item.id) rows.push(toRoleRow(item, role, `${evidence.field}: ${pair.evidence}`))
        }
      }
    }
  }
  const rootItems = items.filter((item) => item.structureLevel === 0 || (!item.parentId && item.id === item.rootId))
  const rootRoles = contract.roles.filter((role) => !role.parentRoleKey)
  if (rootItems.length === 1 && rootRoles.length === 1 && rootItems[0].id) {
    rows.push(toRoleRow(rootItems[0], rootRoles[0], 'Unique PBOM root mapped to the unique Super BOM root role'))
  }
  return {
    basicAttributes: mergeAttributes([], attributes),
    componentRows: mergeRows([], rows)
  }
}

export function validatePbomUnderstandingProfile(
  profile: Pick<BomProductProfile, 'basicAttributes' | 'componentRows'>,
  contract: PbomUnderstandingContractSnapshot,
  sourceItemIds: Set<string>
): PbomUnderstandingValidation {
  const attributes = profile.basicAttributes ?? []
  const rows = profile.componentRows ?? []
  const featureValues = new Map(attributes.map((attribute) => [normalizeKey(attribute.key), attribute]))
  const roleRows = new Map<string, BomProductProfileComponentRow[]>()
  for (const row of rows) {
    const key = normalizeKey(row.roleKey)
    if (!key) continue
    roleRows.set(key, [...(roleRows.get(key) ?? []), row])
  }
  const requiredFeatures = contract.features.filter((feature) => feature.required)
  const requiredRoles = contract.roles.filter((role) => role.required)
  const missingFeatureKeys = requiredFeatures
    .filter((feature) => !featureValues.has(normalizeKey(feature.key)))
    .map((feature) => feature.key)
  const invalidFeatureKeys = contract.features
    .filter((feature) => {
      const attribute = featureValues.get(normalizeKey(feature.key))
      return Boolean(attribute && normalizeFeatureValue(feature, attribute.normalizedValue ?? attribute.value) === undefined)
    })
    .map((feature) => feature.key)
  const missingRoleKeys = requiredRoles
    .filter((role) => !(roleRows.get(normalizeKey(role.roleKey))?.length))
    .map((role) => role.roleKey)
  const invalidRoleKeys = [...roleRows.keys()]
    .filter((key) => !contract.roles.some((role) => normalizeKey(role.roleKey) === key))
  const ambiguousRoleKeys = contract.roles
    .filter((role) => role.cardinality === 'single' && (roleRows.get(normalizeKey(role.roleKey))?.length ?? 0) > 1)
    .map((role) => role.roleKey)
  const missingSourceItemIds = rows
    .flatMap((row) => row.sourceItemId && !sourceItemIds.has(row.sourceItemId) ? [row.sourceItemId] : [])
  return {
    complete: !missingFeatureKeys.length && !missingRoleKeys.length && !invalidFeatureKeys.length &&
      !invalidRoleKeys.length && !ambiguousRoleKeys.length && !missingSourceItemIds.length,
    requiredFeatureCount: requiredFeatures.length,
    matchedFeatureCount: requiredFeatures.length - missingFeatureKeys.length,
    requiredRoleCount: requiredRoles.length,
    matchedRoleCount: requiredRoles.length - missingRoleKeys.length,
    missingFeatureKeys,
    missingRoleKeys,
    invalidFeatureKeys,
    invalidRoleKeys,
    ambiguousRoleKeys,
    missingSourceItemIds: [...new Set(missingSourceItemIds)],
    checkedAt: new Date().toISOString()
  }
}

function toRoleRow(
  item: BomMaterialItem,
  role: PbomUnderstandingRoleContract,
  evidenceText: string
): BomProductProfileComponentRow {
  return {
    levelPath: item.structureLevel == null ? undefined : String(item.structureLevel),
    assemblyNode: role.description,
    materialRole: role.description,
    partDescription: item.chineseDescription ?? item.name,
    sourceItemId: item.id,
    itemNumber: item.itemNumber,
    quantity: item.quantity,
    unit: item.unit,
    evidenceText,
    confidence: 1,
    roleKey: role.roleKey,
    roleCardinality: role.cardinality
  }
}

function normalizeFeatureValue(feature: PbomUnderstandingFeatureContract, value: string): string | undefined {
  const normalized = value.trim()
  if (!normalized) return undefined
  if (feature.valueType === 'number') {
    const numberValue = Number(normalized)
    return Number.isFinite(numberValue) ? String(numberValue) : undefined
  }
  if (feature.valueType === 'boolean') {
    const key = normalizeKey(normalized)
    if (['true', 'yes', '1', '是'].includes(key)) return 'true'
    if (['false', 'no', '0', '否'].includes(key)) return 'false'
    return undefined
  }
  if (feature.valueType === 'enum') return normalizeEnumValue(feature, normalized)
  if (feature.valueType === 'multi_enum') {
    const values = normalized.split(/[;,，、|]/).map((item) => item.trim()).filter(Boolean)
    const mapped = values.map((item) => normalizeEnumValue(feature, item))
    return mapped.length && mapped.every(Boolean) ? mapped.join(',') : undefined
  }
  return normalized
}

function normalizeEnumValue(feature: PbomUnderstandingFeatureContract, value: string) {
  const key = normalizeKey(value)
  const option = feature.options.find((candidate) => [
    candidate.code,
    candidate.label,
    factValueText(candidate.value)
  ].some((candidateValue) => normalizeKey(candidateValue) === key))
  return option ? factValueText(option.value) : undefined
}

function factValueText(value: unknown) {
  return Array.isArray(value) ? value.join(',') : value == null ? '' : String(value)
}

function parseKeyValueAnnotations(text: string) {
  const pairs: Array<{ key: string; value: string; evidence: string }> = []
  const pattern = /([A-Za-z][A-Za-z0-9_.-]*)\s*[:=]\s*([^;；\n\r]+)/g
  for (const match of text.matchAll(pattern)) {
    const value = match[2].trim().replace(/[，,]\s*$/, '')
    if (value) pairs.push({ key: match[1], value, evidence: match[0].trim() })
  }
  return pairs
}

function materialEvidenceValues(item: BomMaterialItem) {
  return [
    ['name', item.name],
    ['chineseDescription', item.chineseDescription],
    ['remark', item.remark],
    ['referenceDesignator', item.referenceDesignator],
    ['finishedProductDescription', item.finishedProductDescription],
    ['generalCondition', item.generalCondition],
    ['processRemark', item.processRemark]
  ].flatMap(([field, value]) => typeof value === 'string' && value.trim() ? [{ field, text: value.trim() }] : [])
}

function mergeAttributes(
  current: BomProductProfileBasicAttribute[] | undefined,
  incoming: BomProductProfileBasicAttribute[]
) {
  const result = [...(current ?? [])]
  for (const attribute of incoming) {
    const index = result.findIndex((item) => normalizeKey(item.key) === normalizeKey(attribute.key))
    if (index >= 0) result[index] = attribute
    else result.push(attribute)
  }
  return result
}

function mergeRows(current: BomProductProfileComponentRow[] | undefined, incoming: BomProductProfileComponentRow[]) {
  const result = [...(current ?? [])]
  for (const row of incoming) {
    const index = result.findIndex((item) =>
      item.sourceItemId === row.sourceItemId && normalizeKey(item.roleKey) === normalizeKey(row.roleKey)
    )
    if (index >= 0) result[index] = row
    else result.push(row)
  }
  return result
}

function removeContractAttributes(
  attributes: BomProductProfileBasicAttribute[] | undefined,
  contract: PbomUnderstandingContractSnapshot | undefined
) {
  const keys = new Set(contract?.features.map((feature) => normalizeKey(feature.key)) ?? [])
  return (attributes ?? []).filter((attribute) => !keys.has(normalizeKey(attribute.key)))
}

function removeContractRows(
  rows: BomProductProfileComponentRow[] | undefined,
  contract: PbomUnderstandingContractSnapshot | undefined
) {
  const keys = new Set(contract?.roles.map((role) => normalizeKey(role.roleKey)) ?? [])
  return (rows ?? []).filter((row) => !keys.has(normalizeKey(row.roleKey)))
}

function findFeature(contract: PbomUnderstandingContractSnapshot, key: string) {
  const normalized = normalizeKey(key)
  return contract.features.find((feature) => normalizeKey(feature.key) === normalized)
}

function findRole(contract: PbomUnderstandingContractSnapshot, key: string) {
  const normalized = normalizeKey(key)
  return contract.roles.find((role) => normalizeKey(role.roleKey) === normalized)
}

function normalizeKey(value: string | undefined) {
  return value?.trim().toLocaleLowerCase() ?? ''
}

function requireText(value: string | undefined, message: string) {
  const normalized = value?.trim()
  if (!normalized) throw new BadRequestException(message)
  return normalized
}

function buildIncompleteMessage(validation: PbomUnderstandingValidation) {
  const parts = [
    validation.missingFeatureKeys.length ? `missing features: ${validation.missingFeatureKeys.join(', ')}` : '',
    validation.missingRoleKeys.length ? `missing roles: ${validation.missingRoleKeys.join(', ')}` : '',
    validation.invalidFeatureKeys.length ? `invalid features: ${validation.invalidFeatureKeys.join(', ')}` : '',
    validation.invalidRoleKeys.length ? `invalid roles: ${validation.invalidRoleKeys.join(', ')}` : '',
    validation.ambiguousRoleKeys.length ? `ambiguous roles: ${validation.ambiguousRoleKeys.join(', ')}` : '',
    validation.missingSourceItemIds.length ? `missing PBOM rows: ${validation.missingSourceItemIds.join(', ')}` : ''
  ].filter(Boolean)
  return `Standard PBOM mapping is incomplete (${parts.join('; ')})`
}

function materialScopeWhere(scope?: BomMaterialItemScope) {
  return {
    ...(scope?.tenantId ? { tenantId: scope.tenantId } : {}),
    ...(scope?.organizationId !== undefined ? { organizationId: scope.organizationId ?? IsNull() } : {})
  }
}

function profileScopeWhere(scope?: BomMaterialItemScope) {
  return materialScopeWhere(scope)
}

function understandingScopeWhere(scope?: BomMaterialItemScope) {
  return materialScopeWhere(scope)
}

function toQuickQuotationScope(scope?: BomMaterialItemScope) {
  return {
    tenantId: scope?.tenantId,
    organizationId: scope?.organizationId ?? undefined
  }
}
