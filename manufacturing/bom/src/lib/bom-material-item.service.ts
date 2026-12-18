import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { randomUUID } from 'crypto'
import {
  DeepPartial,
  DeleteResult,
  FindManyOptions,
  FindOptionsWhere,
  In,
  IsNull,
  Repository,
  UpdateResult
} from 'typeorm'
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity'
import { BomMaterialItem, BomProductProfile } from './entities'
import { BOM_MATERIAL_ROOT_SOURCE, bomArtifactSlug } from './constants'
import { PbomUnderstandingService } from './pbom-understanding.service'
import {
  buildPbomUnderstandingContractReference,
  buildPbomUnderstandingPrompt,
  buildPbomUnderstandingReference
} from './pbom-understanding-prompt'
import type {
  BomContractProductTechnicalAttribute,
  BomMaterialAiProfile,
  BomMaterialAiProfileFields,
  BomMaterialProfileUnderstandingChatMessage,
  BomProductProfileBasicAttribute,
  BomProductProfileComponentFact,
  BomProductProfileComponentRow,
  BomProductProfileContextResult,
  BomProductProfileStatus,
  BomProductProfileTextField,
  GetBomProductProfileContextInput,
  UpsertImportedBomProfileBasicAttributeInput,
  UpsertImportedBomProfileComponentFactInput,
  UpsertImportedBomProfileComponentRowInput,
  UpsertImportedBomProfileFieldInput,
  UpsertManualBomProductProfileInput,
  UpdateBomProductProfileTextFieldInput,
  UpdateImportedBomProfileInput
} from './types'

const PRODUCT_PROFILE_TEXT_FIELDS = [
  'basicProfileText',
  'relationProfileText',
  'tableProfileText'
] as const satisfies readonly BomProductProfileTextField[]

export interface BomMaterialItemScope {
  tenantId?: string
  organizationId?: string | null
  assistantId?: string | null
  workOrderId?: string | null
}

export interface BomMaterialTreeOptions {
  rootId?: string
  workOrderId?: string
}

type ProductProfileTextValues = Partial<Record<BomProductProfileTextField, string>>

@Injectable()
export class BomMaterialItemService {
  constructor(
    @InjectRepository(BomMaterialItem)
    private readonly materialItemRepository: Repository<BomMaterialItem>,
    @Optional()
    @InjectRepository(BomProductProfile)
    private readonly productProfileRepository?: Repository<BomProductProfile>,
    @Optional()
    private readonly pbomUnderstandingService?: PbomUnderstandingService
  ) {}

