import type { EntityManager } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { ProductRequirementGapEntity } from '../evolution/entities'
import type { DocumentActor } from '../runtime/contracts'
import { documentHash } from '../runtime/document-bom.store'

export async function requireInvestigationGap(manager: EntityManager, actor: DocumentActor, target: {
  caseId: string; productLineId: string; gapId: string; contextId: string
}) {
  const gap = await manager.getRepository(ProductRequirementGapEntity).findOneBy(scopedWhere<ProductRequirementGapEntity>(actor.scope, {
    id: target.gapId, caseId: target.caseId, productLineId: target.productLineId
  }))
  const clarification = gap?.input.category === 'clarification'
  if (!gap || (!clarification && gap.contextArtifactId !== target.contextId) || !(clarification ? ['open', 'resolved'] : ['open']).includes(gap.status) || gap.requestId) {
    throw new DomainRuleViolation('requirement_investigation_stale', 'Select an open requirement in the current product context')
  }
  return { id: gap.id, input: gap.input, hash: documentHash(gap.input) }
}
