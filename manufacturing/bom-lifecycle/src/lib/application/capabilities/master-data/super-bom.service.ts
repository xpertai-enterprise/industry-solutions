import { assertSuperBomVersion, superBomNumbering, nextSuperBomVersion, type SuperBomUpgrade } from '../../../domain/super-bom-version'
import { PbomRootEntity } from '../../../infrastructure/entities/pbom.entities'
import { CaseMasterDataContextEntity } from '../../../infrastructure/entities/case-configuration.entities'
import { superBomFeatureDefinitionSchema, superBomFeatureAssignmentSchema, superBomObjectClassSchema, superBomComponentRoleSchema } from '../../../domain/super-bom-characteristics'
import { descriptionCoverageSchema, validateDescriptionCoverage } from '../../../domain/super-bom-description'
import { parseSuperBomImportPackage } from '../../../domain/super-bom-import-package'
import { descriptionCoverage, semanticSummary } from '../../../domain/super-bom-import-model'
import { SuperBomImportDatasetEntity, SuperBomSemanticFactEntity, SuperBomSourceFactEntity } from '../../../infrastructure/entities/super-bom-import.entities'
import { emptySuperBomModel, upsertSuperBomFeature } from '../../../domain/super-bom-model'
import { getSuperBomFeatures } from '../../../domain/super-bom-model'
import { FeatureChangeRequestEntity } from '../../../document-bom/evolution/entities'
import { createHash } from 'node:crypto'
import { Injectable, Optional } from '@nestjs/common'
import { BomRuleAdminService } from '../../../evolution/bom-rule-admin.service'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository, type EntityManager } from 'typeorm'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import {
  superBomFeatureBindingSchema,
  superBomFeatureSchema,
  superBomModelSchema,
  superBomNodeSchema,
  superBomRequirementCategorySchema,
  superBomRuleSchema,
  superBomSourceEvidenceSchema,
  type SuperBomFeature,
  type SuperBomFeatureBinding,
  type SuperBomModel,
  type SuperBomNode,
  type SuperBomRequirementCategory,
  type SuperBomRule,
  type SuperBomSourceEvidence
} from '../../../domain/super-bom-model'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../../infrastructure/entities/master-data.entities'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { normalizeImportedFileDescription } from '../../nodes/source-package/uploaded-file-name'

@Injectable()
export class SuperBomService {
  constructor(
    @InjectRepository(SuperBomFamilyEntity)
    private readonly familyRepository: Repository<SuperBomFamilyEntity>,
    @InjectRepository(SuperBomVersionEntity)
    private readonly versionRepository: Repository<SuperBomVersionEntity>,
    @Optional() private readonly rules?: BomRuleAdminService
  ) {}

  async listLibrary(scope: LifecycleScope) {
    const families = await this.familyRepository.find({ where: scopedWhere(scope, {}), order: { updatedAt: 'DESC' } })
    const ids = families.map((item) => item.id)
    const versions = ids.length ? await this.versionRepository.find({
      where: scopedWhere(scope, { familyId: In(ids) }), order: { createdAt: 'DESC' }
    }) : []
    return families.map((family) => ({
      ...familyDto(family),
      numbering: superBomNumbering(versions.filter(v => v.familyId === family.id)),
      totalVersionCount: versions.filter(version => version.familyId === family.id).length,
      versions: versions.filter((version) => version.familyId === family.id && version.model['schemaVersion'] === 2).map(versionDto)
    }))
  }

  async getVersion(scope: LifecycleScope, versionId: string) {
    const version = await this.requireVersion(scope, versionId)
    const family = await this.requireFamily(scope, version.familyId)
    const request = version.evolutionRequestId
      ? await this.versionRepository.manager.getRepository(FeatureChangeRequestEntity).findOneBy(scopedWhere(scope, {
          id: version.evolutionRequestId, familyId: version.familyId, draftVersionId: version.id
        }))
      : null
    return { family: familyDto(family), version: { ...versionDto(version), evolutionChangeId: request?.platformChangeId ?? null }, ...version.model }
  }

  async getVersionSummary(scope: LifecycleScope, versionId: string) {
    const version = await this.requireVersion(scope, versionId)
    const family = await this.requireFamily(scope, version.familyId)
    const model = superBomModelSchema.parse(version.model)
    return { family: familyDto(family), version: versionDto(version), diagnostics: validateDraftModel(model) }
  }

