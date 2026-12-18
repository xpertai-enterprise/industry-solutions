import type { JsonObject } from './types'

export interface SubstitutionScope { productFamilyKey: string; superBomVersion: string; sourceMaterialNo?: string; materialClass?: string; componentRole?: string; nodeType?: string; featureSnapshot?: JsonObject }
export interface GovernedSubstitutionRule {
  status: string; productFamilyKey: string; sourceMaterialNo?: string; materialClass?: string; componentRole?: string; nodeType?: string;
  superBomVersionFrom?: string; superBomVersionTo?: string; effectiveFrom?: Date; effectiveTo?: Date; featureConditions: JsonObject
}
/** No punctuation-stripping identity merge, lexical version ranges or label-based class inference. */
export function substitutionApplicability(rule: GovernedSubstitutionRule, input: SubstitutionScope, now = Date.now()): string[] {
  const reasons: string[] = []
  if (rule.status !== 'published') reasons.push('policy_not_published')
  if (rule.productFamilyKey !== input.productFamilyKey) reasons.push('policy_family_mismatch')
  if (rule.effectiveFrom && rule.effectiveFrom.getTime() > now || rule.effectiveTo && rule.effectiveTo.getTime() <= now) reasons.push('policy_outside_validity')
  for (const field of ['sourceMaterialNo', 'materialClass', 'componentRole', 'nodeType'] as const) if (rule[field] && rule[field] !== input[field]) reasons.push(`policy_${field}_mismatch`)
  for (const [bound, direction] of [[rule.superBomVersionFrom, -1], [rule.superBomVersionTo, 1]] as const) {
    if (!bound) continue
    const comparison = compareVersion(input.superBomVersion, bound)
    if (comparison === undefined || comparison === direction) reasons.push('policy_version_mismatch')
  }
  if (!Object.entries(rule.featureConditions).every(([key,value]) => JSON.stringify(input.featureSnapshot?.[key]) === JSON.stringify(value))) reasons.push('policy_feature_mismatch')
  return reasons
}
function compareVersion(a: string, b: string): number | undefined {
  if (a === b) return 0
  if (!/^\d+(\.\d+)*$/.test(a) || !/^\d+(\.\d+)*$/.test(b)) return undefined
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1
  return 0
}
