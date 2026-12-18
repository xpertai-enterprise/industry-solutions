import { createHash } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IPluginConfigResolver, PLUGIN_CONFIG_RESOLVER_TOKEN } from '@xpert-ai/plugin-sdk'
import { DataSource, IsNull, type ObjectLiteral, Repository, type SelectQueryBuilder } from 'typeorm'
import {
  type BomDocumentIntakePluginConfig,
  type BomDrawingCharacteristicsConfig,
  resolveBomDocumentIntakePluginConfig
} from '../bom-document-intake.config'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../constants'
import { dataXpertRequestHeaders, resolveDataXpertAccessToken } from '../data-xpert-request-headers'
import {
  DrawingAttributeDefinition,
  DrawingAttributeProposal,
  DrawingMaterialCategory,
  DrawingOutputMappingProfile,
  DrawingRegistryAuditEvent,
  DrawingRegistrySyncRun,
  DrawingRegistryVersion,
  type DrawingOutputColumnMapping
} from './drawing-material.entities'
import type {
  DrawingMaterialCategoryCode,
  DrawingRegistryAttributeInput,
  DrawingRegistryRule,
  DrawingRegistrySyncDifference,
  DrawingRegistryValidationIssue,
  DrawingRegistryValidationSummary,
  DrawingRegistryVersionBump,
  DrawingScope
} from './drawing-material.types'
import { repairLegacyLeadWireConnectorColumns } from './drawing-registry.mapping-migrations'
import { DRAWING_CATEGORY_SEEDS, LEAD_WIRE_EXCEL_COLUMNS, SHOCK_RING_EXCEL_COLUMNS } from './drawing-registry.seeds'
import {
  parseDrawingMaterialCategoryPurpose,
  type DrawingMaterialCategoryPurpose
} from './drawing-category-purpose'

const CATEGORY_CODE_PATTERN = /^[a-z][a-z0-9_]*$/
const ATTRIBUTE_CODE_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/
const COMPONENT_TYPE_PATTERN = /^[a-z][a-z0-9_]*$/
const EXTERNAL_CONTEXT_KEYS = new Set(['factory', 'owner', 'createdAt'])

export interface DrawingRegistryTarget {
  code: string
  label: string
  description?: string
  preciseLocation?: string
  imageLookupMethod?: string
  valueType: string
  cardinality: 'single' | 'repeatable'
  componentType?: string
  defaultUnit?: string
  allowedUnits: string[]
  required: boolean
  aliases: string[]
  enumValues?: { code: string; labels: string[] }[]
}

export interface DrawingAttributeResolution {
  status: 'exact' | 'alias' | 'ambiguous' | 'unknown'
  definition?: DrawingAttributeDefinition
  candidates?: DrawingAttributeDefinition[]
}

export interface DrawingRegistryImportBaseline {
  category?: DrawingMaterialCategory
  draft?: DrawingRegistryVersion
  version?: string
  definitions: DrawingAttributeDefinition[]
}

export type DrawingRegistryViewResource =
  | 'categories'
  | 'overview'
  | 'attributes'
  | 'rules'
  | 'versions'
  | 'version_diff'
  | 'mappings'
  | 'sync_runs'
  | 'audit'
  | 'proposals'

export interface DrawingRegistryViewResult {
  items: object[]
  total: number
  page: number
  pageSize: number
  summary: {
    categoryCount: number
    activeCategoryCount: number
    draftCount: number
    pendingProposalCount: number
    syncWarningCount: number
    recentSyncFailureCount: number
    categoryCode?: string
    activeVersion?: string
    draftVersion?: string
    revision?: number
  }
}

interface RegistryPageInput {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  categoryCode?: string
  version?: string
  compareVersion?: string
  target?: string
}

interface RegistryMappingInput {
  name: string
  target: DrawingOutputMappingProfile['target']
  version: string
  templateRange?: string
  columns: DrawingOutputColumnMapping[]
  externalContextFields: string[]
  componentExpansionLimits?: { [componentType: string]: number }
}

export interface OntologyAttribute {
  code: string
  label?: string
  valueType?: DrawingAttributeDefinition['valueType']
  defaultUnit?: string
}

interface OntologySchemaSnapshot {
  snapshotId?: string
  graphVersion?: string
  attributes: OntologyAttribute[]
}