  async create(entity: DeepPartial<BomMaterialItem>, scope?: BomMaterialItemScope): Promise<BomMaterialItem> {
    return this.materialItemRepository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(BomMaterialItem)
      const prepared = await this.prepareTreePointers(repository, this.withScope(entity, scope))
      const saved = await repository.save(repository.create(prepared))

      if (!saved.parentId && !saved.rootId && saved.id) {
        return repository.save({
          ...saved,
          rootId: saved.id
        })
      }

      return saved
    })
  }

  async createTreeFromRows(
    rows: Array<DeepPartial<BomMaterialItem>>,
    scope?: BomMaterialItemScope
  ): Promise<BomMaterialItem[]> {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('BOM material rows are required')
    }

    return this.materialItemRepository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(BomMaterialItem)
      const stack = new Map<number, BomMaterialItem>()
      const savedItems: BomMaterialItem[] = []

      for (const [index, row] of rows.entries()) {
        const structureLevel = normalizeStructureLevel(row.structureLevel, index)
        const parent = findParentByLevel(stack, structureLevel)
        const item = repository.create(
          this.withScope(
            {
              ...row,
              structureLevel,
              sortIndex: row.sortIndex ?? index,
              parentId: parent?.id,
              rootId: parent ? parent.rootId ?? parent.id : undefined
            },
            scope
          )
        )
        const saved = await repository.save(item)

        if (!parent && saved.id && !saved.rootId) {
          saved.rootId = saved.id
          await repository.save(saved)
        }

        stack.set(structureLevel, saved)
        for (const level of [...stack.keys()]) {
          if (level > structureLevel) {
            stack.delete(level)
          }
        }
        savedItems.push(saved)
      }

      return savedItems
    })
  }

  async findAll(
    scope?: BomMaterialItemScope,
    filter: FindManyOptions<BomMaterialItem> = {}
  ): Promise<{ items: BomMaterialItem[]; total: number }> {
    const [items, total] = await this.materialItemRepository.findAndCount({
      ...filter,
      where: this.mergeWhere(filter.where, this.scopeWhere(scope))
    })
    return { items, total }
  }

  async findOne(id: string, scope?: BomMaterialItemScope): Promise<BomMaterialItem> {
    const item = await this.materialItemRepository.findOne({
      where: {
        id,
        ...this.scopeWhere(scope)
      },
      relations: {
        parent: true,
        children: true
      }
    })
    if (!item) {
      throw new NotFoundException(`BOM material item '${id}' was not found`)
    }
    return item
  }

  async findChildren(parentId: string | null, scope?: BomMaterialItemScope): Promise<BomMaterialItem[]> {
    return this.materialItemRepository.find({
      where: {
        parentId: parentId ?? IsNull(),
        ...this.scopeWhere(scope)
      },
      order: {
        sortIndex: 'ASC',
        structureLevel: 'ASC',
        itemNumber: 'ASC'
      }
    })
  }

  async findTree(scope?: BomMaterialItemScope, options: BomMaterialTreeOptions = {}): Promise<BomMaterialItem[]> {
    const items = await this.materialItemRepository.find({
      where: {
        ...this.scopeWhere({
          ...scope,
          workOrderId: options.workOrderId ?? scope?.workOrderId
        }),
        ...(options.rootId ? { rootId: options.rootId } : {})
      },
      order: {
        structureLevel: 'ASC',
        sortIndex: 'ASC',
        itemNumber: 'ASC'
      }
    })

    return buildMaterialTree(items)
  }

  async findRecentImportRoots(scope?: BomMaterialItemScope, take = 10): Promise<Array<BomMaterialItem & { productProfile?: BomProductProfile }>> {
    const roots = await this.materialItemRepository.find({
      where: {
        ...this.scopeWhere(scope),
        parentId: IsNull(),
        structureLevel: 0
      },
      order: {
        importedAt: 'DESC',
        updatedAt: 'DESC'
      },
      take
    })
    await this.attachProductProfiles(scope, roots)
    return roots
  }

  async findRootForProfileUnderstanding(
    scope: BomMaterialItemScope | undefined,
    rootId: string
  ): Promise<{ root: BomMaterialItem; items: BomMaterialItem[] }> {
    const normalizedRootId = requireIdentifier(rootId, 'BOM material root is required')
    const root = await this.materialItemRepository.findOne({
      where: {
        id: normalizedRootId,
        ...this.scopeWhere(scope)
      }
    })
    if (!root) {
      throw new NotFoundException(`BOM material root '${normalizedRootId}' was not found`)
    }
    const persistedRootId = root.id ?? normalizedRootId
    const isRoot =
      !root.parentId &&
      (root.structureLevel == null || root.structureLevel === 0) &&
      (!root.rootId || root.rootId === persistedRootId)
    if (!isRoot) {
      throw new BadRequestException('Only imported BOM root items can be profiled')
    }

    const items = await this.materialItemRepository.find({
      where: [
        {
          ...this.scopeWhere(scope),
          rootId: persistedRootId
        },
        {
          ...this.scopeWhere(scope),
          id: persistedRootId
        }
      ],
      order: {
        structureLevel: 'ASC',
        sortIndex: 'ASC',
        itemNumber: 'ASC'
      }
    })

    return {
      root,
      items: uniqueMaterialItems(items.length ? items : [root])
    }
  }

  async prepareProfileUnderstandingChatMessage(
    scope: BomMaterialItemScope | undefined,
    input: { rootId: string; superBomVersionId: string; limit?: number }
  ): Promise<BomMaterialProfileUnderstandingChatMessage> {
    const { root, items, rootId, understanding } = await this.bindProfileUnderstandingTarget(scope, {
      rootId: input.rootId,
      superBomVersionId: input.superBomVersionId,
      allowRebind: true
    })
    const clientMessageId = bomArtifactSlug(`material-profile-understanding:${rootId}:${randomUUID()}`)
    const requestedAt = new Date().toISOString()
    const aiProfile = normalizeBomMaterialAiProfile({
      ...root.aiProfile,
      status: 'requested',
      requestedAt,
      updatedAt: requestedAt,
      clientMessageId,
      errorMessage: undefined
    })
    await this.writeAiProfile(rootId, aiProfile, scope)
    root.aiProfile = aiProfile

    return {
      rootId,
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: buildPbomUnderstandingPrompt(
          root,
          rootId,
          clientMessageId,
          understanding.contract,
          understanding.validation
        ),
        clientMessageId,
        files: [],
        attachments: [],
        references: [
          {
            type: 'quote',
            label: '导入PBOM根节点及关键子件',
            source: `${BOM_MATERIAL_ROOT_SOURCE}:${rootId}`,
            text: buildPbomUnderstandingReference(
              root,
              items,
              input.limit,
              understanding.validation
            )
          },
          {
            type: 'quote',
            label: '超级 BOM 动态理解契约',
            source: `super-bom-version:${understanding.contract.target.versionId}`,
            text: buildPbomUnderstandingContractReference(understanding.contract)
          }
        ],
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'understand_imported_bom_profile',
            rootId,
            superBomVersionId: understanding.contract.target.versionId,
            clientMessageId
          }
        }
      }
    }
  }

  async bindProfileUnderstandingTarget(
    scope: BomMaterialItemScope | undefined,
    input: { rootId: string; superBomVersionId: string; allowRebind?: boolean }
  ) {
    const { root, items } = await this.findRootForProfileUnderstanding(scope, input.rootId)
    const rootId = root.id ?? input.rootId
    const understanding = await this.requirePbomUnderstandingService().bindPublishedTarget(
      scope,
      root,
      items,
      input.superBomVersionId,
      { allowRebind: input.allowRebind }
    )
    return { root, items, rootId, understanding }
  }

  async markAiProfileUnderstandingDispatched(
    scope: BomMaterialItemScope | undefined,
    input: { rootId: string; clientMessageId?: string; conversationId?: string; threadId?: string }
  ): Promise<BomMaterialItem> {
    const { root } = await this.findRootForProfileUnderstanding(scope, input.rootId)
    const rootId = root.id ?? input.rootId
    const dispatchedAt = new Date().toISOString()
    const aiProfile = normalizeBomMaterialAiProfile({
      ...root.aiProfile,
      status: 'dispatched',
      dispatchedAt,
      updatedAt: dispatchedAt,
      clientMessageId: input.clientMessageId ?? root.aiProfile?.clientMessageId,
      conversationId: input.conversationId ?? root.aiProfile?.conversationId,
      threadId: input.threadId ?? root.aiProfile?.threadId,
      errorMessage: undefined
    })
    await this.writeAiProfile(rootId, aiProfile, scope)
    root.aiProfile = aiProfile
    return root
  }

  async markAiProfileUnderstandingFailed(
    scope: BomMaterialItemScope | undefined,
    input: { rootId: string; clientMessageId?: string; errorMessage?: string }
  ): Promise<BomMaterialItem> {
    const { root } = await this.findRootForProfileUnderstanding(scope, input.rootId)
    const rootId = root.id ?? input.rootId
    const failedAt = new Date().toISOString()
    const aiProfile = normalizeBomMaterialAiProfile({
      ...root.aiProfile,
      status: 'failed',
      failedAt,
      updatedAt: failedAt,
      clientMessageId: input.clientMessageId ?? root.aiProfile?.clientMessageId,
      errorMessage: input.errorMessage
    })
    await this.writeAiProfile(rootId, aiProfile, scope)
    root.aiProfile = aiProfile
    return root
  }

  async updateImportedBomProfile(
    scope: BomMaterialItemScope | undefined,
    input: UpdateImportedBomProfileInput
  ): Promise<BomMaterialItem & { productProfile?: BomProductProfile }> {
    const incoming = normalizeBomMaterialAiProfile(input.productProfile)
    if (input.writeMode !== 'merge' && !hasAiProfileContent(incoming)) {
      throw new BadRequestException('Imported BOM product profile is required')
    }
    const { root } = await this.findRootForProfileUnderstanding(scope, input.rootId)
    const rootId = root.id ?? input.rootId
    const existing = input.writeMode === 'merge' ? await this.findProductProfileByRootId(scope, rootId) : null
    const productProfileInput = input.writeMode === 'merge'
      ? mergeImportedBomProductProfile(existing, incoming)
      : incoming
    if (!hasAiProfileContent(productProfileInput)) {
      throw new BadRequestException('Imported BOM product profile is required')
    }

    const now = new Date().toISOString()
    const finalized = input.finalize !== false
    const aiProfile = normalizeBomMaterialAiProfile({
      status: finalized ? 'completed' : 'dispatched',
      confidence: productProfileInput.confidence,
      evidence: productProfileInput.evidence,
      modelName: productProfileInput.modelName,
      modelRationale: productProfileInput.modelRationale,
      clientMessageId: root.aiProfile?.clientMessageId,
      conversationId: root.aiProfile?.conversationId,
      threadId: root.aiProfile?.threadId,
      requestedAt: root.aiProfile?.requestedAt,
      dispatchedAt: finalized ? root.aiProfile?.dispatchedAt : now,
      completedAt: finalized ? now : undefined,
      updatedAt: now,
      errorMessage: undefined
    })

    await this.writeAiProfile(rootId, aiProfile, scope)
    const productProfile = await this.upsertProductProfileFromAiProfile(root, rootId, productProfileInput, scope)
    root.aiProfile = aiProfile
    if (productProfile) {
      ;(root as BomMaterialItem & { productProfile?: BomProductProfile }).productProfile = productProfile
    }
    return root
  }

  async upsertImportedBomProfileField(
    scope: BomMaterialItemScope | undefined,
    input: UpsertImportedBomProfileFieldInput
  ): Promise<BomMaterialItem & { productProfile?: BomProductProfile }> {
    return this.updateImportedBomProfile(scope, {
      rootId: input.rootId,
      productProfile: { fields: { [input.field]: input.value } },
      writeMode: 'merge',
      finalize: false
    })
  }

  async upsertImportedBomProfileBasicAttribute(
    scope: BomMaterialItemScope | undefined,
    input: UpsertImportedBomProfileBasicAttributeInput
  ): Promise<BomMaterialItem & { productProfile?: BomProductProfile }> {
    const existing = await this.findProductProfileByRootId(scope, input.rootId)
    const attributes = upsertProfileListItem(
      existing?.basicAttributes,
      input.attribute,
      (current, next) => normalizeProfileIdentity(current.key) === normalizeProfileIdentity(next.key)
    )
    return this.updateImportedBomProfile(scope, {
      rootId: input.rootId,
      productProfile: { basicAttributes: attributes },
      writeMode: 'merge',
      finalize: false
    })
  }

  async upsertImportedBomProfileComponentRow(
    scope: BomMaterialItemScope | undefined,
    input: UpsertImportedBomProfileComponentRowInput
  ): Promise<BomMaterialItem & { productProfile?: BomProductProfile }> {
    const existing = await this.findProductProfileByRootId(scope, input.rootId)
    const rows = upsertProfileListItem(
      existing?.componentRows,
      input.row,
      (current, next) => normalizeProfileIdentity(current.sourceItemId) === normalizeProfileIdentity(next.sourceItemId)
    )
    return this.updateImportedBomProfile(scope, {
      rootId: input.rootId,
      productProfile: { componentRows: rows },
      writeMode: 'merge',
      finalize: false
    })
  }

  async upsertImportedBomProfileComponentFact(
    scope: BomMaterialItemScope | undefined,
    input: UpsertImportedBomProfileComponentFactInput
  ): Promise<BomMaterialItem & { productProfile?: BomProductProfile }> {
    const existing = await this.findProductProfileByRootId(scope, input.rootId)
    const facts = upsertProfileListItem(
      existing?.componentFacts,
      input.fact,
      sameComponentFactIdentity
    )
    return this.updateImportedBomProfile(scope, {
      rootId: input.rootId,
      productProfile: { componentFacts: facts },
      writeMode: 'merge',
      finalize: false
    })
  }

  async findProductProfileByRootId(
    scope: BomMaterialItemScope | undefined,
    rootId: string
  ): Promise<BomProductProfile | null> {
    const normalizedRootId = requireIdentifier(rootId, 'BOM material root is required')
    if (!this.productProfileRepository) {
      return null
    }
    return this.productProfileRepository.findOne({
      where: {
        rootId: normalizedRootId,
        ...this.productProfileScopeWhere(scope)
      }
    })
  }

  async upsertManualProductProfile(
    scope: BomMaterialItemScope | undefined,
    input: UpsertManualBomProductProfileInput
  ): Promise<BomProductProfile> {
    const repository = this.requireProductProfileRepository()
    const profileId = normalizeOptionalString(input.profileId)
    const profileKey = normalizeOptionalString(input.profileKey) ?? buildManualProductProfileKey(input)
    let existing: BomProductProfile | null = null

    if (profileId) {
      existing = await repository.findOne({
        where: {
          id: profileId,
          ...this.productProfileScopeWhere(scope)
        }
      })
      if (!existing) {
        throw new NotFoundException(`BOM product profile '${profileId}' was not found`)
      }
    } else if (profileKey) {
      existing = await repository.findOne({
        where: {
          profileKey,
          profileSource: 'manual',
          ...this.productProfileScopeWhere(scope)
        }
      })
    }

    const sourceNote = normalizeOptionalString(input.sourceNote)
    const profileTexts = normalizeProductProfileTextInputs(input, existing)
    const basicAttributes = input.basicAttributes === undefined
      ? existing?.basicAttributes
      : normalizeProductProfileBasicAttributes(input.basicAttributes)
    if (!hasProductProfileText(profileTexts) && !basicAttributes?.length) {
      throw new BadRequestException('At least one BOM product profile text field or basic attribute is required')
    }
    const summary =
      normalizeOptionalString(input.summary) ?? summarizeProductProfileTexts(profileTexts) ?? existing?.summary
    const profile = repository.create({
      ...(existing ?? {}),
      ...this.productProfileScopeValues(scope),
      rootId: normalizeOptionalString(input.rootId) ?? existing?.rootId,
      profileKey: profileKey ?? existing?.profileKey,
      title: normalizeOptionalString(input.title) ?? existing?.title,
      itemNumber: normalizeOptionalString(input.itemNumber) ?? existing?.itemNumber,
      version: normalizeOptionalString(input.version) ?? existing?.version,
      productCode: normalizeOptionalString(input.productCode) ?? existing?.productCode,
      profileSource: 'manual',
      status: input.status ?? existing?.status ?? 'active',
      summary,
      basicProfileText: profileTexts.basicProfileText,
      relationProfileText: profileTexts.relationProfileText,
      tableProfileText: profileTexts.tableProfileText,
      basicAttributes: basicAttributes?.length ? basicAttributes : undefined,
      evidence: sourceNote ? [sourceNote] : existing?.evidence,
      profileVersion: (existing?.profileVersion ?? 0) + 1,
      profiledAt: new Date()
    })
    return repository.save(profile)
  }

  async updateProductProfileTextField(
    scope: BomMaterialItemScope | undefined,
    input: UpdateBomProductProfileTextFieldInput
  ): Promise<BomProductProfile> {
    const repository = this.requireProductProfileRepository()
    const profileId = requireIdentifier(input.profileId, 'BOM product profile is required')
    const field = normalizeProductProfileTextField(input.field)
    const existing = await repository.findOne({
      where: {
        id: profileId,
        ...this.productProfileScopeWhere(scope)
      }
    })
    if (!existing) {
      throw new NotFoundException(`BOM product profile '${profileId}' was not found`)
    }

    const profileTexts = getProductProfileTexts(existing)
    profileTexts[field] = normalizeProfileTextFieldValue(input.value)
    const sourceNote = normalizeOptionalString(input.sourceNote)
    const evidence = sourceNote ? [...(existing.evidence ?? []), sourceNote] : existing.evidence
    const profile = repository.create({
      ...existing,
      [field]: profileTexts[field],
      summary: normalizeOptionalString(input.summary) ?? summarizeProductProfileTexts(profileTexts) ?? existing.summary,
      status: input.status ?? existing.status,
      evidence,
      profileVersion: (existing.profileVersion ?? 0) + 1,
      profiledAt: new Date()
    })
    return repository.save(profile)
  }

  async deleteManualProductProfile(
    scope: BomMaterialItemScope | undefined,
    profileId: string
  ): Promise<DeleteResult> {
    const repository = this.requireProductProfileRepository()
    const normalizedProfileId = requireIdentifier(profileId, 'BOM product profile is required')
    const existing = await repository.findOne({
      where: {
        id: normalizedProfileId,
        ...this.productProfileScopeWhere(scope)
      }
    })

    if (!existing) {
      throw new NotFoundException(`BOM product profile '${normalizedProfileId}' was not found`)
    }
    if (existing.profileSource !== 'manual') {
      throw new BadRequestException('Only manual BOM product profiles can be deleted from the profile list')
    }

    return repository.delete({
      id: normalizedProfileId,
      profileSource: 'manual',
      ...this.productProfileScopeWhere(scope)
    })
  }

  async getProductProfileContext(
    scope: BomMaterialItemScope | undefined,
    input: GetBomProductProfileContextInput = {}
  ): Promise<BomProductProfileContextResult> {
    const repository = this.requireProductProfileRepository()
    const limit = clampInteger(input.limit, 1, 20, 5)
    const where: FindOptionsWhere<BomProductProfile> = {
      ...this.productProfileScopeWhere(scope),
      profileSource: input.includeImported ? (In(['manual', 'imported_bom']) as any) : 'manual'
    }
    const profileId = normalizeOptionalString(input.profileId)
    const profileKey = normalizeOptionalString(input.profileKey)
    const productCode = normalizeOptionalString(input.productCode)
    const itemNumber = normalizeOptionalString(input.itemNumber)
    const version = normalizeOptionalString(input.version)
    const statuses = normalizeProductProfileStatuses(input.statuses)

    if (profileId) {
      where.id = profileId
    }
    if (profileKey) {
      where.profileKey = profileKey
    }
    if (productCode) {
      where.productCode = productCode
    }
    if (itemNumber) {
      where.itemNumber = itemNumber
    }
    if (version) {
      where.version = version
    }
    if (statuses.length) {
      where.status = In(statuses) as any
    } else if (!profileId) {
      where.status = In(['active', 'confirmed']) as any
    }

    const candidates = await repository.find({
      where,
      order: {
        updatedAt: 'DESC',
        profiledAt: 'DESC'
      },
      take: Math.max(limit * 5, 20)
    })
    const query = normalizeOptionalString(input.query)
    const profiles = (query ? candidates.filter((profile) => productProfileMatchesQuery(profile, query)) : candidates)
      .slice(0, limit)
      .map((profile, index) => toProductProfileContextEntry(profile, index))

    return {
      profiles,
      contextText: profiles.map((profile) => profile.contextText).join('\n\n')
    }
  }

  async update(
    id: string,
    partialEntity: QueryDeepPartialEntity<BomMaterialItem>,
    scope?: BomMaterialItemScope
  ): Promise<UpdateResult> {
    await this.findOne(id, scope)
    return this.materialItemRepository.update(
      {
        id,
        ...this.scopeWhere(scope)
      },
      partialEntity
    )
  }

  async delete(id: string, scope?: BomMaterialItemScope): Promise<DeleteResult> {
    await this.findOne(id, scope)
    const ids = await this.collectDescendantIds(id, scope)
    if (this.productProfileRepository) {
      await this.productProfileRepository.delete({
        rootId: In(ids),
        ...this.productProfileScopeWhere(scope)
      })
    }
    return this.materialItemRepository.delete({
      id: In(ids)
    })
  }

  private async writeAiProfile(
    rootId: string,
    aiProfile: BomMaterialAiProfile,
    scope?: BomMaterialItemScope
  ): Promise<UpdateResult> {
    const partialEntity: QueryDeepPartialEntity<BomMaterialItem> = {
      aiProfile
    }
    return this.materialItemRepository.update(
      {
        id: rootId,
        ...this.scopeWhere(scope)
      },
      partialEntity
    )
  }

  private async upsertProductProfileFromAiProfile(
    root: BomMaterialItem,
    rootId: string,
    aiProfile: BomMaterialAiProfile,
    scope?: BomMaterialItemScope
  ): Promise<BomProductProfile | undefined> {
    if (!this.productProfileRepository) {
      return undefined
    }

    const existing = await this.productProfileRepository.findOne({
      where: {
        rootId,
        ...this.productProfileScopeWhere(scope)
      }
    })
    const basicAttributes = normalizeProductProfileBasicAttributes(aiProfile.basicAttributes)
    const componentFacts = normalizeProductProfileComponentFacts(aiProfile.componentFacts)
    const profile = this.productProfileRepository.create({
      ...(existing ?? {}),
      ...this.productProfileScopeValues(scope),
      rootId,
      itemNumber: root.itemNumber,
      version: root.version,
      productCode: root.productCode,
      profileSource: 'imported_bom',
      status: preserveReviewedProductProfileStatus(existing?.status, aiProfile.status),
      fields: aiProfile.fields,
      protocolFeatures: aiProfile.protocolFeatures,
      basicAttributes: basicAttributes.length ? basicAttributes : undefined,
      componentRows: aiProfile.componentRows,
      componentFacts: componentFacts.length ? componentFacts : undefined,
      componentHierarchy: aiProfile.componentHierarchy,
      basicProfileText: aiProfile.basicProfileText,
      relationProfileText: aiProfile.relationProfileText,
      tableProfileText: aiProfile.tableProfileText,
      summary: aiProfile.summary,
      evidence: aiProfile.evidence,
      confidence: aiProfile.confidence,
      modelName: aiProfile.modelName,
      modelRationale: aiProfile.modelRationale,
      profileVersion: (existing?.profileVersion ?? 0) + 1,
      profiledAt: parseDateLike(aiProfile.completedAt) ?? new Date()
    })
    return this.productProfileRepository.save(profile)
  }

  private async attachProductProfiles(
    scope: BomMaterialItemScope | undefined,
    roots: Array<BomMaterialItem & { productProfile?: BomProductProfile }>
  ): Promise<void> {
    if (!this.productProfileRepository || !roots.length) {
      return
    }
    const rootIds = roots.map((root) => root.id).filter((id): id is string => Boolean(id))
    if (!rootIds.length) {
      return
    }
    const profiles = await this.productProfileRepository.find({
      where: {
        rootId: In(rootIds),
        ...this.productProfileScopeWhere(scope)
      }
    })
    const byRootId = new Map(profiles.map((profile) => [profile.rootId, profile]))
    roots.forEach((root) => {
      if (root.id) {
        root.productProfile = byRootId.get(root.id)
      }
    })
  }

  private async prepareTreePointers(
    repository: Repository<BomMaterialItem>,
    entity: DeepPartial<BomMaterialItem>
  ): Promise<DeepPartial<BomMaterialItem>> {
    if (!entity.parentId) {
      return entity
    }

    const parent = await repository.findOne({
      where: {
        id: entity.parentId,
        ...this.scopeWhere({
          tenantId: entity.tenantId,
          organizationId: entity.organizationId,
          workOrderId: entity.workOrderId
        })
      }
    })

    if (!parent) {
      throw new BadRequestException(`Parent BOM material item '${entity.parentId}' was not found`)
    }

    return {
      ...entity,
      rootId: entity.rootId ?? parent.rootId ?? parent.id,
      structureLevel: entity.structureLevel ?? ((parent.structureLevel ?? 0) + 1)
    }
  }

  private async collectDescendantIds(id: string, scope?: BomMaterialItemScope): Promise<string[]> {
    const items = await this.materialItemRepository.find({
      where: {
        ...this.scopeWhere(scope)
      },
      select: {
        id: true,
        parentId: true
      }
    })
    const childrenByParent = new Map<string, string[]>()
    for (const item of items) {
      if (item.id && item.parentId) {
        const children = childrenByParent.get(item.parentId) ?? []
        children.push(item.id)
        childrenByParent.set(item.parentId, children)
      }
    }

    const ids = [id]
    for (const current of ids) {
      ids.push(...(childrenByParent.get(current) ?? []))
    }
    return ids
  }

  private withScope(
    entity: DeepPartial<BomMaterialItem>,
    scope?: BomMaterialItemScope
  ): DeepPartial<BomMaterialItem> {
    return {
      ...entity,
      tenantId: scope?.tenantId ?? entity.tenantId,
      organizationId: scope?.organizationId ?? entity.organizationId,
      assistantId: scope?.assistantId ?? entity.assistantId,
      workOrderId: scope?.workOrderId ?? entity.workOrderId
    }
  }

  private mergeWhere(
    where: FindManyOptions<BomMaterialItem>['where'],
    scopeWhere: FindOptionsWhere<BomMaterialItem>
  ): FindManyOptions<BomMaterialItem>['where'] {
    if (Array.isArray(where)) {
      return where.map((item) => ({
        ...item,
        ...scopeWhere
      }))
    }

    return {
      ...(where ?? {}),
      ...scopeWhere
    }
  }

  private scopeWhere(scope?: BomMaterialItemScope): FindOptionsWhere<BomMaterialItem> {
    const where: FindOptionsWhere<BomMaterialItem> = {}

    if (!scope) {
      return where
    }
    if (scope.tenantId) {
      where.tenantId = scope.tenantId
    }
    if (scope.organizationId !== undefined) {
      where.organizationId = scope.organizationId ?? IsNull()
    }
    if (scope.workOrderId !== undefined) {
      where.workOrderId = scope.workOrderId ?? IsNull()
    }

    return where
  }

  private productProfileScopeWhere(scope?: BomMaterialItemScope): FindOptionsWhere<BomProductProfile> {
    const where: FindOptionsWhere<BomProductProfile> = {}

    if (!scope) {
      return where
    }
    if (scope.tenantId) {
      where.tenantId = scope.tenantId
    }
    if (scope.organizationId !== undefined) {
      where.organizationId = scope.organizationId ?? IsNull()
    }

    return where
  }

  private productProfileScopeValues(scope?: BomMaterialItemScope): Partial<BomProductProfile> {
    return {
      tenantId: scope?.tenantId,
      organizationId: scope?.organizationId ?? undefined,
      assistantId: scope?.assistantId ?? undefined
    }
  }

  private requireProductProfileRepository(): Repository<BomProductProfile> {
    if (!this.productProfileRepository) {
      throw new BadRequestException('BOM product profile repository is unavailable')
    }
    return this.productProfileRepository
  }

  private requirePbomUnderstandingService(): PbomUnderstandingService {
    if (!this.pbomUnderstandingService) {
      throw new BadRequestException('PBOM understanding service is unavailable')
    }
    return this.pbomUnderstandingService
  }
}

