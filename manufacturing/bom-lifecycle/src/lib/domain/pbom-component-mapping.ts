import { z } from 'zod/v3'
import { getSuperBomFeatures, type SuperBomModel } from './super-bom-model'
import { ownsPbomFeature, pbomNodeOwner } from './pbom-feature-ownership'
import { pbomFeatureReferences } from './pbom-feature-targets'
import type { JsonObject } from './types'

export const pbomComponentMappingSchema = z.object({
  nodeKey: z.string().min(1).max(180),
  status: z.enum(['mapped', 'unmapped', 'unmodeled', 'not_required']),
  superBomNodeKey: z.string().min(1).max(180).optional(),
  evidenceFeatureKeys: z.array(z.string().min(1).max(160)).max(200).default([]),
  reason: z.string().trim().max(600).default('')
}).strict().superRefine((v, ctx) => {
  if ((v.status === 'mapped') !== !!v.superBomNodeKey) ctx.addIssue({ code: 'custom', message: '已映射必须选择超级 BOM 组件，其他状态不能保留映射' })
  if (v.status !== 'mapped' && v.evidenceFeatureKeys.length) ctx.addIssue({ code: 'custom', message: '未映射组件不能提供整机取值证据' })
  if (['unmodeled', 'not_required'].includes(v.status) && !v.reason) ctx.addIssue({ code: 'custom', message: '请说明未建模或无需映射的原因' })
  if (new Set(v.evidenceFeatureKeys).size !== v.evidenceFeatureKeys.length) ctx.addIssue({ code: 'custom', message: '证据字段不能重复' })
})
export type PbomComponentMapping = z.infer<typeof pbomComponentMappingSchema>
export interface MappingNode { nodeKey: string; level: number; name: string; itemNumber?: string; parentNodeKey?: string; attributes: JsonObject }

export function componentMappingTargets(model: SuperBomModel) {
  const definitions = getSuperBomFeatures(model)
  return model.nodes.map(n => {
    const node = { nodeKey: n.nodeKey, level: 1, attributes: { superBomNodeKey: n.nodeKey, objectClassRef: n.objectClassRef ?? '', componentRole: n.componentRoleRef ?? '' } }
    return { nodeKey: n.nodeKey, name: n.description || n.nodeKey,
      path: typeof n.metadata['sourcePath'] === 'string' ? n.metadata['sourcePath'] : n.description || n.nodeKey,
      objectClassRef: n.objectClassRef, componentRole: n.componentRoleRef,
      ownFeatureKeys: definitions.filter(f => ownsPbomFeature(f, pbomNodeOwner(node), model)).map(f => f.key),
      ownFeatureCount: definitions.filter(f => ownsPbomFeature(f, pbomNodeOwner(node), model)).length,
      rootReferences: pbomFeatureReferences(model, [node], []).filter(r => r.sourceResolved && r.sourceNodeKey === '').map(r => ({ featureKey: r.featureKey, name: definitions.find(f => f.key === r.featureKey)!.name })) }
  })
}

/** Suggestions are lexical evidence for review, never persisted classifications or mappings. */
export function suggestComponentMappings(node: MappingNode, targets: ReturnType<typeof componentMappingTargets>) {
  const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_\-—·.,，。()（）]/g, '')
  const text = normalize(node.name)
  const position = (s: string) => /后|rear/.test(s) ? 'rear' : /前|front/.test(s) ? 'front' : ''
  const phase = (s: string) => /铸件|毛坯|casting|blank/.test(s) ? 'casting' : /加工|machin/.test(s) ? 'machined' : ''
  return targets.flatMap(t => {
    const label = normalize(t.name)
    if (label.length < 2 || (position(text) && position(label) && position(text) !== position(label))) return []
    if (phase(text) === 'casting' && phase(label) !== 'casting' || phase(text) === 'machined' && phase(label) === 'casting') return []
    const exact = text === label, contains = text.includes(label)
    if (!exact && !contains) return []
    return [{ nodeKey: t.nodeKey, targetName: t.name, score: exact ? 100 : Math.min(90, 50 + label.length), reason: exact ? 'exact_name' : 'name_contains' }]
  }).sort((a, b) => b.score - a.score || a.nodeKey.localeCompare(b.nodeKey)).slice(0, 5)
}