  async listItems(scope: LifecycleScope, input: {
    versionId: string
    itemType: SuperBomItemType
    page?: number
    pageSize?: number
  }) {
    const version = await this.requireVersion(scope, input.versionId)
    const model = superBomModelSchema.parse(version.model)
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 30))
    const items = modelSection(model, input.itemType)
    return {
      versionId: version.id,
      revision: version.revision,
      itemType: input.itemType,
      items: items.slice((page - 1) * pageSize, page * pageSize),
      total: items.length,
      page,
      pageSize
    }
  }

  async createFamily(scope: LifecycleScope, input: { code: string; name: string; description?: string }, options: { initialDraft?: boolean } = {}) {
    const code = normalizeKey(input.code)
    if (!code) throw new Error('产品族编码不能为空')
    return this.familyRepository.manager.transaction(async manager => {
      const families = manager.getRepository(SuperBomFamilyEntity)
      if (await families.findOne({ where: scopedWhere(scope, { code }) })) throw new Error(`超级 BOM 产品族 ${code} 已存在`)
      const family = await families.save(families.create({
        ...scopedColumns(scope), code, name: requiredText(input.name, '产品族名称'),
        description: optionalText(input.description), status: 'active'
      }))
      // Manifest import supplies an explicit version and creates it through createDraft.
      const version = options.initialDraft === false ? undefined : await this.insertInitialDraft(manager, scope, family.id)
      return { ...familyDto(family), ...(version ? { version: versionDto(version) } : {}) }
    })
  }

  async ensureInitialDraft(scope: LifecycleScope, familyId: string) {
    const version = await this.versionRepository.manager.transaction(async manager => {
      const family = await manager.getRepository(SuperBomFamilyEntity).findOneOrFail({
        where: scopedWhere(scope, { id: familyId }), lock: { mode: 'pessimistic_write' }
      })
      if (family.status !== 'active') throw new Error('请先启用产品族')
      const history = await manager.getRepository(SuperBomVersionEntity).find({ where: scopedWhere(scope, { familyId }) })
      if (!history.length) return this.insertInitialDraft(manager, scope, familyId)
      if (history.length === 1 && history[0].status === 'draft' && history[0].model['schemaVersion'] === 2) return history[0]
      throw new Error('产品族已有版本，请刷新后选择要导入的草稿')
    })
    return this.getVersion(scope, version.id)
  }

  private insertInitialDraft(manager: EntityManager, scope: LifecycleScope, familyId: string) {
    const versions = manager.getRepository(SuperBomVersionEntity)
    return versions.save(versions.create({ ...scopedColumns(scope), familyId,
      version: nextSuperBomVersion([]), status: 'draft', revision: 1, model: cloneJson(emptySuperBomModel() as JsonObject) }))
  }

  async updateFamily(scope: LifecycleScope, familyId: string, input: { name: string; description?: string }) {
    const family = await this.requireFamily(scope, familyId)
    family.name = requiredText(input.name, '产品族名称')
    family.description = optionalText(input.description)
    return familyDto(await this.familyRepository.save(family))
  }

  async setFamilyStatus(scope: LifecycleScope, familyId: string, status: 'active' | 'inactive') {
    const family = await this.requireFamily(scope, familyId)
    family.status = status
    return familyDto(await this.familyRepository.save(family))
  }

  async createDraft(scope: LifecycleScope, input: {
    familyId: string; version?: string; upgrade?: SuperBomUpgrade; baseVersionId?: string; changeSummary?: string; evolutionRequestId?: string
  }) {
    const family = await this.requireFamily(scope, input.familyId)
    const base = input.baseVersionId ? await this.requireVersion(scope, input.baseVersionId) : undefined
    if (base && base.familyId !== family.id) throw new Error('基准版本不属于当前产品族')
    const entity = await this.versionRepository.manager.transaction(async manager => {
      const repository = manager.getRepository(SuperBomVersionEntity)
      await manager.getRepository(SuperBomFamilyEntity).findOneOrFail({ where: scopedWhere(scope, { id: family.id }), lock: { mode: 'pessimistic_write' } })
      const history = await repository.find({ where: scopedWhere(scope, { familyId: family.id }) })
      const existing = input.evolutionRequestId ? history.find(v => v.evolutionRequestId === input.evolutionRequestId && v.status === 'draft') : undefined
      if (existing) return existing
      const versionName = input.version ? assertSuperBomVersion(input.version, history) : nextSuperBomVersion(history, input.upgrade)
      const lockedBase = base ? await repository.findOneOrFail({ where: scopedWhere(scope, { id: base.id }), lock: { mode: 'pessimistic_write' } }) : undefined
      const model = lockedBase ? superBomModelSchema.parse(lockedBase.model) : emptySuperBomModel()
      for (const ref of model.importDatasetRefs) delete ref.semanticHash
      const created = await repository.save(repository.create({ ...scopedColumns(scope), familyId: family.id, version: versionName, status: 'draft', revision: 1,
        baseVersionId: base?.id, evolutionRequestId: input.evolutionRequestId, changeSummary: optionalText(input.changeSummary), model: cloneJson(model as JsonObject) }))
      if (lockedBase && model.importDatasetRefs.length) {
        const semantic = manager.getRepository(SuperBomSemanticFactEntity)
        const rows = await semantic.find({ where: scopedWhere(scope, { versionId: lockedBase.id }) })
        for (let i = 0; i < rows.length; i += 300) await semantic.save(rows.slice(i, i + 300).map(row => semantic.create({ ...scopedColumns(scope), versionId: created.id,
          datasetId: row.datasetId, kind: row.kind, key: row.key, descriptionKey: row.descriptionKey, configurationId: row.configurationId, payload: row.payload })), { reload: false })
      }
      return created
    })
    return this.getVersion(scope, entity.id)
  }

  async saveModel(scope: LifecycleScope, versionId: string, raw: JsonObject) {
    if (raw['schemaVersion'] !== 2) throw new Error('unsupported_super_bom_format: 仅支持 schemaVersion 2')
    const parsed = superBomModelSchema.parse(raw)
    validateSuperBomModelReferences(parsed)
    await this.versionRepository.manager.transaction(async manager => {
      const repository = manager.getRepository(SuperBomVersionEntity)
      const version = await repository.findOne({ where: scopedWhere(scope, { id: versionId }), lock: { mode: 'pessimistic_write' } })
      if (!version || version.model['schemaVersion'] !== 2) throw new Error('unsupported_super_bom_format')
      if (version.status !== 'draft') throw new Error('仅草稿版本允许修改')
      if (parsed.expectedRevision !== version.revision) throw new Error('超级 BOM 版本冲突：刷新后重试')
      if (JSON.stringify(parsed.importDatasetRefs) !== JSON.stringify(version.model['importDatasetRefs'])) throw new Error('来源数据集引用仅可通过全量导入操作维护')
      await validateSourceReferences(manager, scope, version.id, parsed)
      const { expectedRevision: _expectedRevision, ...model } = parsed
      version.model = cloneJson(model as JsonObject); version.revision += 1; version.contentHash = undefined
      await repository.save(version)
    })
    return this.getVersion(scope, versionId)
  }

  registerEvidence(scope: LifecycleScope, input: DraftMutationInput & { evidence: SuperBomSourceEvidence }) {
    const evidence = superBomSourceEvidenceSchema.parse(input.evidence)
    return this.mutateDraft(scope, input, (model) => {
      upsertBy(model.sourceEvidence, evidence, (item) => item.id === evidence.id)
      return { itemType: 'evidence' as const, itemKey: evidence.id }
    })
  }

  upsertCategory(scope: LifecycleScope, input: DraftMutationInput & { category: SuperBomRequirementCategory }) {
    const category = superBomRequirementCategorySchema.parse(input.category)
    return this.mutateDraft(scope, input, (model) => {
      upsertBy(model.requirementCategories, category, (item) => item.code === category.code)
      return { itemType: 'category' as const, itemKey: category.code }
    })
  }

  upsertFeature(scope: LifecycleScope, input: DraftMutationInput & { feature: SuperBomFeature }) {
    const feature = superBomFeatureSchema.parse(input.feature)
    return this.mutateDraft(scope, input, (model) => {
      upsertSuperBomFeature(model, feature)
      return { itemType: 'feature' as const, itemKey: feature.key }
    })
  }

  upsertDefinition(scope: LifecycleScope, input: DraftMutationInput & { definition: unknown }) {
    const value = superBomFeatureDefinitionSchema.parse(input.definition)
    return this.mutateDraft(scope, input, model => { upsertBy(model.featureDefinitions, value, item => item.key === value.key); return { itemType: 'definition', itemKey: value.key } })
  }
  upsertAssignment(scope: LifecycleScope, input: DraftMutationInput & { assignment: unknown }) {
    const value = superBomFeatureAssignmentSchema.parse(input.assignment)
    return this.mutateDraft(scope, input, model => { upsertBy(model.featureAssignments, value, item => item.key === value.key); return { itemType: 'assignment', itemKey: value.key } })
  }
  upsertObjectClass(scope: LifecycleScope, input: DraftMutationInput & { objectClass: unknown }) {
    const value = superBomObjectClassSchema.parse(input.objectClass)
    return this.mutateDraft(scope, input, model => { upsertBy(model.objectClasses, value, item => item.key === value.key); return { itemType: 'object_class', itemKey: value.key } })
  }
  upsertComponentRole(scope: LifecycleScope, input: DraftMutationInput & { componentRole: unknown }) {
    const value = superBomComponentRoleSchema.parse(input.componentRole)
    return this.mutateDraft(scope, input, model => { upsertBy(model.componentRoles, value, item => item.key === value.key); return { itemType: 'component_role', itemKey: value.key } })
  }

  upsertBinding(scope: LifecycleScope, input: DraftMutationInput & { binding: SuperBomFeatureBinding }) {
    const binding = superBomFeatureBindingSchema.parse(input.binding)
    return this.mutateDraft(scope, input, (model) => {
      const key = bindingKey(binding)
      upsertBy(model.featureBindings, binding, (item) => bindingKey(item) === key)
      return { itemType: 'binding' as const, itemKey: key }
    })
  }

  upsertNode(scope: LifecycleScope, input: DraftMutationInput & { node: SuperBomNode }) {
    const node = superBomNodeSchema.parse(input.node)
    return this.mutateDraft(scope, input, (model) => {
      upsertBy(model.nodes, node, (item) => item.nodeKey === node.nodeKey)
      return { itemType: 'node' as const, itemKey: node.nodeKey }
    })
  }

  upsertRule(scope: LifecycleScope, input: DraftMutationInput & { rule: SuperBomRule }) {
    const rule = superBomRuleSchema.parse(input.rule)
    return this.mutateDraft(scope, input, (model) => {
      upsertBy(model.rules, rule, (item) => item.code === rule.code)
      return { itemType: 'rule' as const, itemKey: rule.code }
    })
  }

  removeItem(scope: LifecycleScope, input: DraftMutationInput & { itemType: SuperBomMutableItemType; itemKey: string }) {
    return this.mutateDraft(scope, input, (model) => {
      removeModelItem(model, input.itemType, input.itemKey.trim())
      return { itemType: input.itemType, itemKey: input.itemKey.trim() }
    })
  }

  async validateDraft(scope: LifecycleScope, versionId: string) {
    const version = await this.requireVersion(scope, versionId)
    const model = superBomModelSchema.parse(version.model)
    return { versionId: version.id, revision: version.revision, status: version.status, ...validateDraftModel(model) }
  }

  async publish(scope: LifecycleScope, versionId: string, expectedRevision?: number) {
    const version = await this.requireVersion(scope, versionId)
    if (version.status !== 'draft') throw new Error('仅草稿版本允许发布')
    if (expectedRevision !== undefined && version.revision !== expectedRevision) {
      throw new Error(`超级 BOM 版本冲突：期望 R${expectedRevision}，当前 R${version.revision}`)
    }
    if (version.evolutionRequestId) throw new Error('Evolution drafts require the reviewed resource publication action')
    await this.versionRepository.manager.transaction(async (manager) => {
      await this.publishInTransaction(manager, scope, versionId, expectedRevision)
    })
    await this.rules?.ensureMissing(scope, ['bom.feature_binding'])
    return this.getVersion(scope, version.id)
  }

  /** Shared publication primitive. Evolution authorization is checked against the durable request. */
  async publishInTransaction(manager: EntityManager, scope: LifecycleScope, versionId: string,
    expectedRevision?: number, authorization?: { requestId: string; approvalId: string; candidateHash: string }) {
    const found = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: versionId }))
    const family = await manager.getRepository(SuperBomFamilyEntity).findOneOrFail({
      where: scopedWhere<SuperBomFamilyEntity>(scope, { id: found.familyId }), lock: { mode: 'pessimistic_write' }
    })
    const repository = manager.getRepository(SuperBomVersionEntity)
    const version = await repository.findOneOrFail({ where: scopedWhere<SuperBomVersionEntity>(scope, { id: versionId }), lock: { mode: 'pessimistic_write' } })
    if (version.status !== 'draft') throw new Error('仅草稿版本允许发布')
    if (expectedRevision !== undefined && expectedRevision !== version.revision) throw new Error('超级 BOM 版本冲突')
    if (version.baseVersionId && family.activeVersionId !== version.baseVersionId) throw new Error('超级 BOM 基线已变化，请重新评估')
    const parsed = superBomModelSchema.parse(version.model)
    validatePublishable(parsed)
    await validateSourceReferences(manager, scope, version.id, parsed)
    for (const ref of parsed.importDatasetRefs) {
      const dataset = await manager.getRepository(SuperBomImportDatasetEntity).findOne({ where: scopedWhere(scope, { id: ref.datasetId, familyId: version.familyId }) })
      if (!dataset || dataset.sourceHash !== ref.sourceHash || dataset.packageHash !== ref.packageHash) throw new Error('super_bom_dataset_reference_invalid')
      const source = await manager.getRepository(SuperBomImportDatasetEntity).createQueryBuilder('dataset').addSelect('dataset.packageBytes').where(scopedWhere(scope, { id: dataset.id })).getOneOrFail()
      const imported = await parseSuperBomImportPackage(source.packageBytes)
      const rows = await manager.getRepository(SuperBomSemanticFactEntity).find({ where: scopedWhere(scope, { versionId: version.id, datasetId: dataset.id, kind: 'description' }), order: { key: 'ASC' } })
      const coverage = rows.map(row => descriptionCoverageSchema.parse(row.payload))
      validateDescriptionCoverage(coverage, descriptionCoverage(imported))
      if (coverage.some(row => row.status !== 'reviewed' || !row.objectClassRef || !parsed.objectClasses.some(c => c.key === row.objectClassRef))) throw new Error('来源描述与类别映射尚未完成工程复核，不能发布')
      ref.semanticHash = semanticSummary(coverage).coverageHash
    }
    version.model = cloneJson(parsed as JsonObject)
    const contentHash = createHash('sha256').update(JSON.stringify(parsed)).digest('hex')
    if (version.evolutionRequestId) {
      const request = await manager.getRepository(FeatureChangeRequestEntity).findOneBy(scopedWhere<FeatureChangeRequestEntity>(scope, { id: version.evolutionRequestId }))
      if (!authorization || !request || request.status !== 'tested' || request.id !== authorization.requestId || request.draftVersionId !== version.id ||
          request.draftRevision !== version.revision || request.draftHash !== contentHash || request.candidateHash !== authorization.candidateHash ||
          request.approval?.approvalId !== authorization.approvalId || request.approval.decision !== 'approved' ||
          request.approval.candidateHash !== contentHash || !request.evaluation?.passed || request.evaluation.candidateHash !== contentHash ||
          request.evaluation.runId !== request.approval.evaluationRunId || request.baselineHash !== (await repository.findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: version.baseVersionId }))).contentHash) {
        throw new Error('Evolution approval, tests and immutable candidate must match this draft')
      }
    }
    const history = await repository.find({ where: scopedWhere(scope, { familyId: version.familyId }) })
    assertSuperBomVersion(version.version, history.filter(v => v.id !== version.id))
    await repository.update(scopedWhere<SuperBomVersionEntity>(scope, { familyId: version.familyId, status: 'published' }), { status: 'superseded' })
    version.status = 'published'; version.contentHash = contentHash; version.publishedById = scope.userId; version.publishedAt = new Date()
    await repository.save(version)
    family.activeVersionId = version.id; family.status = 'active'
    await manager.getRepository(SuperBomFamilyEntity).save(family)
    return version
  }

  async renumberDraft(scope: LifecycleScope, versionId: string, upgrade: SuperBomUpgrade, expectedRevision: number) {
    return this.changeDraftNumber(scope, versionId, expectedRevision, history => nextSuperBomVersion(history, upgrade))
  }

  // Preserve the existing API while applying the same release and uniqueness rules.
  async renameDraft(scope: LifecycleScope, versionId: string, name: string, expectedRevision: number) {
    return this.changeDraftNumber(scope, versionId, expectedRevision, history => assertSuperBomVersion(name, history.filter(v => v.id !== versionId)))
  }

  private async changeDraftNumber(scope: LifecycleScope, versionId: string, expectedRevision: number,
    allocate: (history: SuperBomVersionEntity[]) => string) {
    await this.versionRepository.manager.transaction(async manager => {
      const repository = manager.getRepository(SuperBomVersionEntity)
      const found = await repository.findOne({ where: scopedWhere(scope, { id: versionId }) })
      if (!found || found.status !== 'draft') throw new Error('仅草稿版本允许调整编号')
      await manager.getRepository(SuperBomFamilyEntity).findOneOrFail({ where: scopedWhere(scope, { id: found.familyId }), lock: { mode: 'pessimistic_write' } })
      const version = await repository.findOneOrFail({ where: scopedWhere(scope, { id: versionId }), lock: { mode: 'pessimistic_write' } })
      if (version.status !== 'draft') throw new Error('仅草稿版本允许调整编号')
      if (version.revision !== expectedRevision) throw new Error('超级 BOM 版本冲突：刷新后重试')
      const history = await repository.find({ where: scopedWhere(scope, { familyId: version.familyId }) })
      version.version = allocate(history)
      version.revision += 1
      await repository.save(version)
    })
    return this.getVersion(scope, versionId)
  }

  async deleteFamily(scope: LifecycleScope, familyId: string) {
    return this.familyRepository.manager.transaction(async manager => {
      const families = manager.getRepository(SuperBomFamilyEntity)
      const family = await families.findOne({ where: scopedWhere(scope, { id: familyId }), lock: { mode: 'pessimistic_write' } })
      if (!family) throw new Error('超级 BOM 产品族不存在')
      const versions = await manager.getRepository(SuperBomVersionEntity).count({ where: scopedWhere(scope, { familyId }) })
      const datasets = await manager.getRepository(SuperBomImportDatasetEntity).count({ where: scopedWhere(scope, { familyId }) })
      const pboms = await manager.getRepository(PbomRootEntity).count({ where: scopedWhere(scope, { superBomFamilyId: familyId }) })
      const contexts = await manager.getRepository(CaseMasterDataContextEntity).count({ where: scopedWhere(scope, { superBomFamilyId: familyId }) })
      if (versions || datasets || pboms || contexts || family.activeVersionId) throw new Error('仅空产品族允许删除；有历史版本或来源数据时请停用')
      await families.delete(scopedWhere(scope, { id: familyId }))
      return { familyId }
    })
  }

  async deleteDraft(scope: LifecycleScope, versionId: string, expectedRevision?: number) {
    return this.versionRepository.manager.transaction(async manager => {
      const repository = manager.getRepository(SuperBomVersionEntity)
      const version = await repository.findOne({ where: scopedWhere(scope, { id: versionId }), lock: { mode: 'pessimistic_write' } })
      if (!version || version.status !== 'draft') throw new Error('仅草稿版本允许删除')
      if (expectedRevision !== undefined && version.revision !== expectedRevision) throw new Error('超级 BOM 版本冲突：刷新后重试')
      if (superBomModelSchema.parse(version.model).importDatasetRefs.length) throw new Error('来源数据集关联的版本需要保留，可停用产品族')
      if (await repository.count({ where: scopedWhere(scope, { baseVersionId: version.id }) })) throw new Error('此版本已被修订引用，需要保留')
      for (const entity of [PbomRootEntity, CaseMasterDataContextEntity]) if (await manager.getRepository(entity).count({ where: scopedWhere(scope, { superBomVersionId: version.id }) })) throw new Error('此版本已被业务数据引用，需要保留')
      await repository.delete(scopedWhere(scope, { id: version.id, status: 'draft' }))
      return { familyId: version.familyId, versionId: version.id }
    })
  }

  private async mutateDraft(
    scope: LifecycleScope,
    input: DraftMutationInput,
    mutate: (model: SuperBomModel) => { itemType: SuperBomMutableItemType; itemKey: string }
  ) {
    return this.versionRepository.manager.transaction(async manager => {
      const repository = manager.getRepository(SuperBomVersionEntity)
      const version = await repository.findOne({ where: scopedWhere(scope, { id: input.versionId }), lock: { mode: 'pessimistic_write' } })
      if (!version || version.model['schemaVersion'] !== 2) throw new Error('unsupported_super_bom_format')
      if (version.status !== 'draft') throw new Error('仅草稿版本允许修改')
      if (version.revision !== input.expectedRevision) throw new Error(`超级 BOM 版本冲突：期望 R${input.expectedRevision}，当前 R${version.revision}`)
      const model = superBomModelSchema.parse(version.model)
      const changed = mutate(model)
      const validated = superBomModelSchema.parse(model)
      validateSuperBomModelReferences(validated)
      await validateSourceReferences(manager, scope, version.id, validated)
      version.model = cloneJson(validated as JsonObject); version.revision += 1
      version.changeSummary = requiredText(input.changeSummary, '变更摘要'); version.contentHash = undefined
      await repository.save(version)
      return { versionId: version.id, familyId: version.familyId, revision: version.revision, changed, counts: modelCounts(validated), diagnostics: validateDraftModel(validated) }
    })
  }

  private async requireFamily(scope: LifecycleScope, id: string) {
    const entity = await this.familyRepository.findOne({ where: scopedWhere(scope, { id }) })
    if (!entity) throw new Error('超级 BOM 产品族不存在')
    return entity
  }

  private async requireVersion(scope: LifecycleScope, id: string) {
    const entity = await this.versionRepository.findOne({ where: scopedWhere(scope, { id }) })
    if (!entity) throw new Error('超级 BOM 版本不存在')
    if (entity.model['schemaVersion'] !== 2) throw new Error('unsupported_super_bom_format')
    return entity
  }
}