@Injectable()
export class DrawingRegistryService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(DrawingMaterialCategory)
    private readonly categoryRepository: Repository<DrawingMaterialCategory>,
    @InjectRepository(DrawingRegistryVersion)
    private readonly versionRepository: Repository<DrawingRegistryVersion>,
    @InjectRepository(DrawingAttributeDefinition)
    private readonly definitionRepository: Repository<DrawingAttributeDefinition>,
    @InjectRepository(DrawingOutputMappingProfile)
    private readonly mappingRepository: Repository<DrawingOutputMappingProfile>,
    @InjectRepository(DrawingAttributeProposal)
    private readonly proposalRepository: Repository<DrawingAttributeProposal>,
    @InjectRepository(DrawingRegistrySyncRun)
    private readonly syncRunRepository: Repository<DrawingRegistrySyncRun>,
    @InjectRepository(DrawingRegistryAuditEvent)
    private readonly auditRepository: Repository<DrawingRegistryAuditEvent>,
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver
  ) {}

  getConfig(scope: DrawingScope): BomDrawingCharacteristicsConfig {
    const pluginConfig =
      this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(BOM_DOCUMENT_INTAKE_PLUGIN_NAME, {
        organizationId: scope.organizationId,
        defaults: {}
      }) ?? {}
    return resolveBomDocumentIntakePluginConfig(pluginConfig).drawingCharacteristics
  }

  async ensureSeeded(scope: DrawingScope): Promise<void> {
    for (const seed of DRAWING_CATEGORY_SEEDS) {
      let category = await this.categoryRepository.findOne({ where: { ...scopeWhere(scope), code: seed.code } })
      if (!category) {
        category = await this.categoryRepository.save(
          this.categoryRepository.create({
            ...scopeEntity(scope),
            createdById: scope.userId,
            code: seed.code,
            name: seed.name,
            purpose: seed.purpose,
            status: 'active',
            activeVersion: seed.version,
            classificationHints: seed.classificationHints
          })
        )
      } else if (category.purpose !== seed.purpose) {
        category.purpose = seed.purpose
        category = await this.categoryRepository.save(category)
      }

      const seededDefinitions = await this.definitionRepository.find({
        where: { ...scopeWhere(scope), categoryCode: seed.code, version: seed.version }
      })
      const seededByCode = new Map(seededDefinitions.map((definition) => [definition.code, definition]))
      const definitionsToSave = seed.attributes.flatMap((definition) => {
        const existing = seededByCode.get(definition.code)
        if (!existing) {
          return [
            this.definitionRepository.create({
              ...scopeEntity(scope),
              createdById: scope.userId,
              categoryCode: seed.code,
              version: seed.version,
              code: definition.code,
              label: definition.label,
              description: definition.description,
              preciseLocation: definition.preciseLocation,
              imageLookupMethod: definition.imageLookupMethod,
              valueType: definition.valueType,
              cardinality: definition.componentType ? 'repeatable' : 'single',
              componentType: definition.componentType,
              defaultUnit: definition.defaultUnit,
              allowedUnits: definition.defaultUnit ? [definition.defaultUnit] : [],
              required: definition.required ?? false,
              active: true,
              aliases: definition.aliases ?? [],
              enumValues: definition.enumValues,
              rules: definition.rules ?? [],
              origin: 'builtin'
            })
          ]
        }
        let changed = false
        if (!existing.preciseLocation && definition.preciseLocation) {
          existing.preciseLocation = definition.preciseLocation
          changed = true
        }
        if (!existing.imageLookupMethod && definition.imageLookupMethod) {
          existing.imageLookupMethod = definition.imageLookupMethod
          changed = true
        }
        // Historical seed data used `single` for component properties while also
        // retaining componentType. That collapses sleeve[1]/sleeve[2] into one
        // material cell. Component ownership is authoritative for built-in
        // definitions, so repair the shape in place during default reconciliation.
        if (
          existing.origin === 'builtin' &&
          definition.componentType &&
          (existing.cardinality !== 'repeatable' || existing.componentType !== definition.componentType)
        ) {
          existing.cardinality = 'repeatable'
          existing.componentType = definition.componentType
          changed = true
        }
        return changed ? [existing] : []
      })
      if (definitionsToSave.length) {
        await this.definitionRepository.save(
          definitionsToSave
        )
      }
      await this.ensureVersionHeader(scope, category, seed.version, 'active')
      await this.ensureExcelMapping(scope, seed.code, seed.version)
    }

    const categories = await this.categoryRepository.find({ where: scopeWhere(scope) })
    for (const category of categories) {
      const definitions = await this.definitionRepository.find({
        where: { ...scopeWhere(scope), categoryCode: category.code },
        select: { version: true }
      })
      for (const version of [...new Set(definitions.map((item) => item.version))]) {
        await this.ensureVersionHeader(
          scope,
          category,
          version,
          version === category.activeVersion ? 'active' : 'archived'
        )
      }
    }
  }

  async listActiveCategories(
    scope: DrawingScope
  ): Promise<{ code: string; name: string; classificationHints: string[]; activeVersion: string }[]> {
    await this.ensureSeeded(scope)
    const categories = await this.categoryRepository.find({
      where: { ...scopeWhere(scope), status: 'active' },
      order: { code: 'ASC' }
    })
    return categories
      .filter((category): category is DrawingMaterialCategory & { activeVersion: string } =>
        Boolean(category.activeVersion)
      )
      .map((category) => ({
        code: category.code,
        name: category.name,
        classificationHints: category.classificationHints.slice(0, 3),
        activeVersion: category.activeVersion
      }))
  }

  async getCategory(scope: DrawingScope, categoryCode: DrawingMaterialCategoryCode): Promise<DrawingMaterialCategory> {
    await this.ensureSeeded(scope)
    const category = await this.categoryRepository.findOne({
      where: { ...scopeWhere(scope), code: normalizeCategoryCode(categoryCode), status: 'active' }
    })
    if (!category?.activeVersion) throw new Error(`Drawing material category '${categoryCode}' is not active`)
    return category
  }

  async getTargets(
    scope: DrawingScope,
    categoryCode: DrawingMaterialCategoryCode
  ): Promise<{ category: DrawingMaterialCategory; targets: DrawingRegistryTarget[] }> {
    const category = await this.getCategory(scope, categoryCode)
    const definitions = await this.listDefinitions(scope, category.code, requireActiveVersion(category))
    return {
      category,
      targets: definitions.map((definition) => ({
        code: definition.code,
        label: definition.label,
        description: definition.description,
        preciseLocation: definition.preciseLocation,
        imageLookupMethod: definition.imageLookupMethod,
        valueType: definition.valueType,
        cardinality: definition.cardinality,
        componentType: definition.componentType,
        defaultUnit: definition.defaultUnit,
        allowedUnits: definition.allowedUnits,
        required: definition.required,
        aliases: definition.aliases,
        enumValues: definition.enumValues
      }))
    }
  }

  async listDefinitions(
    scope: DrawingScope,
    categoryCode: string,
    version: string
  ): Promise<DrawingAttributeDefinition[]> {
    return this.definitionRepository.find({
      where: { ...scopeWhere(scope), categoryCode, version, active: true },
      order: { code: 'ASC' }
    })
  }

  /**
   * Read the current editable Registry baseline for import planning.
   * The Excel import service uses this public read model and the existing
   * mutation methods below instead of reaching into Registry repositories.
   */
  async getImportBaseline(scope: DrawingScope, categoryCode: string): Promise<DrawingRegistryImportBaseline> {
    await this.ensureSeeded(scope)
    const code = normalizeCategoryCode(categoryCode)
    const category = await this.categoryRepository.findOne({ where: { ...scopeWhere(scope), code } })
    if (!category) return { definitions: [] }
    const draft = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: code, status: 'draft' }
    })
    const version = draft?.version ?? category.activeVersion
    const definitions = version
      ? await this.definitionRepository.find({
          where: { ...scopeWhere(scope), categoryCode: code, version },
          order: { code: 'ASC' }
        })
      : []
    return { category, draft: draft ?? undefined, version, definitions }
  }

  validateAttributeInput(input: DrawingRegistryAttributeInput): void {
    validateAttributeShape(input)
    normalizeEnumValues(input.enumValues)
  }

  async resolveAttribute(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    rawName: string,
    explicitCode?: string,
    componentPath?: string
  ): Promise<DrawingAttributeResolution> {
    const definitions = await this.listDefinitions(scope, categoryCode, version)
    if (explicitCode) {
      const exact = definitions.find((definition) => definition.code === explicitCode)
      if (exact && componentMatches(exact, componentPath)) return { status: 'exact', definition: exact }
    }
    const normalized = normalizeAlias(rawName)
    const candidates = definitions.filter(
      (definition) =>
        componentMatches(definition, componentPath) &&
        [definition.label, definition.code, ...definition.aliases].some((alias) => normalizeAlias(alias) === normalized)
    )
    if (candidates.length === 1) return { status: 'alias', definition: candidates[0] }
    if (candidates.length > 1) return { status: 'ambiguous', candidates }
    return { status: 'unknown' }
  }

  async createCategory(
    scope: DrawingScope,
    input: {
      code: string
      name: string
      description?: string
      purpose?: DrawingMaterialCategoryPurpose
      classificationHints: string[]
      ontologyResourceId?: string
    }
  ): Promise<{ category: DrawingMaterialCategory; draft: DrawingRegistryVersion }> {
    const code = normalizeCategoryCode(input.code)
    const existing = await this.categoryRepository.findOne({ where: { ...scopeWhere(scope), code } })
    if (existing) throw new Error(`Drawing material category '${code}' already exists`)
    return this.dataSource.transaction(async (manager) => {
      const category = await manager.getRepository(DrawingMaterialCategory).save(
        manager.getRepository(DrawingMaterialCategory).create({
          ...scopeEntity(scope),
          createdById: scope.userId,
          code,
          name: requireText(input.name, 'name'),
          description: optionalText(input.description),
          purpose: parseDrawingMaterialCategoryPurpose(input.purpose),
          status: 'inactive',
          classificationHints: cleanStrings(input.classificationHints),
          ontologyResourceId: optionalText(input.ontologyResourceId)
        })
      )
      const draft = await manager.getRepository(DrawingRegistryVersion).save(
        manager.getRepository(DrawingRegistryVersion).create({
          ...scopeEntity(scope),
          createdById: scope.userId,
          categoryCode: code,
          version: '0.1.0',
          status: 'draft',
          revision: 1,
          classificationHints: category.classificationHints,
          requiredBump: 'minor'
        })
      )
      await this.saveAudit(manager.getRepository(DrawingRegistryAuditEvent), scope, code, 'category.created', {
        version: draft.version,
        subjectType: 'category',
        subjectId: category.id
      })
      return { category, draft }
    })
  }

  async updateCategory(
    scope: DrawingScope,
    categoryCode: string,
    input: {
      name?: string
      description?: string
      purpose?: DrawingMaterialCategoryPurpose
      status?: 'active' | 'inactive'
      classificationHints?: string[]
      ontologyResourceId?: string
    }
  ): Promise<DrawingMaterialCategory> {
    const category = await this.findCategory(scope, categoryCode)
    if (input.status === 'active' && !category.activeVersion)
      throw new Error('Publish a registry version before activating the category')
    if (input.name !== undefined) category.name = requireText(input.name, 'name')
    if (input.description !== undefined) category.description = optionalText(input.description)
    if (input.purpose !== undefined) category.purpose = parseDrawingMaterialCategoryPurpose(input.purpose)
    if (input.status) category.status = input.status
    if (input.classificationHints) category.classificationHints = cleanStrings(input.classificationHints)
    if (input.ontologyResourceId !== undefined) category.ontologyResourceId = optionalText(input.ontologyResourceId)
    const saved = await this.categoryRepository.save(category)
    await this.audit(scope, category.code, 'category.updated', { subjectType: 'category', subjectId: category.id })
    return saved
  }

  async createDraft(
    scope: DrawingScope,
    categoryCode: string,
    requestedVersion?: string
  ): Promise<DrawingRegistryVersion> {
    const category = await this.findCategory(scope, categoryCode)
    const existing = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: category.code, status: 'draft' }
    })
    if (existing) return existing
    const version =
      requestedVersion?.trim() || (category.activeVersion ? nextMinorVersion(category.activeVersion) : '0.1.0')
    assertSemver(version)
    const duplicate = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: category.code, version }
    })
    if (duplicate) throw new Error(`Registry version '${version}' already exists`)
    return this.dataSource.transaction(async (manager) => {
      const draft = await manager.getRepository(DrawingRegistryVersion).save(
        manager.getRepository(DrawingRegistryVersion).create({
          ...scopeEntity(scope),
          createdById: scope.userId,
          categoryCode: category.code,
          version,
          status: 'draft',
          baseVersion: category.activeVersion,
          revision: 1,
          classificationHints: category.classificationHints,
          requiredBump: category.activeVersion ? 'patch' : 'minor'
        })
      )
      if (category.activeVersion) {
        const current = await manager.getRepository(DrawingAttributeDefinition).find({
          where: { ...scopeWhere(scope), categoryCode: category.code, version: category.activeVersion }
        })
        await manager.getRepository(DrawingAttributeDefinition).save(
          current.map((definition) =>
            manager.getRepository(DrawingAttributeDefinition).create({
              ...scopeEntity(scope),
              createdById: scope.userId,
              categoryCode: category.code,
              version,
              code: definition.code,
              label: definition.label,
              description: definition.description,
              preciseLocation: definition.preciseLocation,
              imageLookupMethod: definition.imageLookupMethod,
              valueType: definition.valueType,
              cardinality: definition.cardinality,
              componentType: definition.componentType,
              defaultUnit: definition.defaultUnit,
              allowedUnits: definition.allowedUnits,
              required: definition.required,
              active: definition.active,
              aliases: definition.aliases,
              enumValues: definition.enumValues,
              rules: definition.rules,
              origin: definition.origin,
              ontologyPropertyCode: definition.ontologyPropertyCode
            })
          )
        )
      }
      await this.saveAudit(
        manager.getRepository(DrawingRegistryAuditEvent),
        scope,
        category.code,
        'version.draft_created',
        {
          version,
          subjectType: 'version',
          subjectId: draft.id
        }
      )
      return draft
    })
  }

  async updateDraftClassificationHints(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    expectedRevision: number,
    classificationHints: string[]
  ): Promise<DrawingRegistryVersion> {
    const draft = await this.requireDraft(scope, categoryCode, version, expectedRevision)
    const normalized = cleanStrings(classificationHints)
    if (JSON.stringify(draft.classificationHints) === JSON.stringify(normalized)) return draft
    draft.classificationHints = normalized
    draft.revision += 1
    draft.validationSummary = undefined
    const saved = await this.versionRepository.save(draft)
    await this.audit(scope, draft.categoryCode, 'version.draft_metadata_updated', {
      version: draft.version,
      subjectType: 'version',
      subjectId: draft.id,
      details: { classificationHints: normalized }
    })
    return saved
  }

  async discardDraft(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    expectedRevision: number
  ): Promise<{ categoryCode: string; version: string }> {
    const draft = await this.requireDraft(scope, categoryCode, version, expectedRevision)
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(DrawingAttributeDefinition).delete({
        ...scopeWhere(scope),
        categoryCode: draft.categoryCode,
        version: draft.version
      })
      await manager.getRepository(DrawingRegistryVersion).delete({ ...scopeWhere(scope), id: draft.id })
      await this.saveAudit(
        manager.getRepository(DrawingRegistryAuditEvent),
        scope,
        draft.categoryCode,
        'version.draft_discarded',
        {
          version: draft.version,
          subjectType: 'version',
          subjectId: draft.id
        }
      )
    })
    return { categoryCode: draft.categoryCode, version: draft.version }
  }

  async upsertAttribute(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    expectedRevision: number,
    input: DrawingRegistryAttributeInput
  ): Promise<{ definition: DrawingAttributeDefinition; revision: number }> {
    const draft = await this.requireDraft(scope, categoryCode, version, expectedRevision)
    validateAttributeShape(input)
    let definition = input.id
      ? await this.definitionRepository.findOne({
          where: { ...scopeWhere(scope), id: input.id, categoryCode: draft.categoryCode, version: draft.version }
        })
      : await this.definitionRepository.findOne({
          where: { ...scopeWhere(scope), categoryCode: draft.categoryCode, version: draft.version, code: input.code }
        })
    if (input.id && !definition) throw new Error('Draft attribute was not found')
    if (definition && definition.code !== input.code) {
      const baseHasCode = draft.baseVersion
        ? await this.definitionRepository.exist({
            where: {
              ...scopeWhere(scope),
              categoryCode: draft.categoryCode,
              version: draft.baseVersion,
              code: definition.code
            }
          })
        : false
      if (baseHasCode) throw new Error('Published attribute codes are immutable')
    }
    const duplicate = await this.definitionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: draft.categoryCode, version: draft.version, code: input.code }
    })
    if (duplicate && duplicate.id !== definition?.id)
      throw new Error(`Attribute '${input.code}' already exists in the draft`)
    definition = this.definitionRepository.create({
      ...(definition ?? {}),
      ...scopeEntity(scope),
      createdById: definition?.createdById ?? scope.userId,
      categoryCode: draft.categoryCode,
      version: draft.version,
      code: input.code,
      label: requireText(input.label, 'label'),
      description: optionalText(input.description),
      preciseLocation: optionalText(input.preciseLocation),
      imageLookupMethod: optionalText(input.imageLookupMethod),
      valueType: input.valueType,
      cardinality: input.cardinality,
      componentType: input.cardinality === 'repeatable' ? input.componentType : undefined,
      defaultUnit: optionalText(input.defaultUnit),
      allowedUnits: cleanStrings(input.allowedUnits),
      required: input.required,
      active: input.active,
      aliases: cleanStrings(input.aliases),
      enumValues: normalizeEnumValues(input.enumValues),
      rules: input.rules,
      origin: definition?.origin ?? input.origin ?? 'local',
      ontologyPropertyCode: optionalText(input.ontologyPropertyCode)
    })
    const saved = await this.definitionRepository.save(definition)
    draft.revision += 1
    draft.validationSummary = undefined
    await this.versionRepository.save(draft)
    await this.audit(scope, draft.categoryCode, 'attribute.upserted', {
      version: draft.version,
      subjectType: 'attribute',
      subjectId: saved.id,
      details: { attributeCode: saved.code }
    })
    return { definition: saved, revision: draft.revision }
  }

  async deprecateAttribute(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    expectedRevision: number,
    attributeId: string
  ): Promise<{ definition: DrawingAttributeDefinition; revision: number }> {
    const draft = await this.requireDraft(scope, categoryCode, version, expectedRevision)
    const definition = await this.definitionRepository.findOne({
      where: { ...scopeWhere(scope), id: attributeId, categoryCode: draft.categoryCode, version: draft.version }
    })
    if (!definition) throw new Error('Draft attribute was not found')
    definition.active = false
    const saved = await this.definitionRepository.save(definition)
    draft.revision += 1
    draft.validationSummary = undefined
    await this.versionRepository.save(draft)
    await this.audit(scope, draft.categoryCode, 'attribute.deprecated', {
      version: draft.version,
      subjectType: 'attribute',
      subjectId: saved.id,
      details: { attributeCode: saved.code }
    })
    return { definition: saved, revision: draft.revision }
  }

  async deleteAttribute(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    expectedRevision: number,
    attributeId: string
  ): Promise<{ attributeId: string; attributeCode: string; revision: number }> {
    const draft = await this.requireDraft(scope, categoryCode, version, expectedRevision)
    const definition = await this.definitionRepository.findOne({
      where: { ...scopeWhere(scope), id: attributeId, categoryCode: draft.categoryCode, version: draft.version }
    })
    if (!definition) throw new Error('Draft attribute was not found')
    const attributeCode = definition.code
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(DrawingAttributeDefinition).delete({
        ...scopeWhere(scope),
        id: attributeId,
        categoryCode: draft.categoryCode,
        version: draft.version
      })
      const versionRepository = manager.getRepository(DrawingRegistryVersion)
      const currentDraft = await versionRepository.findOne({ where: { ...scopeWhere(scope), id: draft.id } })
      if (!currentDraft) throw new Error('Registry draft was not found or is no longer editable')
      currentDraft.revision += 1
      currentDraft.validationSummary = undefined
      await versionRepository.save(currentDraft)
      draft.revision = currentDraft.revision
      draft.validationSummary = undefined
      await this.saveAudit(
        manager.getRepository(DrawingRegistryAuditEvent),
        scope,
        draft.categoryCode,
        'attribute.deleted',
        {
          version: draft.version,
          subjectType: 'attribute',
          subjectId: attributeId,
          details: { attributeCode }
        }
      )
    })
    return { attributeId, attributeCode, revision: draft.revision }
  }

  async validateDraft(
    scope: DrawingScope,
    categoryCode: string,
    version: string
  ): Promise<DrawingRegistryValidationSummary> {
    const draft = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: normalizeCategoryCode(categoryCode), version, status: 'draft' }
    })
    if (!draft) throw new Error('Registry draft was not found')
    const definitions = await this.definitionRepository.find({
      where: { ...scopeWhere(scope), categoryCode: draft.categoryCode, version: draft.version },
      order: { code: 'ASC' }
    })
    const baseDefinitions = draft.baseVersion
      ? await this.definitionRepository.find({
          where: { ...scopeWhere(scope), categoryCode: draft.categoryCode, version: draft.baseVersion }
        })
      : []
    const mappings = await this.mappingRepository.find({
      where: { ...scopeWhere(scope), categoryCode: draft.categoryCode, status: 'active' }
    })
    const issues = validateDefinitions(definitions, mappings)
    const requiredBump = computeRequiredBump(baseDefinitions, definitions)
    const summary: DrawingRegistryValidationSummary = {
      valid: !issues.some((issue) => issue.severity === 'error'),
      errors: issues.filter((issue) => issue.severity === 'error').length,
      warnings: issues.filter((issue) => issue.severity === 'warning').length,
      issues,
      requiredBump
    }
    draft.requiredBump = requiredBump
    draft.validationSummary = summary
    await this.versionRepository.save(draft)
    return summary
  }

  async publishDraft(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    expectedRevision: number,
    changeSummary: string
  ): Promise<{ category: DrawingMaterialCategory; version: DrawingRegistryVersion }> {
    const draft = await this.requireDraft(scope, categoryCode, version, expectedRevision)
    const validation = await this.validateDraft(scope, draft.categoryCode, draft.version)
    if (!validation.valid) throw new Error(`Registry draft has ${validation.errors} validation error(s)`)
    if (draft.baseVersion && !versionBumpSatisfies(draft.baseVersion, draft.version, validation.requiredBump)) {
      throw new Error(`Version '${draft.version}' does not satisfy required ${validation.requiredBump} bump`)
    }
    const definitions = await this.definitionRepository.find({
      where: { ...scopeWhere(scope), categoryCode: draft.categoryCode, version: draft.version },
      order: { code: 'ASC' }
    })
    if (!definitions.some((definition) => definition.active))
      throw new Error('A registry version requires at least one active attribute')
    const contentHash = hashDefinitions(definitions)
    return this.dataSource.transaction(async (manager) => {
      const versionRepository = manager.getRepository(DrawingRegistryVersion)
      const categoryRepository = manager.getRepository(DrawingMaterialCategory)
      const proposalRepository = manager.getRepository(DrawingAttributeProposal)
      const category = await categoryRepository.findOne({
        where: { ...scopeWhere(scope), code: draft.categoryCode }
      })
      if (!category) throw new Error('Drawing material category was not found')
      const current = await versionRepository.findOne({
        where: { ...scopeWhere(scope), categoryCode: draft.categoryCode, status: 'active' }
      })
      if (current) {
        current.status = 'archived'
        await versionRepository.save(current)
      }
      draft.status = 'active'
      draft.changeSummary = requireText(changeSummary, 'changeSummary')
      draft.requiredBump = validation.requiredBump
      draft.validationSummary = validation
      draft.contentHash = contentHash
      draft.publishedById = scope.userId
      draft.publishedAt = new Date()
      draft.ontologyResourceId = category.ontologyResourceId
      draft.ontologySnapshotId = category.ontologySnapshotId
      draft.ontologyGraphVersion = category.ontologyGraphVersion
      await versionRepository.save(draft)
      category.activeVersion = draft.version
      category.classificationHints = draft.classificationHints
      category.status = 'active'
      await categoryRepository.save(category)
      const linked = await proposalRepository.find({
        where: {
          ...scopeWhere(scope),
          categoryCode: draft.categoryCode,
          linkedDraftVersion: draft.version,
          status: 'approved'
        }
      })
      if (linked.length) {
        linked.forEach((proposal) => (proposal.status = 'published'))
        await proposalRepository.save(linked)
      }
      await this.saveAudit(
        manager.getRepository(DrawingRegistryAuditEvent),
        scope,
        draft.categoryCode,
        'version.published',
        {
          version: draft.version,
          subjectType: 'version',
          subjectId: draft.id,
          details: { requiredBump: validation.requiredBump, contentHash }
        }
      )
      return { category, version: draft }
    })
  }

  async activateVersion(scope: DrawingScope, categoryCode: string, version: string): Promise<DrawingMaterialCategory> {
    const code = normalizeCategoryCode(categoryCode)
    const draft = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: code, status: 'draft' }
    })
    if (draft) throw new Error('Publish or discard the current draft before activating a historical version')
    const selected = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: code, version }
    })
    if (!selected || selected.status === 'draft') throw new Error(`Registry version '${version}' is not published`)
    return this.dataSource.transaction(async (manager) => {
      const versionRepository = manager.getRepository(DrawingRegistryVersion)
      const categoryRepository = manager.getRepository(DrawingMaterialCategory)
      const current = await versionRepository.findOne({
        where: { ...scopeWhere(scope), categoryCode: code, status: 'active' }
      })
      if (current && current.id !== selected.id) {
        current.status = 'archived'
        await versionRepository.save(current)
      }
      selected.status = 'active'
      await versionRepository.save(selected)
      const category = await categoryRepository.findOne({ where: { ...scopeWhere(scope), code } })
      if (!category) throw new Error('Drawing material category was not found')
      category.activeVersion = selected.version
      category.classificationHints = selected.classificationHints
      category.status = 'active'
      await categoryRepository.save(category)
      await this.saveAudit(manager.getRepository(DrawingRegistryAuditEvent), scope, code, 'version.activated', {
        version: selected.version,
        subjectType: 'version',
        subjectId: selected.id
      })
      return category
    })
  }

  async createDrawingProposal(
    scope: DrawingScope,
    input: {
      categoryCode: string
      candidateCode: string
      candidateLabel: string
      documentId?: string
      runId?: string
      evidenceText?: string
      rawValue?: string
    }
  ): Promise<DrawingAttributeProposal> {
    const categoryCode = normalizeCategoryCode(input.categoryCode)
    const candidateCode = normalizeAttributeCode(input.candidateCode)
    const existing = await this.proposalRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode, candidateCode, source: 'drawing_discovery', status: 'draft' }
    })
    if (existing) return existing
    return this.proposalRepository.save(
      this.proposalRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        categoryCode,
        candidateCode,
        candidateLabel: input.candidateLabel,
        source: 'drawing_discovery',
        status: 'draft',
        sourceDocumentId: input.documentId,
        sourceRunId: input.runId,
        sampleEvidenceText: input.evidenceText,
        sampleRawValue: input.rawValue
      })
    )
  }

  async reviewProposal(
    scope: DrawingScope,
    proposalId: string,
    status: 'approved' | 'rejected',
    comment?: string
  ): Promise<DrawingAttributeProposal> {
    const proposal = await this.proposalRepository.findOne({ where: { ...scopeWhere(scope), id: proposalId } })
    if (!proposal) throw new Error('Drawing attribute proposal was not found')
    if (status === 'approved') {
      const draft = await this.createDraft(scope, proposal.categoryCode)
      const existing = await this.definitionRepository.findOne({
        where: {
          ...scopeWhere(scope),
          categoryCode: proposal.categoryCode,
          version: draft.version,
          code: proposal.candidateCode
        }
      })
      if (!existing) {
        await this.definitionRepository.save(
          this.definitionRepository.create({
            ...scopeEntity(scope),
            createdById: scope.userId,
            categoryCode: proposal.categoryCode,
            version: draft.version,
            code: proposal.candidateCode,
            label: proposal.candidateLabel,
            valueType: proposal.proposedDefinition?.valueType ?? 'string',
            cardinality: 'single',
            allowedUnits: proposal.proposedDefinition?.defaultUnit ? [proposal.proposedDefinition.defaultUnit] : [],
            defaultUnit: proposal.proposedDefinition?.defaultUnit,
            required: false,
            active: true,
            aliases: proposal.proposedDefinition?.aliases ?? [],
            enumValues: proposal.proposedDefinition?.enumValues,
            rules: proposal.proposedDefinition?.rules ?? [],
            origin: proposal.source === 'external_schema' ? 'data_xpert' : 'local',
            ontologyPropertyCode: proposal.source === 'external_schema' ? proposal.candidateCode : undefined
          })
        )
        draft.revision += 1
        await this.versionRepository.save(draft)
      }
      proposal.linkedDraftVersion = draft.version
      proposal.linkedAttributeCode = proposal.candidateCode
    }
    proposal.status = status
    proposal.reviewedById = scope.userId
    proposal.reviewedAt = new Date()
    proposal.reviewComment = comment
    const saved = await this.proposalRepository.save(proposal)
    await this.audit(scope, proposal.categoryCode, `proposal.${status}`, {
      version: proposal.linkedDraftVersion,
      subjectType: 'proposal',
      subjectId: proposal.id
    })
    return saved
  }

  async mergeProposal(
    scope: DrawingScope,
    proposalId: string,
    attributeCode: string,
    comment?: string
  ): Promise<DrawingAttributeProposal> {
    const proposal = await this.proposalRepository.findOne({ where: { ...scopeWhere(scope), id: proposalId } })
    if (!proposal) throw new Error('Drawing attribute proposal was not found')
    const category = await this.findCategory(scope, proposal.categoryCode)
    if (!category.activeVersion) throw new Error('The category has no active version to merge into')
    const exists = await this.definitionRepository.exist({
      where: { ...scopeWhere(scope), categoryCode: category.code, version: category.activeVersion, code: attributeCode }
    })
    if (!exists) throw new Error(`Attribute '${attributeCode}' does not exist in the active version`)
    proposal.status = 'merged'
    proposal.linkedAttributeCode = attributeCode
    proposal.reviewedById = scope.userId
    proposal.reviewedAt = new Date()
    proposal.reviewComment = comment
    const saved = await this.proposalRepository.save(proposal)
    await this.audit(scope, proposal.categoryCode, 'proposal.merged', {
      subjectType: 'proposal',
      subjectId: proposal.id,
      details: { attributeCode }
    })
    return saved
  }

  /** Compatibility surface: enrich the approved proposal in its draft; publishing happens at draft level. */
  async publishProposal(
    scope: DrawingScope,
    proposalId: string,
    definition: {
      valueType: DrawingAttributeDefinition['valueType']
      defaultUnit?: string
      aliases: string[]
      enumValues?: { code: string; labels: string[] }[]
      rules: DrawingAttributeDefinition['rules']
    }
  ): Promise<{ proposal: DrawingAttributeProposal; category: DrawingMaterialCategory; version: string }> {
    let proposal = await this.proposalRepository.findOne({ where: { ...scopeWhere(scope), id: proposalId } })
    if (!proposal) throw new Error('Drawing attribute proposal was not found')
    proposal.proposedDefinition = definition
    await this.proposalRepository.save(proposal)
    if (proposal.status !== 'approved') proposal = await this.reviewProposal(scope, proposalId, 'approved')
    const draft = await this.createDraft(scope, proposal.categoryCode)
    const current = await this.definitionRepository.findOne({
      where: {
        ...scopeWhere(scope),
        categoryCode: proposal.categoryCode,
        version: draft.version,
        code: proposal.candidateCode
      }
    })
    if (!current) throw new Error('Approved proposal draft attribute was not found')
    await this.upsertAttribute(scope, proposal.categoryCode, draft.version, draft.revision, {
      id: current.id,
      code: current.code,
      label: current.label,
      description: current.description,
      preciseLocation: current.preciseLocation,
      imageLookupMethod: current.imageLookupMethod,
      valueType: definition.valueType,
      cardinality: current.cardinality,
      componentType: current.componentType,
      defaultUnit: definition.defaultUnit,
      allowedUnits: definition.defaultUnit ? [definition.defaultUnit] : [],
      required: current.required,
      active: current.active,
      aliases: definition.aliases,
      enumValues: definition.enumValues,
      rules: definition.rules,
      origin: current.origin,
      ontologyPropertyCode: current.ontologyPropertyCode
    })
    const category = await this.findCategory(scope, proposal.categoryCode)
    return { proposal, category, version: draft.version }
  }

  async previewOntologySync(scope: DrawingScope, categoryCode: string): Promise<DrawingRegistrySyncRun> {
    const category = await this.findCategory(scope, categoryCode)
    const resourceId = this.getConfig(scope).ontologyResourceId ?? category.ontologyResourceId
    if (!resourceId) throw new Error('drawingCharacteristics.ontologyResourceId is not configured')
    try {
      const remote = await this.fetchOntologySchema(scope, resourceId)
      const local = category.activeVersion
        ? await this.listDefinitions(scope, category.code, category.activeVersion)
        : []
      const differences = buildOntologyDifferences(local, remote.attributes)
      return this.syncRunRepository.save(
        this.syncRunRepository.create({
          ...scopeEntity(scope),
          createdById: scope.userId,
          categoryCode: category.code,
          status: 'previewed',
          resourceId,
          snapshotId: remote.snapshotId,
          graphVersion: remote.graphVersion,
          localVersion: category.activeVersion,
          differences,
          summary: summarizeDifferences(differences),
          warnings: differences
            .filter((item) => item.type === 'local_missing')
            .map((item) => `Remote schema does not contain local attribute '${item.attributeCode}'.`)
        })
      )
    } catch (error) {
      await this.syncRunRepository.save(
        this.syncRunRepository.create({
          ...scopeEntity(scope),
          createdById: scope.userId,
          categoryCode: category.code,
          status: 'failed',
          resourceId,
          differences: [],
          summary: emptySyncSummary(),
          warnings: [],
          errorMessage: safeError(error)
        })
      )
      throw error
    }
  }

  async applyOntologySync(
    scope: DrawingScope,
    syncRunId: string
  ): Promise<{ run: DrawingRegistrySyncRun; proposalCount: number; warnings: string[] }> {
    const run = await this.syncRunRepository.findOne({ where: { ...scopeWhere(scope), id: syncRunId } })
    if (!run) throw new Error('Drawing registry sync preview was not found')
    if (run.status === 'applied')
      return { run, proposalCount: run.summary.remoteNew + run.summary.metadataConflict, warnings: run.warnings }
    if (run.status !== 'previewed') throw new Error('Only a successful sync preview can be applied')
    const latest = await this.fetchOntologySchema(scope, run.resourceId)
    if (
      (run.snapshotId && latest.snapshotId !== run.snapshotId) ||
      (run.graphVersion && latest.graphVersion !== run.graphVersion)
    ) {
      throw new Error('Ontology snapshot changed after preview; create a new preview before applying')
    }
    const category = await this.findCategory(scope, run.categoryCode)
    let proposalCount = 0
    await this.dataSource.transaction(async (manager) => {
      const proposalRepository = manager.getRepository(DrawingAttributeProposal)
      for (const difference of run.differences) {
        if (difference.type !== 'remote_new' && difference.type !== 'metadata_conflict') continue
        const existing = await proposalRepository.findOne({
          where: {
            ...scopeWhere(scope),
            categoryCode: run.categoryCode,
            candidateCode: difference.attributeCode,
            source: 'external_schema',
            status: 'draft'
          }
        })
        if (existing) continue
        await proposalRepository.save(
          proposalRepository.create({
            ...scopeEntity(scope),
            createdById: scope.userId,
            categoryCode: run.categoryCode,
            candidateCode: difference.attributeCode,
            candidateLabel: difference.remote?.label ?? difference.attributeCode,
            source: 'external_schema',
            status: 'draft',
            proposedDefinition: {
              valueType: difference.remote?.valueType,
              defaultUnit: difference.remote?.defaultUnit
            }
          })
        )
        proposalCount += 1
      }
      category.ontologyResourceId = run.resourceId
      category.ontologySnapshotId = run.snapshotId
      category.ontologyGraphVersion = run.graphVersion
      category.ontologySyncedAt = new Date()
      category.syncWarnings = run.warnings
      await manager.getRepository(DrawingMaterialCategory).save(category)
      run.status = 'applied'
      run.appliedById = scope.userId
      run.appliedAt = new Date()
      await manager.getRepository(DrawingRegistrySyncRun).save(run)
      await this.saveAudit(manager.getRepository(DrawingRegistryAuditEvent), scope, run.categoryCode, 'sync.applied', {
        version: run.localVersion,
        subjectType: 'sync',
        subjectId: run.id,
        details: { proposalCount, warningCount: run.warnings.length }
      })
    })
    return { run, proposalCount, warnings: run.warnings }
  }

  async syncOntology(
    scope: DrawingScope,
    categoryCode: string
  ): Promise<{
    resourceId?: string
    snapshotId?: string
    graphVersion?: string
    proposalCount: number
    warnings: string[]
  }> {
    const preview = await this.previewOntologySync(scope, categoryCode)
    const applied = await this.applyOntologySync(scope, requireId(preview.id, 'sync run'))
    return {
      resourceId: preview.resourceId,
      snapshotId: preview.snapshotId,
      graphVersion: preview.graphVersion,
      proposalCount: applied.proposalCount,
      warnings: applied.warnings
    }
  }

  async saveMappingDraft(
    scope: DrawingScope,
    categoryCode: string,
    expectedRevision: number | undefined,
    input: RegistryMappingInput
  ): Promise<DrawingOutputMappingProfile> {
    const category = await this.findCategory(scope, categoryCode)
    let mapping = await this.mappingRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: category.code, target: input.target, status: 'draft' }
    })
    if (mapping && expectedRevision !== undefined && mapping.revision !== expectedRevision) {
      throw new Error('Output mapping changed since it was loaded; refresh before saving')
    }
    if (!mapping) {
      const active = await this.mappingRepository.findOne({
        where: { ...scopeWhere(scope), categoryCode: category.code, target: input.target, status: 'active' }
      })
      mapping = this.mappingRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        categoryCode: category.code,
        target: input.target,
        status: 'draft',
        active: false,
        revision: 1,
        registryVersion: category.activeVersion,
        name: input.name,
        version: input.version,
        templateRange: active?.templateRange,
        columns: active?.columns ?? [],
        externalContextFields: active?.externalContextFields ?? [],
        componentExpansionLimits: active?.componentExpansionLimits
      })
    } else {
      mapping.revision += 1
    }
    mapping.name = requireText(input.name, 'mapping name')
    mapping.version = requireText(input.version, 'mapping version')
    mapping.templateRange = optionalText(input.templateRange)
    mapping.columns = input.columns
    mapping.externalContextFields = cleanStrings(input.externalContextFields)
    mapping.componentExpansionLimits = input.componentExpansionLimits
    const saved = await this.mappingRepository.save(mapping)
    await this.audit(scope, category.code, 'mapping.draft_saved', {
      version: saved.version,
      subjectType: 'mapping',
      subjectId: saved.id
    })
    return saved
  }

  async validateMapping(scope: DrawingScope, mappingId: string): Promise<DrawingRegistryValidationIssue[]> {
    const mapping = await this.mappingRepository.findOne({ where: { ...scopeWhere(scope), id: mappingId } })
    if (!mapping) throw new Error('Output mapping was not found')
    const category = await this.findCategory(scope, mapping.categoryCode)
    const version = mapping.registryVersion ?? category.activeVersion
    if (!version)
      return [
        { severity: 'error', code: 'missing_registry_version', message: 'Mapping has no registry version', mappingId }
      ]
    const definitions = await this.definitionRepository.find({
      where: { ...scopeWhere(scope), categoryCode: category.code, version }
    })
    return validateMappingProfile(mapping, definitions)
  }

  async activateMapping(
    scope: DrawingScope,
    mappingId: string,
    expectedRevision: number
  ): Promise<DrawingOutputMappingProfile> {
    const mapping = await this.mappingRepository.findOne({
      where: { ...scopeWhere(scope), id: mappingId, status: 'draft' }
    })
    if (!mapping) throw new Error('Output mapping draft was not found')
    if (mapping.revision !== expectedRevision)
      throw new Error('Output mapping changed since it was loaded; refresh before activating')
    const issues = await this.validateMapping(scope, mappingId)
    if (issues.some((issue) => issue.severity === 'error')) throw new Error('Output mapping has validation errors')
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(DrawingOutputMappingProfile)
      const active = await repository.findOne({
        where: { ...scopeWhere(scope), categoryCode: mapping.categoryCode, target: mapping.target, status: 'active' }
      })
      if (active) {
        active.status = 'archived'
        active.active = false
        await repository.save(active)
      }
      mapping.status = 'active'
      mapping.active = true
      await repository.save(mapping)
      await this.saveAudit(
        manager.getRepository(DrawingRegistryAuditEvent),
        scope,
        mapping.categoryCode,
        'mapping.activated',
        {
          version: mapping.version,
          subjectType: 'mapping',
          subjectId: mapping.id
        }
      )
      return mapping
    })
  }

  async getExcelMapping(scope: DrawingScope, categoryCode: string): Promise<DrawingOutputMappingProfile> {
    await this.ensureSeeded(scope)
    const profile = await this.mappingRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode, target: 'excel', status: 'active' }
    })
    if (!profile) throw new Error(`No active Excel mapping for category '${categoryCode}'`)
    return profile
  }

  async queryView(
    scope: DrawingScope,
    resource: DrawingRegistryViewResource,
    input: RegistryPageInput
  ): Promise<DrawingRegistryViewResult> {
    await this.ensureSeeded(scope)
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25))
    const skip = (page - 1) * pageSize
    const summary = await this.registrySummary(scope, input.categoryCode)
    if (resource === 'categories') {
      const qb = this.categoryRepository.createQueryBuilder('category')
      applyScope(qb, 'category', scope)
      if (input.status) qb.andWhere('category.status = :status', { status: input.status })
      if (input.search)
        qb.andWhere('(category.code ILIKE :search OR category.name ILIKE :search)', { search: `%${input.search}%` })
      const [categories, total] = await qb.orderBy('category.code', 'ASC').skip(skip).take(pageSize).getManyAndCount()
      const items = await Promise.all(categories.map((category) => this.categoryViewItem(scope, category)))
      return { items, total, page, pageSize, summary }
    }
    const categoryCode = normalizeCategoryCode(requireText(input.categoryCode, 'categoryCode'))
    const category = await this.findCategory(scope, categoryCode)
    const draft = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode, status: 'draft' }
    })
    summary.categoryCode = categoryCode
    summary.activeVersion = category.activeVersion
    summary.draftVersion = draft?.version
    summary.revision = draft?.revision
    if (resource === 'overview')
      return { items: [await this.categoryViewItem(scope, category)], total: 1, page, pageSize, summary }
    if (resource === 'attributes') {
      const version = input.version ?? draft?.version ?? category.activeVersion
      if (!version) return { items: [], total: 0, page, pageSize, summary }
      const qb = this.definitionRepository.createQueryBuilder('definition')
      applyScope(qb, 'definition', scope)
      qb.andWhere('definition.categoryCode = :categoryCode AND definition.version = :version', {
        categoryCode,
        version
      })
      if (input.status === 'active') qb.andWhere('definition.active = true')
      if (input.status === 'deprecated') qb.andWhere('definition.active = false')
      if (input.search)
        qb.andWhere('(definition.code ILIKE :search OR definition.label ILIKE :search)', {
          search: `%${input.search}%`
        })
      const [items, total] = await qb.orderBy('definition.code', 'ASC').skip(skip).take(pageSize).getManyAndCount()
      return { items, total, page, pageSize, summary }
    }
    if (resource === 'rules') {
      const version = input.version ?? draft?.version ?? category.activeVersion
      const definitions = version
        ? await this.definitionRepository.find({ where: { ...scopeWhere(scope), categoryCode, version } })
        : []
      const rules = definitions.flatMap((definition) =>
        definition.rules.map((rule, index) => ({
          id: `${definition.id ?? definition.code}:${index}`,
          attributeId: definition.id,
          attributeCode: definition.code,
          index,
          type: rule.type,
          rule
        }))
      )
      return paginateObjects(rules, page, pageSize, summary)
    }
    if (resource === 'versions') {
      const [items, total] = await this.versionRepository.findAndCount({
        where: { ...scopeWhere(scope), categoryCode },
        order: { createdAt: 'DESC' },
        skip,
        take: pageSize
      })
      return { items, total, page, pageSize, summary }
    }
    if (resource === 'version_diff') {
      const leftVersion = requireText(input.version, 'version')
      const rightVersion = requireText(input.compareVersion, 'compareVersion')
      const [left, right] = await Promise.all([
        this.definitionRepository.find({ where: { ...scopeWhere(scope), categoryCode, version: leftVersion } }),
        this.definitionRepository.find({ where: { ...scopeWhere(scope), categoryCode, version: rightVersion } })
      ])
      return paginateObjects(buildVersionDiff(left, right), page, pageSize, summary)
    }
    if (resource === 'mappings') {
      const where = {
        ...scopeWhere(scope),
        categoryCode,
        ...(input.target ? { target: normalizeTarget(input.target) } : {})
      }
      const [items, total] = await this.mappingRepository.findAndCount({
        where,
        order: { updatedAt: 'DESC' },
        skip,
        take: pageSize
      })
      return { items, total, page, pageSize, summary }
    }
    if (resource === 'sync_runs') {
      const [items, total] = await this.syncRunRepository.findAndCount({
        where: {
          ...scopeWhere(scope),
          categoryCode,
          ...(input.status ? { status: normalizeSyncStatus(input.status) } : {})
        },
        order: { createdAt: 'DESC' },
        skip,
        take: pageSize
      })
      return { items, total, page, pageSize, summary }
    }
    if (resource === 'proposals') {
      const [items, total] = await this.proposalRepository.findAndCount({
        where: {
          ...scopeWhere(scope),
          categoryCode,
          ...(input.status ? { status: normalizeProposalStatus(input.status) } : {})
        },
        order: { updatedAt: 'DESC' },
        skip,
        take: pageSize
      })
      return { items, total, page, pageSize, summary }
    }
    const [items, total] = await this.auditRepository.findAndCount({
      where: { ...scopeWhere(scope), categoryCode },
      order: { createdAt: 'DESC' },
      skip,
      take: pageSize
    })
    return { items, total, page, pageSize, summary }
  }

  private async registrySummary(
    scope: DrawingScope,
    categoryCode?: string
  ): Promise<DrawingRegistryViewResult['summary']> {
    const [categoryCount, activeCategoryCount, draftCount, pendingProposalCount, failedSyncs, categories] =
      await Promise.all([
        this.categoryRepository.count({ where: scopeWhere(scope) }),
        this.categoryRepository.count({ where: { ...scopeWhere(scope), status: 'active' } }),
        this.versionRepository.count({ where: { ...scopeWhere(scope), status: 'draft' } }),
        this.proposalRepository.count({ where: { ...scopeWhere(scope), status: 'draft' } }),
        this.syncRunRepository.count({ where: { ...scopeWhere(scope), status: 'failed' } }),
        this.categoryRepository.find({ where: scopeWhere(scope), select: { syncWarnings: true } })
      ])
    return {
      categoryCount,
      activeCategoryCount,
      draftCount,
      pendingProposalCount,
      syncWarningCount: categories.reduce((sum, category) => sum + (category.syncWarnings?.length ?? 0), 0),
      recentSyncFailureCount: failedSyncs,
      categoryCode
    }
  }

  private async categoryViewItem(scope: DrawingScope, category: DrawingMaterialCategory): Promise<object> {
    const [activeAttributes, requiredAttributes, draft, pendingProposals] = await Promise.all([
      category.activeVersion
        ? this.definitionRepository.count({
            where: { ...scopeWhere(scope), categoryCode: category.code, version: category.activeVersion, active: true }
          })
        : 0,
      category.activeVersion
        ? this.definitionRepository.count({
            where: {
              ...scopeWhere(scope),
              categoryCode: category.code,
              version: category.activeVersion,
              active: true,
              required: true
            }
          })
        : 0,
      this.versionRepository.findOne({ where: { ...scopeWhere(scope), categoryCode: category.code, status: 'draft' } }),
      this.proposalRepository.count({ where: { ...scopeWhere(scope), categoryCode: category.code, status: 'draft' } })
    ])
    return {
      ...category,
      attributeCount: activeAttributes,
      requiredAttributeCount: requiredAttributes,
      draftVersion: draft?.version,
      draftRevision: draft?.revision,
      draftChangeCount: draft ? await this.countVersionChanges(scope, category.code, draft) : 0,
      pendingProposalCount: pendingProposals,
      syncWarningCount: category.syncWarnings?.length ?? 0
    }
  }

  private async countVersionChanges(
    scope: DrawingScope,
    categoryCode: string,
    draft: DrawingRegistryVersion
  ): Promise<number> {
    const draftDefinitions = await this.definitionRepository.find({
      where: { ...scopeWhere(scope), categoryCode, version: draft.version }
    })
    const base = draft.baseVersion
      ? await this.definitionRepository.find({
          where: { ...scopeWhere(scope), categoryCode, version: draft.baseVersion }
        })
      : []
    return buildVersionDiff(base, draftDefinitions).length
  }

  private async findCategory(scope: DrawingScope, categoryCode: string): Promise<DrawingMaterialCategory> {
    await this.ensureSeeded(scope)
    const code = normalizeCategoryCode(categoryCode)
    const category = await this.categoryRepository.findOne({ where: { ...scopeWhere(scope), code } })
    if (!category) throw new Error(`Drawing material category '${code}' was not found`)
    return category
  }

  private async requireDraft(
    scope: DrawingScope,
    categoryCode: string,
    version: string,
    expectedRevision: number
  ): Promise<DrawingRegistryVersion> {
    const draft = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: normalizeCategoryCode(categoryCode), version, status: 'draft' }
    })
    if (!draft) throw new Error('Registry draft was not found or is no longer editable')
    if (draft.revision !== expectedRevision)
      throw new Error('Registry draft changed since it was loaded; refresh before saving')
    return draft
  }

  private async ensureVersionHeader(
    scope: DrawingScope,
    category: DrawingMaterialCategory,
    version: string,
    status: DrawingRegistryVersion['status']
  ): Promise<void> {
    const existing = await this.versionRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode: category.code, version }
    })
    if (existing) return
    const definitions = await this.definitionRepository.find({
      where: { ...scopeWhere(scope), categoryCode: category.code, version },
      order: { code: 'ASC' }
    })
    await this.versionRepository.save(
      this.versionRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        categoryCode: category.code,
        version,
        status,
        revision: 1,
        contentHash: definitions.length ? hashDefinitions(definitions) : undefined,
        classificationHints: category.classificationHints,
        requiredBump: 'patch',
        ontologyResourceId: category.ontologyResourceId,
        ontologySnapshotId: category.ontologySnapshotId,
        ontologyGraphVersion: category.ontologyGraphVersion,
        publishedAt: status === 'active' || status === 'archived' ? (category.createdAt ?? new Date()) : undefined
      })
    )
  }

  private async ensureExcelMapping(scope: DrawingScope, categoryCode: string, registryVersion: string): Promise<void> {
    if (categoryCode !== 'shock_absorbing_ring' && categoryCode !== 'lead_wire_assembly') return
    const existing = await this.mappingRepository.findOne({
      where: { ...scopeWhere(scope), categoryCode, target: 'excel', version: '1.0.0' }
    })
    if (existing) {
      const repairedMapping = categoryCode === 'lead_wire_assembly'
        ? repairLegacyLeadWireConnectorColumns(existing.columns)
        : { columns: existing.columns, repaired: false }
      if (repairedMapping.repaired) {
        existing.columns = repairedMapping.columns
        existing.revision = (existing.revision || 0) + 1
      }
      if (!existing.status) existing.status = existing.active ? 'active' : 'archived'
      existing.registryVersion ??= registryVersion
      existing.revision ||= 1
      await this.mappingRepository.save(existing)
      return
    }
    const isRing = categoryCode === 'shock_absorbing_ring'
    await this.mappingRepository.save(
      this.mappingRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        categoryCode,
        target: 'excel',
        name: isRing ? '减震圈 A:R' : '引出线组件 A:CU',
        version: '1.0.0',
        active: true,
        status: 'active',
        registryVersion,
        revision: 1,
        templateRange: isRing ? 'A:R' : 'A:CU',
        columns: isRing ? SHOCK_RING_EXCEL_COLUMNS : LEAD_WIRE_EXCEL_COLUMNS,
        externalContextFields: isRing ? ['factory', 'owner', 'createdAt'] : [],
        componentExpansionLimits: isRing
          ? undefined
          : { sleeve: 4, segment: 5, cable_tie: 2, connector: 6, terminal: 6, lock_plate: 3 }
      })
    )
  }

  private async fetchOntologySchema(scope: DrawingScope, resourceId: string): Promise<OntologySchemaSnapshot> {
    const apiBase = resolveApiBase(this.resolvePluginConfig(scope).apiBaseUrl)
    if (!apiBase) throw new Error('Data Xpert API base URL is not available')
    const token = resolveDataXpertAccessToken()
    const response = await fetch(`${apiBase}/uose/agent-tools/query-ontology-schema`, {
      method: 'POST',
      headers: dataXpertRequestHeaders(token, scope),
      body: JSON.stringify({ resourceId })
    })
    if (!response.ok) throw new Error(`Data Xpert ontology schema sync failed with HTTP ${response.status}`)
    return parseOntologySchema(await response.json())
  }

  private resolvePluginConfig(scope: DrawingScope): BomDocumentIntakePluginConfig {
    return (
      this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(BOM_DOCUMENT_INTAKE_PLUGIN_NAME, {
        organizationId: scope.organizationId,
        defaults: {}
      }) ?? {}
    )
  }

  private async audit(
    scope: DrawingScope,
    categoryCode: string,
    action: string,
    input: {
      version?: string
      subjectType?: DrawingRegistryAuditEvent['subjectType']
      subjectId?: string
      details?: DrawingRegistryAuditEvent['details']
    }
  ): Promise<void> {
    await this.saveAudit(this.auditRepository, scope, categoryCode, action, input)
  }

  private async saveAudit(
    repository: Repository<DrawingRegistryAuditEvent>,
    scope: DrawingScope,
    categoryCode: string,
    action: string,
    input: {
      version?: string
      subjectType?: DrawingRegistryAuditEvent['subjectType']
      subjectId?: string
      details?: DrawingRegistryAuditEvent['details']
    }
  ): Promise<void> {
    await repository.save(
      repository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        categoryCode,
        action,
        version: input.version,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        details: input.details
      })
    )
  }
}

