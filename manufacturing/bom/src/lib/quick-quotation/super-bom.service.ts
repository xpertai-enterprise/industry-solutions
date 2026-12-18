import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import {
  QuickQuoteFeatureDefinition,
  QuickQuoteFeatureOption,
  QuickQuoteFeatureSourceBinding,
  QuickQuoteSuperBomFamily,
  QuickQuoteSuperBomNode,
  QuickQuoteSuperBomRule,
  QuickQuoteSuperBomVersion,
  QuickQuotationProject
} from './quick-quotation.entities'
import type {
  QuickQuotationFactValue,
  QuickQuotationScope,
  QuickQuoteFeatureConfirmationPolicy,
  QuickQuoteFeatureMatchPolicy,
  QuickQuoteFeatureSourceKind,
  SuperBomFamilyDto,
  SuperBomFamilyLibraryDto,
  SuperBomFeatureDefinitionDto,
  SuperBomFeatureSourceBindingDto,
  SuperBomFeatureValueType,
  SuperBomNodeDto,
  SuperBomNodeType,
  SuperBomRuleAction,
  SuperBomRuleActionPayload,
  SuperBomRuleCondition,
  SuperBomRuleDto,
  SuperBomVersionDto
} from './quick-quotation.types'

export interface SuperBomVersionModelInput {
  expectedRevision?: number
  features: Array<{
    key: string
    name: string
    description?: string
    valueType: SuperBomFeatureValueType
    required?: boolean
    matchPolicy?: Partial<QuickQuoteFeatureMatchPolicy>
    position?: number
    options?: Array<{
      code: string
      label: string
      value: QuickQuotationFactValue
      position?: number
      active?: boolean
    }>
  }>
  featureBindings?: Array<{
    featureKey: string
    sourceKind: QuickQuoteFeatureSourceKind
    sourceCategoryCode?: string
    sourceAttributeCode: string
    priority?: number
    confirmationPolicy?: QuickQuoteFeatureConfirmationPolicy
    active?: boolean
  }>
  nodes: Array<{
    nodeKey: string
    parentNodeKey?: string
    nodeType?: SuperBomNodeType
    description: string
    specification?: string
    quantity?: number
    unit?: string
    baseIncluded?: boolean
    position?: number
    metadata?: Record<string, string | number | boolean | null>
  }>
  rules: Array<{
    code: string
    name: string
    priority?: number
    targetNodeKey: string
    action: SuperBomRuleAction
    condition: SuperBomRuleCondition
    payload?: SuperBomRuleActionPayload
    active?: boolean
    explanation?: string
  }>
}

export interface SuperBomVersionModelDto {
  family: SuperBomFamilyDto
  version: SuperBomVersionDto
  features: SuperBomFeatureDefinitionDto[]
  featureBindings: SuperBomFeatureSourceBindingDto[]
  nodes: SuperBomNodeDto[]
  rules: SuperBomRuleDto[]
}

@Injectable()
export class SuperBomService {
  constructor(
    @InjectRepository(QuickQuoteSuperBomFamily)
    private readonly familyRepository: Repository<QuickQuoteSuperBomFamily>,
    @InjectRepository(QuickQuoteSuperBomVersion)
    private readonly versionRepository: Repository<QuickQuoteSuperBomVersion>,
    @InjectRepository(QuickQuoteFeatureDefinition)
    private readonly featureRepository: Repository<QuickQuoteFeatureDefinition>,
    @InjectRepository(QuickQuoteFeatureOption)
    private readonly optionRepository: Repository<QuickQuoteFeatureOption>,
    @InjectRepository(QuickQuoteFeatureSourceBinding)
    private readonly bindingRepository: Repository<QuickQuoteFeatureSourceBinding>,
    @InjectRepository(QuickQuoteSuperBomNode)
    private readonly nodeRepository: Repository<QuickQuoteSuperBomNode>,
    @InjectRepository(QuickQuoteSuperBomRule)
    private readonly ruleRepository: Repository<QuickQuoteSuperBomRule>,
    @InjectRepository(QuickQuotationProject)
    private readonly projectRepository: Repository<QuickQuotationProject>
  ) {}

  async listFamilies(scope: QuickQuotationScope): Promise<SuperBomFamilyDto[]> {
    const families = await this.familyRepository.find({
      where: scopeWhere(scope),
      order: { updatedAt: 'DESC' }
    })
    return families.map(toFamilyDto)
  }