function emptyModel(): JsonObject { return cloneJson(emptySuperBomModel() as JsonObject) }

async function validateSourceReferences(manager: EntityManager, scope: LifecycleScope, versionId: string, model: SuperBomModel) {
  const targets = [...model.featureAssignments.map(a => ({ kind: a.ownerKind, ref: a.ownerRef })), ...model.featureUsages.map(u => ({ kind: u.targetOwnerKind, ref: u.targetOwnerRef }))].filter(t => ['material', 'node_instance'].includes(t.kind))
  for (const target of targets) {
    const rows = model.importDatasetRefs.length ? await manager.getRepository(SuperBomSourceFactEntity).find({ where: scopedWhere(scope, {
      datasetId: In(model.importDatasetRefs.map(ref => ref.datasetId)), kind: target.kind === 'material' ? 'material' : 'node' }) }) : []
    if (!rows.some(row => row.key === target.ref || row.payload[target.kind === 'material' ? 'materialNumber' : 'nodeKey'] === target.ref)) throw new Error(`source_owner_reference_missing:${target.ref}`)
  }
  if (!model.importDatasetRefs.length) return
  const definitions = new Set(model.featureDefinitions.map(d => d.key))
  for (const ref of model.importDatasetRefs) {
    const fields = await manager.getRepository(SuperBomSourceFactEntity).find({ where: scopedWhere(scope, { datasetId: ref.datasetId, kind: 'field' }) })
    for (const field of fields) if (typeof field.payload['featureKey'] === 'string' && !definitions.has(field.payload['featureKey'])) throw new Error(`source_feature_definition_required:${field.payload['featureKey']}`)
    const values = await manager.getRepository(SuperBomSourceFactEntity).find({ where: scopedWhere(scope, { datasetId: ref.datasetId, kind: 'value' }) })
    for (const value of values) if (!model.featureAssignments.some(a => a.key === value.payload['assignmentRef'] && a.definitionRef === value.payload['definitionRef'])) throw new Error(`source_value_assignment_required:${value.payload['assignmentRef']}`)
    const rows = await manager.getRepository(SuperBomSemanticFactEntity).find({ where: scopedWhere(scope, { versionId, datasetId: ref.datasetId, kind: 'description' }) })
    for (const row of rows) {
      const coverage = descriptionCoverageSchema.parse(row.payload)
      if (coverage.objectClassRef && !model.objectClasses.some(c => c.key === coverage.objectClassRef) || coverage.componentRoleRef && !model.componentRoles.some(r => r.key === coverage.componentRoleRef)) throw new Error(`source_review_owner_reference_required:${row.key}`)
      for (const fragment of coverage.fragments) if (fragment.definitionRef && !definitions.has(fragment.definitionRef)) throw new Error(`source_atomic_definition_required:${fragment.definitionRef}`)
      for (const fragment of coverage.fragments) if (fragment.definitionRef && !model.featureAssignments.some(a => a.key === (fragment.assignmentRef ?? fragment.definitionRef) && a.definitionRef === fragment.definitionRef)) throw new Error(`source_atomic_assignment_required:${fragment.definitionRef}`)
    }
  }
}

