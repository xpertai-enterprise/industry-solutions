import { compareNumericVersions } from '../../domain/super-bom-version'
import { policySelectionError } from '../../domain/component-substitution-options'
import { substitutionFamilies, substitutionFamilyOptions, substitutionMaterials } from './component-substitution-options'
import { createHash, randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation, RevisionConflict } from '../../domain/errors'
import type { JsonObject, LifecycleScope } from '../../domain/types'
import { LifecycleStore } from '../../application/core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { ComponentSubstitutionPolicyEntity } from '../infrastructure/technical-notice.entities'

export interface ComponentSubstitutionPolicyDraftInput {
  productFamilyKey: string
  superBomVersionFrom?: string
  superBomVersionTo?: string
  sourceMaterialNo?: string
  materialClass?: string
  componentRole?: string
  nodeType?: string
  featureConditions?: JsonObject
  targetMaterialNo: string
  targetMaterialName?: string
  priority?: number
  effectiveFrom?: string
  effectiveTo?: string
  autoBindAllowed?: boolean
  evidence?: JsonObject[]
}

/** Governed immutable-revision lifecycle for component substitution policies. */
@Injectable()
export class ComponentSubstitutionPolicyService {
  constructor(private readonly store: LifecycleStore) {}

  options(scope: LifecycleScope, familyCode?: string) {
    return this.store.transaction(async manager => familyCode
      ? substitutionFamilyOptions(manager, scope, familyCode)
      : { families: await substitutionFamilies(manager, scope) })
  }

  materials(scope: LifecycleScope, familyCode: string, search?: string, materialNo?: string, usage: 'source' | 'target' = 'target') {
    return this.store.transaction(manager => substitutionMaterials(manager, scope, familyCode, { search, materialNo, usage }))
  }

  private async validateSelection(manager: EntityManager, input: ComponentSubstitutionPolicyDraftInput, scope: LifecycleScope) {
    const options = await substitutionFamilyOptions(manager, scope, input.productFamilyKey)
    const error = policySelectionError(input, options)
    if (error) throw new DomainRuleViolation('substitution_policy_selection_invalid', error)
    const target = (await substitutionMaterials(manager, scope, input.productFamilyKey, { materialNo: input.targetMaterialNo }))[0]
    if (!target) throw new DomainRuleViolation('substitution_policy_target_invalid', '目标物料必须是有效的正式物料，请重新选择')
    if (input.sourceMaterialNo && !(await substitutionMaterials(manager, scope, input.productFamilyKey, { materialNo: input.sourceMaterialNo, usage: 'source' })).length)
      throw new DomainRuleViolation('substitution_policy_source_invalid', '来源物料不存在或已失效，请重新选择')
    return target
  }

  list(input: { scope: LifecycleScope; status?: 'draft' | 'published' | 'retired'; productFamilyKey?: string }) {
    return this.store.transaction(async (manager) => {
      const items = await manager.getRepository(ComponentSubstitutionPolicyEntity).find({
        where: scopedWhere<ComponentSubstitutionPolicyEntity>(input.scope, {
          current: true,
          ...(input.status ? { status: input.status } : {}),
          ...(input.productFamilyKey ? { productFamilyKey: input.productFamilyKey } : {})
        }),
        order: { status: 'ASC', productFamilyKey: 'ASC', priority: 'DESC', policyKey: 'ASC' }
      })
      return items.map(policyDto)
    })
  }

  get(input: { id: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => policyDto(await this.requirePolicy(manager, input.id, input.scope)))
  }

  createDraft(input: ComponentSubstitutionPolicyDraftInput & { scope: LifecycleScope; policyKey?: string; derivedFromCaseId?: string }) {
    return this.store.transaction(async (manager) => {
      validateDraft(input)
      const target = await this.validateSelection(manager, input, input.scope)
      input = { ...input, targetMaterialName: target.name }
      const repository = manager.getRepository(ComponentSubstitutionPolicyEntity)
      const entity = repository.create({
        ...scopedColumns(input.scope),
        policyKey: input.policyKey ?? `CSP-${randomUUID()}`,
        revision: 1,
        current: true,
        status: 'draft',
        ...draftColumns(input),
        derivedFromCaseId: input.derivedFromCaseId,
        contentHash: policyHash(input)
      })
      return policyDto(await repository.save(entity))
    })
  }

