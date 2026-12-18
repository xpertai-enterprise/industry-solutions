import { documentHash } from './document-bom.store'
import { activeFamilyPbomWhere } from '../../application/core/pbom-family-scope'
import { In } from 'typeorm'
import { buildStructureTarget } from '../../domain/bom-structure-target'
import { compareReferenceStructure, compareReferenceCandidates, referenceAdmission, REFERENCE_MATCH_ALGORITHM } from '../../domain/pbom-reference-structure'
import type { PbomStructureGraphService } from '../../application/nodes/pbom-selection/pbom-structure-graph.service'
import { PbomRootEntity, PbomNodeEntity, PbomNodeFeatureEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { familyReferenceValues } from '../evolution/pbom-compatibility'
import { compareObjectFeatures, summarizeObjectMatch,  } from '../../domain/pbom-object-comparison'
import { superBomModelSchema, type SuperBomModel } from '../../domain/super-bom-model'
import { DomainRuleViolation } from '../../domain/errors'
import { type DocumentTransaction } from './document-bom.store'
import { engineeringMatchSchema, validateEngineeringTree, type EngineeringMatch } from './engineering'
import type { DocumentFeatureObservation, DocumentProductInput } from './contracts'
import { mapReferenceFeatures } from '../../domain/pbom-reference-mapping'

export async function searchDocumentReferences(tx: DocumentTransaction, context: { familyId: string }, model: SuperBomModel, observations: DocumentFeatureObservation[], specified?: DocumentProductInput['specifiedBom'], graph?: PbomStructureGraphService): Promise<EngineeringMatch> {
  const { roots, values } = await familyReferenceValues(tx.manager, tx.actor.scope, context, specified)
  if (roots.length > 2000) throw new DomainRuleViolation('pbom_search_too_broad', '请缩小产品族或指定参考 BOM 后重新匹配')
  const fingerprint = (items: PbomRootEntity[]) => documentHash(items.map(r => [r.id, r.revision, r.contentHash, r.superBomVersionId]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))))
  const sourceFingerprint = fingerprint(roots)
  const ids = roots.map(r => r.id), versionIds = [...new Set(roots.flatMap(r => r.superBomVersionId ? [r.superBomVersionId] : []))]
  const [nodes, nodeValues, versions] = await Promise.all([
    ids.length ? tx.manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(tx.actor.scope, { rootId: In(ids) }), order: { sortIndex: 'ASC', nodeKey: 'ASC' }, take: 100001 }) : [],
    ids.length ? tx.manager.getRepository(PbomNodeFeatureEntity).find({ where: scopedWhere<PbomNodeFeatureEntity>(tx.actor.scope, { rootId: In(ids) }), take: 100001 }) : [],
    versionIds.length ? tx.manager.getRepository(SuperBomVersionEntity).find({ where: scopedWhere<SuperBomVersionEntity>(tx.actor.scope, { id: In(versionIds) }) }) : []
  ])
  if (nodes.length > 100000 || nodeValues.length > 100000) throw new DomainRuleViolation('pbom_search_too_broad', '对象数据过多，请指定参考范围')
  const target = buildStructureTarget(model, observations)
  const candidates = roots.map(root => {
    const ownNodes = nodes.filter(n => n.rootId === root.id), ownValues = values.filter(v => v.rootId === root.id), ownNodeValues = nodeValues.filter(v => v.rootId === root.id)
    const parsed = superBomModelSchema.safeParse(versions.find(v => v.id === root.superBomVersionId)?.model)
    const referenceModel = parsed.success ? parsed.data : undefined
    const referenceValues = mapReferenceFeatures(model, referenceModel, ownValues.map(v => ({ ...v, referenceEvidence: v.evidence?.quote })))
    const objectComparisons = compareObjectFeatures(model, observations, referenceValues, ownNodes, ownNodeValues.map(v => ({ ...v, referenceEvidence: v.evidence?.quote })), referenceModel)
    const objectSummary = summarizeObjectMatch(objectComparisons)
    const lines = ownNodes.map(node => ({ key: node.nodeKey, parentKey: node.parentNodeKey ?? null, materialNo: node.itemNumber, name: node.name, quantity: node.quantity, unit: node.unit,
      attributes: { ...node.attributes, ...(node.referenceDesignator ? { referenceDesignator: node.referenceDesignator } : {}),
        ...Object.fromEntries(ownNodeValues.filter(v => v.nodeKey === node.nodeKey).flatMap(v => [[v.featureKey, v.normalizedValue], ...(v.unit ? [[`${v.featureKey}_unit`, v.unit]] : [])])) }, status: 'active' as const, change: 'unchanged' as const, materialStatus: 'formal' as const }))
    const admission = referenceAdmission(objectComparisons)
    const structureComparison = compareReferenceStructure(target.nodes, ownNodes, context.familyId, target.warnings, target.unknownNodes)
    const validStructure = lines.length > 0 && validateEngineeringTree(lines).length === 0
    return { id: root.id, code: root.itemNumber, version: root.version, score: objectSummary.score, admission, structureComparison,
      eligible: validStructure && objectComparisons.length > 0 && admission === 'passed',
      reason: !validStructure ? 'reference_structure_invalid' : objectSummary.required !== objectSummary.requiredMatched ? 'required_feature_mismatch' : objectSummary.unresolved ? 'reference_data_unresolved' : objectSummary.changedObjects ? 'partial_reference_match' : 'complete_feature_match',
      differences: objectComparisons.filter(r => r.status !== 'matched').map(r => ({ ...r })), objectComparisons, objectSummary,
      snapshot: { rootContentHash: root.contentHash, rootRevision: root.revision, lines, features: referenceValues.map(({ featureKey, featureName, normalizedValue, unit, referenceMappings }) => ({ featureKey, featureName, normalizedValue, ...(unit ? { unit } : {}), ...(referenceMappings?.length ? { referenceMappings } : {}) })) }
    }
  }).sort(compareReferenceCandidates)
  const selected: EngineeringMatch['candidates'] = candidates.slice(0,10)
  // Graph reads happen after ranking. Each PBOM receives the same bounded evidence budget.
  if (graph) for (const candidate of selected) {
    if (!candidate.eligible) continue
    const anchors = candidate.structureComparison?.mappings.flatMap(m => {
      const line = candidate.snapshot?.lines.find(n => n.key === m.candidate)
      return line && line.parentKey ? [{ rootId: candidate.id, nodeKey: line.key, materialNo: line.materialNo }] : []
    }).slice(0,2) ?? []
    candidate.graphSearch = (await graph.search(tx.manager, tx.actor.scope, tx.actor.componentKnowledge, tx.actor.agentKey, '', undefined, anchors)).diagnostics
  }
  const current = await tx.manager.getRepository(PbomRootEntity).find({ where: activeFamilyPbomWhere(tx.actor.scope, context.familyId, specified), order: { itemNumber: 'ASC', version: 'DESC', id: 'ASC' }, take: 2001 })
  if (fingerprint(current) !== sourceFingerprint) throw new DomainRuleViolation('pbom_search_stale', '参考 PBOM 范围或版本已变化，请重新匹配')
  return engineeringMatchSchema.parse({ selectedRootId: null, rootContentHash: null, candidates: selected, lines: [], features: [], evaluatedAt: new Date().toISOString(), algorithm: REFERENCE_MATCH_ALGORITHM,
    retrieval: { version: REFERENCE_MATCH_ALGORITHM, complete: true, scanned: roots.length, qualified: candidates.filter(c => c.eligible).length,
      blocked: candidates.filter(c => c.admission === 'blocked').length, unresolved: candidates.filter(c => c.admission === 'unresolved').length,
      returned: selected.length, sourceFingerprint, targetNodes: target.nodes.length, targetWarnings: target.warnings } })
}