function familyDto(entity: SuperBomFamilyEntity) {
  return {
    id: entity.id, code: entity.code, name: entity.name,
    description: entity.description ? normalizeImportedFileDescription(entity.description) : entity.description,
    status: entity.status, activeVersionId: entity.activeVersionId, updatedAt: entity.updatedAt?.toISOString()
  }
}

function versionDto(entity: SuperBomVersionEntity) {
  const model = entity.model ?? emptyModel()
  return {
    id: entity.id, familyId: entity.familyId, version: entity.version, status: entity.status,
    revision: entity.revision, baseVersionId: entity.baseVersionId, changeSummary: entity.changeSummary,
    evolutionRequestId: entity.evolutionRequestId ?? null,
    contentHash: entity.contentHash, publishedAt: entity.publishedAt?.toISOString(),
    evidenceCount: arrayLength(model['sourceEvidence']), categoryCount: arrayLength(model['requirementCategories']),
    featureCount: arrayLength(model['featureDefinitions']), bindingCount: arrayLength(model['featureBindings']),
    hasSourceDataset: arrayLength(model['importDatasetRefs']) > 0,
    nodeCount: arrayLength(model['nodes']), ruleCount: arrayLength(model['rules']),
    updatedAt: entity.updatedAt?.toISOString()
  }
}

