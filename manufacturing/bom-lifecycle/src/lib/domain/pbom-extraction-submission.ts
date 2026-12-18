import type { ExtractionSnapshot } from './pbom-extraction-batch'

export const EXTRACTION_OWNER_INSTRUCTIONS = 'features 和 unresolved 使用相同的对象归属：整机省略 nodeKey 或填 null；组件必须原样复制 objects[].nodeKey。sourceId 是证据标识，不是 nodeKey，不得从中截取或猜测节点。'

/** Normalize only unambiguous root forms; never infer or redirect a component occurrence. */
export function resolveExtractionNodeKey(snapshot: Pick<ExtractionSnapshot, 'objects'>, nodeKey: string | null | undefined, featureKey: string): string | undefined {
  const rootOnly = snapshot.objects.length === 1 && !snapshot.objects[0].owner
  if (rootOnly) {
    if (nodeKey == null || nodeKey === '' || nodeKey === 'root') return undefined
    throw new Error(`PBOM_EXTRACTION_OWNER_MISMATCH: 特征 ${featureKey} 属于本批整机。请删除 nodeKey 或填 null；不要填写物料号或从 sourceId 截取节点。features 和 unresolved 均适用。`)
  }
  if (nodeKey == null && snapshot.objects.some(o => !o.owner)) return undefined
  if (nodeKey && snapshot.objects.some(o => o.owner?.nodeKey === nodeKey)) return nodeKey
  const allowed = snapshot.objects.flatMap(o => o.owner ? [o.owner.nodeKey] : [])
  throw new Error(`PBOM_EXTRACTION_OWNER_MISMATCH: 特征 ${featureKey} 必须指定本批组件的 nodeKey，请从 objects 原样复制：${JSON.stringify(allowed)}。不得使用空值、物料号或 sourceId。`)
}

export function normalizeExtractionTarget<T extends { nodeKey?: string | null; featureKey: string }>(snapshot: Pick<ExtractionSnapshot, 'objects'>, item: T): Omit<T, 'nodeKey'> & { nodeKey?: string } {
  const nodeKey = resolveExtractionNodeKey(snapshot, item.nodeKey, item.featureKey)
  const { nodeKey: _inputNodeKey, ...value } = item
  return { ...value, ...(nodeKey === undefined ? {} : { nodeKey }) }
}