  async listLibrary(scope: QuickQuotationScope): Promise<SuperBomFamilyLibraryDto[]> {
    const families = await this.familyRepository.find({
      where: scopeWhere(scope),
      order: { updatedAt: 'DESC' }
    })
    const familyIds = families.flatMap((family) => family.id ? [family.id] : [])
    if (!familyIds.length) return []
    const versions = await this.versionRepository.find({
      where: { ...scopeWhere(scope), familyId: In(familyIds) },
      order: { createdAt: 'DESC' }
    })
    const versionIds = versions.flatMap((version) => version.id ? [version.id] : [])
    const [features, bindings, nodes, rules, projects] = await Promise.all([
      versionIds.length ? this.featureRepository.find({ where: { ...scopeWhere(scope), versionId: In(versionIds) } }) : [],
      versionIds.length ? this.bindingRepository.find({ where: { ...scopeWhere(scope), versionId: In(versionIds) } }) : [],
      versionIds.length ? this.nodeRepository.find({ where: { ...scopeWhere(scope), versionId: In(versionIds) } }) : [],
      versionIds.length ? this.ruleRepository.find({ where: { ...scopeWhere(scope), versionId: In(versionIds) } }) : [],
      this.projectRepository.find({ where: { ...scopeWhere(scope), familyId: In(familyIds) } })
    ])
    const countBy = <T>(items: T[], key: (item: T) => string): Map<string, number> => {
      const result = new Map<string, number>()
      for (const item of items) result.set(key(item), (result.get(key(item)) ?? 0) + 1)
      return result
    }
    const featureCounts = countBy(features, (item) => item.versionId)
    const bindingCounts = countBy(bindings, (item) => item.versionId)
    const nodeCounts = countBy(nodes, (item) => item.versionId)
    const ruleCounts = countBy(rules, (item) => item.versionId)
    const versionUsage = countBy(projects, (item) => item.superBomVersionId)
    const familyUsage = countBy(projects, (item) => item.familyId)
    return families.map((family) => {
      const familyId = requireId(family.id, 'super BOM family')
      return {
        ...toFamilyDto(family),
        quotationProjectCount: familyUsage.get(familyId) ?? 0,
        versions: versions.filter((version) => version.familyId === familyId).map((version) => {
          const versionId = requireId(version.id, 'super BOM version')
          return {
            ...toVersionDto(version),
            featureCount: featureCounts.get(versionId) ?? 0,
            bindingCount: bindingCounts.get(versionId) ?? 0,
            nodeCount: nodeCounts.get(versionId) ?? 0,
            ruleCount: ruleCounts.get(versionId) ?? 0,
            quotationProjectCount: versionUsage.get(versionId) ?? 0
          }
        })
      }
    })
  }

  async updateFamily(
    scope: QuickQuotationScope,
    familyId: string,
    input: { name: string; description?: string }
  ): Promise<SuperBomFamilyDto> {
    const family = await this.requireFamily(scope, familyId)
    family.name = requiredText(input.name, 'Super BOM family name')
    family.description = optionalText(input.description)
    return toFamilyDto(await this.familyRepository.save(family))
  }

  async setFamilyStatus(
    scope: QuickQuotationScope,
    familyId: string,
    status: 'active' | 'inactive'
  ): Promise<SuperBomFamilyDto> {
    const family = await this.requireFamily(scope, familyId)
    family.status = status
    return toFamilyDto(await this.familyRepository.save(family))
  }

  async createFamily(
    scope: QuickQuotationScope,
    input: { code: string; name: string; description?: string }
  ): Promise<SuperBomFamilyDto> {
    const code = normalizeKey(input.code)
    if (!code) throw new Error('Super BOM family code is required')
    const existing = await this.familyRepository.findOne({ where: { ...scopeWhere(scope), code } })
    if (existing) throw new Error(`Super BOM family '${code}' already exists`)
    const family = await this.familyRepository.save(this.familyRepository.create({
      ...scopeEntity(scope),
      code,
      name: requiredText(input.name, 'Super BOM family name'),
      description: optionalText(input.description),
      status: 'active'
    }))
    return toFamilyDto(family)
  }