export function validateSuperBomModelReferences(model: SuperBomModel) {
  ensureUnique(model.sourceEvidence.map((item) => item.id), '证据 ID')
  ensureUnique(model.requirementCategories.map((item) => item.code), '需求分类编码')
  ensureUnique(getSuperBomFeatures(model).map((item) => item.key), 'Feature Key')
  ensureUnique(model.nodes.map((item) => item.nodeKey), '节点 Key')
  ensureUnique(model.rules.map((item) => item.code), '规则编码')
  const categories = new Set(model.requirementCategories.map((item) => item.code))
  const features = new Set(getSuperBomFeatures(model).map((item) => item.key))
  const nodes = new Set(model.nodes.map((item) => item.nodeKey))
  for (const feature of getSuperBomFeatures(model)) if (!categories.has(feature.requirementCategoryCode)) throw new Error(`Feature ${feature.key} 引用了不存在的需求分类：${feature.requirementCategoryCode}`)
  for (const binding of model.featureBindings) if (!features.has(binding.featureKey)) throw new Error(`提取规则引用了不存在的 Feature：${binding.featureKey}`)
  for (const node of model.nodes) if (node.parentNodeKey && !nodes.has(node.parentNodeKey)) throw new Error(`节点 ${node.nodeKey} 的父节点不存在`)
  for (const rule of model.rules) if (!nodes.has(rule.targetNodeKey)) throw new Error(`规则 ${rule.code} 的目标节点不存在`)
}

