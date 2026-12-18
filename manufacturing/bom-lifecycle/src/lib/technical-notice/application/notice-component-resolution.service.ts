import { substitutionApplicability } from '../../domain/substitution-applicability'
import { createHash } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { PRODUCT_MASTER_PORT, type ProductMasterPort } from '../../domain/ports'
import type { ComponentReferenceIntent, MaterialReferenceIntent, TechnicalNoticeEvidence } from '../../domain/technical-notice-interpretation'
import type { JsonObject, LifecycleScope } from '../../domain/types'
import { PbomNodeEntity, TechnicalBomLineEntity } from '../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import {
  ComponentReferenceResolutionEntity,
  ComponentSubstitutionPolicyEntity,
  type ComponentReferenceResolutionStatus
} from '../infrastructure/technical-notice.entities'

export const NOTICE_REFERENCE_RESOLUTION_POLICY_VERSION = 'notice-reference-resolution@1'

export interface ReplacementResolutionContext {
  caseId: string
  interpretationId: string
  clauseId: string
  productFamilyKey: string
  superBomVersion: string
  pbomRootId: string
  pbomContentHash: string
  intent: MaterialReferenceIntent
  evidence: TechnicalNoticeEvidence[]
  sourceMaterialNo?: string
  componentRole?: string
  materialClass?: string
  nodeType?: string
  featureSnapshot?: JsonObject
  scope: LifecycleScope
}

export interface ReplacementResolutionResult {
  status: ComponentReferenceResolutionStatus
  material?: { materialNo: string; materialName?: string; source: string }
  candidates: JsonObject[]
  matchMethod?: string
  selectedPolicyId?: string
  materialSnapshotHash: string
  substitutionRulesHash: string
  conflictCode?: string
}

/** Resolves target materials only from governed master data and published rules. */
@Injectable()
export class NoticeComponentResolutionService {
  constructor(
    @Optional() @Inject(PRODUCT_MASTER_PORT) private readonly productMaster?: ProductMasterPort
  ) {}

