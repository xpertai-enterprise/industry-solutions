import { z } from 'zod/v3'
import type { EntityManager } from 'typeorm'
import { PbomRootEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'
import { pbomFeatureBaseline } from './pbom-feature-workspace'
import { ownsPbomFeature, pbomNodeOwner } from '../../../domain/pbom-feature-ownership'
import { assessPriorityCandidate } from '../../../domain/pbom-priority-matching'
import { createFeatureValueMatcher } from '../../../domain/feature-value-comparison'
import type { LifecycleScope } from '../../../domain/types'
import type { SuperBomFeature } from '../../../domain/super-bom-model'
export const pbomObjectMatchSchema = z.object({
  rootId: z.string().uuid(), referenceRootId: z.string().uuid(),
  mappings: z.array(z.object({ nodeKey: z.string().min(1).max(180), referenceNodeKey: z.string().min(1).max(180) }).strict()).max(2000).default([])
}).strict()
export function participatesInPbomMatch(f: Pick<SuperBomFeature, 'purposes'>) { return f.purposes.some(p => ['configuration_input', 'selection_constraint', 'substitution', 'inspection'].includes(p)) }
export async function previewPbomObjectMatch(manager: EntityManager, scope: LifecycleScope, raw: z.infer<typeof pbomObjectMatchSchema>) {
  const input = pbomObjectMatchSchema.parse(raw)
  const roots = manager.getRepository(PbomRootEntity)
  const [root, reference] = await Promise.all([roots.findOneByOrFail(scopedWhere<PbomRootEntity>(scope, { id: input.rootId })), roots.findOneByOrFail(scopedWhere<PbomRootEntity>(scope, { id: input.referenceRootId }))])
  if (root.superBomVersionId !== reference.superBomVersionId || root.superBomContentHash !== reference.superBomContentHash) throw new Error('匹配预览需使用同一超级 BOM 版本，避免比较不同含义的定义')
  const [a, b] = await Promise.all([pbomFeatureBaseline(manager, scope, root), pbomFeatureBaseline(manager, scope, reference)])
  const definitions = a.definitions.filter(participatesInPbomMatch)
  const matches = createFeatureValueMatcher()
  const rootResult = assessPriorityCandidate(definitions, a.values.map(v => ({ featureKey: v.featureKey, value: v.normalizedValue, unit: v.unit })), b.values)
  const mapping = new Map(input.mappings.map(m => [m.nodeKey, m.referenceNodeKey]))
  if (mapping.size !== input.mappings.length || new Set(input.mappings.map(m => m.referenceNodeKey)).size !== input.mappings.length) throw new Error('节点对应关系必须一一对应，不能合并多个使用实例')
  for (const m of input.mappings) if (!a.nodes.some(n => n.nodeKey === m.nodeKey) || !b.nodes.some(n => n.nodeKey === m.referenceNodeKey)) throw new Error('对应的 PBOM 节点不存在')
  const components = a.nodes.flatMap(node => definitions.filter(f => ownsPbomFeature(f, pbomNodeOwner(node), a.model)).map(f => {
    const targetNodeKey = mapping.get(node.nodeKey), targetNode = b.nodes.find(n => n.nodeKey === targetNodeKey)
    const value = a.nodeValues.find(v => v.nodeKey === node.nodeKey && v.featureKey === f.key)
    const referenceValue = b.nodeValues.find(v => v.nodeKey === targetNodeKey && v.featureKey === f.key)
    const status = !targetNode ? 'unmapped' : !ownsPbomFeature(f, pbomNodeOwner(targetNode), b.model) ? 'owner_mismatch'
      : value?.normalizedValue == null || referenceValue?.normalizedValue == null ? 'missing'
      : (value.unit ?? '') !== (referenceValue.unit ?? '') ? 'unit_mismatch'
      : matches(f, value.normalizedValue, referenceValue.normalizedValue, f.matchPolicy.mode) ? 'matched' : 'value_mismatch'
    return { nodeKey: node.nodeKey, nodeName: node.name, referenceNodeKey: targetNodeKey ?? null, referenceNodeName: targetNode?.name ?? null,
      featureKey: f.key, featureName: f.name, mode: f.matchPolicy.mode, required: f.required || f.matchPolicy.requiredForMatch,
      value: value?.normalizedValue ?? null, referenceValue: referenceValue?.normalizedValue ?? null, unit: f.unit ?? '', status,
      evidence: value?.evidence ?? null, referenceEvidence: referenceValue?.evidence ?? null }
  }))
  return { root: rootResult, components, summary: { matched: components.filter(c => c.status === 'matched').length,
    unresolved: components.filter(c => c.status === 'unmapped' || c.status === 'missing').length,
    mismatched: components.filter(c => ['owner_mismatch', 'unit_mismatch', 'value_mismatch'].includes(c.status)).length,
    fullyMatched: rootResult.summary.fullyMatched && components.every(c => c.status === 'matched') },
    scope: 'read_only_preview', rootHash: root.contentHash, referenceHash: reference.contentHash }
}
