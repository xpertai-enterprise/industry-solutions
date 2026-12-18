/** Map newline encodings to comparison tokens while retaining source offsets.
 * No whitespace collapsing, JSON unescaping, punctuation or content correction.
 */
function newlineTokens(text: string) {
  const chars: string[] = []; const offsets: number[] = []
  for (let index = 0; index < text.length;) {
    offsets.push(index)
    const escaped = text[index] === '\\' && (index === 0 || text[index - 1] !== '\\')
    const width = escaped && text.startsWith('\\r\\n', index) ? 4
      : escaped && text.startsWith('\\n', index) ? 2
        : text.startsWith('\r\n', index) ? 2
          : text[index] === '\n' ? 1 : 0
    chars.push(width ? '\n' : text[index])
    index += width || 1
  }
  offsets.push(text.length)
  return { text: chars.join(''), offsets }
}

/** Resolve only newline-encoding differences to a literal substring of ONE chunk.
 * Differently encoded duplicate matches are ambiguous and remain rejected.
 */
export function canonicalInvestigationQuote(source: string, quote: string): string | undefined {
  if (!quote) return undefined
  if (source.includes(quote)) return quote
  const needle = newlineTokens(quote).text
  if (!needle.includes('\n')) return undefined
  const haystack = newlineTokens(source)
  let resolved: string | undefined
  for (let index = haystack.text.indexOf(needle); index !== -1; index = haystack.text.indexOf(needle, index + 1)) {
    const candidate = source.slice(haystack.offsets[index], haystack.offsets[index + needle.length])
    if (resolved !== undefined && resolved !== candidate) return undefined
    resolved = candidate
  }
  return resolved
}
