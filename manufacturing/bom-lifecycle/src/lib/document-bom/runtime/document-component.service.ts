import { PbomComponentRecallService, type ComponentRecallResult } from '../../application/nodes/pbom-selection/pbom-component-recall.service'
import { DocumentBomArtifactEntity } from './document-bom.entities'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { z } from 'zod/v3'
import { scopedWhere } from '../../application/core/scope'
import { PRODUCT_MASTER_PORT, type ProductMasterPort } from '../../domain/ports'
import { DomainRuleViolation } from '../../domain/errors'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { PbomNodeEntity, PbomRootEntity, PbomNodeFeatureEntity, SuperBomFamilyEntity } from '../../infrastructure/entities'
import type { DocumentActor, DocumentMutation } from './contracts'
import { documentJsonSchema } from './contracts'
import { DocumentBomStore, documentPayload, requireDocumentProduct, type DocumentTransaction } from './document-bom.store'
import { assertDocumentEvidence, assertProductSource } from './document-product.service'
import { engineeringContextSchema, engineeringFeaturesSchema, engineeringMatchSchema, modelFromContext } from './engineering'
import { assessComponentCandidate, componentChangeInputSchema, componentChangeRecordSchema, componentSearchInputSchema, componentSearchRecordSchema, type ComponentCandidate } from './component-change-contracts'
import { componentAttributes, componentRequirementBinding, componentRequirementTasks } from './component-requirements'
import { normalizeComponentChange } from './component-normalization'
import { ComponentSelectionService } from './component-selection.service'
import { componentBaseline, componentInvestigations, componentStructureTarget, retainedConstraints } from './component-investigation'
import { engineeringConstraintSchema } from '../../domain/component-constraints'
import { PbomComponentGraphService } from '../../application/nodes/pbom-selection/pbom-component-graph.service'
import { In } from 'typeorm'
import { recallStructuralComponents } from '../../application/nodes/pbom-selection/pbom-structure-recall'
import { readComponentRules, assertComponentRulesCurrent } from './component-rule-evidence'

/** Component work is scoped to frozen feature and PBOM snapshots; it never edits master data. */
@Injectable()
export class DocumentComponentService {
  constructor(readonly store: DocumentBomStore, @Optional() @Inject(PRODUCT_MASTER_PORT) private readonly materialMaster?: ProductMasterPort, @Optional() private readonly componentRecall?: PbomComponentRecallService, @Optional() private readonly selection?: ComponentSelectionService, @Optional() private readonly graph?: PbomComponentGraphService) {}

