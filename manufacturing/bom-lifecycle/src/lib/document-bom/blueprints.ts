import { studioBlueprintSchema, text, type DocumentBomBlueprint, type DocumentBomKind, type DocumentBomSourceType } from './contracts'

export const DOCUMENT_BOM_STUDIO_PROVIDER = 'bom_lifecycle_document_bom_studio_provider'
export const DOCUMENT_BOM_STUDIO_FEATURE = 'bom_lifecycle.workbench'

export const CONTRACT_ORDER_STUDIO_TITLE = text('合同/订单BOM工作台', 'Contract / Order BOM Studio')
export const CONTRACT_ORDER_SOURCE_TYPES = ['contract', 'purchase_order', 'sales_order', 'technical_agreement'] as const
export function documentFlowTemplatePresentation(definition: DocumentBomBlueprint) {
  if (definition.kind === 'contract') return {
    title: text('合同资料转 BOM', 'Contract documents to BOM'),
    description: text('从合同与技术协议提取成品要求，匹配参考 BOM，审核差异并交付技术 BOM。', 'Extract product requirements from contracts and technical agreements, match a reference BOM, review differences and deliver a technical BOM.')
  }
  if (definition.kind === 'sales_order') return {
    title: text('销售订单转 BOM', 'Sales order to BOM'),
    description: text('按销售订单产品行处理型号、数量与技术要求，逐产品匹配参考 BOM 并确认复用或变更。', 'Process models, quantities and technical requirements by sales order line, then match a reference BOM and confirm reuse or changes for each product.')
  }
  return { title: definition.title, description: definition.description }
}
export function documentStudioKinds(kind: DocumentBomKind): DocumentBomKind[] {
  return kind === 'technical_notice' ? ['technical_notice'] : ['contract', 'sales_order']
}
export function documentStudioViewKey(kind: DocumentBomKind): string {
  return `bom_lifecycle_${kind === 'sales_order' ? 'contract' : kind}_bom_studio`
}

const tasks: DocumentBomBlueprint['tasks'] = [
  { nodeKey: 'document-intake', tab: 'sources', title: text('来源资料', 'Source documents'), scope: 'case', role: 'technical_engineer', openMode: 'view', actionKey: 'upload_source', completion: 'primary_sources_readable' },
  { nodeKey: 'document-products', tab: 'products', title: text('产品明细', 'Product lines'), scope: 'case', role: 'technical_engineer', openMode: 'view', actionKey: 'confirm_products', completion: 'product_manifest_confirmed' },
  { nodeKey: 'product-features', tab: 'features', title: text('成品特征', 'Product features'), scope: 'product_line', role: 'bom_engineer', openMode: 'view', actionKey: 'confirm_features', completion: 'governed_feature_snapshot_ready' },
  { nodeKey: 'product-pbom-match', tab: 'matching', title: text('BOM 匹配', 'BOM matching'), scope: 'product_line', role: 'bom_engineer', openMode: 'view', actionKey: 'match_pbom', completion: 'ranked_reference_frozen' },
  { nodeKey: 'product-change-review', tab: 'changes', title: text('变更审核', 'Change review'), scope: 'product_line', role: 'bom_engineer', openMode: 'view', actionKey: 'approve_change_plan', completion: 'change_plan_or_reuse_approved' },
  { nodeKey: 'product-bom-draft', tab: 'bom', title: text('技术 BOM', 'Technical BOM'), scope: 'product_line', role: 'bom_engineer', openMode: 'view', actionKey: 'generate_bom_draft', completion: 'technical_bom_draft_exists' },
  { nodeKey: 'product-material-resolution', tab: 'materials', title: text('新物料', 'New materials'), scope: 'product_line', role: 'bom_engineer', openMode: 'view', actionKey: 'resolve_material', completion: 'material_requests_resolved' },
  { nodeKey: 'product-bom-lock', tab: 'validation', title: text('校验锁定', 'Validate & lock'), scope: 'product_line', role: 'bom_engineer', openMode: 'view', actionKey: 'lock_bom', completion: 'technical_bom_locked' }
]