  async createDraftVersion(
    scope: QuickQuotationScope,
    input: { familyId: string; version: string; baseVersionId?: string; changeSummary?: string }
  ): Promise<SuperBomVersionModelDto> {
    const family = await this.requireFamily(scope, input.familyId)
    const versionText = requiredText(input.version, 'Super BOM version')
    const existing = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), familyId: family.id, version: versionText }
    })
    if (existing) throw new Error(`Super BOM version '${versionText}' already exists`)
    const baseVersion = input.baseVersionId
      ? await this.requireVersion(scope, input.baseVersionId, family.id)
      : undefined

    const version = await this.versionRepository.manager.transaction(async (manager) => {
      const versionRepository = manager.getRepository(QuickQuoteSuperBomVersion)
      const saved = await versionRepository.save(versionRepository.create({
        ...scopeEntity(scope),
        familyId: requireId(family.id, 'super BOM family'),
        version: versionText,
        status: 'draft',
        revision: 1,
        baseVersionId: baseVersion?.id,
        changeSummary: optionalText(input.changeSummary)
      }))
      if (!baseVersion?.id || !saved.id) return saved
      await this.cloneVersionModel(manager, scope, baseVersion.id, saved.id)
      return saved
    })
    return this.getVersionModel(scope, requireId(version.id, 'super BOM version'))
  }

  async replaceVersionModel(
    scope: QuickQuotationScope,
    versionId: string,
    input: SuperBomVersionModelInput
  ): Promise<SuperBomVersionModelDto> {
    const version = await this.requireDraftVersion(scope, versionId)
    if (input.expectedRevision !== undefined && input.expectedRevision !== version.revision) {
      throw new Error(`Super BOM version revision conflict: expected ${input.expectedRevision}, current ${version.revision}`)
    }
    validateSuperBomModelInput(input)
    await this.versionRepository.manager.transaction(async (manager) => {
      const featureRepository = manager.getRepository(QuickQuoteFeatureDefinition)
      const optionRepository = manager.getRepository(QuickQuoteFeatureOption)
      const bindingRepository = manager.getRepository(QuickQuoteFeatureSourceBinding)
      const nodeRepository = manager.getRepository(QuickQuoteSuperBomNode)
      const ruleRepository = manager.getRepository(QuickQuoteSuperBomRule)
      const versionRepository = manager.getRepository(QuickQuoteSuperBomVersion)

      const existingFeatures = await featureRepository.find({ where: { ...scopeWhere(scope), versionId } })
      const featureIds = existingFeatures.flatMap((item) => item.id ? [item.id] : [])
      if (featureIds.length) await optionRepository.delete({ ...scopeWhere(scope), featureId: In(featureIds) })
      await Promise.all([
        featureRepository.delete({ ...scopeWhere(scope), versionId }),
        bindingRepository.delete({ ...scopeWhere(scope), versionId }),
        nodeRepository.delete({ ...scopeWhere(scope), versionId }),
        ruleRepository.delete({ ...scopeWhere(scope), versionId })
      ])

      for (const featureInput of input.features) {
        const feature = await featureRepository.save(featureRepository.create({
          ...scopeEntity(scope),
          versionId,
          key: normalizeKey(featureInput.key),
          name: requiredText(featureInput.name, 'Feature name'),
          description: optionalText(featureInput.description),
          valueType: featureInput.valueType,
          required: featureInput.required ?? false,
          matchPolicy: normalizeMatchPolicy(featureInput.matchPolicy, featureInput.required ?? false),
          position: featureInput.position ?? 0,
          active: true
        }))
        if (featureInput.options?.length && feature.id) {
          await optionRepository.save(featureInput.options.map((option) => optionRepository.create({
            ...scopeEntity(scope),
            featureId: feature.id,
            code: normalizeKey(option.code),
            label: requiredText(option.label, 'Feature option label'),
            value: option.value,
            position: option.position ?? 0,
            active: option.active ?? true
          })))
        }
      }

      if (input.featureBindings?.length) {
        await bindingRepository.save(input.featureBindings.map((binding) => bindingRepository.create({
          ...scopeEntity(scope),
          versionId,
          featureKey: normalizeKey(binding.featureKey),
          sourceKind: binding.sourceKind,
          sourceCategoryCode: normalizeOptionalKey(binding.sourceCategoryCode) ?? '',
          sourceAttributeCode: normalizeKey(binding.sourceAttributeCode),
          priority: binding.priority ?? 100,
          confirmationPolicy: binding.confirmationPolicy ?? 'manual',
          active: binding.active ?? true
        })))
      }

      await nodeRepository.save(input.nodes.map((node) => nodeRepository.create({
        ...scopeEntity(scope),
        versionId,
        nodeKey: normalizeNodeKey(node.nodeKey),
        parentNodeKey: node.parentNodeKey ? normalizeNodeKey(node.parentNodeKey) : undefined,
        nodeType: node.nodeType ?? 'material',
        description: requiredText(node.description, 'Super BOM node description'),
        specification: optionalText(node.specification),
        quantity: positiveNumber(node.quantity ?? 1, 'Super BOM node quantity'),
        unit: optionalText(node.unit) ?? 'PC',
        baseIncluded: node.baseIncluded ?? true,
        position: node.position ?? 0,
        metadata: node.metadata ?? {}
      })))

      await ruleRepository.save(input.rules.map((rule) => ruleRepository.create({
        ...scopeEntity(scope),
        versionId,
        code: normalizeKey(rule.code),
        name: requiredText(rule.name, 'Super BOM rule name'),
        priority: rule.priority ?? 100,
        targetNodeKey: normalizeNodeKey(rule.targetNodeKey),
        action: rule.action,
        condition: normalizeRuleCondition(rule.condition),
        payload: normalizeRulePayload(rule.payload),
        active: rule.active ?? true,
        explanation: optionalText(rule.explanation)
      })))

      await versionRepository.update(
        { ...scopeWhere(scope), id: versionId },
        { revision: version.revision + 1, contentHash: undefined }
      )
    })
    return this.getVersionModel(scope, versionId)
  }

  async publishVersion(
    scope: QuickQuotationScope,
    versionId: string,
    expectedRevision?: number
  ): Promise<SuperBomVersionModelDto> {
    const version = await this.requireDraftVersion(scope, versionId)
    if (expectedRevision !== undefined && expectedRevision !== version.revision) {
      throw new Error(`Super BOM version revision conflict: expected ${expectedRevision}, current ${version.revision}`)
    }
    const model = await this.getVersionModel(scope, versionId)
    validatePublishableModel(model)
    const contentHash = createHash('sha256').update(stableJson({
      features: model.features,
      featureBindings: model.featureBindings,
      nodes: model.nodes,
      rules: model.rules
    })).digest('hex')
    const now = new Date()
    await this.versionRepository.manager.transaction(async (manager) => {
      const versionRepository = manager.getRepository(QuickQuoteSuperBomVersion)
      const familyRepository = manager.getRepository(QuickQuoteSuperBomFamily)
      await versionRepository.update(
        { ...scopeWhere(scope), familyId: version.familyId, status: 'published' },
        { status: 'retired' }
      )
      await versionRepository.update(
        { ...scopeWhere(scope), id: versionId, status: 'draft' },
        {
          status: 'published',
          contentHash,
          publishedById: scope.userId,
          publishedAt: now
        }
      )
      await familyRepository.update(
        { ...scopeWhere(scope), id: version.familyId },
        { activeVersionId: versionId, status: 'active' }
      )
    })
    return this.getVersionModel(scope, versionId)
  }

  async validateVersion(scope: QuickQuotationScope, versionId: string): Promise<SuperBomVersionModelDto> {
    const model = await this.getVersionModel(scope, versionId)
    validatePublishableModel(model)
    return model
  }

  async deleteDraftVersion(
    scope: QuickQuotationScope,
    versionId: string
  ): Promise<{ familyId: string; versionId: string }> {
    const version = await this.requireDraftVersion(scope, versionId)
    const projectCount = await this.projectRepository.count({
      where: { ...scopeWhere(scope), superBomVersionId: versionId }
    })
    if (projectCount > 0) throw new Error('A Super BOM version referenced by quotation projects cannot be deleted')
    await this.versionRepository.manager.transaction(async (manager) => {
      const featureRepository = manager.getRepository(QuickQuoteFeatureDefinition)
      const optionRepository = manager.getRepository(QuickQuoteFeatureOption)
      const bindingRepository = manager.getRepository(QuickQuoteFeatureSourceBinding)
      const nodeRepository = manager.getRepository(QuickQuoteSuperBomNode)
      const ruleRepository = manager.getRepository(QuickQuoteSuperBomRule)
      const versionRepository = manager.getRepository(QuickQuoteSuperBomVersion)
      const features = await featureRepository.find({ where: { ...scopeWhere(scope), versionId } })
      const featureIds = features.flatMap((feature) => feature.id ? [feature.id] : [])
      if (featureIds.length) await optionRepository.delete({ ...scopeWhere(scope), featureId: In(featureIds) })
      await featureRepository.delete({ ...scopeWhere(scope), versionId })
      await bindingRepository.delete({ ...scopeWhere(scope), versionId })
      await nodeRepository.delete({ ...scopeWhere(scope), versionId })
      await ruleRepository.delete({ ...scopeWhere(scope), versionId })
      await versionRepository.delete({ ...scopeWhere(scope), id: versionId, status: 'draft' })
    })
    return { familyId: version.familyId, versionId }
  }

  async getVersionModel(scope: QuickQuotationScope, versionId: string): Promise<SuperBomVersionModelDto> {
    const version = await this.requireVersion(scope, versionId)
    const family = await this.requireFamily(scope, version.familyId)
    const [features, featureBindings, nodes, rules] = await Promise.all([
      this.featureRepository.find({ where: { ...scopeWhere(scope), versionId }, order: { position: 'ASC', key: 'ASC' } }),
      this.bindingRepository.find({ where: { ...scopeWhere(scope), versionId }, order: { priority: 'ASC', featureKey: 'ASC' } }),
      this.nodeRepository.find({ where: { ...scopeWhere(scope), versionId }, order: { position: 'ASC', nodeKey: 'ASC' } }),
      this.ruleRepository.find({ where: { ...scopeWhere(scope), versionId }, order: { priority: 'ASC', code: 'ASC' } })
    ])
    const featureIds = features.flatMap((item) => item.id ? [item.id] : [])
    const options = featureIds.length
      ? await this.optionRepository.find({ where: { ...scopeWhere(scope), featureId: In(featureIds) }, order: { position: 'ASC', code: 'ASC' } })
      : []
    const optionsByFeature = new Map<string, QuickQuoteFeatureOption[]>()
    for (const option of options) {
      const list = optionsByFeature.get(option.featureId) ?? []
      list.push(option)
      optionsByFeature.set(option.featureId, list)
    }
    return {
      family: toFamilyDto(family),
      version: toVersionDto(version),
      features: features.map((feature) => toFeatureDto(feature, optionsByFeature.get(requireId(feature.id, 'feature')) ?? [])),
      featureBindings: featureBindings.map(toFeatureBindingDto),
      nodes: nodes.map(toNodeDto),
      rules: rules.map(toRuleDto)
    }
  }

  async requirePublishedVersion(scope: QuickQuotationScope, versionId: string): Promise<QuickQuoteSuperBomVersion> {
    const version = await this.requireVersion(scope, versionId)
    if (version.status !== 'published') throw new Error('Only a published Super BOM version can start a quotation project')
    return version
  }

  private async cloneVersionModel(
    manager: Repository<QuickQuoteSuperBomVersion>['manager'],
    scope: QuickQuotationScope,
    sourceVersionId: string,
    targetVersionId: string
  ): Promise<void> {
    const featureRepository = manager.getRepository(QuickQuoteFeatureDefinition)
    const optionRepository = manager.getRepository(QuickQuoteFeatureOption)
    const bindingRepository = manager.getRepository(QuickQuoteFeatureSourceBinding)
    const nodeRepository = manager.getRepository(QuickQuoteSuperBomNode)
    const ruleRepository = manager.getRepository(QuickQuoteSuperBomRule)
    const [features, bindings, nodes, rules] = await Promise.all([
      featureRepository.find({ where: { ...scopeWhere(scope), versionId: sourceVersionId } }),
      bindingRepository.find({ where: { ...scopeWhere(scope), versionId: sourceVersionId } }),
      nodeRepository.find({ where: { ...scopeWhere(scope), versionId: sourceVersionId } }),
      ruleRepository.find({ where: { ...scopeWhere(scope), versionId: sourceVersionId } })
    ])
    const featureIds = features.flatMap((feature) => feature.id ? [feature.id] : [])
    const options = featureIds.length
      ? await optionRepository.find({ where: { ...scopeWhere(scope), featureId: In(featureIds) } })
      : []
    const optionByFeature = new Map<string, QuickQuoteFeatureOption[]>()
    for (const option of options) {
      const list = optionByFeature.get(option.featureId) ?? []
      list.push(option)
      optionByFeature.set(option.featureId, list)
    }
    if (bindings.length) await bindingRepository.save(bindings.map((binding) => bindingRepository.create({
      ...copyScopedEntity(scope, binding),
      versionId: targetVersionId
    })))
    for (const feature of features) {
      const sourceFeatureId = requireId(feature.id, 'source feature')
      const next = await featureRepository.save(featureRepository.create({
        ...copyScopedEntity(scope, feature),
        versionId: targetVersionId
      }))
      const nextId = requireId(next.id, 'cloned feature')
      const featureOptions = optionByFeature.get(sourceFeatureId) ?? []
      if (featureOptions.length) {
        await optionRepository.save(featureOptions.map((option) => optionRepository.create({
          ...copyScopedEntity(scope, option),
          featureId: nextId
        })))
      }
    }
    if (nodes.length) await nodeRepository.save(nodes.map((node) => nodeRepository.create({
      ...copyScopedEntity(scope, node),
      versionId: targetVersionId
    })))
    if (rules.length) await ruleRepository.save(rules.map((rule) => ruleRepository.create({
      ...copyScopedEntity(scope, rule),
      versionId: targetVersionId
    })))
  }

  private async requireFamily(scope: QuickQuotationScope, id: string): Promise<QuickQuoteSuperBomFamily> {
    const family = await this.familyRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!family) throw new Error('Super BOM family was not found')
    return family
  }

  private async requireVersion(
    scope: QuickQuotationScope,
    id: string,
    familyId?: string
  ): Promise<QuickQuoteSuperBomVersion> {
    const version = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), id, ...(familyId ? { familyId } : {}) }
    })
    if (!version) throw new Error('Super BOM version was not found')
    return version
  }

  private async requireDraftVersion(scope: QuickQuotationScope, id: string): Promise<QuickQuoteSuperBomVersion> {
    const version = await this.requireVersion(scope, id)
    if (version.status !== 'draft') throw new Error('Only draft Super BOM versions can be edited')
    return version
  }
}