function scopeWhere(scope: DrawingScope) {
  return { tenantId: scope.tenantId ?? IsNull(), organizationId: scope.organizationId ?? IsNull() }
}

function scopeEntity(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function applyScope<Entity extends ObjectLiteral>(
  query: SelectQueryBuilder<Entity>,
  alias: string,
  scope: DrawingScope
): void {
  if (scope.tenantId) query.andWhere(`${alias}.tenantId = :tenantId`, { tenantId: scope.tenantId })
  else query.andWhere(`${alias}.tenantId IS NULL`)
  if (scope.organizationId)
    query.andWhere(`${alias}.organizationId = :organizationId`, { organizationId: scope.organizationId })
  else query.andWhere(`${alias}.organizationId IS NULL`)
}

function componentMatches(definition: DrawingAttributeDefinition, componentPath?: string): boolean {
  if (!definition.componentType) return true
  return componentPath?.startsWith(`${definition.componentType}[`) || componentPath === definition.componentType
}

function validateAttributeShape(input: DrawingRegistryAttributeInput): void {
  normalizeAttributeCode(input.code)
  requireText(input.label, 'label')
  if (
    input.cardinality === 'repeatable' &&
    (!input.componentType || !COMPONENT_TYPE_PATTERN.test(input.componentType))
  ) {
    throw new Error('Repeatable attributes require a valid componentType')
  }
  if (input.cardinality === 'single' && input.componentType)
    throw new Error('Single attributes cannot declare componentType')
  if (!['dimension', 'tolerance'].includes(input.valueType) && (input.defaultUnit || input.allowedUnits.length)) {
    throw new Error(`Value type '${input.valueType}' cannot declare units`)
  }
  if (input.valueType === 'enum' && !input.enumValues?.length)
    throw new Error('Enum attributes require at least one enum value')
  input.rules.forEach(validateRuleShape)
}

export function validateDefinitions(
  definitions: DrawingAttributeDefinition[],
  mappings: DrawingOutputMappingProfile[]
): DrawingRegistryValidationIssue[] {
  const issues: DrawingRegistryValidationIssue[] = []
  const active = definitions.filter((definition) => definition.active)
  const byCode = new Map(active.map((definition) => [definition.code, definition]))
  const aliasOwners = new Map<string, string>()
  for (const definition of active) {
    try {
      validateAttributeShape({
        id: definition.id,
        code: definition.code,
        label: definition.label,
        description: definition.description,
        preciseLocation: definition.preciseLocation,
        imageLookupMethod: definition.imageLookupMethod,
        valueType: definition.valueType,
        cardinality: definition.cardinality,
        componentType: definition.componentType,
        defaultUnit: definition.defaultUnit,
        allowedUnits: definition.allowedUnits,
        required: definition.required,
        active: definition.active,
        aliases: definition.aliases,
        enumValues: definition.enumValues,
        rules: definition.rules,
        origin: definition.origin,
        ontologyPropertyCode: definition.ontologyPropertyCode
      })
    } catch (error) {
      issues.push({
        severity: 'error',
        code: 'invalid_attribute',
        message: safeError(error),
        attributeCode: definition.code
      })
    }
    for (const alias of [definition.code, definition.label, ...definition.aliases]) {
      const key = `${definition.componentType ?? 'root'}:${normalizeAlias(alias)}`
      const owner = aliasOwners.get(key)
      if (owner && owner !== definition.code) {
        issues.push({
          severity: 'error',
          code: 'ambiguous_alias',
          message: `Alias '${alias}' is shared by '${owner}' and '${definition.code}' in the same component context`,
          attributeCode: definition.code
        })
      } else aliasOwners.set(key, definition.code)
    }
    for (const rule of definition.rules) {
      for (const reference of ruleReferences(rule)) {
        const code = referenceToAttributeCode(reference)
        if (!byCode.has(code) && !isNestedSelfReference(definition.code, reference)) {
          issues.push({
            severity: 'error',
            code: 'unknown_rule_reference',
            message: `Rule references unknown attribute '${reference}'`,
            attributeCode: definition.code
          })
        }
      }
    }
  }
  for (const cycle of deriveCycles(active)) {
    issues.push({ severity: 'error', code: 'derive_cycle', message: `Derivation cycle: ${cycle.join(' -> ')}` })
  }
  for (const mapping of mappings) issues.push(...validateMappingProfile(mapping, active))
  for (const key of EXTERNAL_CONTEXT_KEYS) {
    if (byCode.has(key))
      issues.push({
        severity: 'error',
        code: 'external_context_attribute',
        message: `'${key}' is external business context and cannot be a drawing attribute`,
        attributeCode: key
      })
  }
  return uniqueIssues(issues)
}

function validateMappingProfile(
  mapping: DrawingOutputMappingProfile,
  definitions: DrawingAttributeDefinition[]
): DrawingRegistryValidationIssue[] {
  const issues: DrawingRegistryValidationIssue[] = []
  const byCode = new Map(definitions.filter((item) => item.active).map((item) => [item.code, item]))
  const columns = new Set<string>()
  for (const column of mapping.columns) {
    const normalizedColumn = column.column.trim().toUpperCase()
    if (columns.has(normalizedColumn)) {
      issues.push({
        severity: 'error',
        code: 'duplicate_mapping_column',
        message: `Column '${column.column}' is mapped more than once`,
        mappingId: mapping.id
      })
    }
    columns.add(normalizedColumn)
    if (column.attributeCode && !byCode.has(column.attributeCode)) {
      issues.push({
        severity: 'error',
        code: 'unknown_mapping_attribute',
        message: `Mapping references unknown or deprecated attribute '${column.attributeCode}'`,
        mappingId: mapping.id
      })
    }
    if (column.externalContextKey && !mapping.externalContextFields.includes(column.externalContextKey)) {
      issues.push({
        severity: 'error',
        code: 'undeclared_external_context',
        message: `External context '${column.externalContextKey}' is not declared by the mapping`,
        mappingId: mapping.id
      })
    }
    if (column.componentPath) {
      const match = /^([a-z][a-z0-9_]*)\[([1-9]\d*)\]$/.exec(column.componentPath)
      if (!match) {
        issues.push({
          severity: 'error',
          code: 'invalid_component_path',
          message: `Invalid component path '${column.componentPath}'`,
          mappingId: mapping.id
        })
      } else {
        const limit = mapping.componentExpansionLimits?.[match[1]]
        if (limit !== undefined && Number(match[2]) > limit) {
          issues.push({
            severity: 'error',
            code: 'component_expansion_overflow',
            message: `Component path '${column.componentPath}' exceeds configured limit ${limit}`,
            mappingId: mapping.id
          })
        }
      }
    }
  }
  return issues
}

function validateRuleShape(rule: DrawingRegistryRule): void {
  if (rule.type === 'unit_conversion' && (!rule.from || !rule.to || !Number.isFinite(rule.multiplier)))
    throw new Error('Invalid unit conversion rule')
  if (rule.type === 'enum_mapping' && !Object.keys(rule.mapping).length)
    throw new Error('Enum mapping rule cannot be empty')
  if (rule.type === 'compare' && !rule.left) throw new Error('Compare rule requires left attribute')
  if (rule.type === 'count' && (!rule.componentType || !rule.expectedAttribute))
    throw new Error('Count rule requires component and expected attribute')
  if (rule.type === 'sum' && (!rule.sources.length || !rule.target))
    throw new Error('Sum rule requires sources and target')
  if (rule.type === 'derive' && (!rule.sources.length || !rule.target))
    throw new Error('Derive rule requires sources and target')
}

function ruleReferences(rule: DrawingRegistryRule): string[] {
  if (rule.type === 'compare') return [rule.left, ...(typeof rule.right === 'string' ? [rule.right] : [])]
  if (rule.type === 'count') return [rule.expectedAttribute]
  if (rule.type === 'sum' || rule.type === 'derive') return [...rule.sources, rule.target]
  return []
}

function deriveCycles(definitions: DrawingAttributeDefinition[]): string[][] {
  const graph = new Map<string, string[]>()
  for (const definition of definitions) {
    for (const rule of definition.rules) {
      if (rule.type !== 'derive') continue
      const target = referenceToAttributeCode(rule.target)
      const sources = rule.sources.map(referenceToAttributeCode)
      graph.set(target, [...(graph.get(target) ?? []), ...sources])
    }
  }
  const cycles: string[][] = []
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const walk = (node: string, path: string[]) => {
    if (visiting.has(node)) {
      const start = path.indexOf(node)
      cycles.push([...path.slice(start), node])
      return
    }
    if (visited.has(node)) return
    visiting.add(node)
    for (const next of graph.get(node) ?? []) walk(next, [...path, node])
    visiting.delete(node)
    visited.add(node)
  }
  for (const node of graph.keys()) walk(node, [])
  return cycles
}

export function computeRequiredBump(
  base: DrawingAttributeDefinition[],
  draft: DrawingAttributeDefinition[]
): DrawingRegistryVersionBump {
  if (!base.length) return 'minor'
  const baseByCode = new Map(base.map((item) => [item.code, item]))
  const draftByCode = new Map(draft.map((item) => [item.code, item]))
  let bump: DrawingRegistryVersionBump = 'patch'
  for (const item of base) {
    const next = draftByCode.get(item.code)
    if (!next || (item.active && !next.active)) return 'major'
    if (
      item.valueType !== next.valueType ||
      item.cardinality !== next.cardinality ||
      item.componentType !== next.componentType ||
      item.required !== next.required ||
      item.defaultUnit !== next.defaultUnit ||
      removedEnumCode(item.enumValues, next.enumValues)
    )
      return 'major'
    if (!sameJson(item.rules, next.rules) || addedEnumCode(item.enumValues, next.enumValues)) bump = 'minor'
  }
  for (const item of draft) {
    if (!baseByCode.has(item.code) && item.active) {
      if (item.required) return 'major'
      bump = 'minor'
    }
  }
  return bump
}

export function buildVersionDiff(left: DrawingAttributeDefinition[], right: DrawingAttributeDefinition[]): object[] {
  const leftByCode = new Map(left.map((item) => [item.code, item]))
  const rightByCode = new Map(right.map((item) => [item.code, item]))
  const codes = [...new Set([...leftByCode.keys(), ...rightByCode.keys()])].sort()
  const changes: object[] = []
  for (const code of codes) {
    const before = leftByCode.get(code)
    const after = rightByCode.get(code)
    if (!before && after) {
      changes.push({ id: `added:${code}`, attributeCode: code, changeType: 'added', before: null, after })
      continue
    }
    if (before && !after) {
      changes.push({ id: `removed:${code}`, attributeCode: code, changeType: 'removed', before, after: null })
      continue
    }
    if (!before || !after) continue
    const fields = changedDefinitionFields(before, after)
    if (fields.length) {
      changes.push({
        id: `modified:${code}`,
        attributeCode: code,
        changeType: after.active ? 'modified' : 'deprecated',
        fields,
        before,
        after
      })
    }
  }
  return changes
}

function changedDefinitionFields(left: DrawingAttributeDefinition, right: DrawingAttributeDefinition): string[] {
  const fields: (keyof DrawingAttributeDefinition)[] = [
    'label',
    'description',
    'preciseLocation',
    'imageLookupMethod',
    'valueType',
    'cardinality',
    'componentType',
    'defaultUnit',
    'allowedUnits',
    'required',
    'active',
    'aliases',
    'enumValues',
    'rules',
    'origin',
    'ontologyPropertyCode'
  ]
  return fields.filter((field) => !sameJson(left[field], right[field])).map(String)
}

export function buildOntologyDifferences(
  local: DrawingAttributeDefinition[],
  remote: OntologyAttribute[]
): DrawingRegistrySyncDifference[] {
  const localByCode = new Map(local.map((item) => [item.code, item]))
  const remoteByCode = new Map(remote.map((item) => [item.code, item]))
  const codes = [...new Set([...localByCode.keys(), ...remoteByCode.keys()])].sort()
  return codes.map((code) => {
    const localItem = localByCode.get(code)
    const remoteItem = remoteByCode.get(code)
    if (!localItem && remoteItem) return { type: 'remote_new', attributeCode: code, remote: remoteItem }
    if (localItem && !remoteItem)
      return { type: 'local_missing', attributeCode: code, local: localOntologyView(localItem) }
    const fields = ontologyConflictFields(localItem!, remoteItem!)
    return {
      type: fields.length ? 'metadata_conflict' : 'matched',
      attributeCode: code,
      local: localOntologyView(localItem!),
      remote: remoteItem,
      ...(fields.length ? { fields } : {})
    }
  })
}

function ontologyConflictFields(local: DrawingAttributeDefinition, remote: OntologyAttribute): string[] {
  const fields: string[] = []
  if (remote.valueType && remote.valueType !== local.valueType) fields.push('valueType')
  if (remote.defaultUnit && remote.defaultUnit !== local.defaultUnit) fields.push('defaultUnit')
  return fields
}

function localOntologyView(item: DrawingAttributeDefinition) {
  return { label: item.label, valueType: item.valueType, defaultUnit: item.defaultUnit }
}

function parseOntologySchema(value: unknown): OntologySchemaSnapshot {
  if (!isRecord(value)) return { attributes: [] }
  const attributes = new Map<string, OntologyAttribute>()
  collectOntologyAttributes(value, attributes, 0)
  return {
    snapshotId: findNestedString(value, 'snapshotId', 0),
    graphVersion: findNestedString(value, 'graphVersion', 0),
    attributes: [...attributes.values()].sort((left, right) => left.code.localeCompare(right.code))
  }
}

function collectOntologyAttributes(value: object, target: Map<string, OntologyAttribute>, depth: number): void {
  if (depth > 6) return
  for (const [key, entry] of Object.entries(value)) {
    if ((key === 'attributeCodes' || key === 'propertyCodes') && Array.isArray(entry)) {
      for (const item of entry)
        if (typeof item === 'string' && item.trim()) target.set(item.trim(), { code: item.trim() })
      continue
    }
    if (Array.isArray(entry)) {
      for (const item of entry) {
        if (!isRecord(item)) continue
        if (['attributes', 'properties', 'fields', 'columns'].includes(key)) {
          const code = readFirstString(item, ['code', 'propertyCode', 'attributeCode', 'name'])
          if (code && ATTRIBUTE_CODE_PATTERN.test(code)) {
            const type = readFirstString(item, ['valueType', 'type', 'dataType'])
            target.set(code, {
              code,
              label: readFirstString(item, ['label', 'displayName', 'name']),
              valueType: isValueType(type) ? type : undefined,
              defaultUnit: readFirstString(item, ['defaultUnit', 'unit'])
            })
          }
        }
        collectOntologyAttributes(item, target, depth + 1)
      }
    } else if (isRecord(entry)) collectOntologyAttributes(entry, target, depth + 1)
  }
}

function findNestedString(value: { [key: string]: unknown }, key: string, depth: number): string | undefined {
  if (depth > 5) return undefined
  const direct = value[key]
  if (typeof direct === 'string' && direct.trim()) return direct.trim()
  for (const entry of Object.values(value)) {
    if (isRecord(entry)) {
      const found = findNestedString(entry, key, depth + 1)
      if (found) return found
    }
  }
  return undefined
}

function summarizeDifferences(differences: DrawingRegistrySyncDifference[]) {
  return {
    matched: differences.filter((item) => item.type === 'matched').length,
    remoteNew: differences.filter((item) => item.type === 'remote_new').length,
    localMissing: differences.filter((item) => item.type === 'local_missing').length,
    metadataConflict: differences.filter((item) => item.type === 'metadata_conflict').length
  }
}

function emptySyncSummary() {
  return { matched: 0, remoteNew: 0, localMissing: 0, metadataConflict: 0 }
}

function hashDefinitions(definitions: DrawingAttributeDefinition[]): string {
  const normalized = definitions.map((item) => ({
    code: item.code,
    label: item.label,
    description: item.description ?? null,
    preciseLocation: item.preciseLocation ?? null,
    imageLookupMethod: item.imageLookupMethod ?? null,
    valueType: item.valueType,
    cardinality: item.cardinality,
    componentType: item.componentType ?? null,
    defaultUnit: item.defaultUnit ?? null,
    allowedUnits: [...item.allowedUnits].sort(),
    required: item.required,
    active: item.active,
    aliases: [...item.aliases].sort(),
    enumValues: item.enumValues ?? [],
    rules: item.rules,
    origin: item.origin,
    ontologyPropertyCode: item.ontologyPropertyCode ?? null
  }))
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
}

function normalizeCategoryCode(value: string): string {
  const normalized = value.trim()
  if (!CATEGORY_CODE_PATTERN.test(normalized)) throw new Error(`Invalid drawing material category code '${value}'`)
  return normalized
}

function normalizeAttributeCode(value: string): string {
  const normalized = value.trim()
  if (!ATTRIBUTE_CODE_PATTERN.test(normalized)) throw new Error(`Invalid drawing attribute code '${value}'`)
  return normalized
}

function normalizeAlias(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_（）()：:，,。.-]+/g, '')
}

