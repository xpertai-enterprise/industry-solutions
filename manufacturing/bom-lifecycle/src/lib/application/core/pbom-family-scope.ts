import type { FindOptionsWhere } from 'typeorm'
import type { PbomRootEntity } from '../../infrastructure/entities'
import type { LifecycleScope } from '../../domain/types'
import { DomainRuleViolation } from '../../domain/errors'
import { scopedWhere } from './scope'

/** Stable model identity defines recall scope; an explicit PBOM revision still constrains recall. */
export function activeFamilyPbomWhere(scope: LifecycleScope, familyId: string,
  specified?: { itemNumber: string; version?: string }): FindOptionsWhere<PbomRootEntity> {
  if (!familyId?.trim()) throw new DomainRuleViolation('super_bom_family_required', 'Bind a Super BOM before matching reference BOMs')
  return scopedWhere<PbomRootEntity>(scope, { superBomFamilyId: familyId, status: 'active',
    ...(specified ? { itemNumber: specified.itemNumber, ...(specified.version ? { version: specified.version } : {}) } : {}) })
}
