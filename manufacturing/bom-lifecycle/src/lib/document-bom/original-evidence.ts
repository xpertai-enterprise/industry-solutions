/** Match exact quoted content while tolerating layout whitespace and full-width typography.
 * No fuzzy substitutions: differing numbers, units and punctuation remain meaningful. */
export function normalizedDocumentText(value: string) {
  let text = ''
  const offsets: number[] = []
  for (let index = 0; index < value.length;) {
    const character = String.fromCodePoint(value.codePointAt(index)!)
    for (const normalized of character.normalize('NFKC')) {
      if (!/[\s\u200b\u00ad\ufeff]/u.test(normalized)) {
        text += normalized
        for (let unit = 0; unit < normalized.length; unit++) offsets.push(index)
      }
    }
    index += character.length
  }
  return { text, offsets }
}

/** Preview-only layout projection. Evidence validation keeps using findOriginalQuote. */
export function findPreviewQuote(content: string, quote: string) {
  const literal = findOriginalQuote(content, quote)
  if (literal.length) return literal
  const tableText = markdownTableQuoteText(quote)
  return tableText === quote ? literal : findOriginalQuote(content, tableText)
}

/** A partial location is navigation help, never proof that the whole OCR quote agrees.
 * Require unique, substantial verbatim fragments; do not fuzzy-match names or values. */
export function locatePreviewQuote(content: string, quote: string) {
  const complete = findPreviewQuote(content, quote)
  if (complete.length) return { matches: complete, complete: true }
  const fragments = markdownTableQuoteText(quote).split(/[\r\n。！？!?；;，,：:]+/)
  const ranges = fragments.flatMap(fragment => {
    if (normalizedDocumentText(fragment).text.length < 12) return []
    const matches = findOriginalQuote(content, fragment)
    return matches.length === 1 ? matches : []
  }).sort((a, b) => a.start - b.start || b.end - a.end)
  const matches: Array<{ start: number; end: number }> = []
  for (const range of ranges) {
    const previous = matches[matches.length - 1]
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end)
    else matches.push({ ...range })
  }
  return { matches, complete: false }
}

/** OCR clause references may retain Markdown row delimiters, including an unfinished row.
 * Only project explicit multi-cell rows; ordinary pipes and cell content stay meaningful.
 * This is a preview comparison only: the stored evidence and source offsets are unchanged. */
function markdownTableQuoteText(quote: string) {
  return quote.split(/\r?\n/).map(line => {
    if (!line.trimStart().startsWith('|') || line.includes('`')) return line
    const cells = line.trim().split(/(?<!\\)\|/).slice(1)
    if (!cells[cells.length - 1]?.trim()) cells.pop()
    if (cells.filter(cell => cell.trim()).length < 2) return line
    const values = cells.map(cell => cell.replace(/\\\|/g, '|').trim())
    const normalized = values.map(value => normalizedDocumentText(value).text)
    // A merged cell can be expanded into the same text in every OCR column.
    // Chunk boundaries may cut off the last copy; require two complete copies
    // before recognizing that final prefix, and retain all distinct cell values.
    const repeated = normalized.every(value => value === normalized[0])
    const cutLastCopy = !line.trimEnd().endsWith('|') && values.length >= 3 &&
      normalized.slice(0, -1).every(value => value === normalized[0]) &&
      normalized[0].startsWith(normalized[normalized.length - 1])
    return repeated || cutLastCopy ? values[0] : values.join(' ')
  }).join('\n')
}

export function findOriginalQuote(content: string, quote: string) {
  const normalized = normalizedDocumentText(content)
  const needle = normalizedDocumentText(quote).text
  const matches: Array<{ start: number; end: number }> = []
  if (!needle) return matches
  let from = 0
  while (matches.length < 100) {
    const index = normalized.text.indexOf(needle, from)
    if (index < 0) break
    const last = normalized.offsets[index + needle.length - 1]
    matches.push({ start: normalized.offsets[index], end: last + String.fromCodePoint(content.codePointAt(last)!).length })
    from = index + needle.length
  }
  return matches
}

export function originalPreviewKind(name: string, mime: string) {
  const extension = name.toLowerCase().split('.').pop()
  if (extension === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (extension === 'docx') return 'docx'
  if (['xlsx', 'xls', 'csv', 'tsv'].includes(extension ?? '')) return 'sheet'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(extension ?? '')) return 'image'
  if (['txt', 'md', 'json', 'xml', 'log'].includes(extension ?? '')) return 'text'
  return 'unsupported'
}
