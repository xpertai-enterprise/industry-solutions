import type { FlowNodeStatus } from '../../application/flow/flow-case-projection.service'
import type { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import type { LifecycleSourceDocumentEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { productSteps } from './document-stage-progress'
import { documentPipelineActivities } from '../pipeline-blueprint'
import { DOCUMENT_FLOW_NODES } from '../flow-catalog'
import { documentStudioViewKey } from '../blueprints'
import { BOM_NODE_WORKBENCH_KEY } from '../../view/bom-node-workbench.constants'
import type { ProductCoverageSummary } from './product-identification-contracts'
import type { FlowRouteConditionKey } from '../../domain/flow-template.registry'

export interface DocumentNodeProgress { status: FlowNodeStatus; total: number; completed: number; blocked: number; nextProductLineId?: string; blockers: string[] }
export interface DocumentFlowProgress { canConfirmProducts?: boolean; viewKey: string; nodes: Record<string, DocumentNodeProgress> }
const complete = (product: LifecycleCaseProductEntity) => ['reused', 'locked'].includes(product.phase)

/** Read the route from accepted product artifacts. Resolving a request does not erase the material route history. */
export function documentProductRoute(nodeKey: string, document: DocumentBomCaseEntity, product: LifecycleCaseProductEntity,
  requests: MaterialCreationRequestEntity[], artifacts: DocumentBomArtifactEntity[]): FlowRouteConditionKey | undefined {
  if (nodeKey === 'product-change-router' && documentProductNodeStatus(nodeKey, document, product, requests, artifacts) === 'completed')
    return product.artifacts.reuse ? 'reuse_approved' : 'change_approved'
  if (nodeKey === 'product-material-router' && documentProductNodeStatus(nodeKey, document, product, requests, artifacts) === 'completed') {
    const bomId = artifacts.find(artifact => artifact.id === product.artifacts.bom && artifact.productLineId === product.id)?.payload['technicalBomId']
    if (typeof bomId !== 'string') return undefined
    return requests.some(request => request.productLineId === product.id && request.technicalBomId === bomId)
      ? 'new_material_required' : 'new_material_not_required'
  }
  return undefined
}

export function documentProductNodeStatus(key: string, document: DocumentBomCaseEntity, product: LifecycleCaseProductEntity, requests: MaterialCreationRequestEntity[], artifacts: DocumentBomArtifactEntity[]): FlowNodeStatus {
    const a = product.artifacts; const reused = product.phase === 'reused'
    const bomId = artifacts.find((artifact) => artifact.id === a.bom && artifact.productLineId === product.id)?.payload['technicalBomId']
    const materialReady = requests.filter((item) => item.productLineId === product.id && item.technicalBomId === bomId).every((item) => item.status === 'coded')
    const done: Record<string, boolean> = { 'product-features': Boolean(a.features), 'product-pbom-match': Boolean(a.match) && product.phase !== 'features_confirmed', 'product-change-review': Boolean(a.reuse) || ['change_approved', 'bom_draft', 'validated', 'locked'].includes(product.phase), 'product-change-router': Boolean(a.reuse) || ['change_approved', 'bom_draft', 'validated', 'locked'].includes(product.phase), 'product-bom-draft': Boolean(a.bom), 'product-material-router': Boolean(a.bom), 'product-material-resolution': Boolean(a.bom) && materialReady, 'product-bom-lock': product.phase === 'locked', 'product-complete': complete(product), 'case-complete': complete(product) }
    if (reused && ['product-bom-draft', 'product-material-router', 'product-material-resolution', 'product-bom-lock'].includes(key)) return 'not_applicable'
    if (done[key]) return 'completed'
    const ready: Record<string, boolean> = { 'product-features': document.productsConfirmed, 'product-pbom-match': Boolean(a.features), 'product-change-review': Boolean(a.match) && product.phase !== 'features_confirmed', 'product-bom-draft': product.phase === 'change_approved', 'product-material-resolution': Boolean(a.bom), 'product-bom-lock': Boolean(a.bom) && materialReady }
    if (!ready[key]) return 'not_started'
    return product.blockers.length ? 'blocked' : 'ready'
}

export function projectDocumentProducts(document: DocumentBomCaseEntity, products: LifecycleCaseProductEntity[], sources: LifecycleSourceDocumentEntity[], requests: MaterialCreationRequestEntity[], artifacts: DocumentBomArtifactEntity[] = [], coverage?: ProductCoverageSummary, staged = false): DocumentFlowProgress {
  const nodes: Record<string, DocumentNodeProgress> = {}

  const stages = staged ? products.map(product => productSteps(product, { document, requests, artifacts })) : []
  for (const node of DOCUMENT_FLOW_NODES) {
    if (node.nodeKey === 'document-intake') { const ready = sources.length > 0 && sources.every((source) => ['recognized', 'reviewed'].includes(source.status)); nodes[node.nodeKey] = { status: ready ? 'completed' : sources.some((source) => source.status === 'failed') ? 'blocked' : sources.length ? 'active' : 'ready', total: sources.length, completed: sources.filter((source) => ['recognized', 'reviewed'].includes(source.status)).length, blocked: sources.filter((source) => source.status === 'failed').length, blockers: [] }; continue }
    if (node.nodeKey === 'document-products') { nodes[node.nodeKey] = { status: document.productsConfirmed ? 'completed' : coverage?.status === 'needs_attention' ? 'blocked' : nodes['document-intake'].status === 'completed' ? products.length ? 'active' : 'ready' : 'not_started', total: coverage?.totalRows || products.length, completed: document.productsConfirmed ? coverage?.totalRows || products.length : (coverage?.assignedRows ?? 0) + (coverage?.excludedRows ?? 0), blocked: coverage?.status === 'needs_attention' ? coverage.blockers.length : 0, blockers: document.productsConfirmed ? [] : coverage?.blockers ?? [] }; continue }
    if (staged) {
      const activity = documentPipelineActivities.get(node.nodeKey)!
      const states = products.map((product, i) => {
        const steps = node.nodeKey === 'case-complete' ? ['product-complete'] : activity.steps.map(step => step.key)
        const statuses = steps.map(key => stages[i].facts[key])
        const status: FlowNodeStatus = statuses.find(value => value !== 'completed') ?? 'completed'
        return { product, status }
      })
      const selected = states.filter(item => item.status !== 'not_applicable')
      const completed = selected.filter(item => item.status === 'completed').length
      const blocked = selected.filter(item => item.status === 'blocked')
      const next = selected.find(item => item.status === 'ready') ?? blocked[0]
      nodes[node.nodeKey] = { total: selected.length, completed, blocked: blocked.length,
        status: !states.length ? 'not_started' : !selected.length ? 'not_applicable' : completed === selected.length ? 'completed' :
          next?.status ?? 'not_started', nextProductLineId: next?.product.id,
        blockers: blocked.flatMap(item => item.product.blockers.map(reason => item.product.lineNo + ': ' + reason)) }
      continue
    }
    const states = products.map((product) => ({ product, status: documentProductNodeStatus(node.nodeKey, document, product, requests, artifacts) }))
    const completed = states.filter((item) => ['completed', 'not_applicable'].includes(item.status)).length
    const blocked = states.filter((item) => item.status === 'blocked').length
    const ready = states.find((item) => item.status === 'ready') ?? states.find((item) => item.status === 'blocked')
    nodes[node.nodeKey] = { total: states.length, completed, blocked, status: !states.length ? 'not_started' : completed === states.length ? 'completed' : states.some((item) => item.status === 'ready') ? 'ready' : blocked ? 'blocked' : 'not_started', nextProductLineId: ready?.product.id, blockers: states.filter((item) => item.status === 'blocked').flatMap((item) => item.product.blockers.map((blocker) => `${item.product.lineNo}: ${blocker}`)) }
  }
  return { canConfirmProducts: coverage?.canConfirm, viewKey: document.kind === 'technical_notice' ? BOM_NODE_WORKBENCH_KEY : documentStudioViewKey(document.kind), nodes }
}
