import { documentHash } from '../runtime/document-bom.store'
import type { FeatureGapInput } from './contracts'

const normalizedText = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ')
const citationAnchor = (value: string) => normalizedText(value).replace(/[\s\p{P}\p{S}]/gu, '')

/** Parsed tables may repeat whole cells and clip their edges across chunks. Keep full clause text. */
function clauseText(text: string, value: FeatureGapInput['value']): string {
  const cells = [...new Set(text.split('|').map(normalizedText).filter(Boolean))]
  if (cells.length < 2) return normalizedText(cells[0] ?? text)
  const content = cells.filter(cell => !['备注', 'Remarks'].includes(cell))
  const full = content.filter(cell => !content.some(other => other !== cell && other.includes(cell)))
  // Choose among independent numbered clauses only; an unnumbered qualification is never discarded.
  if (full.length > 1 && full.every(cell => /^\d+[、.．)]/.test(cell)) && typeof value === 'string' && citationAnchor(value)) {
    const matching = full.filter(cell => citationAnchor(cell).includes(citationAnchor(value)))
    if (matching.length === 1) return matching[0]
  }
  return full.sort().join(' | ')
}

/** Evidence locators identify occurrences, not requirements. Do not guess missing qualifications. */
export function requirementSemanticKey(input: FeatureGapInput): string {
  return documentHash({ feature: normalizedText(input.featureKey ?? input.label), category: input.category,
    modelChange: input.modelChange ?? null, value: input.value, unit: input.unit ?? '', detail: input.detail ?? null,
    scopes: [...new Set(input.evidence.map(e => e.productScope?.kind === 'clause' ? JSON.stringify(['clause', e.productScope.applicability, clauseText(e.productScope.scopeQuote, input.value)]) : e.productScope?.kind ?? 'unspecified'))].sort(),
    clauses: input.detail ? [] : [...new Set(input.evidence.map(e => clauseText(e.quote, input.value)))].sort() })
}

export function equivalentRequirements(left: FeatureGapInput, right: FeatureGapInput): boolean {
  if (requirementSemanticKey(left) !== requirementSemanticKey(right)) return false
  // A revised source must be verified again; it cannot inherit an older source's decision.
  return left.evidence.every(a => right.evidence.every(b => a.sourceId !== b.sourceId || a.sourceRevision === b.sourceRevision))
}

export function mergeRequirementEvidence(...lists: FeatureGapInput['evidence'][]): FeatureGapInput['evidence'] {
  return [...new Map(lists.flat().map(e => [documentHash(e), e])).values()]
}

type RequirementRecord = { id: string; productLineId: string; contextArtifactId?: string; input: FeatureGapInput; status: string; requestId?: string | null }
const attentionRank = (row: RequirementRecord) => ['adopted', 'resolved', 'dismissed'].includes(row.status) ? 0 : row.requestId ? 3 : row.status === 'published' ? 2 : 1

/** Keep member IDs for coverage, audits and every draft/test attempt. Never delete legacy rows. */
export function groupRequirementRecords<T extends RequirementRecord>(records: readonly T[]) {
  const groups: Array<{ representative: T; members: T[]; evidence: FeatureGapInput['evidence'] }> = []
  for (const row of records) {
    const group = groups.find(g => g.representative.productLineId === row.productLineId && g.representative.contextArtifactId === row.contextArtifactId && g.members.every(m => equivalentRequirements(m.input, row.input)))
    if (!group) groups.push({ representative: row, members: [row], evidence: [...row.input.evidence] })
    else {
      group.members.push(row)
      group.evidence = mergeRequirementEvidence(group.evidence, row.input.evidence)
      if (attentionRank(row) > attentionRank(group.representative)) group.representative = row
    }
  }
  return groups
}
