import { ForbiddenException, Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { z } from 'zod/v3'
import { ProjectAccessRuntimeCapability, ProjectPipelineRuntimeAdapterProvider as Adapter,
  XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry, type ProjectPipelineContext,
  type ProjectPipelineEvidenceResolver } from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineEvidenceRef } from '@xpert-ai/contracts'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../../document-bom/runtime/document-bom.entities'
import { documentHash } from '../../document-bom/runtime/document-bom.store'
import { engineeringFeaturesSchema, engineeringMatchSchema, engineeringPlanSchema, engineeringBomSchema } from '../../document-bom/runtime/engineering'
import { BOM_PIPELINE_EVIDENCE } from './constants'

const schemas = {
  features: engineeringFeaturesSchema, match: engineeringMatchSchema, plan: engineeringPlanSchema, bom: engineeringBomSchema,
  validation: z.object({ bomArtifactId: z.string().uuid(), bomContentHash: z.string(), planId: z.string().uuid(),
    issues: z.array(z.string()), validatedAt: z.string() }).strict(),
  reuse: z.object({ planId: z.string().uuid(), matchId: z.string().uuid(), rootId: z.string().uuid(), rootContentHash: z.string(),
    confirmedById: z.string(), confirmedAt: z.string() }).strict()
}
function supported(kind: string): kind is keyof typeof schemas { return Object.prototype.hasOwnProperty.call(schemas, kind) }
const denied = () => new ForbiddenException({ code: 'pipeline_evidence_unavailable', message: '无权读取此项目的指定证据版本，或证据已不可用。' })

/** Project permission and exact persisted Case/product identity are required even for historical references. */
@Injectable() @Adapter('evidence', BOM_PIPELINE_EVIDENCE)
export class BomPipelineEvidenceAdapter implements ProjectPipelineEvidenceResolver {
  readonly kind = 'evidence'; readonly ref = BOM_PIPELINE_EVIDENCE
  constructor(@InjectDataSource() private readonly db: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  async read(context: ProjectPipelineContext, ref: ProjectPipelineEvidenceRef) {
    if (!context.actor.tenantId || !context.actor.userId || ref.resolverRef !== this.ref || !z.string().uuid().safeParse(ref.objectKey).success)
      throw denied()
    const access = await this.capabilities.require(ProjectAccessRuntimeCapability).listReadable({ actor: context.actor, projectIds: [context.projectId] })
    if (!access.some(project => project.projectId === context.projectId)) throw denied()
    const scope = { ...context.actor, organizationId: context.actor.organizationId ?? undefined }
    return this.db.transaction('REPEATABLE READ', async manager => {
      const artifact = await manager.findOneBy(DocumentBomArtifactEntity, scopedWhere<DocumentBomArtifactEntity>(scope, { id: ref.objectKey }))
      if (!artifact || !supported(artifact.kind) || ref.schemaRef !== `bom_lifecycle.${artifact.kind}@1` ||
        ref.version !== String(artifact.revision) || ref.digest !== artifact.contentHash || documentHash(artifact.payload) !== artifact.contentHash)
        throw denied()
      const entity = await manager.findOneBy(LifecycleCaseEntity, scopedWhere<LifecycleCaseEntity>(scope,
        { id: artifact.caseId, workspaceProjectId: context.projectId, projectProvisioningStatus: 'ready' }))
      const product = await manager.findOneBy(LifecycleCaseProductEntity, scopedWhere<LifecycleCaseProductEntity>(scope,
        { id: artifact.productLineId, caseId: artifact.caseId }))
      if (!entity || !product) throw denied()
      schemas[artifact.kind].parse(artifact.payload)
      return artifact.payload
    })
  }
}

@Injectable() @Adapter('schema', 'bom_lifecycle.features@1')
export class BomFeaturesEvidenceSchema { readonly kind = 'schema'; readonly ref = 'bom_lifecycle.features@1'; parse = (value: unknown) => schemas.features.parse(value) }
@Injectable() @Adapter('schema', 'bom_lifecycle.match@1')
export class BomMatchEvidenceSchema { readonly kind = 'schema'; readonly ref = 'bom_lifecycle.match@1'; parse = (value: unknown) => schemas.match.parse(value) }
@Injectable() @Adapter('schema', 'bom_lifecycle.plan@1')
export class BomPlanEvidenceSchema { readonly kind = 'schema'; readonly ref = 'bom_lifecycle.plan@1'; parse = (value: unknown) => schemas.plan.parse(value) }
@Injectable() @Adapter('schema', 'bom_lifecycle.bom@1')
export class BomContentEvidenceSchema { readonly kind = 'schema'; readonly ref = 'bom_lifecycle.bom@1'; parse = (value: unknown) => schemas.bom.parse(value) }
@Injectable() @Adapter('schema', 'bom_lifecycle.validation@1')
export class BomValidationEvidenceSchema { readonly kind = 'schema'; readonly ref = 'bom_lifecycle.validation@1'; parse = (value: unknown) => schemas.validation.parse(value) }
@Injectable() @Adapter('schema', 'bom_lifecycle.reuse@1')
export class BomReuseEvidenceSchema { readonly kind = 'schema'; readonly ref = 'bom_lifecycle.reuse@1'; parse = (value: unknown) => schemas.reuse.parse(value) }
export const BOM_PIPELINE_EVIDENCE_PROVIDERS = [BomPipelineEvidenceAdapter, BomFeaturesEvidenceSchema, BomMatchEvidenceSchema,
  BomPlanEvidenceSchema, BomContentEvidenceSchema, BomValidationEvidenceSchema, BomReuseEvidenceSchema]
