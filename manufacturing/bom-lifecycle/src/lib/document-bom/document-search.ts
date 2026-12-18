import { normalizedDocumentText } from './original-evidence'

export interface DocumentTextSegment { id: string; text: string }
export interface DocumentTextMatch { segmentId: string; start: number; end: number }

/** Literal, case-insensitive search. Preserve offsets across OCR/layout whitespace. */
export function findDocumentMatches(segments: readonly DocumentTextSegment[], query: string): DocumentTextMatch[] {
  const needle = normalizedDocumentText(query).text.toLowerCase()
  if (!needle) return []
  return segments.flatMap((segment) => {
    const normalized = normalizedDocumentText(segment.text)
    // Lowercase each code point separately so offsets remain valid for expanding characters.
    const folded = normalizedDocumentTextWithCase(normalized)
    const results: DocumentTextMatch[] = []
    let from = 0
    while (from < folded.text.length) {
      const index = folded.text.indexOf(needle, from)
      if (index < 0) break
      const last = folded.offsets[index + needle.length - 1]
      results.push({ segmentId: segment.id, start: folded.offsets[index], end: last + String.fromCodePoint(segment.text.codePointAt(last)!).length })
      from = index + needle.length
    }
    return results
  })
}

function normalizedDocumentTextWithCase(value: ReturnType<typeof normalizedDocumentText>) {
  let text = ''; const offsets: number[] = []
  for (let index = 0; index < value.text.length;) {
    const character = String.fromCodePoint(value.text.codePointAt(index)!)
    const folded = character.toLowerCase(); text += folded
    for (let unit = 0; unit < folded.length; unit++) offsets.push(value.offsets[index])
    index += character.length
  }
  return { text, offsets }
}