function validatePublishable(model: SuperBomModel) {
  const diagnostics = validateDraftModel(model)
  if (diagnostics.blockers.length) throw new Error(`超级 BOM 发布被阻断：${diagnostics.blockers.map((item) => item.message).join('；')}`)
}

export type SuperBomItemType = 'definition' | 'assignment' | 'object_class' | 'component_role' | 'evidence' | 'category' | 'feature' | 'binding' | 'node' | 'rule'
export type SuperBomMutableItemType = SuperBomItemType

interface DraftMutationInput {
  versionId: string
  expectedRevision: number
  changeSummary: string
}

export interface SuperBomDiagnostic {
  code: string
  itemType: SuperBomItemType | 'model'
  itemKey: string
  message: string
}

function validateDraftModel(model: SuperBomModel) {
  validateSuperBomModelReferences(model)
  const blockers: SuperBomDiagnostic[] = []
  const warnings: SuperBomDiagnostic[] = []
  if (!model.requirementCategories.length) blockers.push(diagnostic('category_required', 'model', 'requirementCategories', '发布前至少需要一个需求分类'))
  if (!getSuperBomFeatures(model).length) blockers.push(diagnostic('feature_required', 'model', 'features', '发布前至少需要一个 Feature'))
  if (!model.nodes.length && !model.importDatasetRefs.length) blockers.push(diagnostic('node_required', 'model', 'nodes', '发布前至少需要一个结构节点'))
  for (const feature of getSuperBomFeatures(model)) if (!feature.evidenceIds.length) blockers.push(diagnostic('feature_evidence_required', 'feature', feature.key, `Feature ${feature.key} 缺少有效来源证据`))
  for (const node of model.nodes) if (!node.evidenceIds.length) blockers.push(diagnostic('node_evidence_required', 'node', node.nodeKey, `结构节点 ${node.nodeKey} 缺少有效来源证据`))
  for (const rule of model.rules) if (rule.active && !rule.evidenceIds.length) blockers.push(diagnostic('rule_evidence_required', 'rule', rule.code, `启用规则 ${rule.code} 缺少有效来源证据`))
  for (const category of model.requirementCategories) if (!category.evidenceIds.length) warnings.push(diagnostic('category_evidence_recommended', 'category', category.code, `需求分类 ${category.code} 尚未关联来源证据`))
  for (const binding of model.featureBindings) if (!binding.evidenceIds.length) warnings.push(diagnostic('binding_evidence_recommended', 'binding', bindingKey(binding), `提取规则 ${bindingKey(binding)} 尚未关联来源证据`))
  return { publishable: blockers.length === 0, blockers, warnings, counts: modelCounts(model) }
}

