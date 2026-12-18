import type { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../../document-bom/runtime/document-bom.entities'
import { DomainRuleViolation } from '../../domain/errors'
import { bomPipelineDigest } from './bom-pipeline.mapping'
import type { contextView } from '../../application/nodes/master-data-context/case-master-data-context.service'

/** Frozen model bindings are inputs; execution and downstream decisions remain in the current round. */
export function bomPipelineInputDigest(
  entity: Pick<LifecycleCaseEntity, 'id' | 'flowTemplateKey' | 'flowTemplateVersion'>,
  sources: readonly Pick<LifecycleSourceDocumentEntity, 'id' | 'snapshotRevision' | 'contentHash'>[],
  products: readonly Pick<LifecycleCaseProductEntity, 'id' | 'input' | 'artifacts'>[],
  artifacts: readonly Pick<DocumentBomArtifactEntity, 'id' | 'caseId' | 'productLineId' | 'kind' | 'contentHash'>[],
  caseContext?: Pick<ReturnType<typeof contextView>, 'id' | 'caseId' | 'superBom' | 'ontology'> | null
): string {
  if (caseContext && (caseContext.caseId !== entity.id || !caseContext.superBom.versionId || !caseContext.superBom.contentHash))
    throw new DomainRuleViolation('master_data_context_missing', 'Case 的冻结模型输入不完整，请重新同步。')
  return bomPipelineDigest({ templateKey: entity.flowTemplateKey, templateVersion: entity.flowTemplateVersion,
    ...(caseContext ? { caseContext: { id: caseContext.id,
      model: { versionId: caseContext.superBom.versionId, digest: caseContext.superBom.contentHash },
      ontology: caseContext.ontology ? { definitionId: caseContext.ontology.definitionId, digest: caseContext.ontology.contentHash } : null } } : {}),
    sources: sources.map(source => ({ id: source.id, revision: source.snapshotRevision ?? null, digest: source.contentHash ?? null })),
    products: products.map(product => {
      if (!product.artifacts.context) return { id: product.id, input: product.input }
      const context = artifacts.find(artifact => artifact.id === product.artifacts.context && artifact.caseId === entity.id &&
        artifact.productLineId === product.id && artifact.kind === 'context')
      if (!context?.contentHash) throw new DomainRuleViolation('document_context_missing', '产品的冻结模型输入不存在，请重新同步。')
      return { id: product.id, input: product.input, context: { id: context.id, digest: context.contentHash } }
    }) })
}
