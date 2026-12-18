import type { EntityManager } from 'typeorm'
import type { LifecycleScope } from '../../domain/types'
import { scopedColumns } from '../../application/core/scope'
import { BomPipelineRefreshEntity } from './bom-pipeline.entity'
import type { LifecycleCaseEntity } from '../../infrastructure/entities'

/** Domain mutations keep their projection delivery obligation in the same transaction. */
export async function appendCasePipelineRefresh(manager: EntityManager, scope: LifecycleScope,
  entity: Pick<LifecycleCaseEntity, 'id' | 'workspaceProjectId' | 'projectProvisioningStatus'>) {
  if (entity.workspaceProjectId && entity.projectProvisioningStatus === 'ready')
    await appendBomPipelineRefresh(manager, scope, entity.id, entity.workspaceProjectId)
}

export async function appendBomPipelineRefresh(manager: EntityManager, scope: LifecycleScope, caseId: string, projectId: string) {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Pipeline refresh requires the domain transaction')
  if (!scope.tenantId || !scope.organizationId || !scope.userId) throw new Error('Pipeline refresh requires an authenticated organization actor')
  return manager.save(BomPipelineRefreshEntity, manager.create(BomPipelineRefreshEntity, {
    ...scopedColumns(scope), caseId, projectId, status: 'pending', deliveredAt: null
  }))
}