function normalizeStructureLevel(value: number | string | undefined, index: number) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseInt(value.trim(), 10)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  return index === 0 ? 0 : 1
}

function findParentByLevel(stack: Map<number, BomMaterialItem>, structureLevel: number) {
  for (let level = structureLevel - 1; level >= 0; level -= 1) {
    const parent = stack.get(level)
    if (parent) {
      return parent
    }
  }
  return null
}

function buildMaterialTree(items: BomMaterialItem[]) {
  const byId = new Map<string, BomMaterialItem>()
  const roots: BomMaterialItem[] = []

  for (const item of items) {
    item.children = []
    if (item.id) {
      byId.set(item.id, item)
    }
  }

  for (const item of items) {
    if (item.parentId && byId.has(item.parentId)) {
      byId.get(item.parentId)?.children?.push(item)
    } else {
      roots.push(item)
    }
  }

  return roots
}

const AI_PROFILE_FIELD_KEYS: Array<keyof BomMaterialAiProfileFields> = [
  'model',
  'frameSize',
  'powerKw',
  'poles',
  'voltage',
  'frequency',
  'insulationClass',
  'explosionProofGrade',
  'coolingMethod',
  'environment',
  'protectionGrade',
  'mountingMode',
  'rotationDirection',
  'terminalBoxInletMode',
  'terminalBoxPosition'
]

