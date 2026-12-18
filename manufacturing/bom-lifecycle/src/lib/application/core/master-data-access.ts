import { AIPermissionsEnum } from '@xpert-ai/contracts'
import { RequestContext } from '@xpert-ai/plugin-sdk'
import { DomainRuleViolation } from '../../domain/errors'

/** Master-data maintenance uses the same explicit authority as Evolution publication. */
export function canManageMasterData() {
  return Boolean(RequestContext.currentUserId() && RequestContext.currentTenantId() && RequestContext.getOrganizationId()
    && RequestContext.hasPermission(AIPermissionsEnum.EVOLUTION_MANAGE))
}

export function assertMasterDataManage() {
  if (!canManageMasterData()) throw new DomainRuleViolation('master_data_manage_required', 'Master data maintenance requires Evolution management permission in the current organization')
}
