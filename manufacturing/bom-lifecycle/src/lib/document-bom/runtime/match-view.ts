import { z } from 'zod/v3'
import { text, type StudioProduct } from '../contracts'
import type { EngineeringMatch } from './engineering'
import { documentJsonSchema } from './contracts'
import { assessDocumentReference, documentReferenceAdmission } from './reference-assessment'

const previousDifference = z.object({ featureKey: z.string(), featureName: z.string(), type: z.enum(['missing', 'mismatch']),
  caseValue: documentJsonSchema.nullish(), candidateValue: documentJsonSchema.nullish(),
  caseUnit: z.string().nullish(), candidateUnit: z.string().nullish(), requiredForMatch: z.boolean(), weight: z.number().positive() })

/** Preserve recorded scores. Old artifacts can expose their existing differences without rerunning matching. */
export function projectMatchCandidate(item: EngineeringMatch['candidates'][number], selectedRootId: string | null): StudioProduct['candidates'][number] {
  const comparisons = item.comparisons ?? item.differences.flatMap((value, index) => {
    const parsed = previousDifference.safeParse(value)
    if (!parsed.success) return []
    const row = parsed.data
    return [{ featureKey: row.featureKey, featureName: row.featureName, order: index + 1,
      required: row.requiredForMatch, weight: row.weight, status: row.type === 'missing' ? 'reference_missing' as const : 'value_mismatch' as const,
      caseValue: display(row.caseValue), referenceValue: display(row.candidateValue), caseUnit: row.caseUnit ?? null,
      referenceUnit: row.candidateUnit ?? null, sequenceMatched: false, cumulativeScore: 0 }]
  })
  const assessment = assessDocumentReference(item)
  return { id: item.id, code: item.code, version: item.version, score: Math.round(item.score * 10000) / 100,
    ...(item.objectComparisons ? { objectComparisons: item.objectComparisons, objectSummary: item.objectSummary } : {}),
    admission: documentReferenceAdmission(item), structureComparison: item.structureComparison, graphSearch: item.graphSearch, eligible: assessment.state !== 'unavailable', assessment, selected: item.id === selectedRootId, reason: text(item.reason, item.reason), comparisons,
    ...(item.summary ? { summary: item.summary } : {}) }
}
function display(value: z.infer<typeof documentJsonSchema> | undefined) { return value === null || value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value) }