function diagnostic(code: string, itemType: SuperBomDiagnostic['itemType'], itemKey: string, message: string): SuperBomDiagnostic {
  return { code, itemType, itemKey, message }
}

function modelCounts(model: SuperBomModel) {
  return {
    evidence: model.sourceEvidence.length,
    categories: model.requirementCategories.length,
    features: getSuperBomFeatures(model).length,
    bindings: model.featureBindings.length,
    nodes: model.nodes.length,
    rules: model.rules.length
  }
}

function modelSection(model: SuperBomModel, itemType: SuperBomItemType): unknown[] {
  if (itemType === 'definition') return model.featureDefinitions
  if (itemType === 'assignment') return model.featureAssignments
  if (itemType === 'object_class') return model.objectClasses
  if (itemType === 'component_role') return model.componentRoles
  if (itemType === 'evidence') return model.sourceEvidence
  if (itemType === 'category') return model.requirementCategories
  if (itemType === 'feature') return getSuperBomFeatures(model)
  if (itemType === 'binding') return model.featureBindings
  if (itemType === 'node') return model.nodes
  return model.rules
}

function removeModelItem(model: SuperBomModel, itemType: SuperBomMutableItemType, itemKey: string) {
  if (!itemKey) throw new Error('待删除对象标识不能为空')
  if (itemType === 'definition') {
    removeBy(model.featureDefinitions, item => item.key === itemKey, '特征定义不存在')
  } else if (itemType === 'assignment') {
    removeBy(model.featureAssignments, item => item.key === itemKey, '特征绑定不存在')
  } else if (itemType === 'object_class') {
    removeBy(model.objectClasses, item => item.key === itemKey, '对象类别不存在')
  } else if (itemType === 'component_role') {
    removeBy(model.componentRoles, item => item.key === itemKey, '组件角色不存在')
  } else if (itemType === 'evidence') {
    const referenced = [model.requirementCategories, getSuperBomFeatures(model), model.featureBindings, model.nodes, model.rules]
      .flat().some((item) => item.evidenceIds.includes(itemKey))
    if (referenced) throw new Error(`证据 ${itemKey} 仍被模型对象引用`)
    removeBy(model.sourceEvidence, (item) => item.id === itemKey, `证据 ${itemKey} 不存在`)
  } else if (itemType === 'category') {
    if (getSuperBomFeatures(model).some((item) => item.requirementCategoryCode === itemKey)) throw new Error(`需求分类 ${itemKey} 仍被 Feature 引用`)
    removeBy(model.requirementCategories, (item) => item.code === itemKey, `需求分类 ${itemKey} 不存在`)
  } else if (itemType === 'feature') {
    if (model.featureBindings.some((item) => item.featureKey === itemKey)) throw new Error(`Feature ${itemKey} 仍被提取规则引用`)
    removeBy(model.featureAssignments, (item) => item.key === itemKey, `Feature ${itemKey} 不存在`)
  } else if (itemType === 'binding') {
    removeBy(model.featureBindings, (item) => bindingKey(item) === itemKey, `提取规则 ${itemKey} 不存在`)
  } else if (itemType === 'node') {
    if (model.nodes.some((item) => item.parentNodeKey === itemKey) || model.rules.some((item) => item.targetNodeKey === itemKey)) throw new Error(`结构节点 ${itemKey} 仍被子节点或规则引用`)
    removeBy(model.nodes, (item) => item.nodeKey === itemKey, `结构节点 ${itemKey} 不存在`)
  } else {
    removeBy(model.rules, (item) => item.code === itemKey, `规则 ${itemKey} 不存在`)
  }
}

