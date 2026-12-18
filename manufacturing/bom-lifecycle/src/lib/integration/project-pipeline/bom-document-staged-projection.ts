import type { ProjectPipelineProjectionEdge, ProjectPipelineProjectionNode } from '@xpert-ai/contracts'
import { documentPipelineActivities } from '../../document-bom/pipeline-blueprint'
import { stepProgress, productSteps } from '../../document-bom/runtime/document-stage-progress'
import { FLOW_ROUTE_LABELS } from '../../domain/flow/catalog/flow-route-labels'
import type { FlowNodeStatus } from '../../application/flow/flow-case-projection.service'
import type { BomDocumentProjection, BomExpandedNode, expandBomProjection } from './bom-pipeline.document'

export function projectDocumentStages(base: ReturnType<typeof expandBomProjection>, data: BomDocumentProjection) {
  const nodes: BomExpandedNode[] = []
  const edges: ProjectPipelineProjectionEdge[] = []
  const chains = new Map<string, BomExpandedNode[]>()
  const products = new Map(data.products.map(product => [product.id, { product, ...productSteps(product, data) }]))
  const confirmed = data.document.productsConfirmed
  const candidatesReady = confirmed || data.canConfirmProducts === true
  const readable = base.nodes.some(n => n.node.nodeKey === 'document-intake' && n.node.status === 'completed')
  const caseStates: Record<string, FlowNodeStatus> = {
    'document-products': stepProgress(candidatesReady, readable),
    'confirm-product-list': stepProgress(confirmed, readable && candidatesReady),
    'case-complete': stepProgress(confirmed && products.size > 0 && [...products.values()].every(p => p.facts['product-complete'] === 'completed'), false)
  }
  for (const source of base.nodes) {
    const activityKey = source.node.nodeKey
    const activity = documentPipelineActivities.get(activityKey)
    if (!activity) throw new Error('Missing document pipeline activity: ' + activityKey)
    const product = source.productLineId ? products.get(source.productLineId) : undefined
    if (!product && activityKey.startsWith('product-')) continue
    const chain = activity.steps.map((step): BomExpandedNode => {
      const status = product?.facts[step.key] ?? caseStates[step.key] ?? source.node.status
      const label = step.label + (product ? ' · ' + product.product.lineNo : '')
      const key = product ? JSON.stringify([step.key, product.product.id]) : step.key
      const undecided = product && (
        (step.key === 'product-material-resolution' && !product.materialKnown) ||
        (['product-bom-draft', 'product-material-router', 'product-bom-lock', 'lock-product-bom'].includes(step.key) && !product.decision))
      const applicability = status === 'not_applicable' ? 'excluded' : undecided ? 'undetermined' : 'selected'
      const node = { ...source.node, nodeKey: step.key, status, title: { ...source.node.title, zh_Hans: label },
        executable: source.node.kind === 'task' && status === 'ready',
        blockingReasons: status === 'blocked' ? product?.product.blockers ?? source.node.blockingReasons : [] }
      const outcome = product && status === 'completed' && step.kind === 'router' ?
        step.key === 'product-change-router' ? (product.reused ? 'reuse_approved' : 'change_approved') :
          product.facts['product-material-resolution'] === 'not_applicable' ? 'new_material_not_required' : 'new_material_required'
        : undefined
      return { ...source, node, key, stageKey: activity.stage, applicability, assistantWork: step.kind === 'assistant',
        pipelineKind: step.kind === 'assistant' ? 'work' : step.kind,
        decision: outcome && product ? { outcome, label: FLOW_ROUTE_LABELS[outcome].zh_Hans, version: String(product.product.revision), reason: '依据当前产品已确认的方案及其技术 BOM 物料请求。' } : undefined }
    })
    chains.set(source.key, chain)
    nodes.push(...chain)
    for (let i = 1; i < chain.length; i++) {
      const from = chain[i - 1], to = chain[i]
      edges.push({ key: JSON.stringify([from.key, to.key]), from: from.key, to: to.key, selection: edgeSelection(from, to, 'selected') })
    }
  }
  for (const edge of base.edges) {
    const chain = chains.get(edge.from)
    const from = chain?.[chain.length - 1], to = chains.get(edge.to)?.[0]
    if (!from || !to) continue
    let selection = edge.selection
    if (edge.outcome) selection = !from.decision ? 'undetermined' : edge.outcome === from.decision.outcome ? 'selected' : 'excluded'
    edges.push({ ...edge, key: JSON.stringify([from.key, to.key, edge.outcome]), from: from.key, to: to.key,
      selection: edgeSelection(from, to, selection) })
  }
  return { nodes, edges }
}

function edgeSelection(from: BomExpandedNode, to: BomExpandedNode, value: ProjectPipelineProjectionEdge['selection']) {
  const states: Array<ProjectPipelineProjectionNode['state']['applicability'] | undefined> = [from.applicability, to.applicability]
  if (value === 'excluded' || states.includes('excluded')) return 'excluded'
  return states.includes('undetermined') ? 'undetermined' : value
}