  async resolveReplacement(
    manager: EntityManager,
    input: ReplacementResolutionContext
  ): Promise<ReplacementResolutionResult> {
    const catalog = await this.formalMaterialCatalog(manager, input)
    const policies = await manager.getRepository(ComponentSubstitutionPolicyEntity).find({
      where: scopedWhere<ComponentSubstitutionPolicyEntity>(input.scope, {
        status: 'published',
        productFamilyKey: input.productFamilyKey
      }),
      order: { priority: 'DESC', revision: 'DESC', id: 'ASC' }
    })
    const applicablePolicies = policies.filter((policy) => policyApplies(policy, input))
    const materialSnapshotHash = hashJson(catalog.materials)
    const substitutionRulesHash = hashJson(applicablePolicies.map((policy) => ({
      id: policy.id,
      revision: policy.revision,
      contentHash: policy.contentHash
    })))

    const exact = input.intent.materialNumber
      ? uniqueMaterials(catalog.materials.filter((item) => normalize(item.materialNo) === normalize(input.intent.materialNumber)))
      : []
    if (exact.length === 1) return resolved(exact[0], 'formal_material_number_exact', materialSnapshotHash, substitutionRulesHash)
    if (exact.length > 1) return ambiguous(exact, 'formal_material_number_ambiguous', materialSnapshotHash, substitutionRulesHash)

    const aliases = [input.intent.materialName, ...(input.intent.aliases ?? [])].filter((value): value is string => Boolean(value))
    const aliasMatches = uniqueMaterials(catalog.materials.filter((item) => aliases.some((alias) => item.aliases.some((candidate) => normalize(candidate) === normalize(alias)))))
    if (aliasMatches.length === 1) return resolved(aliasMatches[0], 'controlled_alias_exact', materialSnapshotHash, substitutionRulesHash)
    if (aliasMatches.length > 1) return ambiguous(aliasMatches, 'controlled_alias_ambiguous', materialSnapshotHash, substitutionRulesHash)

    const autoPolicies = applicablePolicies.filter((policy) => policy.autoBindAllowed)
    const highestPriority = autoPolicies[0]?.priority
    const topPolicies = highestPriority === undefined ? [] : autoPolicies.filter((policy) => policy.priority === highestPriority)
    const policyTargets = uniqueMaterials(topPolicies.flatMap((policy) => catalog.materials
      .filter((item) => normalize(item.materialNo) === normalize(policy.targetMaterialNo))
      .map((item) => ({ ...item, policyId: policy.id }))))
    if (topPolicies.length === 1 && policyTargets.length === 1) {
      const result = resolved(policyTargets[0], 'published_substitution_policy', materialSnapshotHash, substitutionRulesHash)
      return { ...result, selectedPolicyId: topPolicies[0].id }
    }
    if (topPolicies.length > 1 || policyTargets.length > 1) {
      return {
        ...ambiguous(policyTargets, 'substitution_policy_tie', materialSnapshotHash, substitutionRulesHash),
        conflictCode: 'substitution_policy_tie'
      }
    }

    // A frozen PBOM and previous formal Technical BOMs are valid governed
    // evidence for an exact hit. They are not a replacement for querying the
    // material master when the requested target is absent from those snapshots.
    if (catalog.unavailable) {
      return {
        status: 'master_data_unavailable',
        candidates: [],
        materialSnapshotHash,
        substitutionRulesHash,
        conflictCode: 'material_master_unavailable'
      }
    }

    const search = normalize(input.intent.materialName ?? input.intent.materialNumber ?? '')
    const suggestions = search
      ? uniqueMaterials(catalog.materials.filter((item) => normalize(`${item.materialNo} ${item.materialName ?? ''} ${item.aliases.join(' ')}`).includes(search))).slice(0, 10)
      : []
    return {
      status: 'not_found',
      candidates: suggestions.map(toCandidate),
      materialSnapshotHash,
      substitutionRulesHash,
      conflictCode: 'replacement_material_not_found'
    }
  }

