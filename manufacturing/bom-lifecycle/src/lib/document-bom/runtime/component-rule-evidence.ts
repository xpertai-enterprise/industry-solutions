import { createHash } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import type { LifecycleScope } from '../../domain/types'
import { substitutionApplicability, type SubstitutionScope } from '../../domain/substitution-applicability'
import { componentRuleEvidenceSchema } from '../../domain/component-selection-evidence'
import { ComponentSubstitutionPolicyEntity } from '../../technical-notice/infrastructure/technical-notice.entities'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import type { z } from 'zod/v3'

export async function readComponentRules(manager: EntityManager, scope: LifecycleScope, input: SubstitutionScope) {
  const rows = await manager.getRepository(ComponentSubstitutionPolicyEntity).find({ where: scopedWhere<ComponentSubstitutionPolicyEntity>(scope, { productFamilyKey: input.productFamilyKey, status: 'published' }), order: { priority: 'DESC', id: 'ASC' }, take: 501 })
  const rules = rows.slice(0, 500).map(r => { const reasons = substitutionApplicability(r, input); return { id: r.id, revision: r.revision, contentHash: r.contentHash, targetMaterialNo: r.targetMaterialNo, priority: r.priority, autoBindAllowed: r.autoBindAllowed, applicable: reasons.length === 0, reasons } })
  const applicable = rules.filter(r => r.applicable && r.autoBindAllowed)
  const top = applicable.filter(r => r.priority === applicable[0]?.priority)
  return componentRuleEvidenceSchema.parse({ scope: input, rules, complete: rows.length <= 500, conflict: top.length > 1,
    fingerprint: createHash('sha256').update(JSON.stringify(rules)).digest('hex'), ...(top.length === 1 ? { preferredTarget: top[0].targetMaterialNo } : {}) })
}
export async function assertComponentRulesCurrent(manager: EntityManager, scope: LifecycleScope, saved?: z.infer<typeof componentRuleEvidenceSchema>) {
  if (!saved) return
  const current = await readComponentRules(manager, scope, saved.scope)
  if (current.fingerprint !== saved.fingerprint || current.complete !== saved.complete) throw new DomainRuleViolation('component_rules_stale', '替代规则或生效条件已变化，请重新调查组件')
}
