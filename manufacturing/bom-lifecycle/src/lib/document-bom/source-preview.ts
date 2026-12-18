import type { StudioEvidence, StudioSource, StudioText } from './contracts'

/** Resolve only inside the cited file and page. Never search an unrelated source as a fallback. */
export function resolveEvidenceLocation(sources: readonly StudioSource[], evidence: StudioEvidence, localize: (text: StudioText) => string) {
  const source = sources.find((item) => item.id === evidence.sourceId)
  if (!source) return { status: 'unavailable' as const, reason: 'source_missing' as const }
  const page = source.previewPages.find((item) => item.number === evidence.page)
  if (!page) return { status: 'unavailable' as const, reason: 'page_missing' as const }
  if (!evidence.anchor) return { status: 'unavailable' as const, reason: 'anchor_missing' as const }
  const block = page.blocks.find((item) => item.id === evidence.anchor!.blockId)
  if (!block) return { status: 'unavailable' as const, reason: 'block_missing' as const }
  const quote = localize(evidence.anchor.quote)
  const content = localize(block.text)
  const start = quote ? content.indexOf(quote) : -1
  if (start < 0 || content.indexOf(quote, start + quote.length) >= 0) return { status: 'unavailable' as const, reason: 'quote_mismatch' as const }
  return { status: 'located' as const, source, page, block, start, end: start + quote.length }
}