  async persist(
    manager: EntityManager,
    input: ReplacementResolutionContext,
    result: ReplacementResolutionResult
  ) {
    const repository = manager.getRepository(ComponentReferenceResolutionEntity)
    const current = await repository.find({
      where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, {
        interpretationId: input.interpretationId,
        clauseId: input.clauseId,
        referenceRole: 'replacement_material',
        current: true
      })
    })
    for (const item of current) item.current = false
    if (current.length) await repository.save(current)
    const revision = await repository.count({
      where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, {
        interpretationId: input.interpretationId,
        clauseId: input.clauseId,
        referenceRole: 'replacement_material'
      })
    }) + 1
    return repository.save(repository.create({
      ...scopedColumns(input.scope),
      caseId: input.caseId,
      interpretationId: input.interpretationId,
      clauseId: input.clauseId,
      referenceRole: 'replacement_material',
      revision,
      current: true,
      status: result.status,
      referenceIntent: toJson(input.intent),
      candidates: result.candidates,
      selectedMaterialNo: result.material?.materialNo,
      selectedMaterialName: result.material?.materialName,
      selectedPolicyId: result.selectedPolicyId,
      matchMethod: result.matchMethod,
      score: result.status === 'resolved' ? 1 : undefined,
      policyVersion: NOTICE_REFERENCE_RESOLUTION_POLICY_VERSION,
      pbomContentHash: input.pbomContentHash,
      materialSnapshotHash: result.materialSnapshotHash,
      substitutionRulesHash: result.substitutionRulesHash,
      evidence: input.evidence,
      automaticallySelected: result.status === 'resolved',
      resolutionReason: result.matchMethod
    }))
  }

  async persistComponentReference(manager: EntityManager, input: {
    caseId: string
    interpretationId: string
    clauseId: string
    referenceRole: 'source_component' | 'destination_parent'
    intent: ComponentReferenceIntent
    candidates: Array<{ nodeKey: string; itemNumber: string; name: string; level: number }>
    pbomContentHash: string
    evidence: TechnicalNoticeEvidence[]
    scope: LifecycleScope
  }) {
    const repository = manager.getRepository(ComponentReferenceResolutionEntity)
    const current = await repository.find({
      where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, {
        interpretationId: input.interpretationId,
        clauseId: input.clauseId,
        referenceRole: input.referenceRole,
        current: true
      })
    })
    for (const item of current) item.current = false
    if (current.length) await repository.save(current)
    const revision = await repository.count({
      where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, {
        interpretationId: input.interpretationId,
        clauseId: input.clauseId,
        referenceRole: input.referenceRole
      })
    }) + 1
    const status: ComponentReferenceResolutionStatus = input.candidates.length === 1 ? 'resolved' : input.candidates.length ? 'ambiguous' : 'not_found'
    const selected = input.candidates.length === 1 ? input.candidates[0] : undefined
    return repository.save(repository.create({
      ...scopedColumns(input.scope),
      caseId: input.caseId,
      interpretationId: input.interpretationId,
      clauseId: input.clauseId,
      referenceRole: input.referenceRole,
      revision,
      current: true,
      status,
      referenceIntent: toJson(input.intent),
      candidates: input.candidates.map(toJson),
      selectedNodeKey: selected?.nodeKey,
      matchMethod: selected ? 'pbom_hierarchy_exact' : undefined,
      score: selected ? 1 : undefined,
      policyVersion: NOTICE_REFERENCE_RESOLUTION_POLICY_VERSION,
      pbomContentHash: input.pbomContentHash,
      evidence: input.evidence,
      automaticallySelected: Boolean(selected),
      resolutionReason: selected ? 'Unique governed PBOM hierarchy match' : status
    }))
  }

  async resolveByHuman(manager: EntityManager, input: {
    interpretationId: string
    clauseId: string
    referenceRole: 'source_component' | 'destination_parent' | 'replacement_material'
    selectedKey?: string
    markNewMaterialRequired?: boolean
    reason: string
    scope: LifecycleScope
  }) {
    const repository = manager.getRepository(ComponentReferenceResolutionEntity)
    const current = await repository.findOne({
      where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, {
        interpretationId: input.interpretationId,
        clauseId: input.clauseId,
        referenceRole: input.referenceRole,
        current: true
      })
    })
    if (!current) throw new Error('Component reference resolution was not found')
    const selected = input.selectedKey
      ? current.candidates.find((candidate) => candidate['nodeKey'] === input.selectedKey || candidate['materialNo'] === input.selectedKey)
      : undefined
    if (input.selectedKey && !selected) throw new Error('Selected reference is not a governed candidate')
    current.current = false
    await repository.save(current)
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...copy } = current
    return repository.save(repository.create({
      ...copy,
      id: undefined,
      current: true,
      revision: current.revision + 1,
      status: selected || input.markNewMaterialRequired ? 'resolved' : current.status,
      selectedNodeKey: typeof selected?.['nodeKey'] === 'string' ? selected['nodeKey'] : undefined,
      selectedMaterialNo: typeof selected?.['materialNo'] === 'string' ? selected['materialNo'] : undefined,
      selectedMaterialName: typeof selected?.['materialName'] === 'string' ? selected['materialName'] : undefined,
      matchMethod: input.markNewMaterialRequired ? 'human_new_material_required' : 'human_selected_governed_candidate',
      automaticallySelected: false,
      resolutionReason: input.reason,
      resolvedById: input.scope.userId
    }))
  }

  private async formalMaterialCatalog(manager: EntityManager, input: ReplacementResolutionContext) {
    const internal = new Map<string, FormalMaterial>()
    const nodes = await manager.getRepository(PbomNodeEntity).find({
      where: scopedWhere<PbomNodeEntity>(input.scope, { rootId: input.pbomRootId })
    })
    for (const node of nodes) mergeMaterial(internal, {
      materialNo: node.itemNumber,
      materialName: node.name,
      aliases: stringArray(node.attributes['aliases'] ?? node.attributes['materialAliases']),
      source: 'frozen_pbom'
    })
    const historical = await manager.getRepository(TechnicalBomLineEntity).find({
      where: scopedWhere<TechnicalBomLineEntity>(input.scope, { materialReferenceStatus: 'formal', status: 'active' })
    })
    for (const line of historical) if (line.materialNo) mergeMaterial(internal, {
      materialNo: line.materialNo,
      materialName: line.materialName,
      aliases: [],
      source: 'technical_bom_history'
    })

    const productMaster = this.productMaster
    const configuration = productMaster?.configuration(input.scope)
    let externalUnavailable = !configuration?.configured
    if (configuration?.configured) {
      try {
        const external = await productMaster!.findMaterial({
          search: input.intent.materialName,
          materialNo: input.intent.materialNumber,
          limit: 50
        }, input.scope)
        for (const record of external) {
          const materialNo = text(record['materialNo'] ?? record['materialNumber'] ?? record['itemNumber'])
          if (!materialNo || record['active'] === false || record['status'] === 'inactive') continue
          mergeMaterial(internal, {
            materialNo,
            materialName: text(record['materialName'] ?? record['name']),
            aliases: stringArray(record['aliases'] ?? record['crossReferences']),
            source: 'product_master'
          })
        }
      } catch {
        externalUnavailable = true
      }
    }
    return { materials: [...internal.values()].sort((a, b) => a.materialNo.localeCompare(b.materialNo)), unavailable: externalUnavailable && internal.size === 0 }
  }
}

