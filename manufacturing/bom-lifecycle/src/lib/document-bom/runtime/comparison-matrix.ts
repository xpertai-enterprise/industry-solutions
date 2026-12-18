import type { SuperBomModel } from '../../domain/super-bom-model'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { objectOwnerName } from '../../domain/pbom-object-comparison'
import { checkEngineeringConstraint } from '../../domain/component-constraints'
import type { JsonValue } from '../../domain/types'
import type { DocumentFeatureObservation } from './contracts'
import type { EngineeringMatch } from './engineering'
import type { ComponentCandidate, ComponentSearchResult } from './component-change-contracts'
import type { ComparisonColumn, ComparisonCell, ComparisonRow } from '../comparison-contracts'
import { summarizeObjectMatch } from '../../domain/pbom-object-comparison'
import { documentReferenceAdmission } from './reference-assessment'

export const comparisonValue = (value: JsonValue | undefined): string | null => value === undefined || value === null ? null : typeof value === 'string' ? value : JSON.stringify(value)
const unknownCell = (): ComparisonCell => ({ value: null, unit: '', status: 'unassessed' })

export function referenceColumns(model: SuperBomModel, observations: DocumentFeatureObservation[]): ComparisonColumn[] {
  return getSuperBomFeatures(model).sort((a,b) => a.position-b.position).map(f => {
    const values = observations.filter(o => o.featureKey === f.key)
    return { key: f.key, name: f.name, group: objectOwnerName(model, f.ownerKind, f.ownerRef), required: f.matchPolicy.requiredForMatch,
      ...(f.matchPolicy.priority ? { priority: f.matchPolicy.priority } : {}),
      target: values.length === 1 ? comparisonValue(values[0].value) : null, unit: values[0]?.unit ?? f.unit ?? '',
      source: values.flatMap(o => o.evidence.map(e => e.quote)).join('\n') }
  })
}
export function referenceRow(candidate: EngineeringMatch['candidates'][number], columns: ComparisonColumn[]): ComparisonRow {
  return { id: candidate.id, code: candidate.code, name: candidate.snapshot?.lines.find(n => !n.parentKey)?.name ?? '', version: candidate.version,
    ...(candidate.objectComparisons ? { referenceSummary: summarizeObjectMatch(candidate.objectComparisons) } : {}),
    admission: documentReferenceAdmission(candidate) ?? (candidate.eligible ? 'passed' : 'unresolved'), featureScore: Math.round(candidate.score*10000)/100,
    structureScore: candidate.structureComparison?.score ?? null, hasStructure: Boolean(candidate.snapshot?.lines.length),
    cells: Object.fromEntries(columns.map(column => {
      const objectRows = candidate.objectComparisons?.filter(r => r.featureKey === column.key) ?? []
      const row = objectRows.length === 1 ? objectRows[0] : undefined
      if (row) return [column.key, { value: row.referenceValue, unit: row.referenceUnit ?? '',
        status: row.status === 'matched' ? 'matched' : row.status === 'value_mismatch' ? row.required ? 'blocked' : 'different' : 'unknown',
        reason: row.status, evidence: row.referenceEvidence ?? undefined, ...(row.referenceMappings?.length ? { referenceMappings: row.referenceMappings } : {}) } satisfies ComparisonCell]
      const legacy = candidate.comparisons?.find(r => r.featureKey === column.key)
      return [column.key, legacy ? { value: legacy.referenceValue, unit: legacy.referenceUnit ?? '', status: legacy.status === 'matched' ? 'matched' : 'unknown', reason: 'legacy_evidence' } satisfies ComparisonCell : unknownCell()]
    })) }
}

export function componentColumns(model: SuperBomModel, record: ComponentSearchResult): ComparisonColumn[] {
  const features = getSuperBomFeatures(model)
  return (record.constraints ?? []).map((constraint,index) => {
    const usage = model.featureUsages.find(u => u.targetParameterKey === constraint.key && record.request.featureKeys.includes(u.sourceAssignmentRef))
    const feature = features.find(f => f.key === constraint.key) ?? features.find(f => f.key === usage?.sourceAssignmentRef)
    const target = comparisonValue(constraint.value)
    return { key: `${constraint.key}:${index}`, name: feature?.name ?? constraint.key,
      group: feature ? objectOwnerName(model, feature.ownerKind, feature.ownerRef) : 'engineering_constraints', required: constraint.required,
      target: target === null ? null : `${constraint.operator === 'equals' ? '' : `${constraint.operator} `}${target}${constraint.tolerance === undefined ? '' : ` ± ${constraint.tolerance}`}`,
      unit: constraint.unit ?? '', source: `${constraint.source}: ${constraint.sourceRef}` }
  })
}
export function componentRow(candidate: ComponentCandidate, record: ComponentSearchResult, columns: ComparisonColumn[]): ComparisonRow {
  const checks = candidate.checks.filter(c => c.key !== 'selection_evidence')
  return { id: candidate.id, code: candidate.materialNo, name: candidate.name, version: candidate.materialIdentity?.version ?? '',
    admission: candidate.status === 'compatible' ? 'passed' : candidate.status === 'incompatible' ? 'blocked' : 'unresolved',
    featureScore: checks.length && checks.every(c => c.status !== 'unknown') ? Math.round(checks.filter(c => c.status === 'matched').length/checks.length*10000)/100 : null,
    structureScore: candidate.structureEvidence?.score ?? null, hasStructure: Boolean(candidate.occurrence || candidate.structureEvidence),
    cells: Object.fromEntries(columns.map((column,index) => {
      const constraint = record.constraints?.[index]
      const sameKey = constraint ? candidate.checks.filter(c => c.key === constraint.key) : []
      const exact = constraint ? sameKey.filter(c => c.sourceRef === constraint.sourceRef && c.source === constraint.source && JSON.stringify(c.expected) === JSON.stringify(constraint.value)) : []
      const check = exact.length === 1 ? exact[0] : sameKey.length === 1 && (record.constraints ?? []).filter(c => c.key === constraint?.key).length === 1 ? sameKey[0] : undefined
      const unit = constraint ? candidate.attributes[`${constraint.key}_unit`] : undefined
      return [column.key, check ? { value: comparisonValue(check.actual), unit: typeof unit === 'string' ? unit : '',
        status: check.status === 'different' ? column.required ? 'blocked' : 'different' : check.status,
        reason: check.reason, evidence: check.sourceRef } satisfies ComparisonCell : unknownCell()]
    })) }
}
export function originalRow(record: ComponentSearchResult, columns: ComparisonColumn[]): ComparisonRow | undefined {
  const original = record.originalComponent
  if (!original) return undefined
  const checks = (record.constraints ?? []).map(c => checkEngineeringConstraint(c, original.attributes))
  return componentRow({ id: 'baseline', source: 'reference', ...original,
    status: checks.some(c => c.status === 'different') ? 'incompatible' : checks.some(c => c.status === 'unknown') ? 'needs_verification' : 'compatible', checks }, record, columns)
}
