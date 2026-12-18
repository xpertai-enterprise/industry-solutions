import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import { ProjectAccessRuntimeCapability, ProjectProvisioningRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type ProjectHumanAccess, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { ReconciliationBatch } from './entities'
import { ReconciliationProject } from './reconciliation-project.entity'
import { SALES_PROJECT_TYPE, reconciliationProjectName, type ReconciliationPeriod } from './project-type'
import { scopeColumns, scopeWhere } from './scope'
import type { ReconciliationScope } from './types'
import { migrateProjectFiles } from './reconciliation-project-files'

@Injectable()
export class ReconciliationProjectService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  /** Reserve stable identities before platform calls; revisions share the same period project. */
  async ensurePeriod(scope: ReconciliationScope, input: ReconciliationPeriod) {
    this.requireActor(scope)
    const period = { companyCode: input.companyCode.trim(), fiscalYear: input.fiscalYear, period: input.period }
    const entity = await this.dataSource.transaction(async manager => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`sales-project:${scope.tenantId}:${scope.organizationId}:${period.companyCode}:${period.fiscalYear}:${period.period}`])
      const repository = manager.getRepository(ReconciliationProject)
      let project = await repository.findOneBy({ ...scopeWhere<ReconciliationProject>(scope), ...period })
      if (!project) {
        if (scope.projectId) throw new Error('当前 ChatKit 项目与销售对账期间不一致。')
        const batchRepository = manager.getRepository(ReconciliationBatch)
        const old = await batchRepository.find({ where: { ...scopeWhere<ReconciliationBatch>(scope), ...period }, order: { revisionNo: 'ASC' } })
        if (old.length && old[0].createdById !== scope.userId) throw new Error('历史对账项目首次关联须由原批次创建者操作。')
        project = await repository.save(repository.create({ ...scopeColumns(scope), ...period, companyName: input.companyName.trim(),
          createdById: scope.userId, workspaceProjectId: randomUUID(), xpertId: scope.xpertId!, workspaceSyncStatus: 'pending' }))
        if (old.length) await batchRepository.update({ ...scopeWhere<ReconciliationBatch>(scope), id: In(old.map(batch => batch.id)) }, { businessProjectId: project.id })
      }
      if (project.xpertId !== scope.xpertId || (scope.projectId && project.workspaceProjectId !== scope.projectId)) throw new Error('销售对账项目与当前 Assistant 或 ChatKit 项目不一致。')
      return project
    })
    return this.synchronize(scope, entity)
  }

  async openBatch(scope: ReconciliationScope, batchId: string) {
    const batch = await this.dataSource.getRepository(ReconciliationBatch).findOneBy({ ...scopeWhere<ReconciliationBatch>(scope), id: batchId })
    if (!batch) throw new Error('对账批次不可用。')
    return this.ensurePeriod({ ...scope, projectId: null }, batch)
  }

  async synchronize(scope: ReconciliationScope, project: ReconciliationProject) {
    if (project.workspaceSyncStatus === 'ready') { await this.assertAccess(scope, project, 'read'); return project }
    if (project.createdById !== scope.userId || project.xpertId !== scope.xpertId) throw new Error('项目同步未完成，请由创建者在原 Assistant 中重试。')
    const repository = this.dataSource.getRepository(ReconciliationProject)
    const where = { ...scopeWhere<ReconciliationProject>(scope), id: project.id }
    try {
      await repository.update(where, { workspaceSyncStatus: 'pending', workspaceSyncError: null })
      const result = await this.capabilities.require(ProjectProvisioningRuntimeCapability).ensure({ projectId: project.workspaceProjectId,
        projectType: SALES_PROJECT_TYPE, xpertId: project.xpertId, name: reconciliationProjectName(project), status: project.archivedAt ? 'archived' : 'active' })
      if (result.projectId !== project.workspaceProjectId || !result.xpertIds.includes(project.xpertId)) throw new Error('平台项目关联结果不一致。')
      await this.assertAccess(scope, project, 'edit')
      await migrateProjectFiles(this.dataSource, this.capabilities, scope, project)
      await repository.update(where, { workspaceSyncStatus: 'ready', workspaceSyncError: null })
      return Object.assign(project, { workspaceSyncStatus: 'ready' as const, workspaceSyncError: null })
    } catch (error) {
      await repository.update(where, { workspaceSyncStatus: 'failed', workspaceSyncError: '项目或历史文件同步失败，请由创建者重试。' })
      throw error
    }
  }

  async current(scope: ReconciliationScope, mode: 'read' | 'edit' = 'read') {
    if (!scope.projectId) throw new Error('请先在 ChatKit 选择销售对账项目。')
    const project = await this.dataSource.getRepository(ReconciliationProject).findOneBy({ ...scopeWhere<ReconciliationProject>(scope), workspaceProjectId: scope.projectId })
    if (!project) throw new Error('当前项目不是可用的销售对账项目。')
    await this.assertAccess(scope, project, mode)
    if (project.workspaceSyncStatus !== 'ready') throw new Error('项目同步尚未完成，请在工作台重试关联。')
    return project
  }

  async assertBatch(scope: ReconciliationScope, batch: ReconciliationBatch, mode: 'read' | 'edit') {
    if (!batch.businessProjectId) {
      if (mode === 'read' && !scope.projectId) return null
      throw new Error('此历史批次尚未关联销售对账项目，请由创建者关联后再操作。')
    }
    const project = await this.dataSource.getRepository(ReconciliationProject).findOneBy({ ...scopeWhere<ReconciliationProject>(scope), id: batch.businessProjectId })
    if (!project || (scope.projectId && scope.projectId !== project.workspaceProjectId)) throw new Error('批次不属于当前销售对账项目。')
    await this.assertAccess(scope, project, mode)
    if (mode === 'edit' && project.workspaceSyncStatus !== 'ready') throw new Error('项目同步尚未完成，请重试关联。')
    return project
  }

  async readableIds(scope: ReconciliationScope) {
    if (scope.projectId) {
      const project = await this.dataSource.getRepository(ReconciliationProject).findOneBy({ ...scopeWhere<ReconciliationProject>(scope), workspaceProjectId: scope.projectId })
      if (!project) throw new Error('当前项目不是可用的销售对账项目。')
      await this.assertAccess(scope, project, 'read')
      return [project.id]
    }
    const access = await this.capabilities.require(ProjectAccessRuntimeCapability).listReadable({ actor: this.requireActor(scope) })
    const ids = access.filter(item => this.usable(item, scope.xpertId)).map(item => item.projectId)
    const ready = ids.length ? await this.dataSource.getRepository(ReconciliationProject).findBy({ ...scopeWhere<ReconciliationProject>(scope), workspaceProjectId: In(ids), xpertId: scope.xpertId! }) : []
    const pending = await this.dataSource.getRepository(ReconciliationProject).findBy({ ...scopeWhere<ReconciliationProject>(scope), createdById: scope.userId!, xpertId: scope.xpertId! })
    return [...new Set([...ready, ...pending.filter(item => item.workspaceSyncStatus !== 'ready')].map(item => item.id))]
  }

  async describeBatch(scope: ReconciliationScope, batch: ReconciliationBatch) {
    const project = batch.businessProjectId ? await this.dataSource.getRepository(ReconciliationProject).findOneBy({ ...scopeWhere<ReconciliationProject>(scope), id: batch.businessProjectId }) : null
    return { businessProjectId: project?.id, workspaceProjectId: project?.workspaceProjectId,
      projectName: project ? reconciliationProjectName(project) : null,
      workspaceSyncStatus: project?.workspaceSyncStatus ?? 'unlinked', workspaceSyncError: project?.workspaceSyncError,
      canRetryProject: (project?.createdById ?? batch.createdById) === scope.userId }
  }

  private requireActor(scope: ReconciliationScope) {
    if (!scope.tenantId || !scope.organizationId || !scope.userId || !scope.xpertId) throw new Error('销售对账项目需要组织、用户和 Assistant 上下文。')
    return { tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId }
  }
  private usable(access: ProjectHumanAccess, xpertId?: string | null) {
    return !access.archived && access.applicationKey === SALES_PROJECT_TYPE.applicationKey && access.projectTypeKey === SALES_PROJECT_TYPE.projectTypeKey && !!xpertId && !!access.assistantIds?.includes(xpertId)
  }
  async assertAccess(scope: ReconciliationScope, project: ReconciliationProject, mode: 'read' | 'edit') {
    const api = this.capabilities.require(ProjectAccessRuntimeCapability)
    const actor = this.requireActor(scope)
    const access = mode === 'edit' ? await api.assertEdit({ actor, projectId: project.workspaceProjectId }) :
      (await api.listReadable({ actor, projectIds: [project.workspaceProjectId] }))[0]
    if (!access || access.projectId !== project.workspaceProjectId || !this.usable(access, scope.xpertId) || project.xpertId !== scope.xpertId) throw new Error('无权访问当前销售对账项目，或项目未连接此 Assistant。')
    return access
  }
}