export function validateSuperBomModelInput(input: SuperBomVersionModelInput): void {
  const featureKeys = new Set<string>()
  for (const feature of input.features) {
    const key = normalizeKey(feature.key)
    if (!key || featureKeys.has(key)) throw new Error(`Duplicate or invalid feature key '${feature.key}'`)
    featureKeys.add(key)
    normalizeMatchPolicy(feature.matchPolicy, feature.required ?? false)
    const optionCodes = new Set<string>()
    const optionValues = new Set<string>()
    for (const option of feature.options ?? []) {
      const optionCode = normalizeKey(option.code)
      const optionValue = stableValue(option.value)
      if (!optionCode || optionCodes.has(optionCode)) throw new Error(`Feature '${feature.key}' contains a duplicate or invalid option code '${option.code}'`)
      if (option.value === null || optionValues.has(optionValue)) throw new Error(`Feature '${feature.key}' contains a duplicate or invalid option value`)
      if (feature.valueType === 'multi_enum' && typeof option.value !== 'string') {
        throw new Error(`Multi-select feature '${feature.key}' options must use string values`)
      }
      optionCodes.add(optionCode)
      optionValues.add(optionValue)
    }
  }
  const sourceBindings = new Set<string>()
  for (const binding of input.featureBindings ?? []) {
    const featureKey = normalizeKey(binding.featureKey)
    const sourceAttributeCode = normalizeKey(binding.sourceAttributeCode)
    if (!featureKeys.has(featureKey)) {
      throw new Error(`Feature binding references missing feature '${binding.featureKey}'`)
    }
    if (!sourceAttributeCode) throw new Error('Feature binding sourceAttributeCode is required')
    const identity = [
      binding.sourceKind,
      normalizeOptionalKey(binding.sourceCategoryCode) ?? '',
      sourceAttributeCode
    ].join(':')
    if (sourceBindings.has(identity)) throw new Error(`Duplicate feature source binding '${identity}'`)
    sourceBindings.add(identity)
  }
  const nodeKeys = new Set<string>()
  for (const node of input.nodes) {
    const key = normalizeNodeKey(node.nodeKey)
    if (!key || nodeKeys.has(key)) throw new Error(`Duplicate or invalid Super BOM node key '${node.nodeKey}'`)
    nodeKeys.add(key)
  }
  for (const node of input.nodes) {
    if (node.parentNodeKey && !nodeKeys.has(normalizeNodeKey(node.parentNodeKey))) {
      throw new Error(`Super BOM node '${node.nodeKey}' references missing parent '${node.parentNodeKey}'`)
    }
  }
  validateNodeParentGraph(input.nodes)
  const ruleCodes = new Set<string>()
  for (const rule of input.rules) {
    const code = normalizeKey(rule.code)
    if (!code || ruleCodes.has(code)) throw new Error(`Duplicate or invalid Super BOM rule code '${rule.code}'`)
    ruleCodes.add(code)
    if (!nodeKeys.has(normalizeNodeKey(rule.targetNodeKey))) {
      throw new Error(`Super BOM rule '${rule.code}' references missing target '${rule.targetNodeKey}'`)
    }
    if (rule.payload?.replacementNodeKey && !nodeKeys.has(normalizeNodeKey(rule.payload.replacementNodeKey))) {
      throw new Error(`Super BOM rule '${rule.code}' references missing replacement '${rule.payload.replacementNodeKey}'`)
    }
  }
  validateRuleFactContract(input, featureKeys)
  validateRuleTargetConflicts(input.rules)
}

