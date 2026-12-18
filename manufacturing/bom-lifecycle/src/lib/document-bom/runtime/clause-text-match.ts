import { z } from 'zod/v3'

export const clauseTextMatchSchema = z.object({
  status: z.enum(['exact', 'keywords', 'partial', 'unmatched']),
  matchedKeywords: z.array(z.string()).max(32), unmatchedKeywords: z.array(z.string()).max(32),
  keywordCount: z.number().int().nonnegative()
}).strict()
export const clauseEvidenceRecordSchema = z.object({
  policy: z.literal('record_only'),
  value: clauseTextMatchSchema, scope: clauseTextMatchSchema,
  scopeAssessment: z.enum(['supported', 'unverified'])
}).strict()

const normalized = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

/** Text-location hints, never proof of semantic correctness or a submission gate. */
export function matchClauseText(text: string, quote: string): z.infer<typeof clauseTextMatchSchema> {
  const terms = [...new Set(quote.normalize('NFKC').split(/[\s\p{P}\p{S}]+/u).filter(Boolean))]
  const corpus = normalized(text)
  const matched = terms.filter(term => corpus.includes(normalized(term)))
  const unmatched = terms.filter(term => !corpus.includes(normalized(term)))
  return {
    status: text.includes(quote) ? 'exact' : terms.length && !unmatched.length ? 'keywords' : matched.length ? 'partial' : 'unmatched',
    matchedKeywords: matched.slice(0, 32), unmatchedKeywords: unmatched.slice(0, 32), keywordCount: terms.length
  }
}

export const fullyMatchesClauseText = (text: string, quote: string) => ['exact', 'keywords'].includes(matchClauseText(text, quote).status)