function blueprint(kind: DocumentBomKind, templateKey: string, version: number, title: ReturnType<typeof text>, description: ReturnType<typeof text>, primarySourceTypes: string[], adapter: DocumentBomBlueprint['adapter']): DocumentBomBlueprint {
  return studioBlueprintSchema.parse({
    kind, templateKey, version, title, description, primarySourceTypes, adapter,
    releaseStage: 'active', viewKey: `bom_lifecycle_${kind}_bom_studio`, entry: `bom-${kind.replace('_', '-')}-bom-studio`,
    matchingPolicy: 'auto_ranked_reference', tasks,
    startNodeKey: 'document-intake', terminalNodeKey: 'case-complete',
    routers: [
      { nodeKey: 'product-change-router', fact: 'approved_change_or_reuse' },
      { nodeKey: 'product-material-router', fact: 'unresolved_material_count' }
    ],
    edges: [
      { from: 'document-intake', to: 'document-products' },
      { from: 'document-products', to: 'product-features' },
      { from: 'product-features', to: 'product-pbom-match' },
      { from: 'product-pbom-match', to: 'product-change-review' },
      { from: 'product-change-review', to: 'product-change-router' },
      { from: 'product-change-router', to: 'product-complete', condition: 'reuse_approved' },
      { from: 'product-change-router', to: 'product-bom-draft', condition: 'change_approved' },
      { from: 'product-bom-draft', to: 'product-material-router' },
      { from: 'product-material-router', to: 'product-material-resolution', condition: 'new_material_required' },
      { from: 'product-material-router', to: 'product-bom-lock', condition: 'new_material_not_required' },
      { from: 'product-material-resolution', to: 'product-bom-lock' },
      { from: 'product-bom-lock', to: 'product-complete' },
      { from: 'product-complete', to: 'case-complete', condition: 'all_confirmed_products_reused_or_locked' }
    ]
  })
}

// Active templates share this definition with the live runtime; fixtures override the release stage.
export const CONTRACT_DOCUMENT_TO_BOM_V1 = blueprint('contract', 'contract_document_to_bom', 1, CONTRACT_ORDER_STUDIO_TITLE, text('从合同、客户订单与技术协议提取成品要求，匹配参考 BOM 并审核变更。', 'Extract product requirements from contracts, customer orders and technical agreements, match a reference BOM and review changes.'), [...CONTRACT_ORDER_SOURCE_TYPES], 'contract_requirements')
export const SALES_ORDER_TO_BOM_V1 = blueprint('sales_order', 'sales_order_to_bom', 1, CONTRACT_ORDER_STUDIO_TITLE, CONTRACT_DOCUMENT_TO_BOM_V1.description, [...CONTRACT_ORDER_SOURCE_TYPES], 'sales_order_requirements')
export const TECHNICAL_NOTICE_BOM_CHANGE_V6 = blueprint('technical_notice', 'technical_notice_bom_change', 6, text('通知单 BOM 工作台', 'Technical Notice BOM Studio'), text('识别通知单目标与变更条款，形成可追溯的技术 BOM。', 'Identify notice targets and change clauses to prepare a traceable technical BOM.'), ['technical_notice'], 'notice_changes')
const historical = [CONTRACT_DOCUMENT_TO_BOM_V1, SALES_ORDER_TO_BOM_V1, TECHNICAL_NOTICE_BOM_CHANGE_V6]
const latest = historical.map(previous => studioBlueprintSchema.parse({
  ...previous, version: previous.version + 1, pipelineLayout: 'staged_document'
}))
export const DOCUMENT_BOM_BLUEPRINTS = latest.filter(item => item.kind !== 'technical_notice')
export const DOCUMENT_BLUEPRINT_VERSIONS = [...historical, ...latest]

export function findDocumentBlueprint(templateKey: string, version: number) {
  return DOCUMENT_BLUEPRINT_VERSIONS.find(item => item.templateKey === templateKey && item.version === version)
}

export function documentBomBlueprint(kind: DocumentBomKind): DocumentBomBlueprint {
  return latest.find((item) => item.kind === kind)!
}

/** Shared supplementary documents keep their classification without changing the entry's primary types. */
export function documentUploadSourceTypes(kind: DocumentBomKind): DocumentBomSourceType[] {
  return [...documentBomBlueprint(kind).primarySourceTypes, 'drawing', 'other']
}

export function validateDocumentBomBlueprint(value: DocumentBomBlueprint): void {
  const nodes = [...value.tasks.map((task) => task.nodeKey), ...value.routers.map((router) => router.nodeKey), 'product-complete', value.terminalNodeKey]
  if (new Set(nodes).size !== nodes.length) throw new Error('duplicate_node')
  const outgoing = (id: string) => value.edges.filter((edge) => edge.from === id)
  if (value.edges.some((edge) => !nodes.includes(edge.from) || !nodes.includes(edge.to))) throw new Error('dangling_edge')
  for (const router of value.routers) {
    const conditions = outgoing(router.nodeKey).map((edge) => edge.condition)
    if (conditions.length !== 2 || conditions.some((condition) => !condition) || new Set(conditions).size !== 2) throw new Error('invalid_router')
  }
  const visited = new Set<string>()
  const walk = (id: string, path: Set<string>) => {
    if (path.has(id)) throw new Error('cycle')
    visited.add(id)
    if (id !== value.terminalNodeKey && !outgoing(id).length) throw new Error('dead_end')
    for (const edge of outgoing(id)) walk(edge.to, new Set([...path, id]))
  }
  walk(value.startNodeKey, new Set())
  if (visited.size !== nodes.length || outgoing(value.terminalNodeKey).length) throw new Error('invalid_terminal')
}
DOCUMENT_BLUEPRINT_VERSIONS.forEach(validateDocumentBomBlueprint)