function requireIdentifier(value: string | undefined, message: string) {
  const normalized = value?.trim()
  if (!normalized) {
    throw new BadRequestException(message)
  }
  return normalized
}

function uniqueMaterialItems(items: BomMaterialItem[]) {
  const byId = new Map<string, BomMaterialItem>()
  const withoutId: BomMaterialItem[] = []
  for (const item of items) {
    if (item.id) {
      byId.set(item.id, item)
    } else {
      withoutId.push(item)
    }
  }
  return [...byId.values(), ...withoutId]
}

function buildManualProductProfileKey(input: UpsertManualBomProductProfileInput) {
  const parts = [
    normalizeOptionalString(input.productCode),
    normalizeOptionalString(input.itemNumber),
    normalizeOptionalString(input.version),
    normalizeOptionalString(input.title)
  ].filter((value): value is string => Boolean(value))
  if (!parts.length) {
    return undefined
  }
  return `manual:${parts.join(':')}`.slice(0, 255)
}

function normalizeProductProfileTextField(field: BomProductProfileTextField) {
  if (PRODUCT_PROFILE_TEXT_FIELDS.includes(field)) {
    return field
  }
  throw new BadRequestException(`Unsupported BOM product profile text field '${field}'`)
}

function normalizeProductProfileTextInputs(
  input: UpsertManualBomProductProfileInput,
  existing: BomProductProfile | null
) {
  return {
    basicProfileText:
      input.basicProfileText === undefined
        ? existing?.basicProfileText
        : normalizeProfileTextFieldValue(input.basicProfileText),
    relationProfileText:
      input.relationProfileText === undefined
        ? existing?.relationProfileText
        : normalizeProfileTextFieldValue(input.relationProfileText),
    tableProfileText:
      input.tableProfileText === undefined
        ? existing?.tableProfileText
        : normalizeProfileTextFieldValue(input.tableProfileText)
  } satisfies ProductProfileTextValues
}

