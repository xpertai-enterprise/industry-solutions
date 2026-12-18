import { z } from 'zod/v3'
import { documentJsonSchema } from '../runtime/contracts'
import type { RawExtractionInput } from './raw-extraction-evaluation'

export const RAW_EXTRACTION_SOURCE_PROTOCOL = { version: 1, maxSpanCodePoints: 4000 } as const
export type RawSourceSpan = { id: string; sourceId: string; chunkId: string; text: string }
const references = z.array(z.string().min(1).max(160)).min(1).max(10)
const responseSchema = z.object({
  status: z.enum(['identified', 'not_found', 'ambiguous']), reason: z.string().max(2000),
  observations: z.array(z.object({ value: documentJsonSchema, unit: z.string().max(40).optional(),
    evidence: references, scopeEvidence: references }).strict()).max(10)
}).strict()

export class RawExtractionReferenceError extends Error {
  constructor() { super('raw_evaluation_source_reference_invalid'); this.name = 'RawExtractionReferenceError' }
}

/** References address literal source spans, never product metadata or model-written summaries. */
export function rawExtractionModelInput(input: RawExtractionInput) {
  const sourceSpans: RawSourceSpan[] = []
  for (const chunk of input.chunks) {
    for (const line of chunk.text.split('\n')) {
      const points = Array.from(line)
      for (let offset = 0; offset < points.length; offset += RAW_EXTRACTION_SOURCE_PROTOCOL.maxSpanCodePoints) {
        const text = points.slice(offset, offset + RAW_EXTRACTION_SOURCE_PROTOCOL.maxSpanCodePoints).join('')
        if (text.trim()) sourceSpans.push({ id: `S${sourceSpans.length + 1}`, sourceId: chunk.sourceId, chunkId: chunk.chunkId, text })
      }
    }
  }
  return { product: input.product, feature: input.feature, sourceSpans }
}

/** Resolve every selected ID or fail the attempt; never silently discard an invalid citation. */
export function resolveRawExtractionReferences(value: unknown, sourceSpans: readonly RawSourceSpan[]) {
  const result = responseSchema.parse(value)
  const sources = new Map(sourceSpans.map(span => [span.id, span]))
  const resolve = (ids: string[]) => ids.map(id => {
    const span = sources.get(id)
    if (!span) throw new RawExtractionReferenceError()
    return { sourceId: span.sourceId, chunkId: span.chunkId, quote: span.text }
  })
  return { ...result, observations: result.observations.map(observation => ({ ...observation,
    evidence: resolve(observation.evidence), scopeEvidence: resolve(observation.scopeEvidence) })) }
}