export function componentMappingWorkspace(model: SuperBomModel, nodes: MappingNode[], modelHash: string) {
  const targets = componentMappingTargets(model)
  const items = nodes.filter(n => n.level !== 0).map(n => {
    const a = n.attributes, saved = mappingRecord(a), target = targets.find(t => t.nodeKey === a['superBomNodeKey'])
    const stale = !!saved && saved['modelHash'] !== modelHash
    const status = stale || a['superBomNodeKey'] && !target ? 'unmapped' : target ? 'mapped' : ['unmodeled', 'not_required'].includes(String(saved?.['status'])) ? String(saved?.['status']) : 'unmapped'
    return { nodeKey: n.nodeKey, name: n.name, itemNumber: n.itemNumber ?? '', status, superBomNodeKey: stale ? '' : target?.nodeKey ?? '', targetName: target?.name ?? '', targetReferences: target?.rootReferences ?? [], stale,
      evidenceFeatureKeys: !stale && target && Array.isArray(saved?.['evidenceFeatureKeys']) ? saved['evidenceFeatureKeys'].filter((k): k is string => typeof k === 'string' && target.rootReferences.some(r => r.featureKey === k)) : [],
      reason: typeof saved?.['reason'] === 'string' ? saved['reason'] : '', candidates: suggestComponentMappings(n, targets),
      ownFeatureCount: getSuperBomFeatures(model).filter(f => ownsPbomFeature(f, pbomNodeOwner(n), model)).length }
  })
  return { targets, items, summary: { total: items.length, mapped: items.filter(i => i.status === 'mapped').length,
    unmapped: items.filter(i => i.status === 'unmapped').length, unmodeled: items.filter(i => i.status === 'unmodeled').length,
    notRequired: items.filter(i => i.status === 'not_required').length } }
}
/** Rebinding a model must not activate identities derived from an older reviewed mapping. */
export function currentMappingAttributes(attributes: JsonObject, modelHash: string): JsonObject {
  const saved = mappingRecord(attributes)
  if (!saved || saved['modelHash'] === modelHash) return attributes
  const next = { ...attributes }
  delete next['superBomNodeKey']
  if (saved['derivedObjectClassRef'] === next['objectClassRef']) delete next['objectClassRef']
  if (saved['derivedComponentRole'] === next['componentRole']) delete next['componentRole']
  return next
}
function mappingRecord(attributes: JsonObject): JsonObject | undefined {
  const v = attributes['pbomComponentMapping']
  return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined
}

export function applyComponentMapping(model: SuperBomModel, node: MappingNode, raw: PbomComponentMapping, modelHash: string, reviewedAt: string): JsonObject {
  const input = pbomComponentMappingSchema.parse(raw)
  if (node.level === 0 || input.nodeKey !== node.nodeKey) throw new Error('只能维护当前 PBOM 的实际组件映射')
  const target = componentMappingTargets(model).find(t => t.nodeKey === input.superBomNodeKey)
  if (input.status === 'mapped' && !target) throw new Error('目标组件不属于绑定的超级 BOM 版本')
  if (input.evidenceFeatureKeys.some(key => !target?.rootReferences.some(f => f.featureKey === key))) throw new Error('证据字段必须是此组件明确引用的整机特征')
  const next = { ...node.attributes }
  // Remove only identities previously derived by this mapping; independent classifications survive unmapping.
  const oldMapping = mappingRecord(next)
  if (oldMapping?.['derivedObjectClassRef'] === next['objectClassRef']) delete next['objectClassRef']
  if (oldMapping?.['derivedComponentRole'] === next['componentRole']) delete next['componentRole']
  delete next['superBomNodeKey']
  if (target) {
    next['superBomNodeKey'] = target.nodeKey
    if (target.objectClassRef) next['objectClassRef'] = target.objectClassRef
    if (target.componentRole) next['componentRole'] = target.componentRole
  }
  next['pbomComponentMapping'] = { ...input, modelHash, reviewedAt, ...(target?.objectClassRef ? { derivedObjectClassRef: target.objectClassRef } : {}), ...(target?.componentRole ? { derivedComponentRole: target.componentRole } : {}) }
  return next
}

/** Cross-object evidence is opt-in, scoped to a reviewed mapping and pinned model. Usage alone grants nothing. */
export function approvedRootEvidenceKeys(model: SuperBomModel, node: MappingNode, modelHash: string, targets = componentMappingTargets(model)): string[] {
  const saved = mappingRecord(node.attributes)
  if (node.level === 0 || !saved || saved['status'] !== 'mapped' || saved['modelHash'] !== modelHash || saved['superBomNodeKey'] !== node.attributes['superBomNodeKey']) return []
  const allowed = targets.find(t => t.nodeKey === saved['superBomNodeKey'])?.rootReferences ?? []
  return Array.isArray(saved['evidenceFeatureKeys']) ? saved['evidenceFeatureKeys'].filter((k): k is string => typeof k === 'string' && allowed.some(f => f.featureKey === k)) : []
}
