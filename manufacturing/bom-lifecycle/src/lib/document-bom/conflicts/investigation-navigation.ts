/** Bounded navigation over the frozen source; the model must still establish
 * applicability from the returned text. Nearby subheadings are not annex scope. */
export function investigationNavigation(chunks: ReadonlyArray<{ text: string }>, index: number) {
  const heading = /(^|\n)\s*(#{1,6}\s|附件|附录|appendix\b|annex\b|适用范围|scope\b)/im
  const scope = /(^|\n)\s*(?:#{1,6}\s*)?(?:\d+(?:\.\d+)*[.、\s]+)?(?:适用范围|范围|scope|applicability)(?:\s|[:：]|$)/im
  const annex = /(^|\n)\s*(?:#{1,6}\s*)?(?:技术附件\s*$|附件\s*\S|附录\s*\S|appendix\b|annex\b)/im
  const preceding = chunks.slice(0, index + 1).map((chunk, i) => ({ chunk, i }))
  const scopeIndex = preceding.filter(({ chunk }) => scope.test(chunk.text)).slice(-1)[0]?.i
  const annexIndex = preceding.filter(({ chunk }) => annex.test(chunk.text)).slice(-1)[0]?.i
  const boundary = annexIndex ?? scopeIndex ?? 0
  const scopeAnchors = [...new Set([
    ...(annexIndex === undefined ? [] : [annexIndex]),
    ...(scopeIndex === undefined || scopeIndex < boundary ? [] : [scopeIndex, ...(scopeIndex < index ? [scopeIndex + 1] : [])])
  ])]
  const headings = preceding.filter(({ chunk, i }) => i >= boundary && heading.test(chunk.text)).slice(-3).map(h => h.i)
  const indices = [...new Set([...scopeAnchors, ...headings, ...[index - 1, index, index + 1].filter(i => i >= boundary && i < chunks.length)])].sort((a, b) => a - b)
  return { indices, scopeAnchors }
}
