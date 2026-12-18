import { studioLocationSchema, type DocumentBomBlueprint, type DocumentBomKind, type StudioLocation, type StudioSnapshot } from './contracts'
import { DOCUMENT_BOM_STUDIO_PROVIDER, documentStudioViewKey } from './blueprints'
import { BOM_NODE_WORKBENCH_VIEW } from '../view/bom-node-workbench.constants'

export function resolveStudioLocation(snapshot: StudioSnapshot, location: StudioLocation) {
  if (location.caseId !== snapshot.case.id) throw new Error('preview_case_not_found')
  const task = location.nodeKey ? snapshot.blueprint.tasks.find((item) => item.nodeKey === location.nodeKey) : undefined
  if (location.nodeKey && !task) throw new Error('studio_node_not_found')
  const product = location.productLineId ? snapshot.products.find((item) => item.id === location.productLineId)
    : snapshot.products.find((item) => item.nextTab === (task?.tab ?? location.tab) && !['reused', 'locked', 'blocked'].includes(item.outcome))
      ?? snapshot.products.find((item) => !['reused', 'locked', 'blocked'].includes(item.outcome)) ?? snapshot.products[0]
  if (!product) throw new Error('studio_product_not_found')
  return { caseId: snapshot.case.id, productLineId: product.id, nodeKey: task?.nodeKey, tab: task?.tab ?? location.tab ?? product.nextTab }
}

export function studioNavigation(blueprint: DocumentBomBlueprint, input: StudioLocation) {
  const location = studioLocationSchema.parse(input)
  const task = location.nodeKey ? blueprint.tasks.find((item) => item.nodeKey === location.nodeKey) : undefined
  if (location.nodeKey && !task) throw new Error('studio_node_not_found')
  return {
    target: 'workbench.view' as const, viewKey: documentStudioViewKey(blueprint.kind), selectionId: location.caseId,
    parameters: { ...(location.productLineId ? { productLineId: location.productLineId } : {}), ...(task ? { nodeKey: task.nodeKey } : {}), tab: task?.tab ?? location.tab ?? 'sources' }
  }
}

export function documentProductWorkbenchLinks(kind: DocumentBomKind, xpertId: string | null | undefined, caseId: string, productLineId: string) {
  if (!xpertId) return {}
  if (kind === 'technical_notice') {
    const workbench = { xpertId, viewKey: BOM_NODE_WORKBENCH_VIEW, selectionId: caseId, parameters: {} }
    return { workbench, historyWorkbench: workbench }
  }
  const selection = { xpertId, viewKey: `${DOCUMENT_BOM_STUDIO_PROVIDER}__${documentStudioViewKey(kind)}`, selectionId: caseId }
  return {
    workbench: { ...selection, parameters: { productLineId, tab: 'features' } },
    historyWorkbench: { ...selection, parameters: { productLineId, tab: 'history' } }
  }
}
