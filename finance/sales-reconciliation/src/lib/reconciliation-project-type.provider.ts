import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ProjectTypeProvider, type IProjectTypeProvider, type ProjectTypeContext } from '@xpert-ai/plugin-sdk'
import { ReconciliationProject } from './reconciliation-project.entity'
import { ReconciliationBatch } from './entities'
import { ReconciliationProjectService } from './reconciliation-project.service'
import { SALES_PROJECT_PROVIDER, SALES_PROJECT_TYPE, SALES_PROJECT_VIEW, reconciliationProjectName } from './project-type'
import { scopeWhere } from './scope'

@Injectable()
@ProjectTypeProvider(SALES_PROJECT_PROVIDER)
export class ReconciliationProjectTypeProvider implements IProjectTypeProvider {
  constructor(@InjectRepository(ReconciliationProject) private readonly projects: Repository<ReconciliationProject>,
    @InjectRepository(ReconciliationBatch) private readonly batches: Repository<ReconciliationBatch>,
    private readonly projectAccess: ReconciliationProjectService) {}
  async resolve(context: ProjectTypeContext, projectId: string) {
    this.assertType(context)
    const project = await this.projects.findOneBy({ ...scopeWhere<ReconciliationProject>(context), workspaceProjectId: projectId })
    if (!project || (context.xpertId && project.xpertId !== context.xpertId)) throw new Error('销售对账项目关联不可用。')
    if (context.purpose === 'provision') {
      if (project.createdById !== context.userId) throw new Error('请由销售对账项目创建者重试同步。')
    } else await this.projectAccess.assertAccess({ ...context, xpertId: project.xpertId }, project, 'read')
    const batch = await this.batches.findOne({ where: { ...scopeWhere<ReconciliationBatch>(context), businessProjectId: project.id }, order: { revisionNo: 'DESC' } })
    return { xpertId: project.xpertId, viewKey: SALES_PROJECT_VIEW, selectionId: batch?.id,
      name: reconciliationProjectName(project), status: project.archivedAt ? 'archived' as const : 'active' as const }
  }
  async createEntry(context: ProjectTypeContext) {
    this.assertType(context)
    return { viewKey: SALES_PROJECT_VIEW, selectionId: 'new' }
  }
  private assertType(context: ProjectTypeContext) {
    if (context.applicationKey !== SALES_PROJECT_TYPE.applicationKey || context.projectTypeKey !== SALES_PROJECT_TYPE.projectTypeKey) throw new Error('销售对账项目类型不匹配。')
  }
}