function getProductProfileTexts(profile: BomProductProfile): ProductProfileTextValues {
  return {
    basicProfileText: normalizeProfileTextFieldValue(profile.basicProfileText),
    relationProfileText: normalizeProfileTextFieldValue(profile.relationProfileText),
    tableProfileText: normalizeProfileTextFieldValue(profile.tableProfileText)
  }
}

function normalizeProfileTextFieldValue(value: string | null | undefined) {
  return typeof value === 'string' ? value.trim() : undefined
}

function hasProductProfileText(profileTexts: ProductProfileTextValues) {
  return PRODUCT_PROFILE_TEXT_FIELDS.some((field) => Boolean(profileTexts[field]))
}

function appendProductProfileTextLines(lines: string[], profileTexts: ProductProfileTextValues) {
  appendProductProfileTextSection(lines, '基本技术属性画像', profileTexts.basicProfileText)
  appendProductProfileTextSection(lines, 'BOM组件层级关系画像', profileTexts.relationProfileText)
  appendProductProfileTextSection(lines, 'BOM组件层级表格画像', profileTexts.tableProfileText)
}

function appendProductProfileTextSection(lines: string[], title: string, value: string | undefined) {
  if (!value) {
    return
  }
  if (lines.length) {
    lines.push('')
  }
  lines.push(`## ${title}`, value)
}

