import { DOCUMENT_BOM_BLUEPRINTS, DOCUMENT_BLUEPRINT_VERSIONS, documentFlowTemplatePresentation } from './blueprints'
import { task, terminal, router } from '../domain/flow/flow-template.builder'
import type { FlowNodeDefinition, FlowTemplateDefinition } from '../domain/flow/flow-template.types'

// The document center registers uploaded or moved files through the shared source intake.
// Keep that action owned by intake, alongside the Studio upload action.
export const DOCUMENT_FLOW_NODES: FlowNodeDefinition[] = [
  ...DOCUMENT_BOM_BLUEPRINTS[0].tasks.map((step) => task(step.nodeKey, step.title.en_US, step.title.zh_Hans, step.title.en_US, step.title.zh_Hans, step.scope === 'case' ? 'technical-inquiry' : 'bom-engineering', `document-studio:${step.tab}`, 'edit', step.role, step.scope === 'case' ? 'inquiry_engineering' : 'bom_engineering', 'layers', step.nodeKey === 'document-intake' ? [step.actionKey, 'register_source'] : [step.actionKey], 'document-product-state')),
  router('product-change-router', 'Change or reuse', '变更或复用', 'Route each confirmed product', '按产品审核结果路由', 'flow-system', 'flow_system', 'flow_system', 'git-branch', 'document-product-state', 'document-product-state'),
  router('product-material-router', 'Material requirement', '新物料判断', 'Route unresolved materials per product', '按产品未解决物料路由', 'flow-system', 'flow_system', 'flow_system', 'git-branch', 'document-product-state', 'document-product-state'),
  terminal('product-complete', 'Product completed', '产品完成', 'Reused or locked', '已复用或已锁定'),
  terminal('case-complete', 'Case completed', 'Case 完成', 'All confirmed products completed', '全部已确认产品完成')
]
export const DOCUMENT_FLOW_TEMPLATES: FlowTemplateDefinition[] = DOCUMENT_BLUEPRINT_VERSIONS.map((blueprint) => ({
  templateKey: blueprint.templateKey, version: blueprint.version, caseType: 'bom', ...documentFlowTemplatePresentation(blueprint),
  startNodeKey: blueprint.startNodeKey, terminalNodeKey: blueprint.terminalNodeKey, accessModel: 'lane_owned',
  nodeKeys: ['document-intake', 'document-products', 'product-features', 'product-pbom-match', 'product-change-review', 'product-change-router', 'product-bom-draft', 'product-material-router', 'product-material-resolution', 'product-bom-lock', 'product-complete', 'case-complete'],
  edges: blueprint.edges.map((edge) => ({ from: edge.from, to: edge.to, ...(['reuse_approved', 'change_approved', 'new_material_required', 'new_material_not_required'].includes(edge.condition ?? '') ? { conditionKey: edge.condition as 'reuse_approved' | 'change_approved' | 'new_material_required' | 'new_material_not_required' } : {}) })),
  laneBindings: [{ laneKey: 'technical-inquiry', accountableRoleKey: 'technical_engineer', executionProfileKey: 'inquiry_engineering', nodeKeys: blueprint.tasks.filter((step) => step.scope === 'case').map((step) => step.nodeKey) }, { laneKey: 'bom-engineering', accountableRoleKey: 'bom_engineer', executionProfileKey: 'bom_engineering', nodeKeys: blueprint.tasks.filter((step) => step.scope === 'product_line').map((step) => step.nodeKey) }]
}))
