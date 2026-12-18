import { createHash } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { EntityManager, In } from 'typeorm'
import { IPluginConfigResolver, PLUGIN_CONFIG_RESOLVER_TOKEN } from '@xpert-ai/plugin-sdk'
import {
  BOM_ONTOLOGY_BASE_IRI,
  BOM_ONTOLOGY_MANIFEST,
  BOM_ONTOLOGY_RESOURCE_ID,
  buildBomOntologyDefinitionDraft
} from '../../../domain/bom-ontology'
import { resolveOntologySystemEnabled } from '../../../bom-lifecycle.config'
import { DomainRuleViolation } from '../../../domain/errors'
import type { JsonObject, LifecycleScope, OperationReceipt } from '../../../domain/types'
import {
  BomOntologyDefinitionEntity,
  CaseMasterDataContextEntity,
  LifecycleCaseEntity,
  RequirementBaselineEntity,
  RequirementExtractionContractEntity,
  SuperBomFamilyEntity,
  SuperBomVersionEntity
} from '../../../infrastructure/entities'
import type { BindCaseMasterDataContextCommand, ReassignCaseMasterDataContextCommand } from '../../core/commands'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../core/scope'

interface SelectedSuperBom {
  family: SuperBomFamilyEntity
  version: SuperBomVersionEntity
  mode: CaseMasterDataContextEntity['selectionMode']
}

@Injectable()
export class CaseMasterDataContextService {
  constructor(
    private readonly store: LifecycleStore,
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly configResolver?: IPluginConfigResolver
  ) {}

  getCurrent(caseId: string, scope: LifecycleScope) {
    return this.store.transaction(async (manager) => {
      const context = await this.findCurrent(manager, caseId, scope)
      return context ? contextView(context) : undefined
    })
  }

  listPublishedOptions(scope: LifecycleScope) {
    return this.store.transaction(async (manager) => {
      const families = await manager.getRepository(SuperBomFamilyEntity).find({
        where: scopedWhere<SuperBomFamilyEntity>(scope, { status: 'active' }),
        order: { code: 'ASC' }
      })
      const familyIds = families.map((item) => item.id)
      const versions = familyIds.length ? await manager.getRepository(SuperBomVersionEntity).find({
        where: scopedWhere<SuperBomVersionEntity>(scope, { familyId: In(familyIds), status: 'published' }),
        order: { publishedAt: 'DESC', revision: 'DESC' }
      }) : []
      return families.flatMap((family) => {
        const familyVersions = versions.filter((item) => item.familyId === family.id)
        const version = familyVersions.find((item) => item.id === family.activeVersionId) ?? familyVersions[0]
        return version ? [{
          familyId: family.id,
          familyCode: family.code,
          familyName: family.name,
          versionId: version.id,
          version: version.version,
          revision: version.revision,
          contentHash: version.contentHash,
          featureCount: arrayLength(version.model['features'])
        }] : []
      })
    })
  }

  bind(command: BindCaseMasterDataContextCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'bind_master_data_context')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const currentBaseline = caseEntity.baselineId ? await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: caseEntity.baselineId, caseId: caseEntity.id })
      }) : null
      if (currentBaseline && currentBaseline.status !== 'draft') throw new DomainRuleViolation('master_data_context_binding_closed', 'Case master data must be frozen before the requirement baseline is locked')
      const contract = await manager.getRepository(RequirementExtractionContractEntity).findOne({
        where: scopedWhere<RequirementExtractionContractEntity>(command.scope, { caseId: caseEntity.id })
      })
      if (contract?.masterDataContextId) {
        throw new DomainRuleViolation('master_data_context_in_use', 'The current extraction contract already uses the frozen master data context')
      }
      const existing = await this.findCurrent(manager, caseEntity.id, command.scope)
      if (existing) {
        if (command.superBomVersionId && existing.superBomVersionId !== command.superBomVersionId) {
          throw new DomainRuleViolation('master_data_context_already_frozen', 'M1 does not replace an existing frozen Case master data context')
        }
        const receipt = this.store.receipt(caseEntity, 'CaseMasterDataContext', existing.id, 'frozen', [existing.id])
        await this.store.record(manager, {
          caseId: caseEntity.id,
          eventType: 'CaseMasterDataContextReused',
          aggregateType: 'CaseMasterDataContext',
          aggregateId: existing.id,
          idempotencyKey: command.idempotencyKey,
          payload: { changeSummary: command.changeSummary },
          receipt,
          scope: command.scope
        })
        return receipt
      }
      const context = await this.ensureForCase(manager, caseEntity, command.scope, command.superBomVersionId, command.changeSummary)
      aggregate.bindVersions(contextVersionBundle(context))
      aggregate.transition(caseEntity.stage)
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'CaseMasterDataContext', context.id, 'frozen', [context.id])
      await this.store.record(manager, {
        caseId: saved.id,
        eventType: 'CaseMasterDataContextFrozen',
        aggregateType: 'CaseMasterDataContext',
        aggregateId: context.id,
        idempotencyKey: command.idempotencyKey,
        payload: {
          changeSummary: command.changeSummary,
          superBomVersionId: context.superBomVersionId,
          ...(contract ? { legacyExtractionContractId: contract.id } : {})
        },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  reassign(command: ReassignCaseMasterDataContextCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'reassign_master_data_context')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      if (!caseEntity.baselineId) {
        throw new DomainRuleViolation(
          'master_data_context_reassignment_closed',
          'Case master data can only be reassigned while the current requirement baseline is a draft'
        )
      }
      const currentContext = await this.findCurrent(manager, caseEntity.id, command.scope)
      if (!currentContext) {
        throw new DomainRuleViolation('case_master_data_context_missing', 'The Case has no frozen master data context to reassign')
      }
      const currentBaseline = await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: caseEntity.baselineId, caseId: caseEntity.id })
      })
      if (!currentBaseline || currentBaseline.status !== 'draft') {
        throw new DomainRuleViolation(
          'master_data_context_reassignment_closed',
          'The current requirement baseline is not an editable draft'
        )
      }
      const selected = await this.selectPublishedSuperBom(manager, caseEntity, command.scope, command.superBomVersionId)
      if (selected.version.id === currentContext.superBomVersionId) {
        throw new DomainRuleViolation(
          'master_data_context_version_unchanged',
          'Select a different published Super BOM version when reassigning Case master data'
        )
      }

      currentBaseline.status = 'superseded'
      await manager.getRepository(RequirementBaselineEntity).save(currentBaseline)
      currentContext.current = false
      await manager.getRepository(CaseMasterDataContextEntity).save(currentContext)

      const nextContext = await this.createContext(
        manager,
        caseEntity,
        command.scope,
        selected,
        currentContext.revision + 1,
        command.changeSummary
      )
      const baselineCount = await manager.getRepository(RequirementBaselineEntity).count({
        where: scopedWhere<RequirementBaselineEntity>(command.scope, { caseId: caseEntity.id })
      })
      const nextBaseline = await manager.getRepository(RequirementBaselineEntity).save(
        manager.getRepository(RequirementBaselineEntity).create({
          ...scopedColumns(command.scope),
          caseId: caseEntity.id,
          revision: baselineCount + 1,
          status: 'draft',
          changeSummary: command.changeSummary
        })
      )

      aggregate.bind('baselineId', nextBaseline.id, { requirementBaselineRevision: nextBaseline.revision })
      aggregate.bindVersions(contextVersionBundle(nextContext))
      aggregate.transition('difference_review')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'CaseMasterDataContext', nextContext.id, 'frozen', [
        currentContext.id,
        nextContext.id,
        currentBaseline.id,
        nextBaseline.id
      ])
      await this.store.record(manager, {
        caseId: saved.id,
        eventType: 'CaseMasterDataContextReassigned',
        aggregateType: 'CaseMasterDataContext',
        aggregateId: nextContext.id,
        idempotencyKey: command.idempotencyKey,
        payload: {
          changeSummary: command.changeSummary,
          previousContextId: currentContext.id,
          previousSuperBomVersionId: currentContext.superBomVersionId,
          previousBaselineId: currentBaseline.id,
          superBomVersionId: nextContext.superBomVersionId,
          baselineId: nextBaseline.id
        },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  async ensureForCase(
    manager: EntityManager,
    caseEntity: LifecycleCaseEntity,
    scope: LifecycleScope,
    explicitVersionId?: string,
    selectionReason?: string
  ): Promise<CaseMasterDataContextEntity> {
    const existing = await this.findCurrent(manager, caseEntity.id, scope)
    if (existing) return existing
    const selected = await this.selectPublishedSuperBom(manager, caseEntity, scope, explicitVersionId)
    return this.createContext(manager, caseEntity, scope, selected, 1, selectionReason)
  }

  private async createContext(
    manager: EntityManager,
    caseEntity: LifecycleCaseEntity,
    scope: LifecycleScope,
    selected: SelectedSuperBom,
    revision: number,
    selectionReason?: string
  ): Promise<CaseMasterDataContextEntity> {
    const ontology = resolveOntologySystemEnabled(this.configResolver, scope)
      ? await this.buildFrozenOntology(manager, scope)
      : undefined
    const snapshot = toJsonObject({
      schemaVersion: '1.0.0',
      declaredProductFamily: caseEntity.productFamily ?? null,
      superBom: {
        family: { id: selected.family.id, code: selected.family.code, name: selected.family.name },
        version: {
          id: selected.version.id,
          version: selected.version.version,
          revision: selected.version.revision,
          contentHash: selected.version.contentHash
        },
        model: selected.version.model
      },
      ...(ontology ? { ontology: ontology.snapshot } : {}),
      standardProductProfilePolicy: {
        source: 'pbom_revision',
        note: 'PBOM nodes and feature values are matched after the requirement baseline is locked.'
      }
    })
    const repository = manager.getRepository(CaseMasterDataContextEntity)
    return repository.save(repository.create({
      ...scopedColumns(scope),
      caseId: caseEntity.id,
      revision,
      current: true,
      selectionMode: selected.mode,
      selectionReason,
      productFamily: selected.family.code,
      superBomFamilyId: selected.family.id,
      superBomFamilyCode: selected.family.code,
      superBomFamilyName: selected.family.name,
      superBomVersionId: selected.version.id,
      superBomVersion: selected.version.version,
      superBomRevision: selected.version.revision,
      superBomContentHash: selected.version.contentHash ?? hashJson(selected.version.model),
      ...(ontology ? ontology.columns : {}),
      snapshot,
      boundById: scope.userId,
      frozenAt: new Date()
    }))
  }

  private async buildFrozenOntology(manager: EntityManager, scope: LifecycleScope) {
    const definition = toJsonObject(buildBomOntologyDefinitionDraft())
    const contentHash = hashJson(definition)
    const entity = await manager.getRepository(BomOntologyDefinitionEntity).findOne({
      where: scopedWhere<BomOntologyDefinitionEntity>(scope, { resourceId: BOM_ONTOLOGY_RESOURCE_ID })
    })
    return {
      snapshot: {
        definitionId: entity?.id ?? null,
        resourceId: BOM_ONTOLOGY_RESOURCE_ID,
        baseIri: BOM_ONTOLOGY_BASE_IRI,
        semanticVersion: BOM_ONTOLOGY_MANIFEST.version.semanticVersion,
        revision: entity?.revision ?? 1,
        contentHash,
        definition
      },
      columns: {
        ontologyDefinitionId: entity?.id,
        ontologyResourceId: BOM_ONTOLOGY_RESOURCE_ID,
        ontologySemanticVersion: BOM_ONTOLOGY_MANIFEST.version.semanticVersion,
        ontologyRevision: entity?.revision ?? 1,
        ontologyContentHash: contentHash
      }
    }
  }

  async requireCurrent(manager: EntityManager, caseId: string, scope: LifecycleScope) {
    const context = await this.findCurrent(manager, caseId, scope)
    if (!context) {
      throw new DomainRuleViolation('case_master_data_context_missing', 'Freeze a published Super BOM master data context before running requirement extraction')
    }
    return context
  }

  private findCurrent(manager: EntityManager, caseId: string, scope: LifecycleScope) {
    return manager.getRepository(CaseMasterDataContextEntity).findOne({
      where: scopedWhere<CaseMasterDataContextEntity>(scope, { caseId, current: true }),
      order: { revision: 'DESC' }
    })
  }

  private async selectPublishedSuperBom(
    manager: EntityManager,
    caseEntity: LifecycleCaseEntity,
    scope: LifecycleScope,
    explicitVersionId?: string
  ): Promise<SelectedSuperBom> {
    const familyRepository = manager.getRepository(SuperBomFamilyEntity)
    const versionRepository = manager.getRepository(SuperBomVersionEntity)
    if (explicitVersionId) {
      const version = await versionRepository.findOne({
        where: scopedWhere<SuperBomVersionEntity>(scope, { id: explicitVersionId, status: 'published' })
      })
      if (!version) throw new DomainRuleViolation('published_super_bom_not_found', 'The selected Super BOM version is not published or does not exist')
      const family = await familyRepository.findOne({ where: scopedWhere<SuperBomFamilyEntity>(scope, { id: version.familyId }) })
      if (!family) throw new DomainRuleViolation('super_bom_family_not_found', 'The selected Super BOM family does not exist')
      return { family, version, mode: 'explicit_version' }
    }
    const families = await familyRepository.find({ where: scopedWhere<SuperBomFamilyEntity>(scope, { status: 'active' }) })
    const candidates = [] as Array<{ family: SuperBomFamilyEntity; version: SuperBomVersionEntity }>
    for (const family of families) {
      if (!family.activeVersionId) continue
      const version = await versionRepository.findOne({
        where: scopedWhere<SuperBomVersionEntity>(scope, { id: family.activeVersionId, familyId: family.id, status: 'published' })
      })
      if (version) candidates.push({ family, version })
    }
    const declared = normalizeKey(caseEntity.productFamily ?? '')
    if (declared) {
      const matched = candidates.filter(({ family }) => [family.code, family.name].some((value) => normalizeKey(value) === declared))
      if (matched.length === 1) return { ...matched[0], mode: 'case_declared' }
      if (!matched.length) {
        throw new DomainRuleViolation('case_product_family_unmatched', `No published Super BOM matches Case product family '${caseEntity.productFamily}'`)
      }
      throw new DomainRuleViolation('case_product_family_ambiguous', `More than one published Super BOM matches '${caseEntity.productFamily}'`)
    }
    if (candidates.length === 1) return { ...candidates[0], mode: 'single_published_candidate' }
    if (!candidates.length) throw new DomainRuleViolation('published_super_bom_missing', 'Publish a Super BOM product family before starting the requirement baseline')
    throw new DomainRuleViolation('case_product_family_required', 'Select a published Super BOM because more than one product family is available')
  }
}

export function contextVersionBundle(context: CaseMasterDataContextEntity) {
  return {
    masterDataContextRevision: context.revision,
    superBomVersion: context.superBomVersion,
    superBomContentHash: context.superBomContentHash,
    ...(context.ontologySemanticVersion ? { ontologyRevision: context.ontologySemanticVersion } : {}),
    ...(context.ontologyContentHash ? { ontologyContentHash: context.ontologyContentHash } : {})
  }
}

export function contextView(entity: CaseMasterDataContextEntity) {
  return {
    id: entity.id,
    caseId: entity.caseId,
    revision: entity.revision,
    status: 'frozen',
    selectionMode: entity.selectionMode,
    selectionReason: entity.selectionReason,
    productFamily: entity.productFamily,
    superBom: {
      familyId: entity.superBomFamilyId,
      familyCode: entity.superBomFamilyCode,
      familyName: entity.superBomFamilyName,
      versionId: entity.superBomVersionId,
      version: entity.superBomVersion,
      revision: entity.superBomRevision,
      contentHash: entity.superBomContentHash
    },
    ...(entity.ontologyResourceId ? {
      ontology: {
        definitionId: entity.ontologyDefinitionId,
        resourceId: entity.ontologyResourceId,
        semanticVersion: entity.ontologySemanticVersion,
        revision: entity.ontologyRevision,
        contentHash: entity.ontologyContentHash
      }
    } : {}),
    standardProductProfile: { source: 'pbom_revision' },
    frozenAt: entity.frozenAt?.toISOString()
  }
}

function normalizeKey(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9._\u4e00-\u9fff-]+/g, '_')
}

function hashJson(value: unknown) {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

function arrayLength(value: unknown) {
  return Array.isArray(value) ? value.length : 0
}
