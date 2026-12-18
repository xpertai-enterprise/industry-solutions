import { findDocumentMatches } from '../../document-bom/document-search'
import { locatePreviewQuote } from '../../document-bom/original-evidence'

/** Highlight across Word runs / PDF text spans without changing the rendered content. */
export function readPreviewText(host: HTMLElement) {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.parentElement?.closest('style, script, .original-sheet th') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  })
  let content = ''; let node = walker.nextNode()
  while (node) { content += node.textContent ?? ''; node = walker.nextNode() }
  return content
}
export function highlightOriginalQuote(host: HTMLElement, quote: string, search?: { query: string; index: number }) {
  host.querySelectorAll('mark[data-original-evidence], mark[data-document-search]').forEach((mark) => mark.replaceWith(...mark.childNodes))
  host.normalize()
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.parentElement?.closest('style, script, .original-sheet th') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  })
  const nodes: Array<{ node: Text; start: number; end: number }> = []
  let content = ''; let node = walker.nextNode()
  while (node) { const value = node.textContent ?? ''; nodes.push({ node: node as Text, start: content.length, end: content.length + value.length }); content += value; node = walker.nextNode() }
  const searching = Boolean(search?.query)
  const evidence = searching ? undefined : locatePreviewQuote(content, quote)
  const matches = searching ? findDocumentMatches([{ id: 'content', text: content }], search!.query) : evidence!.matches
  for (const match of [...matches].reverse()) {
    for (const item of nodes.filter((item) => item.end > match.start && item.start < match.end).reverse()) {
      const range = document.createRange()
      range.setStart(item.node, Math.max(0, match.start - item.start))
      range.setEnd(item.node, Math.min(item.node.length, match.end - item.start))
      const mark = document.createElement('mark'); if (searching) { mark.dataset['documentSearch'] = 'true'; mark.dataset['searchActive'] = String(matches.indexOf(match) === search!.index) } else mark.dataset['originalEvidence'] = 'true'
      range.surroundContents(mark)
    }
  }
  return { count: matches.length, complete: evidence?.complete ?? false, element: host.querySelector<HTMLElement>(searching ? 'mark[data-search-active="true"]' : 'mark[data-original-evidence]') }
}

export function scrollToEvidence(container: HTMLElement, element?: HTMLElement | null) {
  if (!element) return
  const rect = element.getBoundingClientRect(); const outer = container.getBoundingClientRect()
  container.scrollTo({ top: container.scrollTop + rect.top - outer.top - container.clientHeight / 3, left: Math.max(0, container.scrollLeft + rect.left - outer.left - container.clientWidth / 3), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