function bindingKey(binding: Pick<SuperBomFeatureBinding, 'featureKey' | 'sourceKind' | 'sourceAttributeCode'>) {
  return `${binding.featureKey}|${binding.sourceKind}|${binding.sourceAttributeCode}`
}

function upsertBy<T>(items: T[], value: T, match: (item: T) => boolean) {
  const index = items.findIndex(match)
  if (index === -1) items.push(value)
  else items[index] = value
}

function removeBy<T>(items: T[], match: (item: T) => boolean, message: string) {
  const index = items.findIndex(match)
  if (index === -1) throw new Error(message)
  items.splice(index, 1)
}

function normalizeKey(value: string) { return value.trim().toUpperCase().replace(/[^A-Z0-9._-]+/g, '_') }
function requiredText(value: string, label: string) { const text = value.trim(); if (!text) throw new Error(`${label}不能为空`); return text }
function optionalText(value?: string) { return value?.trim() || undefined }
function arrayLength(value: unknown) { return Array.isArray(value) ? value.length : 0 }
function ensureUnique(values: string[], label: string) {
  const duplicate = values.find((value, index) => values.indexOf(value) !== index)
  if (duplicate) throw new Error(`${label}重复：${duplicate}`)
}
function cloneJson<T extends JsonObject>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }
