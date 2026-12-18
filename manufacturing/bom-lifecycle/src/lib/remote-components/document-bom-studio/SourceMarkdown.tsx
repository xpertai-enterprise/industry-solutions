import * as React from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { DocumentTextMatch } from '../../document-bom/document-search'

interface MarkdownNode {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, string>
  position?: { start: { offset?: number }; end: { offset?: number } }
  children?: MarkdownNode[]
}

/** Highlight text nodes using original Markdown offsets, without altering the source. */
export function sourceHighlights(content: string, matches: DocumentTextMatch[], active?: DocumentTextMatch, evidence?: { start: number; end: number }) {
  return () => (tree: MarkdownNode) => {
    const ranges = matches.length ? matches : evidence ? [{ ...evidence, segmentId: '' }] : []
    const visit = (parent: MarkdownNode) => {
      parent.children = parent.children?.flatMap((node) => {
        if (node.type !== 'text' || !node.value) { visit(node); return [node] }
        const start = node.position?.start.offset
        const end = node.position?.end.offset
        if (start === undefined || end === undefined) return [node]
        const relative = content.slice(start, end).indexOf(node.value)
        if (relative < 0) return [node]
        const offset = start + relative
        const pieces: MarkdownNode[] = []
        let cursor = 0
        for (const range of ranges) {
          const from = Math.max(cursor, range.start - offset, 0)
          const to = Math.min(node.value.length, range.end - offset)
          if (to <= from) continue
          if (from > cursor) pieces.push({ type: 'text', value: node.value.slice(cursor, from) })
          pieces.push({ type: 'element', tagName: 'mark', properties: evidence ? {
            'data-testid': 'source-evidence-highlight', className: 'rounded-sm bg-primary/20 text-foreground'
          } : {
            'data-document-search': 'true',
            'data-search-active': active?.segmentId === range.segmentId && active.start === range.start ? 'true' : 'false'
          }, children: [{ type: 'text', value: node.value.slice(from, to) }] })
          cursor = to
        }
        if (!pieces.length) return [node]
        if (cursor < node.value.length) pieces.push({ type: 'text', value: node.value.slice(cursor) })
        return pieces
      })
    }
    visit(tree)
  }
}

export function SourceMarkdown({ content, matches, active, evidence }: {
  content: string; matches: DocumentTextMatch[]; active?: DocumentTextMatch; evidence?: { start: number; end: number }
}) {
  const highlight = React.useMemo(() => sourceHighlights(content, matches, active, evidence), [content, matches, active, evidence])
  return <div className="min-w-0 break-words text-sm leading-7 [&_p]:my-3 [&_h1]:my-5 [&_h1]:text-2xl [&_h2]:my-4 [&_h2]:text-xl [&_h3]:my-3 [&_h3]:text-lg [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_code]:font-mono [&_th]:border [&_th]:bg-muted [&_th]:p-2 [&_td]:border [&_td]:p-2 [&_img]:max-w-full" data-testid="source-markdown">
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[highlight]} skipHtml components={{
      table: ({ children }) => <div className="my-4 overflow-x-auto"><table className="w-full border-collapse text-left">{children}</table></div>,
      a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">{children}</a>,
      img: ({ src, alt }) => <img src={src} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" className="my-3 h-auto rounded border" />
    }}>{content}</Markdown>
  </div>
}