function validatePublishableModel(model: SuperBomVersionModelDto): void {
  if (!model.nodes.length) throw new Error('A Super BOM version must contain at least one node before publishing')
  const enumFeatureWithoutOptions = model.features.find(
    (feature) => (feature.valueType === 'enum' || feature.valueType === 'multi_enum') && !feature.options.length
  )
  if (enumFeatureWithoutOptions) {
    throw new Error(`Feature '${enumFeatureWithoutOptions.key}' must define at least one option before publishing`)
  }
  validateSuperBomModelInput({
    features: model.features,
    featureBindings: model.featureBindings,
    nodes: model.nodes,
    rules: model.rules
  })
}

function validateNodeParentGraph(nodes: SuperBomVersionModelInput['nodes']): void {
  const parentByKey = new Map(nodes.map((node) => [
    normalizeNodeKey(node.nodeKey),
    node.parentNodeKey ? normalizeNodeKey(node.parentNodeKey) : undefined
  ]))
  for (const nodeKey of parentByKey.keys()) {
    const path = new Set<string>()
    let current: string | undefined = nodeKey
    while (current) {
      if (path.has(current)) throw new Error(`Super BOM node '${nodeKey}' contains a parent cycle through '${current}'`)
      path.add(current)
      current = parentByKey.get(current)
    }
  }
}

function validateRuleFactContract(input: SuperBomVersionModelInput, featureKeys: Set<string>): void {
  const knownKeys = new Set(featureKeys)
  const derivedOwners = new Map<string, string>()
  const activeRules = input.rules
    .filter((rule) => rule.active !== false)
    .sort((left, right) => (left.priority ?? 100) - (right.priority ?? 100) || normalizeKey(left.code).localeCompare(normalizeKey(right.code)))
  for (const rule of activeRules) {
    const referencedKeys = collectConditionFactKeys(rule.condition).map(normalizeKey)
    const unknownKey = referencedKeys.find((key) => !knownKeys.has(key))
    if (unknownKey) {
      throw new Error(`Super BOM rule '${rule.code}' references unknown or not-yet-derived fact '${unknownKey}'`)
    }
    for (const fact of rule.payload?.derivedFacts ?? []) {
      const key = normalizeKey(fact.key)
      if (!key) throw new Error(`Super BOM rule '${rule.code}' contains an invalid derived fact key`)
      if (featureKeys.has(key)) {
        throw new Error(`Super BOM rule '${rule.code}' cannot overwrite configured feature '${key}'`)
      }
      const owner = derivedOwners.get(key)
      if (owner) throw new Error(`Derived fact '${key}' is produced by both '${owner}' and '${rule.code}'`)
      derivedOwners.set(key, rule.code)
      knownKeys.add(key)
    }
  }
}

