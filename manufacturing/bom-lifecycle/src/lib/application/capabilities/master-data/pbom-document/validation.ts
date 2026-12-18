import { ownsPbomFeature as ownsFeature } from '../../../../domain/pbom-feature-ownership'
import { getSuperBomFeatures, evaluateSuperBomApplicability } from '../../../../domain/super-bom-model'
import type { SuperBomFeature, SuperBomModel } from '../../../../domain/super-bom-model'
import { validateManualPbomValue } from '../pbom-feature-maintenance'
import type { ImportEvidence, ImportFeature, ImportIssue, ImportNode, ImportSource } from './contracts'
export function hasReadableEvidenceText(text: string) {
  const content = text
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*#{0,6}\s*(?:page\s*\d+|第\s*\d+\s*页)\s*$/gim, '')
  return /[\p{L}\p{N}]/u.test(content)
}
export function verifyEvidence(evidence: ImportEvidence | undefined, sources: ImportSource[]) {
  if (!evidence) throw new Error('新写入的数据必须提供文档证据')
  if (!hasReadableEvidenceText(evidence.quote))
    throw new Error('图片或文件链接不能作为数据证据，请先通过 OCR 获取可读取的原文')
  const source = sources.find((s) => s.id === evidence.sourceId)
  const chunk = source?.chunks.find((c) => c.id === evidence.chunkId)
  if (!source?.readChunks.includes(evidence.chunkId) || !chunk)
    throw new Error(`证据定位未读取：sourceId=${evidence.sourceId}，chunkId=${evidence.chunkId}。请重新读取对应来源并复制返回的定位。`)
  if (!chunk.text.includes(evidence.quote))
    throw new Error(`来源 ${source.name} 的证据引用不是连续原文（chunkId=${evidence.chunkId}）。请复制一段连续、精确的短句；不能拼接不同段落或省略中间文本。`)
}
export { ownsPbomFeature as ownsFeature } from '../../../../domain/pbom-feature-ownership'
export function validateDraft(nodes: ImportNode[], features: ImportFeature[], model: SuperBomModel): ImportIssue[] {
  const issues: ImportIssue[] = []
  const issue = (code: string, message: string, target?: string) => issues.push({ code, message, target })
  const byKey = new Map(nodes.map((n) => [n.nodeKey, n]))
  if (nodes.filter((n) => !n.parentNodeKey).length !== 1) issue('root_count', '必须且只能存在一个根节点')
  if (byKey.size !== nodes.length) issue('duplicate_node', '节点标识必须唯一')
  for (const node of nodes) {
    if (!(node.quantity > 0) || !Number.isFinite(node.quantity) || !node.unit.trim())
      issue('quantity_unit', '数量必须大于 0 且单位必填', node.nodeKey)
    const visited = new Set([node.nodeKey])
    let parent = node.parentNodeKey
    while (parent) {
      if (visited.has(parent)) {
        issue('cycle', '结构存在循环', node.nodeKey)
        break
      }
      visited.add(parent)
      const item = byKey.get(parent)
      if (!item) {
        issue('missing_parent', '父节点不存在', node.nodeKey)
        break
      }
      parent = item.parentNodeKey
    }
    if (node.superBomNodeKey && !model.nodes.some((n) => n.nodeKey === node.superBomNodeKey))
      issue('unknown_mapping', '超级 BOM 结构映射不存在', node.nodeKey)
    const mapped = model.nodes.find((n) => n.nodeKey === node.superBomNodeKey)
    if (node.structureNodeType && (!mapped || node.structureNodeType !== mapped.nodeType))
      issue('invalid_node_type', '结构节点类型必须匹配已绑定的超级 BOM 节点', node.nodeKey)
    if (node.componentRole && (!model.componentRoles.some(r => r.key === node.componentRole) || mapped?.componentRoleRef !== node.componentRole))
      issue('invalid_role', '组件角色必须匹配绑定节点的显式角色引用', node.nodeKey)
    if (node.objectClassRef && !model.objectClasses.some(c => c.key === node.objectClassRef)) issue('invalid_class', '对象类别不存在', node.nodeKey)

  }
  const seen = new Set<string>()
  for (const fact of features) {
    const identity = `${fact.nodeKey ?? 'root'}:${fact.featureKey}`
    if (seen.has(identity)) issue('duplicate_feature', '同一对象的特征值不能重复', identity)
    seen.add(identity)
    const def = getSuperBomFeatures(model).find((f) => f.key === fact.featureKey),
      node = fact.nodeKey ? byKey.get(fact.nodeKey) : undefined
    if (!def || (fact.nodeKey && !node) || !ownsFeature(def, node, model)) {
      issue('feature_owner', '特征定义或归属不匹配', identity)
      continue
    }
    try {
      const value = validateManualPbomValue(def, fact.value)
      if (value.customOption && def.optionValidation !== 'warn')
        issue('enum_value', '特征值不在超级 BOM 枚举中', identity)
    } catch (error) {
      issue('feature_type', error instanceof Error ? error.message : '特征类型错误', identity)
    }
  }
  for (const def of getSuperBomFeatures(model)) {
    const targets = def.ownerKind === 'root' ? [undefined] : nodes.filter((n) => ownsFeature(def, n, model))
    if (def.ownerKind !== 'root' && !targets.length)
      issue('owner_unresolved', '组件特征没有明确对应的结构节点', def.key)
    for (const node of targets) {
      const values: Record<string, string | number | boolean | null> = {}
      for (const fact of features.filter(f => !f.nodeKey || f.nodeKey === node?.nodeKey)) if (!Array.isArray(fact.value)) values[fact.featureKey] = fact.value
      const applicable = evaluateSuperBomApplicability(def.applicability, values)
      if (applicable === 'unresolved') { issue('applicability_unresolved', '适用条件依赖的特征值缺失', def.key); continue }
      if (applicable === 'inapplicable') continue
      if (def.required && !features.some(f => f.featureKey === def.key && f.nodeKey === node?.nodeKey)) issue('required_missing', `缺少必填特征：${def.name}`, node ? `${node.nodeKey}:${def.key}` : def.key)
    }
  }
  return issues
}
export function nodeLevel(node: ImportNode, nodes: ImportNode[]) {
  let level = 0,
    parent = node.parentNodeKey
  const seen = new Set<string>()
  while (parent && !seen.has(parent)) {
    seen.add(parent)
    level++
    parent = nodes.find((n) => n.nodeKey === parent)?.parentNodeKey
  }
  return level
}