function referenceToAttributeCode(reference: string): string {
  const component = /^([a-z][a-z0-9_]*)\[[1-9]\d*\]\.(.+)$/.exec(reference)
  return component ? `${component[1]}.${component[2]}` : reference
}

function isNestedSelfReference(code: string, reference: string): boolean {
  return reference.startsWith(`${code}.`)
}

function normalizeEnumValues(
  values?: { code: string; labels: string[] }[]
): { code: string; labels: string[] }[] | undefined {
  if (!values) return undefined
  const seen = new Set<string>()
  return values.map((item) => {
    const code = normalizeCategoryCode(item.code)
    if (seen.has(code)) throw new Error(`Duplicate enum code '${code}'`)
    seen.add(code)
    const labels = cleanStrings(item.labels)
    if (!labels.length) throw new Error(`Enum '${code}' requires at least one label`)
    return { code, labels }
  })
}

function removedEnumCode(left?: { code: string }[], right?: { code: string }[]): boolean {
  const rightCodes = new Set((right ?? []).map((item) => item.code))
  return (left ?? []).some((item) => !rightCodes.has(item.code))
}

function addedEnumCode(left?: { code: string }[], right?: { code: string }[]): boolean {
  const leftCodes = new Set((left ?? []).map((item) => item.code))
  return (right ?? []).some((item) => !leftCodes.has(item.code))
}

