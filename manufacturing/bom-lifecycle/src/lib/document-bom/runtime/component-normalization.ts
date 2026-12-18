import { assessComponentCandidate, type ComponentChangeRecord } from './component-change-contracts'
import { componentRequirementBinding } from './component-requirements'
import type { EngineeringMatch } from './engineering'

/** Re-evaluate legacy checks against current field semantics without altering the audit artifacts. */
export function normalizeComponentChange(record: ComponentChangeRecord, match: EngineeringMatch): ComponentChangeRecord {
  if (record.withdrawn) return record
  // Version 2 checks carry explicit operators, units and immutable evidence. Legacy repair cannot reinterpret them.
  if (record.schemaVersion === 2) {
    const target = match.lines.find(n => n.key === record.targetNodeKey && n.status === 'active')
    const same = target && record.candidate?.source === 'reference' && record.candidate.occurrence?.nodeKey === target.key && record.candidate.status === 'compatible' && record.quantity === target.quantity && record.unit === target.unit
    return same && ['replace_component', 'update_quantity'].includes(record.type) ? { ...record, type: 'reuse_component', structureDecision: { type: 'reuse_component', status: 'determined', reasons: [] } } : record
  }
  const target = match.lines.find(n => n.key === record.targetNodeKey && n.status === 'active')
  const unchanged = target && record.quantity === target.quantity && record.unit === target.unit &&
    ((record.type === 'replace_component' && record.candidate?.materialNo === target.materialNo) || record.type === 'update_quantity' || record.type === 'reuse_component')
  const candidate = unchanged && target ? {
    id: `reference:${target.key}`, materialNo: target.materialNo, name: target.name, unit: target.unit,
    source: 'reference' as const, attributes: target.attributes,
    checks: record.candidate?.checks ?? [], status: record.candidate?.status ?? 'needs_verification' as const
  } : record.candidate
  if (!candidate) return record
  const constraints = candidate.checks.map(check => {
    const requirement = record.featureKeys.find(key => componentRequirementBinding(key).key === componentRequirementBinding(check.key).key)
    return { key: requirement ?? check.key, value: requirement ? record.requirements[requirement] : check.expected, ...(check.unit ? { unit: check.unit } : {}) }
  })
  for (const key of record.featureKeys.filter(key => componentRequirementBinding(key).key !== key)) {
    if (!constraints.some(c => componentRequirementBinding(c.key).key === componentRequirementBinding(key).key)) constraints.push({ key, value: record.requirements[key] })
  }
  return { ...record, candidate: assessComponentCandidate(candidate, constraints),
    ...(unchanged ? { type: 'reuse_component' as const, baseline: 'verified_present' as const,
      rationale: 'Existing reference material, quantity and unit are retained. Applicability is checked against current frozen requirements; no component replacement is proposed.' } : {}) }
}
