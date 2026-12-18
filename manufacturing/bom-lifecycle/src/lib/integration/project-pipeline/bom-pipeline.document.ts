import { FLOW_ROUTE_LABELS } from '../../domain/flow/catalog/flow-route-labels'
import type { ProjectPipelineEvidenceRef, ProjectPipelineProjectionEdge, ProjectPipelineProjectionNode } from '@xpert-ai/contracts'
import type { FlowCaseProjection, FlowNodeProjection } from '../../application/flow/flow-case-projection.service'
import { documentBomBlueprint } from '../../document-bom/blueprints'
import { documentProductNodeStatus, documentProductRoute } from '../../document-bom/runtime/document-flow-projection'
import type { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from '../../document-bom/runtime/document-bom.entities'
import type { MaterialCreationRequestEntity } from '../../infrastructure/entities'
import type { DocumentArtifactKind } from '../../document-bom/runtime/contracts'
import { BOM_PIPELINE_EVIDENCE } from './constants'

export interface BomDocumentProjection {
  document: DocumentBomCaseEntity
  canConfirmProducts?: boolean
  products: LifecycleCaseProductEntity[]
  artifacts: DocumentBomArtifactEntity[]
  requests: MaterialCreationRequestEntity[]
}
export interface BomExpandedNode {
  stageKey?: string
  pipelineKind?: ProjectPipelineProjectionNode['kind']
  assistantWork?: boolean
  applicability?: ProjectPipelineProjectionNode['state']['applicability']
  key: string; expansionKey: string; productLineId?: string; historyEntry?: boolean; node: FlowNodeProjection; evidence: ProjectPipelineEvidenceRef[]; decision?: NonNullable<ProjectPipelineProjectionNode['presentation']>['decision'] }
const artifactKinds: ReadonlyMap<string, readonly DocumentArtifactKind[]> = new Map([
  ['product-change-router', ['plan', 'reuse']], ['product-material-router', ['bom']],
  ['product-features', ['features']], ['product-pbom-match', ['match']], ['product-change-review', ['plan', 'reuse']],
  ['product-bom-draft', ['bom']], ['product-bom-lock', ['validation', 'bom']]
])

export function expandBomProjection(flow: FlowCaseProjection, caseId: string, document?: BomDocumentProjection) {
  const blueprint = document && documentBomBlueprint(document.document.kind)
  const productKeys = new Set(blueprint ? [...blueprint.tasks.filter(task => task.scope === 'product_line').map(task => task.nodeKey),
    ...blueprint.routers.map(router => router.nodeKey), 'product-complete'] : [])
  const nodes: BomExpandedNode[] = flow.nodes.flatMap((node): BomExpandedNode[] => {
    if (!document?.products.length || !productKeys.has(node.nodeKey)) return [{ key: node.nodeKey, expansionKey: caseId, node, evidence: [] }]
    return document.products.map(product => {
      const status = documentProductNodeStatus(node.nodeKey, document.document, product, document.requests, document.artifacts)
      const outcome = documentProductRoute(node.nodeKey, document.document, product, document.requests, document.artifacts)
      return { ...(outcome ? { decision: { outcome, label: FLOW_ROUTE_LABELS[outcome].zh_Hans, reason: '依据当前产品已保存的业务状态与关联产物判定。', version: `product-revision:${product.revision}` } } : {}), key: JSON.stringify([node.nodeKey, product.id]), expansionKey: product.id, productLineId: product.id,
        historyEntry: node.nodeKey === 'product-complete' || !!blueprint?.routers.some(router => router.nodeKey === node.nodeKey),
        node: { ...node, status, executable: ['ready', 'active'].includes(status) && node.allowedActions.length > 0, routeDecision: undefined, title: { en_US: `${node.title.en_US} · ${product.lineNo}`, zh_Hans: `${node.title.zh_Hans} · ${product.lineNo}` },
          blockingReasons: status === 'blocked' ? product.blockers : [] },
        evidence: document.artifacts.filter(artifact => artifact.productLineId === product.id &&
          artifactKinds.get(node.nodeKey)?.includes(artifact.kind) && Object.values(product.artifacts).includes(artifact.id))
          .map(artifact => ({ resolverRef: BOM_PIPELINE_EVIDENCE, objectKey: artifact.id,
            version: String(artifact.revision), digest: artifact.contentHash, schemaRef: `bom_lifecycle.${artifact.kind}@1` }))
      }
    })
  })
  const edges: ProjectPipelineProjectionEdge[] = []
  for (const edge of flow.edges) {
    for (const from of nodes.filter(node => node.node.nodeKey === edge.from)) {
      for (const to of nodes.filter(node => node.node.nodeKey === edge.to)) {
        if (from.productLineId && to.productLineId && from.productLineId !== to.productLineId) continue
        let selection: ProjectPipelineProjectionEdge['selection'] = edge.routeState === 'not_applicable' ? 'excluded' : edge.routeState === 'candidate' ? 'undetermined' : 'selected'
        if (document && from.productLineId && edge.conditionKey) {
          const product = document.products.find(product => product.id === from.productLineId)!
          const outcome = documentProductRoute(edge.from, document.document, product, document.requests, document.artifacts)
          selection = outcome ? outcome === edge.conditionKey ? 'selected' : 'excluded' : 'undetermined'
        }
        edges.push({ key: JSON.stringify([from.key, to.key, edge.conditionKey]), from: from.key, to: to.key, selection,
          ...(edge.conditionKey ? { outcome: edge.conditionKey, label: edge.label?.zh_Hans ?? FLOW_ROUTE_LABELS[edge.conditionKey].zh_Hans } : {}) })
      }
    }
  }
  return { nodes, edges }
}