  updateDraft(input: ComponentSubstitutionPolicyDraftInput & { id: string; expectedRevision: number; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      validateDraft(input)
      const current = await this.requirePolicy(manager, input.id, input.scope)
      if (current.status !== 'draft') throw new DomainRuleViolation('substitution_policy_immutable', 'Published and retired policy revisions are immutable')
      if (current.revision !== input.expectedRevision) throw new RevisionConflict(input.expectedRevision, current.revision)
      const target = await this.validateSelection(manager, input, input.scope)
      input = { ...input, targetMaterialName: target.name }
      Object.assign(current, draftColumns(input), { contentHash: policyHash(input) })
      return policyDto(await manager.getRepository(ComponentSubstitutionPolicyEntity).save(current))
    })
  }

  async preflight(input: { id: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const policy = await this.requirePolicy(manager, input.id, input.scope)
      return this.validatePublish(manager, policy, input.scope)
    })
  }

  publish(input: { id: string; expectedRevision: number; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const policy = await this.requirePolicy(manager, input.id, input.scope)
      if (policy.status !== 'draft') throw new DomainRuleViolation('substitution_policy_not_draft', 'Only draft policies can be published')
      if (policy.revision !== input.expectedRevision) throw new RevisionConflict(input.expectedRevision, policy.revision)
      const validation = await this.validatePublish(manager, policy, input.scope)
      if (validation.blockers.length) throw new DomainRuleViolation('substitution_policy_publish_blocked', validation.blockers.join('; '))
      policy.status = 'published'
      policy.publishedAt = new Date()
      policy.publishedById = input.scope.userId
      return policyDto(await manager.getRepository(ComponentSubstitutionPolicyEntity).save(policy))
    })
  }

  retire(input: { id: string; expectedRevision: number; reason: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const policy = await this.requirePolicy(manager, input.id, input.scope)
      if (policy.status !== 'published') throw new DomainRuleViolation('substitution_policy_not_published', 'Only published policies can be retired')
      if (policy.revision !== input.expectedRevision) throw new RevisionConflict(input.expectedRevision, policy.revision)
      if (input.reason.trim().length < 3) throw new DomainRuleViolation('retirement_reason_required', 'A retirement reason is required')
      policy.status = 'retired'
      policy.retiredAt = new Date()
      policy.retiredById = input.scope.userId
      policy.retirementReason = input.reason.trim()
      return policyDto(await manager.getRepository(ComponentSubstitutionPolicyEntity).save(policy))
    })
  }

  deriveDraft(input: { id: string; scope: LifecycleScope; derivedFromCaseId?: string }) {
    return this.store.transaction(async (manager) => {
      const source = await this.requirePolicy(manager, input.id, input.scope)
      if (source.status === 'draft') throw new DomainRuleViolation('substitution_policy_already_draft', 'Edit the current draft instead of deriving it')
      source.current = false
      const repository = manager.getRepository(ComponentSubstitutionPolicyEntity)
      await repository.save(source)
      const draft = repository.create({
        ...scopedColumns(input.scope),
        policyKey: source.policyKey,
        revision: source.revision + 1,
        current: true,
        status: 'draft',
        productFamilyKey: source.productFamilyKey,
        superBomVersionFrom: source.superBomVersionFrom,
        superBomVersionTo: source.superBomVersionTo,
        sourceMaterialNo: source.sourceMaterialNo,
        materialClass: source.materialClass,
        componentRole: source.componentRole,
        nodeType: source.nodeType,
        featureConditions: source.featureConditions,
        targetMaterialNo: source.targetMaterialNo,
        targetMaterialName: source.targetMaterialName,
        priority: source.priority,
        effectiveFrom: source.effectiveFrom,
        effectiveTo: source.effectiveTo,
        autoBindAllowed: source.autoBindAllowed,
        contentHash: source.contentHash,
        evidence: source.evidence,
        derivedFromPolicyId: source.id,
        derivedFromCaseId: input.derivedFromCaseId
      })
      return policyDto(await repository.save(draft))
    })
  }

  createDraftFromCase(input: ComponentSubstitutionPolicyDraftInput & { caseId: string; scope: LifecycleScope }) {
    return this.createDraft({ ...input, derivedFromCaseId: input.caseId })
  }

  private async validatePublish(manager: EntityManager, policy: ComponentSubstitutionPolicyEntity, scope: LifecycleScope) {
    const blockers: string[] = []
    let targetMaterialFound = false
    try {
      const input = { ...policy, effectiveFrom: policy.effectiveFrom?.toISOString(), effectiveTo: policy.effectiveTo?.toISOString() }
      validateDraft(input)
      await this.validateSelection(manager, input, scope)
      targetMaterialFound = true
    } catch (error) { blockers.push(error instanceof Error ? error.message : '规则条件已失效，请重新选择') }
    const published = await manager.getRepository(ComponentSubstitutionPolicyEntity).find({
      where: scopedWhere<ComponentSubstitutionPolicyEntity>(scope, {
        current: true,
        status: 'published',
        productFamilyKey: policy.productFamilyKey,
        priority: policy.priority
      })
    })
    const overlaps = published.filter((candidate) => candidate.id !== policy.id && policiesOverlap(candidate, policy))
    if (overlaps.length) blockers.push(`Published policy overlap at the same priority: ${overlaps.map((item) => item.policyKey).join(', ')}`)
    return { valid: blockers.length === 0, blockers, targetMaterialFound, overlappingPolicyIds: overlaps.map((item) => item.id) }
  }

  private async requirePolicy(manager: EntityManager, id: string, scope: LifecycleScope) {
    const policy = await manager.getRepository(ComponentSubstitutionPolicyEntity).findOne({
      where: scopedWhere<ComponentSubstitutionPolicyEntity>(scope, { id })
    })
    if (!policy) throw new DomainRuleViolation('substitution_policy_not_found', 'Component substitution policy was not found')
    return policy
  }
}

