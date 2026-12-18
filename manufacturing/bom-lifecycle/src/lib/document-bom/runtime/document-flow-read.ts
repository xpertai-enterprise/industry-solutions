import type { EntityManager } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { DocumentBomArtifactEntity, type LifecycleCaseProductEntity } from './document-bom.entities'

// Matching still validates candidate structures. Other stages need decision fields, never BOM lines.
export const DOCUMENT_FLOW_ARTIFACT_PAYLOAD = `CASE WHEN artifact.kind = 'match_search' THEN artifact.payload
  ELSE jsonb_strip_nulls(jsonb_build_object(
    'approvedById', artifact.payload->'approvedById',
    'evaluationComplete', artifact.payload->'evaluationComplete',
    'blockers', artifact.payload->'blockers',
    'confirmedById', artifact.payload->'confirmedById',
    'planId', artifact.payload->'planId',
    'matchId', artifact.payload->'matchId',
    'technicalBomId', artifact.payload->'technicalBomId',
    'lockedById', artifact.payload->'lockedById',
    'bomArtifactId', artifact.payload->'bomArtifactId',
    'issues', artifact.payload->'issues')) END`

/** Evidence keeps its original immutable digest; bodies are resolved only when a user opens the evidence. */
export async function loadDocumentFlowArtifacts(manager: EntityManager, scope: LifecycleScope, caseId: string,
  products: readonly Pick<LifecycleCaseProductEntity, 'artifacts'>[]) {
  const ids = [...new Set(products.flatMap(product => Object.values(product.artifacts)).filter(Boolean))]
  if (!ids.length) return []
  const query = manager.getRepository(DocumentBomArtifactEntity).createQueryBuilder('artifact')
    .select('artifact.id', 'id').addSelect('artifact.caseId', 'caseId')
    .addSelect('artifact.productLineId', 'productLineId').addSelect('artifact.kind', 'kind')
    .addSelect('artifact.revision', 'revision').addSelect('artifact.contentHash', 'contentHash')
    .addSelect(DOCUMENT_FLOW_ARTIFACT_PAYLOAD, 'payload')
    .where(scopedWhere<DocumentBomArtifactEntity>(scope, { caseId }))
    .andWhere('artifact.id IN (:...ids)', { ids }).orderBy('artifact.id', 'ASC')
  const rows = await query.getRawMany<Pick<DocumentBomArtifactEntity, 'id' | 'caseId' | 'productLineId' | 'kind' | 'revision' | 'contentHash' | 'payload'>>()
  return rows.map(row => Object.assign(new DocumentBomArtifactEntity(), row))
}