function summarizeProductProfileTexts(profileTexts: ProductProfileTextValues) {
  const combined = PRODUCT_PROFILE_TEXT_FIELDS.map((field) => profileTexts[field]).filter(Boolean).join(' ')
  return combined ? summarizeProductProfileText(combined) : undefined
}

function summarizeProductProfileText(text: string) {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.length > 240 ? `${normalized.slice(0, 240)}...` : normalized
}

function clampInteger(value: number | undefined, min: number, max: number, fallback: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

function normalizeProductProfileStatuses(statuses: BomProductProfileStatus[] | undefined) {
  const allowed = new Set<BomProductProfileStatus>(['pending', 'confirmed', 'active', 'archived', 'failed'])
  return uniqueStrings(statuses).filter((status): status is BomProductProfileStatus =>
    allowed.has(status as BomProductProfileStatus)
  )
}

function productProfileMatchesQuery(profile: BomProductProfile, query: string) {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
  if (!tokens.length) {
    return true
  }
  const haystack = [
    profile.profileKey,
    profile.title,
    profile.productCode,
    profile.itemNumber,
    profile.version,
    profile.summary,
    profile.basicProfileText,
    profile.relationProfileText,
    profile.tableProfileText,
    profile.fields ? JSON.stringify(profile.fields) : undefined,
    profile.basicAttributes ? JSON.stringify(profile.basicAttributes) : undefined,
    ...(profile.protocolFeatures ?? [])
  ]
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
  return tokens.every((token) => haystack.includes(token))
}

function toProductProfileContextEntry(profile: BomProductProfile, index: number) {
  const contextText = formatProductProfileContext(profile, index)
  return {
    profileId: profile.id,
    profileKey: profile.profileKey,
    title: profile.title,
    rootId: profile.rootId,
    itemNumber: profile.itemNumber,
    version: profile.version,
    productCode: profile.productCode,
    profileSource: profile.profileSource,
    status: profile.status,
    summary: profile.summary,
    basicProfileText: profile.basicProfileText,
    relationProfileText: profile.relationProfileText,
    tableProfileText: profile.tableProfileText,
    contextText,
    updatedAt: profile.updatedAt
  }
}

function formatProductProfileContext(profile: BomProductProfile, index: number) {
  const title =
    normalizeOptionalString(profile.title) ??
    normalizeOptionalString(profile.profileKey) ??
    normalizeOptionalString(profile.itemNumber) ??
    normalizeOptionalString(profile.productCode) ??
    `BomProductProfile ${index + 1}`
  const lines = [
    `# BomProductProfile ${index + 1}: ${title}`,
    `profileSource: ${profile.profileSource ?? '-'}`,
    `status: ${profile.status ?? '-'}`,
    `profileKey: ${profile.profileKey ?? '-'}`,
    `productCode: ${profile.productCode ?? '-'}`,
    `itemNumber: ${profile.itemNumber ?? '-'}`,
    `version: ${profile.version ?? '-'}`
  ]
  const profileTexts = getProductProfileTexts(profile)
  if (hasProductProfileText(profileTexts)) {
    appendProductProfileTextLines(lines, profileTexts)
    return lines.join('\n')
  }
  if (profile.summary) {
    lines.push('', `summary: ${profile.summary}`)
  }
  if (profile.fields) {
    lines.push(`fields: ${JSON.stringify(profile.fields)}`)
  }
  if (profile.basicAttributes?.length) {
    lines.push(
      `basicAttributes: ${profile.basicAttributes
        .map((attribute) => `${attribute.key}=${attribute.value}`)
        .join('; ')}`
    )
  }
  if (profile.protocolFeatures?.length) {
    lines.push(`protocolFeatures: ${profile.protocolFeatures.join('; ')}`)
  }
  if (profile.componentFacts?.length) {
    lines.push(
      `componentFacts: ${profile.componentFacts.map((fact) => `${fact.key}=${fact.value}`).join('; ')}`
    )
  }
  return lines.join('\n')
}

function mergeImportedBomProductProfile(
  existing: BomProductProfile | null,
  incoming: BomMaterialAiProfile
): BomMaterialAiProfile {
  const current = existing
    ? normalizeBomMaterialAiProfile({
        fields: existing.fields,
        protocolFeatures: existing.protocolFeatures,
        basicAttributes: existing.basicAttributes,
        componentRows: existing.componentRows,
        componentFacts: existing.componentFacts,
        componentHierarchy: existing.componentHierarchy,
        basicProfileText: existing.basicProfileText,
        relationProfileText: existing.relationProfileText,
        tableProfileText: existing.tableProfileText,
        summary: existing.summary,
        evidence: existing.evidence,
        confidence: existing.confidence,
        modelName: existing.modelName,
        modelRationale: existing.modelRationale
      })
    : {}
  return normalizeBomMaterialAiProfile({
    fields: incoming.fields ? { ...current.fields, ...incoming.fields } : current.fields,
    protocolFeatures: incoming.protocolFeatures ?? current.protocolFeatures,
    basicAttributes: incoming.basicAttributes ?? current.basicAttributes,
    componentRows: incoming.componentRows ?? current.componentRows,
    componentFacts: incoming.componentFacts ?? current.componentFacts,
    componentHierarchy: incoming.componentHierarchy ?? current.componentHierarchy,
    basicProfileText: incoming.basicProfileText ?? current.basicProfileText,
    relationProfileText: incoming.relationProfileText ?? current.relationProfileText,
    tableProfileText: incoming.tableProfileText ?? current.tableProfileText,
    summary: incoming.summary ?? current.summary,
    confidence: incoming.confidence ?? current.confidence,
    evidence: incoming.evidence ?? current.evidence,
    modelName: incoming.modelName ?? current.modelName,
    modelRationale: incoming.modelRationale ?? current.modelRationale
  })
}

function upsertProfileListItem<T>(
  current: T[] | undefined,
  next: T,
  matches: (current: T, next: T) => boolean
): T[] {
  const items = [...(current ?? [])]
  const index = items.findIndex((item) => matches(item, next))
  if (index >= 0) {
    items[index] = next
  } else {
    items.push(next)
  }
  return items
}

function sameComponentFactIdentity(
  current: BomProductProfileComponentFact,
  next: BomProductProfileComponentFact
) {
  const currentSource = normalizeProfileIdentity(current.sourceItemId)
  const nextSource = normalizeProfileIdentity(next.sourceItemId)
  if (currentSource || nextSource) {
    return currentSource === nextSource && normalizeProfileIdentity(current.key) === normalizeProfileIdentity(next.key)
  }
  return [
    current.key,
    current.itemNumber,
    current.componentSystem,
    current.assemblyNode,
    current.materialRole
  ].map(normalizeProfileIdentity).join('|') === [
    next.key,
    next.itemNumber,
    next.componentSystem,
    next.assemblyNode,
    next.materialRole
  ].map(normalizeProfileIdentity).join('|')
}

function normalizeProfileIdentity(value: string | undefined) {
  return normalizeOptionalString(value)?.toLocaleLowerCase() ?? ''
}

function normalizeBomMaterialAiProfile(profile: BomMaterialAiProfile): BomMaterialAiProfile {
  const fields = normalizeAiProfileFields(profile.fields)
  const protocolFeatures = uniqueStrings(profile.protocolFeatures)
  const technicalAttributes = normalizeTechnicalAttributes(profile.technicalAttributes)
  const basicAttributes = normalizeProductProfileBasicAttributes(profile.basicAttributes)
  const componentRows = normalizeProductProfileComponentRows(profile.componentRows)
  const componentFacts = normalizeProductProfileComponentFacts(profile.componentFacts)
  const evidence = uniqueStrings(profile.evidence)
  return {
    status: profile.status,
    fields: hasAiProfileFields(fields) ? fields : undefined,
    protocolFeatures: protocolFeatures.length ? protocolFeatures : undefined,
    technicalAttributes: technicalAttributes.length ? technicalAttributes : undefined,
    basicAttributes: basicAttributes.length ? basicAttributes : undefined,
    componentRows: componentRows.length ? componentRows : undefined,
    componentFacts: componentFacts.length ? componentFacts : undefined,
    componentHierarchy: normalizePlainRecord(profile.componentHierarchy),
    basicProfileText: normalizeOptionalString(profile.basicProfileText),
    relationProfileText: normalizeOptionalString(profile.relationProfileText),
    tableProfileText: normalizeOptionalString(profile.tableProfileText),
    summary: normalizeOptionalString(profile.summary),
    confidence:
      typeof profile.confidence === 'number' && Number.isFinite(profile.confidence)
        ? Math.max(0, Math.min(1, profile.confidence))
        : undefined,
    evidence: evidence.length ? evidence : undefined,
    modelName: normalizeOptionalString(profile.modelName),
    modelRationale: normalizeOptionalString(profile.modelRationale),
    requestedAt: normalizeDateLike(profile.requestedAt),
    dispatchedAt: normalizeDateLike(profile.dispatchedAt),
    completedAt: normalizeDateLike(profile.completedAt),
    failedAt: normalizeDateLike(profile.failedAt),
    updatedAt: normalizeDateLike(profile.updatedAt),
    clientMessageId: normalizeOptionalString(profile.clientMessageId),
    conversationId: normalizeOptionalString(profile.conversationId),
    threadId: normalizeOptionalString(profile.threadId),
    errorMessage: normalizeOptionalString(profile.errorMessage)
  }
}

function normalizeAiProfileFields(fields: BomMaterialAiProfileFields | undefined) {
  const normalized: BomMaterialAiProfileFields = {}
  for (const key of AI_PROFILE_FIELD_KEYS) {
    const value = normalizeOptionalString(fields?.[key])
    if (value) {
      normalized[key] = value
    }
  }
  return normalized
}

function hasAiProfileFields(fields: BomMaterialAiProfileFields | undefined) {
  return Boolean(fields && AI_PROFILE_FIELD_KEYS.some((key) => Boolean(fields[key])))
}

function hasAiProfileContent(profile: BomMaterialAiProfile) {
  return Boolean(
    hasAiProfileFields(profile.fields) ||
      profile.protocolFeatures?.length ||
      profile.basicAttributes?.length ||
      profile.componentRows?.length ||
      profile.componentFacts?.length ||
      profile.componentHierarchy ||
      profile.basicProfileText ||
      profile.relationProfileText ||
      profile.tableProfileText ||
      profile.summary
  )
}

function normalizeProductProfileBasicAttributes(
  attributes: BomProductProfileBasicAttribute[] | undefined
): BomProductProfileBasicAttribute[] {
  if (!attributes?.length) {
    return []
  }
  const seen = new Set<string>()
  const result: BomProductProfileBasicAttribute[] = []
  for (const attribute of attributes) {
    const key = normalizeOptionalString(attribute.key)
    const value = normalizeOptionalString(attribute.value)
    if (!key || !value) {
      continue
    }
    const dedupeKey = [key, value, normalizeOptionalString(attribute.source)].filter(Boolean).join('|').toLowerCase()
    if (seen.has(dedupeKey)) {
      continue
    }
    seen.add(dedupeKey)
    result.push({
      key,
      label: normalizeOptionalString(attribute.label),
      value,
      normalizedValue: normalizeOptionalString(attribute.normalizedValue),
      unit: normalizeOptionalString(attribute.unit),
      category: normalizeOptionalString(attribute.category),
      source: normalizeOptionalString(attribute.source) as BomProductProfileBasicAttribute['source'],
      status: attribute.status,
      description: normalizeOptionalString(attribute.description),
      evidenceText: normalizeOptionalString(attribute.evidenceText),
      confidence: normalizeConfidence(attribute.confidence)
    })
  }
  return result
}

export function normalizeProductProfileComponentRows(
  rows: BomProductProfileComponentRow[] | undefined
): BomProductProfileComponentRow[] {
  if (!rows?.length) {
    return []
  }
  const seen = new Set<string>()
  const result: BomProductProfileComponentRow[] = []
  for (const row of rows) {
    const roleKey = normalizeProfileRoleKey(row.roleKey)
    const componentSystem = normalizeOptionalString(row.componentSystem)
    const assemblyNode = normalizeOptionalString(row.assemblyNode)
    const materialRole = normalizeOptionalString(row.materialRole)
    const sapCandidateMaterial = normalizeOptionalString(row.sapCandidateMaterial)
    const partDescription = normalizeOptionalString(row.partDescription)
    if (!roleKey && !componentSystem && !assemblyNode && !materialRole && !sapCandidateMaterial && !partDescription) {
      continue
    }
    const dedupeKey = [
      normalizeOptionalString(row.levelPath),
      roleKey,
      componentSystem,
      assemblyNode,
      materialRole,
      sapCandidateMaterial,
      normalizeOptionalString(row.sourceItemId),
      normalizeOptionalString(row.itemNumber)
    ]
      .filter(Boolean)
      .join('|')
      .toLowerCase()
    if (dedupeKey && seen.has(dedupeKey)) {
      continue
    }
    if (dedupeKey) {
      seen.add(dedupeKey)
    }
    result.push({
      roleKey,
      roleCardinality: row.roleCardinality,
      levelPath: normalizeOptionalString(row.levelPath),
      parentNode: normalizeOptionalString(row.parentNode),
      componentSystem,
      assemblyNode,
      materialRole,
      materialFeatures: normalizeOptionalString(row.materialFeatures),
      sapCandidateMaterial,
      partDescription,
      sourceItemId: normalizeOptionalString(row.sourceItemId),
      itemNumber: normalizeOptionalString(row.itemNumber),
      quantity: normalizeOptionalString(row.quantity),
      unit: normalizeOptionalString(row.unit),
      evidenceText: normalizeOptionalString(row.evidenceText),
      confidence: normalizeConfidence(row.confidence)
    })
  }
  return result
}

function normalizeProfileRoleKey(value: string | undefined): string | undefined {
  const key = normalizeOptionalString(value)
    ?.toLocaleLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return key || undefined
}

function normalizeProductProfileComponentFacts(
  facts: BomProductProfileComponentFact[] | undefined
): BomProductProfileComponentFact[] {
  if (!facts?.length) {
    return []
  }
  const seen = new Set<string>()
  const result: BomProductProfileComponentFact[] = []
  for (const fact of facts) {
    const key = normalizeOptionalString(fact.key)
    const value = normalizeOptionalString(fact.value)
    if (!key || !value) {
      continue
    }
    const dedupeKey = [
      normalizeOptionalString(fact.componentSystem),
      normalizeOptionalString(fact.assemblyNode),
      normalizeOptionalString(fact.materialRole),
      key,
      value,
      normalizeOptionalString(fact.sourceItemId),
      normalizeOptionalString(fact.itemNumber)
    ]
      .filter(Boolean)
      .join('|')
      .toLowerCase()
    if (seen.has(dedupeKey)) {
      continue
    }
    seen.add(dedupeKey)
    result.push({
      componentSystem: normalizeOptionalString(fact.componentSystem),
      assemblyNode: normalizeOptionalString(fact.assemblyNode),
      materialRole: normalizeOptionalString(fact.materialRole),
      key,
      value,
      normalizedValue: normalizeOptionalString(fact.normalizedValue),
      sourceItemId: normalizeOptionalString(fact.sourceItemId),
      itemNumber: normalizeOptionalString(fact.itemNumber),
      evidenceText: normalizeOptionalString(fact.evidenceText),
      confidence: normalizeConfidence(fact.confidence)
    })
  }
  return result
}

function normalizeTechnicalAttributes(
  attributes: BomContractProductTechnicalAttribute[] | undefined
): BomContractProductTechnicalAttribute[] {
  if (!attributes?.length) {
    return []
  }
  return attributes
    .map((attribute): BomContractProductTechnicalAttribute | null => {
      const key = normalizeOptionalString(attribute.key)
      const value = normalizeOptionalString(attribute.value)
      if (!key || !value) {
        return null
      }
      return {
        id: normalizeOptionalString(attribute.id),
        contractId: normalizeOptionalString(attribute.contractId),
        contractNo: normalizeOptionalString(attribute.contractNo),
        lineNo: normalizeOptionalString(attribute.lineNo),
        key,
        label: normalizeOptionalString(attribute.label),
        value,
        normalizedValue: normalizeOptionalString(attribute.normalizedValue),
        category: normalizeOptionalString(attribute.category),
        sourceRole: attribute.sourceRole,
        sourceDocumentName: normalizeOptionalString(attribute.sourceDocumentName),
        page: attribute.page,
        evidenceText: normalizeOptionalString(attribute.evidenceText),
        confidence:
          typeof attribute.confidence === 'number' && Number.isFinite(attribute.confidence)
            ? Math.max(0, Math.min(1, attribute.confidence))
            : undefined,
        appliesToLineNos: attribute.appliesToLineNos
      }
    })
    .filter((attribute): attribute is BomContractProductTechnicalAttribute => Boolean(attribute))
}

function preserveReviewedProductProfileStatus(
  current: BomProductProfileStatus | undefined,
  aiStatus: BomMaterialAiProfile['status']
): BomProductProfileStatus {
  if (current === 'active' || current === 'confirmed') {
    return current
  }
  if (aiStatus === 'failed') {
    return 'failed'
  }
  return 'pending'
}

function uniqueStrings(values: string[] | undefined) {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values ?? []) {
    const normalized = normalizeOptionalString(value)
    if (!normalized) {
      continue
    }
    const key = normalized.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(normalized)
  }
  return result
}

function normalizeOptionalString(value: string | null | undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function normalizeConfidence(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined
}

function normalizeDateLike(value: Date | string | undefined) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString()
  }
  return typeof value === 'string' ? normalizeOptionalString(value) : undefined
}

function parseDateLike(value: Date | string | undefined) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value
  }
  if (typeof value === 'string') {
    const parsed = new Date(value)
    return Number.isFinite(parsed.getTime()) ? parsed : undefined
  }
  return undefined
}

function normalizePlainRecord(value: Record<string, unknown> | undefined) {
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    return undefined
  }
  return value
}