function validateDraft(input: ComponentSubstitutionPolicyDraftInput) {
  if (!input.productFamilyKey.trim()) throw new DomainRuleViolation('product_family_required', 'Product family is required')
  if (!input.targetMaterialNo.trim()) throw new DomainRuleViolation('target_material_required', 'Target material is required')
  if (![input.sourceMaterialNo, input.materialClass, input.componentRole, input.nodeType].some(value => value?.trim())) {
    throw new DomainRuleViolation('substitution_policy_condition_required', 'At least one source material, class, component role or node type condition is required')
  }
  if (!Number.isInteger(input.priority ?? 100) || (input.priority ?? 100) < 0 || (input.priority ?? 100) > 1_000_000) throw new DomainRuleViolation('substitution_policy_priority_invalid', '优先级必须是 0 到 1000000 的整数')
  if (input.effectiveFrom && input.effectiveTo && new Date(input.effectiveFrom) > new Date(input.effectiveTo)) {
    throw new DomainRuleViolation('substitution_policy_date_invalid', 'Effective start must not be later than effective end')
  }
}

function draftColumns(input: ComponentSubstitutionPolicyDraftInput) {
  return {
    productFamilyKey: input.productFamilyKey.trim(),
    superBomVersionFrom: clean(input.superBomVersionFrom) ?? null!,
    superBomVersionTo: clean(input.superBomVersionTo) ?? null!,
    sourceMaterialNo: clean(input.sourceMaterialNo) ?? null!,
    materialClass: clean(input.materialClass) ?? null!,
    componentRole: clean(input.componentRole) ?? null!,
    nodeType: clean(input.nodeType) ?? null!,
    featureConditions: input.featureConditions ?? {},
    targetMaterialNo: input.targetMaterialNo.trim(),
    targetMaterialName: clean(input.targetMaterialName) ?? null!,
    priority: input.priority ?? 100,
    effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : undefined,
    effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : undefined,
    autoBindAllowed: input.autoBindAllowed ?? false,
    evidence: input.evidence ?? []
  }
}

function policiesOverlap(left: ComponentSubstitutionPolicyEntity, right: ComponentSubstitutionPolicyEntity) {
  const sameOrWildcard = (a?: string, b?: string) => !a || !b || normalize(a) === normalize(b)
  const dateOverlaps = (!left.effectiveTo || !right.effectiveFrom || left.effectiveTo >= right.effectiveFrom)
    && (!right.effectiveTo || !left.effectiveFrom || right.effectiveTo >= left.effectiveFrom)
  return sameOrWildcard(left.sourceMaterialNo, right.sourceMaterialNo)
    && sameOrWildcard(left.materialClass, right.materialClass)
    && sameOrWildcard(left.componentRole, right.componentRole)
    && sameOrWildcard(left.nodeType, right.nodeType)
    && dateOverlaps
    && !(left.superBomVersionTo && right.superBomVersionFrom && compareNumericVersions(left.superBomVersionTo, right.superBomVersionFrom) === -1)
    && !(right.superBomVersionTo && left.superBomVersionFrom && compareNumericVersions(right.superBomVersionTo, left.superBomVersionFrom) === -1)
}

function policyHash(input: ComponentSubstitutionPolicyDraftInput) {
  return createHash('sha256').update(JSON.stringify(draftColumns(input))).digest('hex')
}
function clean(value?: string) { return value?.trim() || undefined }
function normalize(value?: string) { return (value ?? '').trim().toUpperCase().replace(/[\s_./-]+/g, '') }
function attribute(value: JsonObject, key: string) { return typeof value[key] === 'string' ? value[key] as string : undefined }
function policyDto(policy: ComponentSubstitutionPolicyEntity): JsonObject { return JSON.parse(JSON.stringify(policy)) as JsonObject }