function validateRuleTargetConflicts(rules: SuperBomVersionModelInput['rules']): void {
  const byTargetPriority = new Map<string, SuperBomVersionModelInput['rules']>()
  for (const rule of rules.filter((item) => item.active !== false)) {
    const key = `${normalizeNodeKey(rule.targetNodeKey)}:${rule.priority ?? 100}`
    const group = byTargetPriority.get(key) ?? []
    group.push(rule)
    byTargetPriority.set(key, group)
  }
  for (const group of byTargetPriority.values()) {
    const structuralActions = new Set(group.map((rule) => rule.action).filter((action) => action !== 'derive'))
    if (structuralActions.size > 1) {
      throw new Error(`Super BOM rules '${group.map((rule) => rule.code).join(', ')}' have conflicting actions for the same target and priority`)
    }
  }
}

function collectConditionFactKeys(condition: SuperBomRuleCondition): string[] {
  if ('factKey' in condition) return [condition.factKey]
  return [...new Set([
    ...(condition.all?.flatMap(collectConditionFactKeys) ?? []),
    ...(condition.any?.flatMap(collectConditionFactKeys) ?? []),
    ...(condition.not ? collectConditionFactKeys(condition.not) : [])
  ])]
}

function normalizeRuleCondition(condition: SuperBomRuleCondition): SuperBomRuleCondition {
  if ('factKey' in condition) return { ...condition, factKey: normalizeKey(condition.factKey) }
  return {
    all: condition.all?.map(normalizeRuleCondition),
    any: condition.any?.map(normalizeRuleCondition),
    not: condition.not ? normalizeRuleCondition(condition.not) : undefined
  }
}

function normalizeRulePayload(payload?: SuperBomRuleActionPayload): SuperBomRuleActionPayload | undefined {
  if (!payload) return undefined
  return {
    ...payload,
    replacementNodeKey: payload.replacementNodeKey ? normalizeNodeKey(payload.replacementNodeKey) : undefined,
    derivedFacts: payload.derivedFacts?.map((fact) => ({ ...fact, key: normalizeKey(fact.key) }))
  }
}