function versionBumpSatisfies(base: string, next: string, required: DrawingRegistryVersionBump): boolean {
  const [baseMajor, baseMinor, basePatch] = parseSemver(base)
  const [nextMajor, nextMinor, nextPatch] = parseSemver(next)
  if (nextMajor > baseMajor) return true
  if (required === 'major') return false
  if (nextMajor === baseMajor && nextMinor > baseMinor) return true
  if (required === 'minor') return false
  return nextMajor === baseMajor && nextMinor === baseMinor && nextPatch > basePatch
}

function parseSemver(value: string): [number, number, number] {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value)
  if (!match) throw new Error(`Registry version '${value}' must use semantic version format`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function assertSemver(value: string): void {
  parseSemver(value)
}

function nextMinorVersion(version: string): string {
  const [major, minor] = parseSemver(version)
  return `${major}.${minor + 1}.0`
}

function normalizeTarget(value: string): DrawingOutputMappingProfile['target'] {
  if (value === 'excel' || value === 'material_master' || value === 'erp' || value === 'plm') return value
  throw new Error(`Unsupported output mapping target '${value}'`)
}

function normalizeSyncStatus(value: string): DrawingRegistrySyncRun['status'] {
  if (value === 'previewed' || value === 'applied' || value === 'failed') return value
  throw new Error(`Unsupported sync status '${value}'`)
}

function normalizeProposalStatus(value: string): DrawingAttributeProposal['status'] {
  if (
    value === 'draft' ||
    value === 'approved' ||
    value === 'rejected' ||
    value === 'merged' ||
    value === 'published'
  )
    return value
  throw new Error(`Unsupported proposal status '${value}'`)
}

function requireActiveVersion(category: DrawingMaterialCategory): string {
  if (!category.activeVersion) throw new Error(`Drawing material category '${category.code}' has no active version`)
  return category.activeVersion
}

function requireText(value: string | undefined, label: string): string {
  const normalized = value?.trim()
  if (!normalized) throw new Error(`${label} is required`)
  return normalized
}

function optionalText(value?: string): string | undefined {
  const normalized = value?.trim()
  return normalized || undefined
}

function cleanStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function sameJson(
  left: object | string | number | boolean | null | undefined,
  right: object | string | number | boolean | null | undefined
): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

function uniqueIssues(issues: DrawingRegistryValidationIssue[]): DrawingRegistryValidationIssue[] {
  const seen = new Set<string>()
  return issues.filter((issue) => {
    const key = `${issue.code}:${issue.attributeCode ?? ''}:${issue.mappingId ?? ''}:${issue.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function paginateObjects(
  values: object[],
  page: number,
  pageSize: number,
  summary: DrawingRegistryViewResult['summary']
): DrawingRegistryViewResult {
  const skip = (page - 1) * pageSize
  return { items: values.slice(skip, skip + pageSize), total: values.length, page, pageSize, summary }
}

function resolveApiBase(raw?: string): string | undefined {
  const normalized = raw?.trim().replace(/\/+$/, '')
  if (!normalized) return undefined
  return normalized.endsWith('/api') ? normalized : `${normalized}/api`
}

function readFirstString(value: { [key: string]: unknown }, keys: string[]): string | undefined {
  for (const key of keys) {
    const item = value[key]
    if (typeof item === 'string' && item.trim()) return item.trim()
  }
  return undefined
}

function isValueType(value?: string): value is DrawingAttributeDefinition['valueType'] {
  return Boolean(
    value && ['string', 'number', 'boolean', 'enum', 'dimension', 'tolerance', 'object', 'list'].includes(value)
  )
}

function isRecord(value: unknown): value is { [key: string]: unknown } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is missing`)
  return value
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 2000) : 'Unknown registry error'
}
