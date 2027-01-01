import { BOM_CASE_PROJECT_TYPE } from '../../../project-type'
import { ProjectPipelinesRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { BOM_PIPELINE_PROVIDER } from '../../../integration/project-pipeline/constants'
import { Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { ProjectAccessRuntimeCapability, ProjectProvisioningRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type ProjectHumanAccess, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { randomUUID } from 'node:crypto'
import { DataSource, type EntityManager } from 'typeorm'
import { DOCUMENT_BLUEPRINT_VERSIONS, documentStudioViewKey } from '../../../document-bom/blueprints'
import { BOM_LIFECYCLE_FLOW_VIEW_KEY } from '../../../constants'
import type { CaseProjectSelection } from '../../../domain/case-project'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope } from '../../../domain/types'
import { LifecycleCaseProductEntity, DocumentBomArtifactEntity } from '../../../document-bom/runtime/document-bom.entities'
import { LifecycleCaseEntity, PbomRootEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../scope'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../../assistant/assistant-role.constants'
import { caseProjectAssistants } from './case-project-assistants'
import { isReadOnlyViewContext, isRestrictedVisitorContext, resolveBoundProjectId } from '../../../view/public-visitor-context'

@Injectable()
export class CaseProjectService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  /** Called in the Case creation transaction; never adopts the currently selected Project. */
  async reserve(manager: EntityManager, scope: LifecycleScope, caseId: string) {
    this.assertScope(scope)
    const entity = await this.requireCase(scope, caseId, manager)
    if (entity.workspaceProjectId) return entity.workspaceProjectId
    const fields = this.pendingProject(scope)
    await manager.getRepository(LifecycleCaseEntity).update(scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }), fields)
    return fields.workspaceProjectId
  }

  /** Await only after the Case, mapping and retry receipt have committed. */
  async completeCreation(scope: LifecycleScope, caseId: string): Promise<string> {
    this.assertScope(scope)
    const entity = await this.requireCase(scope, caseId)
    try {
      const projectId = await this.provision(scope, entity)
      await this.readAccess(scope, projectId)
      await this.refreshPipeline(scope, caseId, projectId)
      return projectId
    } catch (error) {
      if (error instanceof DomainRuleViolation) throw error
      throw new DomainRuleViolation('case_project_pending', 'Case 已保存，项目创建尚未完成。请保持内容不变重试，或重新打开此 Case；将继续创建同一个项目。', [caseId])
    }
  }

  async selection(context: XpertResolvedViewHostContext): Promise<CaseProjectSelection> {
    if (isRestrictedVisitorContext(context) || context.hostType === 'project') {
      if (!context.tenantId || !context.organizationId) {
        throw new DomainRuleViolation('case_project_scope_required', '公开项目视图需要已解析的组织上下文。')
      }
      const projectId = resolveBoundProjectId(context)
      if (!projectId) return { projectId: null, projectName: null, case: null, status: 'personal', readOnly: true }
      const entity = await this.cases().findOneBy(scopedWhere<LifecycleCaseEntity>({ tenantId: context.tenantId, organizationId: context.organizationId }, { workspaceProjectId: projectId }))
      if (!entity || entity.projectProvisioningStatus !== 'ready') {
        return { projectId, projectName: context.runtimeScope?.project?.name ?? null, case: null, status: 'unlinked', readOnly: true }
      }
      return { projectId, projectName: context.runtimeScope?.project?.name ?? entity.title, case: this.caseSummary(entity), status: 'ready', readOnly: true }
    }
    const scope = this.scope(context)
    const projectId = context.runtimeScope?.projectId ?? null
    const readOnly = isReadOnlyViewContext(context) ? { readOnly: true as const } : {}
    if (!projectId) return { projectId: null, projectName: null, case: null, status: 'personal', ...readOnly }
    await this.readAccess(scope, projectId)
    const entity = await this.cases().findOneBy(scopedWhere<LifecycleCaseEntity>(scope, { workspaceProjectId: projectId }))
    return { projectId, projectName: context.runtimeScope?.project?.name ?? null,
      case: entity ? this.caseSummary(entity) : null, status: entity ? entity.projectProvisioningStatus ?? 'pending' : 'unlinked', ...readOnly }
  }

  /** Restrict visitor and project-host reads strictly to the single Case bound to the authorized project. */
  async availableCaseIdsForContext(context: XpertResolvedViewHostContext): Promise<string[]> {
    if (isRestrictedVisitorContext(context) || context.hostType === 'project') {
      const projectId = resolveBoundProjectId(context)
      if (!projectId || !context.tenantId || !context.organizationId) return []
      const cases = await this.cases().find({
        where: scopedWhere<LifecycleCaseEntity>({ tenantId: context.tenantId, organizationId: context.organizationId }, { workspaceProjectId: projectId, projectProvisioningStatus: 'ready' }),
        select: { id: true }
      })
      return cases.map(entity => entity.id)
    }
    return this.availableCaseIds(this.scope(context))
  }

  /** Pin the library to the actual roots and revisions selected on products in this project. */
  async selectedPbomIds(context: XpertResolvedViewHostContext): Promise<string[]> {
    const selected = await this.selection(context)
    if (!selected.case || selected.status !== 'ready') return []
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId ?? undefined }
    const rows = await this.dataSource.manager.getRepository(LifecycleCaseProductEntity).createQueryBuilder('product')
      .innerJoin(DocumentBomArtifactEntity, 'artifact', "artifact.id::text = product.artifacts ->> 'match' AND artifact.kind = 'match' AND artifact.productLineId = product.id AND artifact.caseId = product.caseId AND artifact.tenantId = product.tenantId AND artifact.organizationId = product.organizationId")
      .innerJoin(PbomRootEntity, 'root', "root.id::text = artifact.payload ->> 'selectedRootId' AND root.contentHash = artifact.payload ->> 'rootContentHash' AND root.tenantId = product.tenantId AND root.organizationId = product.organizationId")
      .where(scopedWhere<LifecycleCaseProductEntity>(scope, { caseId: selected.case.id }))
      .select('root.id', 'id').distinct(true).getRawMany<{ id: string }>()
    return rows.map(row => row.id)
  }

  /** Ensure visitor/project reads cannot inspect Cases outside the authorized public project. */
  async assertCaseReadableInContext(context: XpertResolvedViewHostContext, caseId: string): Promise<void> {
    if (!isRestrictedVisitorContext(context) && context.hostType !== 'project') return
    const allowed = await this.availableCaseIdsForContext(context)
    if (!allowed.includes(caseId)) {
      throw new DomainRuleViolation('case_project_mismatch', '当前公开项目未关联此 Case。')
    }
  }

  /** Existing Cases reuse their saved mapping; legacy Cases may bind on first open. */
  async open(context: XpertResolvedViewHostContext, caseId: string) {
    if (isReadOnlyViewContext(context)) {
      throw new DomainRuleViolation('case_project_readonly', '只读模式下不能创建或关联项目。')
    }
    const scope = this.scope(context)
    const entity = await this.dataSource.transaction(async manager => {
      // Serialize concurrent first-time provisioning for the same Case.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`bom-case-project:${caseId}`])
      const repository = manager.getRepository(LifecycleCaseEntity)
      const entity = await this.requireCase(scope, caseId, manager)
      if (entity.workspaceProjectId) return entity
      // Persist the id before the external call, so a timeout/retry cannot create duplicates.
      this.assertScope(scope)
      const fields = this.pendingProject(scope)
      await repository.update(scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }), fields)
      return Object.assign(entity, fields)
    })
    const wasReady = entity.projectProvisioningStatus === 'ready'
    const projectId = await this.provision(scope, entity)
    const access = await this.readAccess(scope, projectId)
    // Opening is an explicit mutation. Never provision from a list/selection read or another role.
    if (wasReady && access.role === 'owner' && scope.agentKey === BOM_LIFECYCLE_AGENT_KEYS.orchestrator &&
      entity.projectProvisioningXpertId === scope.xpertId) {
      await this.ensureProject(scope, entity)
    }
    await this.refreshPipeline(scope, caseId, projectId)
    return { projectId, case: this.caseSummary(entity) }
  }

  /** Dispatch resolves the persisted Case mapping and the current caller's access, never a client-selected project. */
  async executionProject(scope: LifecycleScope, caseId: string) {
    this.assertScope(scope)
    const entity = await this.requireCase(scope, caseId)
    if (!entity.workspaceProjectId || entity.projectProvisioningStatus !== 'ready')
      throw new DomainRuleViolation('case_project_pending', '请先打开 Case，完成项目关联后再执行任务。')
    await this.readAccess(scope, entity.workspaceProjectId)
    await this.capabilities.require(ProjectAccessRuntimeCapability).assertEdit({ actor: this.actor(scope), projectId: entity.workspaceProjectId })
    return entity.workspaceProjectId
  }

  async synchronizePipeline(scope: LifecycleScope, caseId: string) {
    const projectId = await this.executionProject(scope, caseId)
    const links = await this.capabilities.require(ProjectPipelinesRuntimeCapability).synchronize({
      actor: this.actor(scope), projectId
    }, { providerRef: BOM_PIPELINE_PROVIDER, sourceKey: caseId })
    if (!links) throw new DomainRuleViolation('case_pipeline_missing', 'Case 流水线尚未同步，请刷新后重试。')
    return { projectId, links }
  }

  private async refreshPipeline(scope: LifecycleScope, caseId: string, projectId: string) {
    try { return await this.capabilities.require(ProjectPipelinesRuntimeCapability).refresh({ actor: this.actor(scope), projectId },
      { providerRef: BOM_PIPELINE_PROVIDER, sourceKey: caseId }) } catch {
      throw new DomainRuleViolation('case_pipeline_sync_pending', 'Case 与项目已保存，流水线同步尚未入队，请重试打开 Case。')
    }
  }

  /** Apply the same Project gate before catalogs paginate or expose Case labels. */
  async availableCaseIds(scope: LifecycleScope): Promise<string[]> {
    if (!scope.tenantId || !scope.organizationId || !scope.userId || !scope.xpertId) return []
    const cases = await this.cases().find({
      where: scopedWhere<LifecycleCaseEntity>(scope, {}),
      select: { id: true, workspaceProjectId: true, projectProvisioningStatus: true, projectProvisioningUserId: true, projectProvisioningXpertId: true }
    })
    const projectIds = [...new Set(cases.flatMap(item => item.workspaceProjectId ? [item.workspaceProjectId] : []))]
    const readable = projectIds.length
      ? await this.capabilities.require(ProjectAccessRuntimeCapability).listReadable({ actor: this.actor(scope), projectIds })
      : []
    const accessByProject = new Map(readable.map(access => [access.projectId, access]))
    return cases.filter(entity => {
      if (!entity.workspaceProjectId) return true // Preserve the existing legacy first-open provisioning path.
      if (entity.projectProvisioningStatus === 'pending') {
        return entity.projectProvisioningUserId === scope.userId && entity.projectProvisioningXpertId === scope.xpertId
      }
      const access = accessByProject.get(entity.workspaceProjectId)
      return entity.projectProvisioningStatus === 'ready' && access && !this.accessError(access, scope.xpertId!)
    }).map(entity => entity.id)
  }

  /** Reject stale iframe mutations after the host has selected a different Project. */
  async assertSelectedCase(context: XpertResolvedViewHostContext, caseId: string) {
    if (!context.runtimeScope?.projectId) return
    const selection = await this.selection(context)
    if (selection.status !== 'ready' || selection.case?.id !== caseId) {
      throw new DomainRuleViolation('case_project_mismatch', '当前项目与 Case 不一致，请重新选择 Case 后操作。')
    }
  }

  private cases() { return this.dataSource.getRepository(LifecycleCaseEntity) }
  private pendingProject(scope: LifecycleScope) {
    return { workspaceProjectId: randomUUID(), projectProvisioningStatus: 'pending' as const,
      projectProvisioningUserId: scope.userId!, projectProvisioningXpertId: scope.xpertId! }
  }
  private async provision(scope: LifecycleScope, entity: LifecycleCaseEntity): Promise<string> {
    const projectId = entity.workspaceProjectId
    if (!projectId || !entity.projectProvisioningStatus) {
      throw new DomainRuleViolation('case_project_missing', '此 Case 尚未关联项目，请打开 Case 完成关联。', [entity.id])
    }
    if (entity.projectProvisioningStatus === 'ready') return projectId
    if (entity.projectProvisioningUserId !== scope.userId || entity.projectProvisioningXpertId !== scope.xpertId) {
      throw new DomainRuleViolation('case_project_pending', '项目关联尚未完成，请由创建者在创建 Case 的 Assistant 中重试。')
    }
    await this.ensureProject(scope, entity)
    // Update only provisioning fields; preserve concurrently changed business state and revision.
    await this.cases().update(scopedWhere<LifecycleCaseEntity>(scope, { id: entity.id, workspaceProjectId: projectId }), { projectProvisioningStatus: 'ready' })
    return projectId
  }
  private ensureProject(scope: LifecycleScope, entity: LifecycleCaseEntity) {
    return this.capabilities.require(ProjectProvisioningRuntimeCapability).ensure({
      projectId: entity.workspaceProjectId!, projectType: BOM_CASE_PROJECT_TYPE, xpertId: entity.projectProvisioningXpertId!,
      name: `${entity.caseNo} · ${entity.title}`.slice(0, 240), status: 'active',
      ...caseProjectAssistants(entity.flowTemplateKey, entity.flowTemplateVersion, scope.agentKey)
    })
  }
  private assertScope(scope: LifecycleScope) {
    if (!scope.tenantId || !scope.organizationId || !scope.userId || !scope.xpertId) {
      throw new DomainRuleViolation('case_project_scope_required', '创建项目需要已认证的组织、用户和 Assistant 上下文。')
    }
  }
  private scope(context: XpertResolvedViewHostContext): LifecycleScope {
    if (context.hostType !== 'agent' || !context.tenantId || !context.organizationId || !context.userId) {
      throw new DomainRuleViolation('case_project_scope_required', '关联项目需要已认证的组织和用户上下文。')
    }
    const agent = context.hostState?.['agent']
    const agentKey = agent && typeof agent === 'object' && !Array.isArray(agent) && 'key' in agent && typeof agent.key === 'string' ? agent.key : undefined
    return { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId, xpertId: context.hostId, agentKey }
  }
  private actor(scope: LifecycleScope) { return { tenantId: scope.tenantId!, organizationId: scope.organizationId, userId: scope.userId! } }
  private async requireCase(scope: LifecycleScope, id: string, manager = this.dataSource.manager) {
    const entity = await manager.getRepository(LifecycleCaseEntity).findOneBy(scopedWhere<LifecycleCaseEntity>(scope, { id }))
    if (!entity) throw new DomainRuleViolation('case_not_found', '当前组织中未找到此 Case。')
    return entity
  }
  private caseSummary(entity: LifecycleCaseEntity) {
    const blueprint = DOCUMENT_BLUEPRINT_VERSIONS.find(item => item.templateKey === entity.flowTemplateKey && item.version === entity.flowTemplateVersion)
    return { id: entity.id, caseNo: entity.caseNo, title: entity.title, flowTemplateKey: entity.flowTemplateKey, flowTemplateVersion: entity.flowTemplateVersion, ...(entity.customerCode ? { customerCode: entity.customerCode } : {}), viewKey: blueprint && blueprint.kind !== 'technical_notice' ? documentStudioViewKey(blueprint.kind) : BOM_LIFECYCLE_FLOW_VIEW_KEY }
  }
  private async readAccess(scope: LifecycleScope, projectId: string) {
    const access = (await this.capabilities.require(ProjectAccessRuntimeCapability).listReadable({ actor: this.actor(scope), projectIds: [projectId] })).find(item => item.projectId === projectId)
    if (!access) throw new DomainRuleViolation('case_project_forbidden', '无权访问此 Case 关联的项目。')
    this.assertUsable(access, scope.xpertId!)
    return access
  }
  private assertUsable(access: Pick<ProjectHumanAccess, 'archived' | 'assistantIds' | 'applicationKey' | 'projectTypeKey'>, xpertId: string) {
    const error = this.accessError(access, xpertId)
    if (error) throw error
  }
  private accessError(access: Pick<ProjectHumanAccess, 'archived' | 'assistantIds' | 'applicationKey' | 'projectTypeKey'>, xpertId: string) {
    if (access.applicationKey && (access.applicationKey !== BOM_CASE_PROJECT_TYPE.applicationKey || access.projectTypeKey !== BOM_CASE_PROJECT_TYPE.projectTypeKey)) {
      return new DomainRuleViolation('case_project_type_mismatch', '当前项目属于其他应用或类型，请选择 BOM Case 项目。')
    }
    if (access.archived) return new DomainRuleViolation('case_project_archived', '此 Case 的项目已归档。')
    if (!access.assistantIds?.includes(xpertId)) return new DomainRuleViolation('case_project_assistant_unavailable', '当前项目尚未连接此 Assistant，请由项目所有者在创建 Case 的编排助手中重新打开 Case，同步流程助手。')
    return undefined
  }
}