function toFamilyDto(item: QuickQuoteSuperBomFamily): SuperBomFamilyDto {
  return {
    id: requireId(item.id, 'super BOM family'),
    code: item.code,
    name: item.name,
    description: item.description,
    status: item.status,
    activeVersionId: item.activeVersionId,
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

function toVersionDto(item: QuickQuoteSuperBomVersion): SuperBomVersionDto {
  return {
    id: requireId(item.id, 'super BOM version'),
    familyId: item.familyId,
    version: item.version,
    status: item.status,
    revision: item.revision,
    changeSummary: item.changeSummary,
    publishedAt: item.publishedAt?.toISOString(),
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

function toFeatureDto(
  item: QuickQuoteFeatureDefinition,
  options: QuickQuoteFeatureOption[]
): SuperBomFeatureDefinitionDto {
  return {
    id: requireId(item.id, 'feature'),
    versionId: item.versionId,
    key: item.key,
    name: item.name,
    description: item.description,
    valueType: item.valueType,
    required: item.required,
    matchPolicy: normalizeMatchPolicy(item.matchPolicy, item.required),
    position: item.position,
    options: options.map((option) => ({
      id: requireId(option.id, 'feature option'),
      featureId: option.featureId,
      code: option.code,
      label: option.label,
      value: option.value,
      position: option.position,
      active: option.active
    }))
  }
}

function toFeatureBindingDto(item: QuickQuoteFeatureSourceBinding): SuperBomFeatureSourceBindingDto {
  return {
    id: requireId(item.id, 'feature source binding'),
    versionId: item.versionId,
    featureKey: item.featureKey,
    sourceKind: item.sourceKind,
    sourceCategoryCode: item.sourceCategoryCode || undefined,
    sourceAttributeCode: item.sourceAttributeCode,
    priority: item.priority,
    confirmationPolicy: item.confirmationPolicy,
    active: item.active
  }
}

function toNodeDto(item: QuickQuoteSuperBomNode): SuperBomNodeDto {
  return {
    id: requireId(item.id, 'super BOM node'),
    versionId: item.versionId,
    nodeKey: item.nodeKey,
    parentNodeKey: item.parentNodeKey,
    nodeType: item.nodeType,
    description: item.description,
    specification: item.specification,
    quantity: item.quantity,
    unit: item.unit,
    baseIncluded: item.baseIncluded,
    position: item.position,
    metadata: item.metadata
  }
}

function toRuleDto(item: QuickQuoteSuperBomRule): SuperBomRuleDto {
  return {
    id: requireId(item.id, 'super BOM rule'),
    versionId: item.versionId,
    code: item.code,
    name: item.name,
    priority: item.priority,
    targetNodeKey: item.targetNodeKey,
    action: item.action,
    condition: item.condition,
    payload: item.payload,
    active: item.active,
    explanation: item.explanation
  }
}

function scopeWhere(scope: QuickQuotationScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function scopeEntity(scope: QuickQuotationScope) {
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    createdById: scope.userId
  }
}

function copyScopedEntity<T extends { createdById?: string }>(scope: QuickQuotationScope, item: T): Omit<T, 'id'> {
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...copy } = item as T & {
    id?: string
    createdAt?: Date
    updatedAt?: Date
  }
  return {
    ...copy,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    createdById: scope.userId ?? item.createdById
  } as Omit<T, 'id'>
}

function normalizeKey(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '')
}

function normalizeOptionalKey(value?: string): string | undefined {
  const key = value ? normalizeKey(value) : ''
  return key || undefined
}

function normalizeMatchPolicy(
  policy: Partial<QuickQuoteFeatureMatchPolicy> | undefined,
  required: boolean
): QuickQuoteFeatureMatchPolicy {
  const mode = policy?.mode ?? 'exact'
  if (!['exact', 'set_contains', 'numeric_range', 'semantic'].includes(mode)) {
    throw new Error(`Unsupported feature match mode '${mode}'`)
  }
  const weight = policy?.weight ?? 1
  if (!Number.isFinite(weight) || weight <= 0) throw new Error('Feature match weight must be greater than zero')
  const requiredForMatch = policy?.requiredForMatch ?? required
  const missingPolicy = policy?.missingPolicy ?? (requiredForMatch ? 'block' : 'warn')
  if (!['block', 'warn', 'ignore'].includes(missingPolicy)) {
    throw new Error(`Unsupported feature missing policy '${missingPolicy}'`)
  }
  return { mode, requiredForMatch, weight, missingPolicy }
}

function normalizeNodeKey(value: string): string {
  return value.trim().replace(/\s+/g, '_')
}

function requiredText(value: string, label: string): string {
  const text = value.trim()
  if (!text) throw new Error(`${label} is required`)
  return text
}

function optionalText(value?: string): string | undefined {
  const text = value?.trim()
  return text || undefined
}

function positiveNumber(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be greater than zero`)
  return value
}

function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is required`)
  return value
}

function stableJson(value: object): string {
  return JSON.stringify(sortObject(value))
}

function stableValue(value: unknown): string {
  return JSON.stringify(sortObject(value))
}

function sortObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObject)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, sortObject(child)])
  )
}
