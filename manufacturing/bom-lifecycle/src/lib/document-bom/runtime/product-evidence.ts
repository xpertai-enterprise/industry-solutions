import { z } from 'zod/v3'
import { createHash } from 'node:crypto'
import { productSourceEvidenceSchema, documentProductInputSchema, type DocumentEvidence, type DocumentProductInput } from './contracts'
import { DomainRuleViolation } from '../../domain/errors'
import { findOriginalQuote } from '../original-evidence'

export const agentProductInputSchema = documentProductInputSchema.omit({ sourceReferences: true, rawExtraction: true }).extend({
  name: documentProductInputSchema.shape.name.describe('Use the exact product name from the row or an applicable documented family. Only if neither is provided, repeat the model as a provisional name.'),
  model: documentProductInputSchema.shape.model.describe('Copy the value in the selected row’s 型号/model column exactly. If 型号=EV-A and 机座号=A100, submit model=EV-A, never A100 or EV-A A100. Other cells are already preserved by rowIds; this identity label does not prove a complete engineering model.'),
  orderQuantity: z.number().positive().nullable().optional().describe('Omit only for a technical notice with no source order quantity; never use component quantities.'),
  unit: z.string().trim().min(1).max(40).optional(),
  rowIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(30).optional().describe('Copy current productRows[].rowId for this product line. The server stores ALL cells; never reconstruct the rawExtraction JSON.'),
  evidenceIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(100)
    .describe('Copy evidenceId values from document_read_source chunks. Include every applicable source; never invent IDs.'),
  quotes: z.array(z.string().trim().min(1).max(256)).max(32).optional()
    .describe('Optional non-contiguous keywords, each as a separate string. For each evidence chunk, all keywords matching locates their enclosing original text; incomplete or empty matches cite the entire chunk. Keywords are navigation hints, not product facts.')
}).strict()
export interface ProductEvidenceSource { id: string; revision?: string; chunks: { id: string; text: string; page?: number }[] }

export function productEvidenceId(sourceId: string, sourceRevision: string, chunk: ProductEvidenceSource['chunks'][number]) {
  return createHash('sha256').update(JSON.stringify({ sourceId, sourceRevision, chunkId: chunk.id,
    ...(chunk.page === undefined ? {} : { page: chunk.page }), text: chunk.text })).digest('hex')
}

/** Resolve only within the authenticated Case's current source snapshots. Keywords never authorize a source. */
export function resolveProductEvidence(input: Pick<z.infer<typeof agentProductInputSchema>, 'evidenceIds' | 'quotes'>, sources: ProductEvidenceSource[]): DocumentEvidence[] {
  const available = new Map(sources.flatMap((source) => source.revision ? source.chunks.map((chunk) =>
    [productEvidenceId(source.id, source.revision!, chunk), { source, chunk }] as const) : []))
  const quotes = [...new Set(input.quotes ?? [])]
  return [...new Set(input.evidenceIds)].map((evidenceId) => {
    const entry = available.get(evidenceId)
    if (!entry) throw new DomainRuleViolation('source_evidence_reference_invalid',
      `evidenceIds contains an unavailable ID: ${evidenceId}. Read document_read_source for this Case again and copy current chunk evidenceId values. Changing quotes cannot repair an invalid ID.`)
    const { source, chunk } = entry
    const matches = quotes.map((quote) => ({ quote, ranges: findOriginalQuote(chunk.text, quote) }))
    const matchedQuotes = matches.filter((match) => match.ranges.length).map((match) => match.quote)
    const unmatchedQuotes = matches.filter((match) => !match.ranges.length).map((match) => match.quote)
    const located = quotes.length > 0 && unmatchedQuotes.length === 0
    // Include every occurrence rather than pretending an ambiguous keyword identifies one table row.
    const ranges = matches.flatMap((match) => match.ranges)
    const start = located ? Math.min(...ranges.map((range) => range.start)) : 0
    const end = located ? Math.max(...ranges.map((range) => range.end)) : chunk.text.length
    return productSourceEvidenceSchema.parse({
      sourceId: source.id, sourceRevision: source.revision, chunkId: chunk.id,
      ...(chunk.page === undefined ? {} : { page: chunk.page }), quote: chunk.text.slice(start, end),
      location: { evidenceId, mode: located ? 'keywords' : 'chunk', start, end, matchedQuotes, unmatchedQuotes }
    })
  })
}

/** Authenticate notice draft clauses against the same resolved source IDs as the target product. */
export function assertNoticeInformation(input: DocumentProductInput, sources: ProductEvidenceSource[]) {
  if (!input.noticeInformation) return
  const allowed = sources.filter(s => input.sourceReferences.some(r => r.sourceId === s.id && r.sourceRevision === s.revision))
  const ids = new Set<string>()
  for (const change of input.noticeInformation.changes) {
    if (ids.has(change.id)) throw new DomainRuleViolation('notice_change_id_duplicate', 'Use one stable ID per target/change clause')
    ids.add(change.id)
    const refs = resolveProductEvidence({ evidenceIds: [change.evidenceId] }, allowed)
    if (!refs[0].quote.includes(change.quote)) throw new DomainRuleViolation('notice_quote_invalid', 'Copy a continuous original notice clause for this change')
    const normalized = change.quote.replace(/\s/g, '').toLowerCase()
    for (const [field, value] of Object.entries({ target: change.target, before: change.before, after: change.after })) {
      if (value && !normalized.includes(value.replace(/\s/g, '').toLowerCase())) throw new DomainRuleViolation('notice_value_not_grounded', `Copy ${field} from the quoted notice clause; do not infer a configuration`)
    }
  }
}
