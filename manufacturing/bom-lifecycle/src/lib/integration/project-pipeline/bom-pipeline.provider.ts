import { BomPipelineAssignmentsService } from './bom-pipeline-assignments.service'
import { BOM_PIPELINE_PROVIDER } from './constants'
import { BomPipelineActionsService } from './bom-pipeline-actions.service'
import { BomDocumentPipelineActionsService } from './bom-document-pipeline-actions.service'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { projectPipelineProjectionSchema } from '@xpert-ai/contracts'
import { ProjectPipelineProjectionProvider, type IProjectPipelineProjectionProvider,
  type ProjectPipelineContext, type ProjectPipelineSnapshotContext, type ProjectPipelineProjectionLinks } from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineProviderNodeContext, ProjectPipelineProviderActionContext } from '@xpert-ai/plugin-sdk'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { DomainRuleViolation } from '../../domain/errors'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, LifecycleAgentExecutionEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { LifecycleCaseProductEntity, DocumentBomArtifactEntity, DocumentBomCaseEntity } from '../../document-bom/runtime/document-bom.entities'
import { LifecycleQueryService } from '../../application/core/lifecycle-query.service'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { BomPipelineProjectionEntity } from './bom-pipeline.entity'
import { bomPipelineDefinition, bomPipelineDigest, bomPipelineSnapshot } from './bom-pipeline.mapping'
import { bomPipelineInputDigest } from './bom-pipeline-input'
import { loadDocumentFlowArtifacts } from '../../document-bom/runtime/document-flow-read'

@Injectable()
@ProjectPipelineProjectionProvider(BOM_PIPELINE_PROVIDER)
export class BomPipelineProvider implements IProjectPipelineProjectionProvider {
  readonly key = BOM_PIPELINE_PROVIDER
  readonly nativeTaskProtocol = 1 as const
  constructor(@InjectDataSource() private readonly dataSource: DataSource,
    private readonly query: LifecycleQueryService, private readonly templates: FlowTemplateRegistry,
    private readonly nodeActions: BomPipelineActionsService, private readonly assignments: BomPipelineAssignmentsService,
    private readonly documentActions: BomDocumentPipelineActionsService) {}

  describeNode(context: ProjectPipelineProviderNodeContext) { return this.nodeActions.describeBindings(context) }
  actions(context: ProjectPipelineProviderNodeContext) { return this.actionsFor(context).actions(context) }
  executeAction(context: ProjectPipelineProviderActionContext) { return this.actionsFor(context).execute(context) }
  inspectAction(context: ProjectPipelineProviderActionContext, receiptKey?: string) { return this.actionsFor(context).inspect(context, receiptKey) }

  private actionsFor(context: ProjectPipelineProviderNodeContext) {
    return this.documentActions.supports(context) ? this.documentActions : this.nodeActions
  }

  async snapshot(context: ProjectPipelineSnapshotContext, caseId: string) {
    const scope = { ...context.actor, organizationId: context.actor.organizationId ?? undefined }
    const requested = await this.dataSource.getRepository(LifecycleCaseEntity).findOneBy(
      scopedWhere<LifecycleCaseEntity>(scope, { id: caseId, workspaceProjectId: context.projectId }))
    if (!requested) return null
    const assignments = await this.assignments.resolve(context, requested)
    return this.dataSource.transaction('REPEATABLE READ', async manager => {
      const entity = await manager.findOne(LifecycleCaseEntity, {
        where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId, workspaceProjectId: context.projectId }),
        lock: { mode: 'pessimistic_write' }
      })
      if (!entity) return null
      if (entity.projectProvisioningXpertId !== requested.projectProvisioningXpertId ||
        entity.flowTemplateKey !== requested.flowTemplateKey || entity.flowTemplateVersion !== requested.flowTemplateVersion)
        throw new DomainRuleViolation('case_pipeline_binding_changed', 'Case 绑定已变化，请重新同步。')
      if (entity.projectProvisioningStatus !== 'ready')
        throw new DomainRuleViolation('case_project_pending', 'Case 项目尚未就绪。')
      const repository = manager.getRepository(BomPipelineProjectionEntity)
      const saved = await repository.findOneBy(scopedWhere<BomPipelineProjectionEntity>(scope, { caseId }))
      if (saved && saved.projectId !== context.projectId)
        throw new DomainRuleViolation('case_project_mismatch', 'Case 流水线不能转移到其他项目。')
      const previous = saved ? projectPipelineProjectionSchema.parse(saved.snapshot) : undefined
      const overview = await this.query.getCaseOverview(caseId, scope, manager)
      if (!overview) return null
      const [sources, products, executions] = await Promise.all([
        manager.find(LifecycleSourceDocumentEntity, { where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId }), select: ['id', 'snapshotRevision', 'contentHash'], order: { id: 'ASC' } }),
        manager.find(LifecycleCaseProductEntity, { where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId }),
          select: ['id', 'input', 'artifacts', 'lineNo', 'revision', 'phase', 'extractionComplete', 'blockers'], order: { id: 'ASC' } }),
        manager.find(LifecycleAgentExecutionEntity, { where: scopedWhere<LifecycleAgentExecutionEntity>(scope, { caseId }), order: { createdAt: 'ASC', id: 'ASC' } })
      ])
      const document = await manager.findOneBy(DocumentBomCaseEntity, scopedWhere<DocumentBomCaseEntity>(scope, { caseId }))
      const documentProjection = document ? { document, products, canConfirmProducts: overview.documentBom?.canConfirmProducts,
        artifacts: document.kind === 'technical_notice'
          ? await manager.find(DocumentBomArtifactEntity, { where: scopedWhere<DocumentBomArtifactEntity>(scope, { caseId }), order: { id: 'ASC' } })
          : await loadDocumentFlowArtifacts(manager, scope, caseId, products),
        requests: await manager.find(MaterialCreationRequestEntity, { where: scopedWhere<MaterialCreationRequestEntity>(scope, { caseId }),
          select: ['id', 'productLineId', 'technicalBomId', 'status'], order: { id: 'ASC' } }) } : undefined
      const inputDigest = bomPipelineInputDigest(entity, sources, products, documentProjection?.artifacts ?? [], overview.masterDataContext)
      const snapshot = bomPipelineSnapshot({ caseId, title: `${entity.caseNo} · ${entity.title}`,
        inputDigest, definition: bomPipelineDefinition(this.templates, overview.flow), flow: overview.flow, executions, previous,
        checkpoint: context.checkpoint, document: documentProjection, assignments,
        nodeApplicationEntry: context.hostFeatures?.nodeApplicationEntry === 1, nodePresentation: context.hostFeatures?.nodePresentation === 1 })
      const digest = bomPipelineDigest({ ...snapshot, sourceSequence: 0 })
      if (saved?.digest === digest) return previous!
      await repository.save(repository.create({ ...saved, ...scopedColumns(scope), caseId, projectId: context.projectId, snapshot, digest }))
      return snapshot
    })
  }

  async linked(context: ProjectPipelineContext, caseId: string, links: ProjectPipelineProjectionLinks) {
    const scope = { ...context.actor, organizationId: context.actor.organizationId ?? undefined }
    await this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(BomPipelineProjectionEntity)
      const saved = await repository.findOne({ where: scopedWhere<BomPipelineProjectionEntity>(scope, { caseId, projectId: context.projectId }), lock: { mode: 'pessimistic_write' } })
      if (!saved || (saved.links && saved.links.revision > links.revision)) return
      saved.links = links
      await repository.save(saved)
    })
  }
}