type FormalMaterial = { materialNo: string; materialName?: string; aliases: string[]; source: string; policyId?: string }

function policyApplies(policy: ComponentSubstitutionPolicyEntity, input: ReplacementResolutionContext) {
  return substitutionApplicability(policy, input).length === 0
}

function resolved(material: FormalMaterial, matchMethod: string, materialSnapshotHash: string, substitutionRulesHash: string): ReplacementResolutionResult {
  return { status: 'resolved', material, candidates: [toCandidate(material)], matchMethod, materialSnapshotHash, substitutionRulesHash }
}

function ambiguous(materials: FormalMaterial[], conflictCode: string, materialSnapshotHash: string, substitutionRulesHash: string): ReplacementResolutionResult {
  return { status: 'ambiguous', candidates: materials.map(toCandidate), materialSnapshotHash, substitutionRulesHash, conflictCode }
}

function toCandidate(material: FormalMaterial): JsonObject {
  return { materialNo: material.materialNo, materialName: material.materialName ?? '', aliases: material.aliases, source: material.source, ...(material.policyId ? { policyId: material.policyId } : {}) }
}

function mergeMaterial(catalog: Map<string, FormalMaterial>, value: FormalMaterial) {
  const key = normalize(value.materialNo)
  const current = catalog.get(key)
  catalog.set(key, current ? {
    ...current,
    materialName: current.materialName ?? value.materialName,
    aliases: [...new Set([...current.aliases, ...value.aliases])],
    source: current.source === 'product_master' ? current.source : value.source
  } : value)
}

function uniqueMaterials(materials: FormalMaterial[]) {
  const map = new Map<string, FormalMaterial>()
  for (const material of materials) mergeMaterial(map, material)
  return [...map.values()]
}

function normalize(value?: string) { return (value ?? '').trim().toUpperCase().replace(/[\s_./-]+/g, '') }
function text(value: unknown) { return typeof value === 'string' && value.trim() ? value.trim() : undefined }
function stringArray(value: unknown) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : [] }
function toJson(value: unknown): JsonObject { return JSON.parse(JSON.stringify(value)) as JsonObject }
function hashJson(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex') }
