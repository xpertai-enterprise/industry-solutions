// Public commands carry only node identity. Product/revision/authority and the
// document execution envelope are reconstructed from scoped domain facts.
import { Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In, IsNull, Like } from 'typeorm'
import { z } from 'zod/v3'
import type { ProjectPipelineProviderActionDescriptor, ProjectPipelineProviderActionReceipt } from '@xpert-ai/contracts'
import { AssistantTaskRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type RuntimeCapabilityRegistry, type ProjectPipelineProviderNodeContext, type ProjectPipelineProviderActionContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../../document-bom/workflow-keys'
import { DomainRuleViolation } from '../../domain/errors'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { DOCUMENT_BLUEPRINT_VERSIONS } from '../../document-bom/blueprints'
import { DocumentBomCaseEntity } from '../../document-bom/runtime/document-bom.entities'
import { DocumentExecutionService } from '../../document-bom/runtime/document-execution.service'
import { DocumentQueryService } from '../../document-bom/runtime/document-query.service'
import { assertDocumentAuthority } from '../../document-bom/runtime/document-bom.store'
import { assertDocumentExecutionReady } from '../../document-bom/runtime/document-execution-readiness'
import { DOCUMENT_STAGE_ACTIONS } from '../../document-bom/runtime/capability-contracts'
import type { DocumentActor } from '../../document-bom/runtime/contracts'
import { bomPipelineDigest } from './bom-pipeline.mapping'
import { documentWorkflowOptions, specialistOptions, specialistParameters } from './bom-document-action-options'
import { parseProjectPipelineParameters } from '@xpert-ai/contracts'
import { BOM_PIPELINE_FEATURE_TASK, BOM_PIPELINE_RUN_NODE } from './constants'
import { hasBomNativeDispatchReceipt } from './bom-native-dispatch-receipt'

const scopeOf = (context: ProjectPipelineProviderNodeContext) => ({ ...context.actor, organizationId: context.actor.organizationId ?? undefined })
const nodes = new Set(['document-products', 'product-features', 'product-pbom-match',
  'product-change-review', 'product-material-resolution', 'product-bom-lock'])

@Injectable()
export class BomDocumentPipelineActionsService {
  constructor(@InjectDataSource() private readonly db: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    private readonly projects: CaseProjectService, private readonly query: DocumentQueryService,
    private readonly executions: DocumentExecutionService) {}

  supports(context: ProjectPipelineProviderNodeContext) { return nodes.has(context.node.nodeKey) }

  async actions(context: ProjectPipelineProviderNodeContext): Promise<ProjectPipelineProviderActionDescriptor[]> {
    const available = await this.available(context)
    if (!available) return []
    const items: ProjectPipelineProviderActionDescriptor[] = []
    if (available.primaryReady) items.push({ ref: BOM_PIPELINE_RUN_NODE, sourceRevision: available.revision,
      label: { en_US: 'Run document node Assistant', zh_Hans: '运行文档节点助手' },
      effects: 'domain_write', idempotency: 'keyed_receipt',
      ...(available.staged ? documentWorkflowOptions(available.kind, context.node.nodeKey) : { parameters: [], defaults: {} }) })
    if (available.specialistReady) items.push({ ref: BOM_PIPELINE_FEATURE_TASK, sourceRevision: available.revision,
      label: { en_US: 'Investigate a feature', zh_Hans: '调查指定特征或需求缺口' },
      effects: 'domain_write', idempotency: 'keyed_receipt', ...specialistOptions })
    return items
  }

  async execute(context: ProjectPipelineProviderActionContext): Promise<ProjectPipelineProviderActionReceipt> {
    const specialist = context.actionRef === BOM_PIPELINE_FEATURE_TASK
    if ((!specialist && context.actionRef !== BOM_PIPELINE_RUN_NODE) || !this.supports(context))
      return { status: 'failed', reasonCode: 'BOM_ACTION_NOT_AVAILABLE' }
    const selected = await this.requireCase(context)
    if (!selected) return { status: 'failed', reasonCode: 'BOM_ACTION_REVISION_CHANGED' }
    const target = specialist ? specialistParameters.safeParse(context.parameters) : undefined
    const invalid = { status: 'failed' as const, reasonCode: 'BOM_ACTION_PARAMETERS_INVALID' }
    if (specialist && (!selected.staged || context.node.nodeKey !== 'product-features' || !target?.success)) return invalid
    if (!specialist) {
      const fields = selected.staged ? documentWorkflowOptions(selected.document.kind, context.node.nodeKey).parameters : []
      try { parseProjectPipelineParameters(fields, context.parameters) } catch { return invalid }
    }
    const existing = await this.receipt(context)
    if (existing) return this.observation(existing)
    if (selected.staged && !context.nativeDispatch) return { status: 'failed', reasonCode: 'BOM_NATIVE_DISPATCH_REQUIRED' }
    const available = await this.available(context)
    if (!available || !(specialist ? available.specialistReady : available.primaryReady) || available.revision !== context.sourceRevision)
      return { status: 'failed', reasonCode: 'BOM_ACTION_REVISION_CHANGED' }
    const task = target?.success ? target.data : undefined
    const workflowKey = specialist ? undefined : selected.staged ? context.parameters['workflowKey'] : available.workflowKey
    await this.executions.start(available.actor, { caseId: context.sourceKey, nodeKey: task?.nodeKey ?? context.node.nodeKey,
      ...(available.productLineId ? { productLineId: available.productLineId } : {}),
      ...(workflowKey ? { workflowKey } : {}),
      ...(task?.featureKey ? { featureKey: task.featureKey } : {}), ...(task?.gapId ? { gapId: task.gapId } : {}),
      ...(task?.question ? { question: task.question } : {}),
      expectedRevision: available.expectedRevision, operationId: context.operationId
    }, { expectedPublishedVersion: available.executorVersion,
      ...(context.nativeDispatch ? { pipelineSource: { ...context.nativeDispatch, callKey: 'primary' } } : {}) })
    const saved = await this.receipt(context)
    return saved ? this.observation(saved) : { status: 'unknown', reasonCode: 'BOM_DISPATCH_RECEIPT_PENDING' }
  }

  async inspect(context: ProjectPipelineProviderActionContext, receiptKey?: string): Promise<ProjectPipelineProviderActionReceipt> {
    if (![BOM_PIPELINE_RUN_NODE, BOM_PIPELINE_FEATURE_TASK].includes(context.actionRef) || !this.supports(context))
      return { status: 'unknown', reasonCode: 'BOM_DISPATCH_RECEIPT_PENDING' }
    const saved = await this.receipt(context)
    return saved && (!receiptKey || saved.id === receiptKey) ? this.observation(saved) :
      { status: 'unknown', reasonCode: 'BOM_DISPATCH_RECEIPT_PENDING' }
  }

  private observation(row: LifecycleAgentExecutionEntity): ProjectPipelineProviderActionReceipt {
    // Document execution reserves native IDs before I/O. Those IDs alone are not a dispatch receipt.
    if (hasBomNativeDispatchReceipt(row)) return { status: 'succeeded', receiptKey: row.id }
    return { status: row.status === 'failed' ? 'failed' : 'unknown', receiptKey: row.id,
      reasonCode: row.status === 'failed' ? 'BOM_DISPATCH_FAILED' : 'BOM_DISPATCH_RECEIPT_PENDING' }
  }

  private async requireCase(context: ProjectPipelineProviderNodeContext) {
    // Document tasks retain their human completion gate while an Assistant drafts its input.
    if (!this.supports(context) || !['work', 'human_gate'].includes(context.node.kind)) return null
    const scope = scopeOf(context)
    const entity = await this.db.getRepository(LifecycleCaseEntity).findOneBy(scopedWhere<LifecycleCaseEntity>(scope,
      { id: context.sourceKey, workspaceProjectId: context.projectId, projectProvisioningStatus: 'ready' }))
    if (!entity?.projectProvisioningXpertId) return null
    const blueprint = DOCUMENT_BLUEPRINT_VERSIONS.find(item => item.templateKey === entity.flowTemplateKey && item.version === entity.flowTemplateVersion)
    const task = blueprint?.tasks.find(item => item.nodeKey === context.node.nodeKey)
    if (!task || (blueprint?.pipelineLayout && context.node.kind !== 'work')) return null
    const productLineId = task.scope === 'product_line' ? context.node.expansionKey : undefined
    if (productLineId ? !z.string().uuid().safeParse(productLineId).success ||
      context.node.key !== JSON.stringify([context.node.nodeKey, productLineId]) :
      context.node.key !== context.node.nodeKey || context.node.expansionKey !== entity.id) return null
    if (await this.projects.executionProject({ ...scope, xpertId: entity.projectProvisioningXpertId }, entity.id) !== context.projectId) return null
    const document = await this.db.getRepository(DocumentBomCaseEntity).findOneBy(scopedWhere<DocumentBomCaseEntity>(scope, { caseId: entity.id }))
    return document && document.kind === blueprint!.kind ? { entity, document, productLineId, staged: !!blueprint!.pipelineLayout } : null
  }

  private async receipt(context: ProjectPipelineProviderActionContext) {
    const selected = await this.requireCase(context)
    if (!selected) return null
    return this.db.getRepository(LifecycleAgentExecutionEntity).findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(scopeOf(context), {
      caseId: context.sourceKey, requestId: `document:${context.operationId}`, operationId: context.operationId,
      nodeKey: context.actionRef === BOM_PIPELINE_FEATURE_TASK ? In(['product-feature-conflict', 'product-feature-investigation']) : context.node.nodeKey, productLineId: selected.productLineId ?? IsNull(), createdById: context.actor.userId
    }))
  }

  private async available(context: ProjectPipelineProviderNodeContext) {
    const selected = await this.requireCase(context)
    if (!selected) return null
    const { entity, document, productLineId } = selected
    const runtime = this.capabilities.require(AssistantTaskRuntimeCapability)
    if (!runtime.getPublishedContext) return null
    const published = await runtime.getPublishedContext(entity.projectProvisioningXpertId!)
    if (published.templateSource?.pluginName !== BOM_LIFECYCLE_PLUGIN_NAME || !published.primaryAgentKey) return null
    const actor: DocumentActor = { scope: { ...scopeOf(context), xpertId: entity.projectProvisioningXpertId!, agentKey: published.primaryAgentKey },
      surface: 'view', agentKey: published.primaryAgentKey, features: published.features }
    try { this.query.assertRead(actor); assertDocumentAuthority(actor, DOCUMENT_STAGE_ACTIONS[context.node.nodeKey][0]) }
    catch (error) { if (error instanceof DomainRuleViolation) return null; throw error }
    const agentKey = context.node.nodeKey === 'document-products' ? 'Agent_InquiryEngineer' : 'Agent_BomEngineer'
    const templateKey = context.node.nodeKey === 'document-products' ? 'bom-lifecycle-inquiry-engineer' : 'bom-lifecycle-bom-engineer'
    let executorVersion = published.primaryAgentKey === agentKey && published.templateSource.templateKey === templateKey ? published.publishedVersion : undefined
    if (published.primaryAgentKey !== agentKey && runtime.listExternalAssistantBindings) {
      const matches = (await runtime.listExternalAssistantBindings({ requesterXpertId: entity.projectProvisioningXpertId!, requesterAgentKey: published.primaryAgentKey }))
        .filter(item => item.status === 'available' && item.primaryAgentKey === agentKey &&
          item.templateSource?.pluginName === BOM_LIFECYCLE_PLUGIN_NAME && item.templateSource.templateKey === templateKey)
      if (matches.length === 1) executorVersion = matches[0].publishedVersion
    }
    if (!executorVersion) return null
    const tab = DOCUMENT_BLUEPRINT_VERSIONS.find(item => item.templateKey === entity.flowTemplateKey && item.version === entity.flowTemplateVersion)
      ?.tasks.find(task => task.nodeKey === context.node.nodeKey)?.tab
    const state = await this.query.studioStep(actor, document.kind, entity.id, { tab, productLineId })
    const product = state.runtime.products.find(item => item.id === productLineId)
    const specialistReady = selected.staged && context.node.nodeKey === 'product-features' && document.productsConfirmed &&
      !!product?.artifacts.context && !['locked', 'reused'].includes(product.phase)
    let primaryReady = true
    try { assertDocumentExecutionReady({ nodeKey: context.node.nodeKey, productLineId }, document, state.runtime) }
    catch (error) { if (!(error instanceof DomainRuleViolation)) throw error; primaryReady = false }
    if (selected.staged && context.node.state.readiness === 'waiting' && context.node.state.lifecycle !== 'completed') primaryReady = false
    if (!primaryReady && !specialistReady) return null
    if (await this.db.getRepository(LifecycleAgentExecutionEntity).countBy(scopedWhere<LifecycleAgentExecutionEntity>(scopeOf(context), {
      caseId: entity.id, productLineId: productLineId ?? IsNull(), requestId: Like('document:%'), status: In(['queued', 'running', 'unknown'])
    }))) return null
    // Match Studio's governed analysis entry: field extraction plus the separate source-coverage pass.
    const workflowKey = context.node.nodeKey === 'product-features' ? PRODUCT_ANALYSIS_WORKFLOW_KEY : undefined
    return { actor, productLineId, executorVersion, workflowKey, primaryReady, specialistReady, staged: selected.staged, kind: document.kind, expectedRevision: product?.revision ?? document.revision,
      revision: bomPipelineDigest({ caseRevision: entity.revision, documentRevision: document.revision,
        product: product ?? null, sources: state.runtime.sources, requesterVersion: published.publishedVersion,
        executorVersion, features: published.features, workflowKey: workflowKey ?? null, nodeKey: context.node.nodeKey, projectId: context.projectId }) }
  }
}