  search(actor: DocumentActor, input: DocumentMutation & { query: z.infer<typeof componentSearchInputSchema> }) {
    return this.store.mutate(actor, 'search_component_materials', input, async tx => {
      const { product, match, features, model, context } = await this.inputs(tx)
      let investigations = componentInvestigations(model, features.observations, match.lines).filter(task => task.featureKeys.some(key => input.query.featureKeys.includes(key)))
      if (input.query.investigationId) {
        investigations = investigations.filter(task => task.id === input.query.investigationId)
        if (!investigations.length) throw new DomainRuleViolation('component_investigation_unknown', '调查任务必须来自当前产品的组件任务清单')
      } else if (input.query.targetNodeKey && investigations.some(task => task.nodeKeys.includes(input.query.targetNodeKey!))) {
        investigations = investigations.filter(task => task.nodeKeys.includes(input.query.targetNodeKey!))
      }
      const related = (this.selection ? investigations : componentRequirementTasks(features.observations)).filter(task => task.featureKeys.some(key => input.query.featureKeys.includes(key)))
      const query = { ...input.query, featureKeys: [...new Set([...input.query.featureKeys, ...related.flatMap(task => task.featureKeys)])] }
      const requirements: Record<string, z.infer<typeof documentJsonSchema>> = {}
      for (const key of query.featureKeys) {
        if (!getSuperBomFeatures(model).some(f => f.key === key)) throw new DomainRuleViolation('component_feature_unknown', key)
        const observation = features.observations.find(o => o.featureKey === key)
        if (!observation || observation.value === null) throw new DomainRuleViolation('component_requirement_missing', key)
        requirements[key] = observation.value
      }
      if (query.targetNodeKey && !match.lines.some(n => n.key === query.targetNodeKey)) throw new DomainRuleViolation('component_target_missing', '请选择参考 BOM 中的真实节点')
      const target = match.lines.find(n => n.key === query.targetNodeKey && (!this.selection || investigations.some(t => t.nodeKeys.includes(n.key))))
      for (const extra of query.additionalConstraints ?? []) { await assertDocumentEvidence(tx, extra.evidence); assertProductSource(product, extra.evidence) }
      const confirmed = investigations.flatMap(t => t.constraints)
      const authoritativeConstraints = [...confirmed, ...retainedConstraints(target?.attributes ?? {}, model, confirmed),
        ...(query.additionalConstraints ?? []).map(({ evidence, ...c }) => engineeringConstraintSchema.parse({ ...c, source: 'agent_evidence', sourceRef: evidence.map(e => e.chunkId).join(',').slice(0, 240) })),
        ...query.constraints.filter(c => !confirmed.some(r => r.key === c.key && JSON.stringify(r.value) === JSON.stringify(c.value) && r.unit === c.unit)).flatMap(c => { const parsed = engineeringConstraintSchema.safeParse({ ...c, source: 'agent_evidence', sourceRef: 'legacy_search_constraint' }); return parsed.success ? [parsed.data] : [] })]
      const referenceRoot = this.selection && match.selectedRootId ? await tx.manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(actor.scope, { id: match.selectedRootId })) : undefined
      const structural = this.selection ? await recallStructuralComponents(tx.manager, actor.scope, {
        target: componentStructureTarget(model, investigations, match.lines, query.targetNodeKey, referenceRoot?.productFamily), constraints: authoritativeConstraints,
        ...(target && match.selectedRootId ? { exclude: { rootId: match.selectedRootId, nodeKey: target.key } } : {})
      }) : undefined
      const needle = query.search.replace(/[\\%_]/g, '\\$&')
      const keywordNodes = await tx.manager.getRepository(PbomNodeEntity).createQueryBuilder('node')
        .innerJoin(PbomRootEntity, 'root', 'root.id = node.rootId AND root.scopeKey = node.scopeKey AND root.status = :status', { status: 'active' })
        .leftJoin(PbomNodeFeatureEntity, 'node_feature', 'node_feature.rootId = node.rootId AND node_feature.nodeKey = node.nodeKey AND node_feature.scopeKey = node.scopeKey')
        .where(scopedWhere<PbomNodeEntity>(actor.scope, {}))
        .andWhere('node.parentNodeKey IS NOT NULL')
        .andWhere('(node.name ILIKE :needle OR node.itemNumber ILIKE :needle OR node.description ILIKE :needle OR node.material ILIKE :needle OR node.dimension ILIKE :needle OR CAST(node.attributes AS text) ILIKE :needle OR CAST(node_feature.normalizedValue AS text) ILIKE :needle)', { needle: `%${needle}%` })
        .orderBy('node.id', 'ASC').take(101).getMany()
      const semantic: ComponentRecallResult = this.componentRecall
        ? await this.componentRecall.search(tx.manager, actor.scope, actor.componentKnowledge,
          [query.search, ...Object.entries(requirements).map(([key, value]) => `${key}: ${JSON.stringify(value)}`), ...query.constraints.map(c => `${c.key}: ${JSON.stringify(c.value)} ${c.unit ?? ''}`)].join('\n'))
        : { nodes: [], occurrences: new Map(), diagnostics: { status: 'not_configured', hitCount: 0, acceptedCount: 0, rejectedCount: 0, truncated: false, warnings: ['组件语义检索未配置，本次仅使用本地结果。'] } }
      const original = match.lines.find(n => n.key === query.targetNodeKey)
      const graph = await this.graph?.search(tx.manager, actor.scope, actor.componentKnowledge, actor.agentKey, query.search,
        original && match.selectedRootId ? { rootId: match.selectedRootId, nodeKey: original.key, materialNo: original.materialNo, isRoot: !original.parentKey } : undefined, structural?.candidates.map(c => ({ rootId: c.root.id, nodeKey: c.node.nodeKey, materialNo: c.node.itemNumber })) ?? [])
      const nodes = [...new Map([...(structural?.candidates.map(c => c.node) ?? []), ...keywordNodes.slice(0, 100), ...semantic.nodes].map(n => [n.id, n])).values()]
      const currentRoots = this.selection && nodes.length ? await tx.manager.getRepository(PbomRootEntity).findBy(scopedWhere<PbomRootEntity>(actor.scope, { id: In([...new Set(nodes.map(n => n.rootId))]), status: 'active' })) : []
      const raw: Omit<ComponentCandidate, 'checks' | 'status'>[] = match.lines.filter(n => n.status === 'active' && n.parentKey && n.materialNo && (n.key === query.targetNodeKey || `${n.name} ${n.materialNo} ${JSON.stringify(componentAttributes(n.attributes, model))}`.toLowerCase().includes(query.search.toLowerCase())))
        .map(n => ({ id: `reference:${n.key}`, materialNo: n.materialNo, name: n.name, unit: n.unit, source: 'reference', attributes: n.attributes, retrieval: ['reference'], occurrence: match.selectedRootId ? { rootId: match.selectedRootId, nodeKey: n.key, parentNodeKey: n.parentKey ?? undefined, contentHash: match.rootContentHash ?? undefined } : undefined }))
      const nodeValues = nodes.length ? await tx.manager.getRepository(PbomNodeFeatureEntity).find({
        where: nodes.map(n => scopedWhere<PbomNodeFeatureEntity>(actor.scope, { rootId: n.rootId, nodeKey: n.nodeKey })), take: 10001
      }) : []
      raw.push(...nodes.map(n => {
        const attributes = { ...n.attributes }
        for (const value of nodeValues.slice(0, 10000).filter(v => v.rootId === n.rootId && v.nodeKey === n.nodeKey)) {
          attributes[value.featureKey] = value.normalizedValue
          if (value.unit) attributes[`${value.featureKey}_unit`] = value.unit
        }
        const retrieval: NonNullable<ComponentCandidate['retrieval']> = []
        const structure = structural?.candidates.find(c => c.node.id === n.id)
        if (structure) retrieval.push('structure')
        if (keywordNodes.some(k => k.id === n.id)) retrieval.push('keyword')
        if (semantic.occurrences.has(n.id)) retrieval.push('semantic')
        if (graph?.occurrences.has(n.id)) retrieval.push('graph')
        const revision = currentRoots.find(r => r.id === n.rootId)
        return { id: n.id, materialNo: n.itemNumber, name: n.name, unit: n.unit, source: 'pbom_library' as const, attributes: structure?.attributes ?? attributes, retrieval, ...(structure ? { structureEvidence: structure.evidence } : {}),
          occurrence: semantic.occurrences.get(n.id) ?? graph?.occurrences.get(n.id) ?? { rootId: n.rootId, nodeKey: n.nodeKey, parentNodeKey: n.parentNodeKey, ...(revision ? { revision: revision.revision, contentHash: revision.contentHash } : {}) } }
      }))
      let catalogStatus: 'local_only' | 'available' | 'unavailable' = 'local_only'
      if (!this.selection && this.materialMaster?.configuration(actor.scope).configured) {
        try {
          const rows = await this.materialMaster.findMaterial({ search: query.search, characteristics: Object.fromEntries(query.constraints.map(c => [componentRequirementBinding(c.key).key, c.value])), limit: 50 }, actor.scope)
          for (const row of rows.slice(0, 50)) {
            if (row['active'] === false || row['status'] === 'inactive') continue
            const materialNo = row['materialNo'] ?? row['materialNumber'] ?? row['itemNumber']
            const name = row['materialName'] ?? row['name']
            if (typeof materialNo !== 'string' || !materialNo.trim() || typeof name !== 'string') continue
            const attributes = z.record(documentJsonSchema).safeParse(row['characteristics'] ?? row['attributes'] ?? {})
            raw.push({ id: `master:${materialNo}`, materialNo, name, unit: typeof row['unit'] === 'string' ? row['unit'] : '', source: 'material_master', attributes: attributes.success ? attributes.data : {} })
          }
          catalogStatus = 'available'
        } catch { catalogStatus = 'unavailable' }
      }
      // Preserve original constraints when replacing a component. Missing target attributes are not a match.
      const changedKeys = new Set([...query.constraints.map(c => componentRequirementBinding(c.key).key), ...query.featureKeys.map(componentRequirementBinding).map(b => b.key)])
      const inherited = Object.entries(componentAttributes(target?.attributes ?? {}, model)).filter(([key]) => !changedKeys.has(key) && !key.endsWith('_unit')).map(([key, value]) => ({ key, value, ...(typeof target?.attributes[`${key}_unit`] === 'string' ? { unit: target.attributes[`${key}_unit`] } : {}) }))
      const required = query.featureKeys.filter(key => componentRequirementBinding(key).key !== key).map(key => ({ key, value: requirements[key] }))
      const constraints = [...inherited, ...query.constraints, ...required]
      const candidates = raw.map(c => assessComponentCandidate(c, constraints))
      candidates.sort((a, b) => ({ compatible: 0, needs_verification: 1, incompatible: 2 }[a.status] - { compatible: 0, needs_verification: 1, incompatible: 2 }[b.status]))
      const seen = new Set<string>()
      const unique = candidates.filter(c => { const key = c.occurrence ? `${c.occurrence.rootId}:${c.occurrence.nodeKey}:${c.unit}:${JSON.stringify(c.attributes)}` : `${c.materialNo}:${c.unit}:${JSON.stringify(c.attributes)}`; if (seen.has(key)) return false; seen.add(key); return true })
      const family = this.selection ? await tx.manager.getRepository(SuperBomFamilyEntity).findOneBy(scopedWhere<SuperBomFamilyEntity>(actor.scope, { id: context.familyId })) : undefined
      const textAttribute = (key: string) => typeof target?.attributes[key] === 'string' ? target.attributes[key] as string : undefined
      const ruleEvidence = this.selection && family ? await readComponentRules(tx.manager, actor.scope, { productFamilyKey: family.code, superBomVersion: context.version, sourceMaterialNo: target?.materialNo, materialClass: textAttribute('objectClassRef'), componentRole: textAttribute('componentRole'), nodeType: textAttribute('nodeType'), featureSnapshot: requirements }) : undefined
      if (ruleEvidence?.conflict || ruleEvidence && !ruleEvidence.complete) for (const task of investigations) task.unresolved.push(ruleEvidence.conflict ? 'substitution_rule_conflict' : 'substitution_rules_truncated')
      if (query.constraints.some(c => !confirmed.some(r => r.key === c.key && JSON.stringify(r.value) === JSON.stringify(c.value) && r.unit === c.unit))) for (const task of investigations) task.unresolved.push('additional_constraint_evidence_required')
      const authoritative = this.selection ? await this.selection.evaluate(tx.manager, actor.scope, { investigations,
        constraints: authoritativeConstraints,
        candidates: raw, targetNodeKey: query.targetNodeKey, search: query.search, limit: query.limit, preferredTarget: ruleEvidence?.preferredTarget }) : undefined
      const record = componentSearchRecordSchema.parse({ request: query, requirements, matchId: product.artifacts.match, featuresId: product.artifacts.features, candidates: unique.slice(0, query.limit), catalogStatus: authoritative ? authoritative.materialDecision.coverage.length ? 'available' : 'local_only' : catalogStatus, semanticSearch: semantic.diagnostics, truncated: keywordNodes.length > 100 || semantic.diagnostics.truncated || nodeValues.length > 10000 || unique.length > query.limit, searchedAt: new Date().toISOString(), ...authoritative })
      if (graph) record.graphSearch = graph.diagnostics
      if (structural) { record.structureSearch = structural.diagnostics; record.truncated ||= !structural.diagnostics.complete }
      if (authoritative) record.baseline = componentBaseline(investigations, query.targetNodeKey, match.lines, model)
      if (authoritative) record.truncated ||= authoritative.materialDecision.evaluated + raw.filter(c => c.source !== 'material_master').length > query.limit
      if (ruleEvidence) record.ruleEvidence = ruleEvidence
      if (target) record.originalComponent = { nodeKey: target.key, materialNo: target.materialNo, name: target.name, quantity: target.quantity, unit: target.unit, attributes: target.attributes }
      const artifact = await this.store.artifact(tx, 'component_search', documentPayload(record))
      return { artifactId: artifact.id, changed: false, status: 'component_candidates_ready', componentSearch: { ...record, id: artifact.id,
        nextAction: record.candidates.length ? 'Inspect checks and reference attributes. Save reuse_component for an unchanged satisfactory component; save an actual change otherwise.' : 'No candidate in this bounded search scope; this does not prove absence. Check semanticSearch warnings, index readiness and alternate terms. Inspect the frozen baseline/source to choose reuse, update or add. Only if an addition is justified, save an uncoded add_component draft using this searchId and a real parent key. Omit candidateId, combine type and quantity requirements, and record unresolved selection/installation details. Do not invent a material number.' } }
    })
  }

  put(actor: DocumentActor, input: DocumentMutation & { proposal: z.infer<typeof componentChangeInputSchema> }) {
    return this.store.mutate(actor, 'put_component_change', input, async tx => {
      const { product, match, model } = await this.inputs(tx)
      if (actor.surface === 'agent') {
        const previous = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'component_change' }), order: { revision: 'DESC' } })
        const human = previous.find(a => a.inputArtifacts.context === product.artifacts.context && a.payload['id'] === input.proposal.id && a.payload['matchId'] === product.artifacts.match && a.payload['featuresId'] === product.artifacts.features)
        if (human?.payload['humanEdit']) throw new DomainRuleViolation('component_human_edit_protected', '此组件已有人工编辑或撤销决定，请保留当前草稿；如需改变请由用户在 BOM 行上编辑')
      }
      const proposal = { ...input.proposal }
      const search = componentSearchRecordSchema.parse((await this.store.requireArtifact(tx, 'component_search', proposal.searchId)).payload)
      if (search.matchId !== product.artifacts.match || search.featuresId !== product.artifacts.features) throw new DomainRuleViolation('component_search_stale', '参考 BOM 或特征已变化，请重新检索此组件')
      await assertDocumentEvidence(tx, proposal.evidence)
      assertProductSource(product, proposal.evidence)
      if (proposal.replacementInstruction) { await assertDocumentEvidence(tx, proposal.replacementInstruction); assertProductSource(product, proposal.replacementInstruction) }
      if (actor.surface === 'agent' && search.schemaVersion === 2) {
        const previous = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'component_change' }), order: { revision: 'DESC' } })
        if (previous.some(a => a.inputArtifacts.context === product.artifacts.context && a.payload['humanEdit'] && a.payload['matchId'] === search.matchId && a.payload['featuresId'] === search.featuresId && a.payload['targetNodeKey'] === proposal.targetNodeKey && Array.isArray(a.payload['featureKeys']) && a.payload['featureKeys'].some(key => typeof key === 'string' && search.request.featureKeys.includes(key)))) throw new DomainRuleViolation('component_human_edit_protected', '人工处理过此组件任务，请保留人工决定')
      }
      const target = match.lines.find(n => n.key === proposal.targetNodeKey && n.status === 'active')
      if (!target) throw new DomainRuleViolation('component_target_missing', '必须使用参考 BOM 的真实节点键')
      if (proposal.baseline === 'unknown' && search.schemaVersion === 2 && search.request.targetNodeKey === proposal.targetNodeKey &&
        ((proposal.type === 'add_component' && search.baseline === 'verified_absent') || (proposal.type !== 'add_component' && search.baseline === 'verified_present'))) proposal.baseline = search.baseline
      if (proposal.type !== 'add_component' && !target.parentKey) throw new DomainRuleViolation('component_root_replace_forbidden', '不能将整机根节点作为组件替换')
      if (proposal.type === 'replace_component' && match.lines.some(n => n.parentKey === target.key)) throw new DomainRuleViolation('component_assembly_recipe_required', '替换装配需要完整候选子树，不能保留旧装配子件；请先处理其具体组件')
      if (proposal.type === 'add_component' && proposal.baseline === 'verified_present') throw new DomainRuleViolation('component_add_duplicates_existing', '已确认存在的组件应核对原数量后更新或替换')
      if (proposal.type !== 'add_component' && proposal.baseline === 'verified_absent') throw new DomainRuleViolation('component_baseline_invalid', '更新或替换必须指向原有组件')
      const countKeys = search.schemaVersion === 2 ? [...new Set(search.investigations?.flatMap(t => t.quantityFeatureKey ? [t.quantityFeatureKey] : []) ?? [])] : search.request.featureKeys.filter(key => ['stator_temperature_count', 'bearing_temperature_count'].includes(key))
      if (countKeys.length > 1) throw new DomainRuleViolation('component_quantity_feature_ambiguous', '本次检索包含多个组件数量要求，请按组件分别检索和提交')
      const countKey = countKeys[0]
      // The saved search is authoritative; recover an omitted, unambiguous link without guessing the quantity.
      if (countKey && !proposal.quantityFeatureKey) proposal.quantityFeatureKey = countKey
      if (countKey && proposal.quantityFeatureKey !== countKey) throw new DomainRuleViolation('component_quantity_feature_required', `请用 quantityFeatureKey=${countKey} 关联已确认总数量，将测温类型和数量作为同一组件任务提交`)
      let multiplier = 1
      let parent = proposal.type === 'add_component' ? target : match.lines.find(n => n.key === target.parentKey)
      const visited = new Set<string>()
      while (parent?.parentKey) {
        if (visited.has(parent.key)) throw new DomainRuleViolation('component_parent_cycle', '参考结构存在循环')
        visited.add(parent.key); multiplier *= parent.quantity
        parent = match.lines.find(n => n.key === parent!.parentKey)
      }
      if (search.investigations?.some(t => t.quantityFeatureKey === proposal.quantityFeatureKey && t.quantitySemantics === 'per_parent')) multiplier = 1
      if (proposal.quantityFeatureKey && search.requirements[proposal.quantityFeatureKey] !== proposal.quantity * multiplier) throw new DomainRuleViolation('component_quantity_mismatch', '按父装配用量展开后的单套总数量必须等于关联数量特征，不乘订单数量')
      let candidate = proposal.candidateId ? search.candidates.find(c => c.id === proposal.candidateId) ?? (search.selectionId && this.selection ? await this.selection.candidate(tx.manager, actor.scope, search.selectionId, proposal.candidateId) : undefined) : undefined
      if (search.schemaVersion === 2 && proposal.type === 'replace_component' && !proposal.replacementInstruction?.length) {
        const original = search.candidates.find(c => c.id === `reference:${target.key}` && c.status === 'compatible')
        if (original) { candidate = original; proposal.candidateId = original.id; proposal.unit = target.unit; proposal.materialName = target.name; proposal.baseline = 'verified_present'; proposal.type = proposal.quantity === target.quantity ? 'reuse_component' : 'update_quantity' }
      }
      if (this.selection) {
        await assertComponentRulesCurrent(tx.manager, actor.scope, search.ruleEvidence)
        await this.selection.assertCurrent(tx.manager, actor.scope, candidate)
        if (search.materialDecision && search.materialDecision.status !== 'needs_verification') await this.selection.catalog.assertCurrent(tx.manager, actor.scope, search.materialDecision.coverage)
      }
      if (proposal.candidateId && !candidate) throw new DomainRuleViolation('component_candidate_missing', '候选必须来自本次已保存的物料检索')
      if (candidate?.source === 'pbom_library' && candidate.occurrence) {
        const occurrence = candidate.occurrence
        const current = await tx.manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(actor.scope, { id: occurrence.rootId, status: 'active' }))
        if (!current || (occurrence.revision !== undefined && current.revision !== occurrence.revision) ||
          (occurrence.contentHash && current.contentHash !== occurrence.contentHash)) {
          throw new DomainRuleViolation('component_candidate_stale', '候选所属 PBOM 修订已变化或停用，请重新检索组件；冻结参考 BOM 保持不变')
        }
      }
      if (candidate?.status === 'incompatible') throw new DomainRuleViolation('component_candidate_incompatible', '候选违反已知约束，请选择其他物料或补充正确的检索条件')
      if (proposal.type === 'update_quantity' && candidate && candidate.materialNo !== target.materialNo) throw new DomainRuleViolation('component_quantity_material_mismatch', '仅调整数量时必须保留原组件物料')
      if (candidate?.unit && candidate.unit !== proposal.unit) throw new DomainRuleViolation('component_unit_mismatch', '数量单位须与候选物料一致；先明确换算关系')
      if (proposal.type === 'reuse_component' && (!candidate || candidate.materialNo !== target.materialNo || proposal.quantity !== target.quantity || proposal.unit !== target.unit)) throw new DomainRuleViolation('component_reuse_mismatch', '沿用必须保留原物料、数量和单位；有实际变化时请选择对应变更类型')
      const instanceIssues = search.schemaVersion === 2 ? this.instanceIssues(search.investigations ?? [], proposal, target, match.lines, model) : []
      if (search.schemaVersion === 2 && search.materialDecision?.status !== 'new_code_required' && proposal.unresolved.includes('new_code_required')) {
        throw new DomainRuleViolation('component_new_code_unproven', '本次物料判断不支持申请新编码。请按 materialDecision 保存待核实或已有物料结论，移除 new_code_required，并更正标题和理由中的新编码结论；参数未知不等于无可用物料。')
      }
      const record = normalizeComponentChange(componentChangeRecordSchema.parse({ ...proposal, unresolved: [...new Set([...proposal.unresolved, ...instanceIssues])], matchId: search.matchId, featuresId: search.featuresId, featureKeys: search.request.featureKeys, requirements: search.requirements, candidate, catalogStatus: search.catalogStatus, createdAt: new Date().toISOString(),
        ...(search.schemaVersion === 2 ? { schemaVersion: 2, materialDecision: search.materialDecision, constraints: search.constraints, investigations: search.investigations, graphSearch: search.graphSearch, structureSearch: search.structureSearch, ruleEvidence: search.ruleEvidence, originalComponent: search.originalComponent,
          structureDecision: { type: proposal.type, status: proposal.baseline === 'unknown' || instanceIssues.length ? 'needs_verification' : 'determined', reasons: instanceIssues } } : {}) }), match)
      const artifact = await this.store.artifact(tx, 'component_change', documentPayload(record))
      delete product.artifacts.plan; delete product.artifacts.bom; delete product.artifacts.validation
      product.phase = 'matched'
      product.blockers = ['component_plan_evaluation_required']
      return { artifactId: artifact.id, status: record.type === 'reuse_component' ? 'component_reuse_recorded' : 'component_change_draft' }
    })
  }

  private instanceIssues(tasks: ReturnType<typeof componentInvestigations>, proposal: z.infer<typeof componentChangeInputSchema>, target: ReturnType<typeof engineeringMatchSchema.parse>['lines'][number], lines: ReturnType<typeof engineeringMatchSchema.parse>['lines'], model: ReturnType<typeof modelFromContext>) {
    if (tasks.length !== 1) return ['component_task_mapping_unresolved']
    const task = tasks[0]
    if (proposal.type === 'add_component') {
      if (task.nodeKeys.length) return ['component_existing_instance_requires_review']
      if (task.ownerKind !== 'structure_node') return ['component_add_structure_mapping_required']
      const template = model.nodes.find(n => n.nodeKey === task.ownerRef)
      const parent = lines.find(n => n.key === target.key && template?.parentNodeKey && (n.attributes['superBomNodeKey'] === template.parentNodeKey || n.key === template.parentNodeKey))
      return parent ? task.unresolved : ['component_add_parent_unresolved']
    }
    if (!task.nodeKeys.includes(proposal.targetNodeKey)) return ['component_instance_mapping_mismatch']
    return task.unresolved
  }

  private async inputs(tx: DocumentTransaction) {
    const product = requireDocumentProduct(tx)
    if (!['matched', 'plan_draft'].includes(product.phase)) throw new DomainRuleViolation('component_change_phase_invalid', '请先采用参考 BOM，在变更批准前规划组件')
    const match = engineeringMatchSchema.parse((await this.store.requireArtifact(tx, 'match', product.artifacts.match)).payload)
    const features = engineeringFeaturesSchema.parse((await this.store.requireArtifact(tx, 'features', product.artifacts.features)).payload)
    const context = engineeringContextSchema.parse((await this.store.requireArtifact(tx, 'context', product.artifacts.context)).payload)
    const model = modelFromContext(context)
    return { product, match, features, model, context }
  }
}
