import { documentStudioActivity } from '../../../document-bom/pipeline-blueprint'
import { BOM_NODE_WORKBENCH_VIEW } from '../../../view/bom-node-workbench.constants'
import { Injectable } from '@nestjs/common'
import type { XpertProjectViewSelection } from '@xpert-ai/contracts'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ProjectTypeProvider, type IProjectTypeProvider, type ProjectTypeContext, type ProjectTypePipelineNode } from '@xpert-ai/plugin-sdk'
import { BOM_CASE_PROJECT_PROVIDER } from '../../../project-type'
import {
  DOCUMENT_BLUEPRINT_VERSIONS,
  DOCUMENT_BOM_STUDIO_PROVIDER,
  documentStudioViewKey
} from '../../../document-bom/blueprints'
import { LifecycleCaseEntity } from '../../../infrastructure/entities'
import { DomainRuleViolation } from '../../../domain/errors'
import { scopedWhere } from '../scope'
import { LifecycleCaseProductEntity } from '../../../document-bom/runtime/document-bom.entities'
import { BOM_PIPELINE_PROVIDER } from '../../../integration/project-pipeline/constants'
import { FlowTemplateRegistry } from '../../../domain/flow-template.registry'

@Injectable()
@ProjectTypeProvider(BOM_CASE_PROJECT_PROVIDER)
export class CaseProjectTypeProvider implements IProjectTypeProvider {
  constructor(@InjectRepository(LifecycleCaseEntity) private readonly cases: Repository<LifecycleCaseEntity>,
    private readonly templates: FlowTemplateRegistry) {}

  async resolve(context: ProjectTypeContext, projectId: string) {
    const entity = await this.cases.findOneBy(
      scopedWhere<LifecycleCaseEntity>(
        { ...context, organizationId: context.organizationId ?? undefined },
        { workspaceProjectId: projectId }
      )
    )
    if (!entity) throw new DomainRuleViolation('case_project_missing', '项目尚未关联当前组织的 Case。')
    if (
      context.purpose === 'provision' &&
      (entity.projectProvisioningUserId ?? entity.createdById) !== context.userId
    ) {
      throw new DomainRuleViolation('case_project_creator_required', '请由 Case 项目创建者重试项目同步。')
    }
    const blueprint = DOCUMENT_BLUEPRINT_VERSIONS.find((item) => item.templateKey === entity.flowTemplateKey && item.version === entity.flowTemplateVersion)
    return {
      name: `${entity.caseNo} · ${entity.title}`.slice(0, 240),
      status: 'active' as const,
      viewKey: blueprint && blueprint.kind !== 'technical_notice'
        ? `${DOCUMENT_BOM_STUDIO_PROVIDER}__${documentStudioViewKey(blueprint.kind)}`
        : BOM_NODE_WORKBENCH_VIEW,
      selectionId: entity.id,
      ...(entity.projectProvisioningXpertId ? { xpertId: entity.projectProvisioningXpertId } : {})
    }
  }

  async resolveNodeEntry(context: ProjectTypeContext, projectId: string, target: ProjectTypePipelineNode): Promise<XpertProjectViewSelection> {
    const scope = { ...context, organizationId: context.organizationId ?? undefined }
    const entity = await this.cases.findOneBy(scopedWhere<LifecycleCaseEntity>(scope, { workspaceProjectId: projectId }))
    const unavailable = () => new DomainRuleViolation('case_node_entry_unavailable', '当前项目节点不可用，请刷新流水线。')
    if (!entity || context.purpose !== 'open' || target.ownerRef !== BOM_PIPELINE_PROVIDER || target.sourceKey !== entity.id) throw unavailable()
    const returnFocus: NonNullable<XpertProjectViewSelection['parameters']> = target.returnFocus ? { pipelineProjectId: projectId, pipelineCaseId: entity.id, pipelineInstanceId: target.returnFocus.instanceId, pipelineRoundId: target.returnFocus.roundId, pipelineNodeId: target.returnFocus.nodeId } : {}
    const blueprint = DOCUMENT_BLUEPRINT_VERSIONS.find(item => item.templateKey === entity.flowTemplateKey && item.version === entity.flowTemplateVersion)
    if (!blueprint) {
      const template = this.templates.require(entity.flowTemplateKey, entity.flowTemplateVersion)
      if (!template.nodeKeys.includes(target.node.nodeKey) || target.node.expansionKey !== entity.id ||
        target.node.key !== target.node.nodeKey || this.templates.nodeForTemplate(template, target.node.nodeKey).kind !== 'task') throw unavailable()
      return { viewKey: BOM_NODE_WORKBENCH_VIEW, selectionId: entity.id,
        parameters: { selectedNodeId: target.node.nodeKey, ...returnFocus } }
    }
    const activity = blueprint.pipelineLayout ? documentStudioActivity(target.node.nodeKey) : target.node.nodeKey
    const task = blueprint.tasks.find(item => item.nodeKey === activity)
    const history = target.node.nodeKey === 'product-complete' || blueprint.routers.some(router => router.nodeKey === target.node.nodeKey)
    if (!task && !history) throw unavailable()
    const productScoped = history || task?.scope === 'product_line'
    if (productScoped) {
      const product = await this.cases.manager.findOneBy(LifecycleCaseProductEntity,
        scopedWhere<LifecycleCaseProductEntity>(scope, { id: target.node.expansionKey, caseId: entity.id }))
      if (!product) throw unavailable()
    } else if (target.node.expansionKey !== entity.id) throw unavailable()
    if (blueprint.kind === 'technical_notice') {
      return { viewKey: BOM_NODE_WORKBENCH_VIEW, selectionId: entity.id, parameters: returnFocus }
    }
    return {
      viewKey: `${DOCUMENT_BOM_STUDIO_PROVIDER}__${documentStudioViewKey(blueprint.kind)}`,
      selectionId: entity.id,
      parameters: { ...(task ? { nodeKey: task.nodeKey, tab: task.tab } : { tab: 'history' }), ...returnFocus,
        ...(productScoped ? { productLineId: target.node.expansionKey } : {}) }
    }
  }

  async createEntry(_context: ProjectTypeContext) {
    return { viewKey: BOM_NODE_WORKBENCH_VIEW, parameters: { createScenario: true } }
  }
}
