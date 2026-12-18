import type { FlowNodeStatus } from '../../application/flow/flow-case-projection.service'
import type { MaterialCreationRequestEntity } from '../../infrastructure/entities'
import type { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { engineeringMatchSchema } from './engineering'
import { assessDocumentReference } from './reference-assessment'

export function stepProgress(done: boolean, ready: boolean, blocked = false): FlowNodeStatus {
  if (done) return 'completed'
  if (!ready) return 'not_started'
  return blocked ? 'blocked' : 'ready'
}

export function productSteps(product: LifecycleCaseProductEntity, data: {
  document: DocumentBomCaseEntity; requests: MaterialCreationRequestEntity[]; artifacts: DocumentBomArtifactEntity[]
}) {
  const a = product.artifacts
  const artifacts = data.artifacts.filter(item => item.productLineId === product.id)
  const payload = (id?: string) => artifacts.find(item => item.id === id)?.payload
  const search = engineeringMatchSchema.safeParse(payload(a.matchSearch))
  const candidate = search.success && search.data.candidates.some(item => assessDocumentReference(item).state !== 'unavailable')
  const plan = payload(a.plan)
  const signed = !!plan?.['approvedById']
  const reuse = payload(a.reuse)
  const reused = !!reuse?.['confirmedById'] && reuse['planId'] === a.plan && reuse['matchId'] === a.match
  const decision = signed || reused
  const bom = payload(a.bom)
  const hasBom = signed && !!bom && bom['planId'] === a.plan
  const materialKnown = hasBom && typeof bom['technicalBomId'] === 'string'
  const requests = materialKnown ? data.requests.filter(r => r.productLineId === product.id && r.technicalBomId === bom['technicalBomId']) : []
  const coded = requests.every(r => r.status === 'coded')
  const locked = hasBom && product.phase === 'locked' && !!bom['lockedById']
  const validation = payload(a.validation)
  const validated = locked || (product.phase === 'validated' && !!validation && validation['bomArtifactId'] === a.bom &&
    validation['planId'] === a.plan && Array.isArray(validation['issues']) && validation['issues'].length === 0)
  const planReady = plan?.['evaluationComplete'] === true && Array.isArray(plan['blockers']) && plan['blockers'].length === 0
  const facts: Record<string, FlowNodeStatus> = {
    'select-product-model': stepProgress(!!a.context, data.document.productsConfirmed),
    'product-features': stepProgress(product.extractionComplete || !!a.features, !!a.context),
    'confirm-product-features': stepProgress(!!a.features, product.extractionComplete, product.blockers.length > 0 && !a.features),
    'product-pbom-match': stepProgress(!!a.match || candidate, !!a.features, !!a.matchSearch && !candidate),
    'adopt-product-reference': stepProgress(!!a.match, candidate),
    'product-change-review': stepProgress(decision || planReady, !!a.match, !!plan && !planReady),
    'approve-product-plan': stepProgress(decision, planReady),
    'product-change-router': stepProgress(decision, false),
    'product-bom-draft': stepProgress(hasBom, signed),
    'product-material-router': stepProgress(materialKnown, false),
    'product-material-resolution': stepProgress(materialKnown && requests.length > 0 && coded, materialKnown && requests.length > 0),
    'product-bom-lock': stepProgress(hasBom && validated, materialKnown && coded, !!a.validation && !validated),
    'lock-product-bom': stepProgress(locked && signed, hasBom && validated),
    'product-complete': stepProgress(reused || (signed && locked), false)
  }
  if (materialKnown && !requests.length) facts['product-material-resolution'] = 'not_applicable'
  if (reused) {
    for (const key of ['product-bom-draft', 'product-material-router', 'product-material-resolution', 'product-bom-lock', 'lock-product-bom']) facts[key] = 'not_applicable'
  }
  return { facts, materialKnown, decision, reused }
}
