import { createHash } from 'node:crypto'
import type { KnowledgebaseWriteChunkInput } from '@xpert-ai/plugin-sdk'
import type { PbomFeatureValueEntity, PbomNodeEntity, PbomNodeFeatureEntity, PbomRootEntity } from '../../../infrastructure/entities'
import { PBOM_GRAPH_SCHEMA } from './pbom-graph-projection'

export const PBOM_SEARCH_PROJECTION_VERSION = 'pbom-search-projection-v5'
type ProjectionChunk = Pick<KnowledgebaseWriteChunkInput, 'title' | 'text' | 'metadata' | 'writeKey'>
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const projectionWriteKeyPrefix = (rootId: string) => `pbom_revision_projection:v3:${rootId}:`
export const projectionDocumentKey = (root: PbomRootEntity) => `pbom_revision_projection:v3:${root.id}`
export const projectionFolderIdentity = (root: PbomRootEntity) => `${root.itemNumber}-${hash(root.rootExternalKey).slice(0, 12)}`

/** A chunk represents an occurrence, not a material: repeated parts retain their own parent and quantity. */
export function buildPbomProjectionChunks(root: PbomRootEntity, features: PbomFeatureValueEntity[], nodes: PbomNodeEntity[], values: PbomNodeFeatureEntity[]): ProjectionChunk[] {
  const metadata = {
    bom_layer: 'domain', domain_object_type: 'pbom_revision_projection',
    product_family: root.productFamily, version: root.version,
    pbom_root_id: root.id, pbom_item_number: root.itemNumber, pbom_revision: root.revision,
    pbom_content_hash: root.contentHash, super_bom_version_id: root.superBomVersionId,
    super_bom_family_code: root.productFamily, status: root.status, index_version: PBOM_SEARCH_PROJECTION_VERSION,
    graph_schema: PBOM_GRAPH_SCHEMA
  }
  const identity = `PBOM ${root.itemNumber} · ${root.name}\n来源版本 ${root.version} / 修订 R${root.revision}\n产品族 ${root.productFamily}\n超级 BOM ${root.superBomVersion}`
  const prefix = `${projectionWriteKeyPrefix(root.id)}${root.contentHash}:`
  const ordered = [...nodes].sort((a, b) => a.sortIndex - b.sortIndex || a.nodeKey.localeCompare(b.nodeKey))
  const byKey = new Map(nodes.map(n => [n.nodeKey, n]))
  const rootNode = ordered.find(n => n.level === 0)
  const pathFor = (node: PbomNodeEntity) => {
    const path: string[] = [], seen = new Set<string>()
    let current: PbomNodeEntity | undefined = node
    while (current && !seen.has(current.nodeKey)) {
      seen.add(current.nodeKey); path.unshift(`${current.name} [${current.nodeKey}]`)
      current = current.parentNodeKey ? byKey.get(current.parentNodeKey) : undefined
    }
    return path.join(' / ')
  }
  const chunks: ProjectionChunk[] = [{
    title: `PBOM ${root.itemNumber} · 整机摘要`, writeKey: `${prefix}pbom`,
    metadata: { ...metadata, chunk_type: 'pbom' },
    text: [identity, 
      root.description ?? '', `根节点原始描述 ${rootNode?.description ?? ''}\n根节点备注 ${rootNode?.remark ?? ''}\n根节点原始信息 ${JSON.stringify(rootNode?.attributes ?? {})}`, '整机特征',
      ...features.map(f => `${f.featureName} [${f.featureKey}]: ${JSON.stringify(f.normalizedValue)} ${f.unit ?? ''}`),
      '结构摘要（组件的完整特征见独立组件块）',
      ...ordered.slice(0, 120).map(n => `${n.nodeKey}: ${n.itemNumber} ${n.name} × ${n.quantity} ${n.unit}`)
    ].join('\n').slice(0, 24000)
  }]
  for (const node of ordered.filter(n => Boolean(n.parentNodeKey))) {
    const nodeValues = values.filter(v => v.rootId === root.id && v.nodeKey === node.nodeKey)
      .sort((a, b) => a.featureKey.localeCompare(b.featureKey))
    const path = pathFor(node)
    chunks.push({
      title: `${node.name} · ${node.itemNumber} · ${node.nodeKey}`,
      writeKey: `${prefix}component:${hash(node.nodeKey)}`,
      metadata: { ...metadata, chunk_type: 'component', node_key: node.nodeKey, parent_node_key: node.parentNodeKey ?? '',
        material_no: node.itemNumber, node_path: path, quantity: node.quantity, unit: node.unit },
      text: [identity, '组件节点（只包含本节点取值，不继承整机特征）',
        `节点 ${node.nodeKey}\n父节点 ${node.parentNodeKey}\n装配路径 ${path}`,
        `物料号 ${node.itemNumber}\n名称 ${node.name}\n描述 ${node.description ?? ''}`,
        `父装配内用量 ${node.quantity} ${node.unit}\n位号 ${node.referenceDesignator ?? ''}`,
        `材料 ${node.material ?? ''}\n尺寸 ${node.dimension ?? ''}\n备注 ${node.remark ?? ''}`,
        `节点原始属性 ${JSON.stringify(node.attributes ?? {})}`,
        '节点特征值及来源',
        ...nodeValues.map(v => `${v.featureName} [${v.featureKey}]: ${JSON.stringify(v.normalizedValue)} ${v.unit ?? ''}\n取值来源: ${v.valueSource}\n证据: ${JSON.stringify(v.evidence ?? null)}`),
        `来源文件 ${root.sourceFileName ?? ''}\n工作表 ${root.worksheetName ?? ''}\n来源系统 ${root.sourceSystem}`
      ].join('\n')
    })
  }
  return chunks
}
