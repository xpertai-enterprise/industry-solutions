import * as React from 'react'
import type { DocumentTextMatch } from '../../document-bom/document-search'

export function SearchText({ content, matches, active, evidence }: { content: string; matches: DocumentTextMatch[]; active?: DocumentTextMatch; evidence?: { start: number; end: number } }) {
  const ranges = matches.length ? matches : evidence ? [{ ...evidence, segmentId: '' }] : []
  const pieces: React.ReactNode[] = []; let end = 0
  ranges.forEach((match, index) => {
    pieces.push(content.slice(end, match.start))
    pieces.push(<mark key={index} data-document-search={evidence ? undefined : 'true'} data-search-active={!evidence && active?.segmentId === match.segmentId && active.start === match.start ? 'true' : undefined} data-testid={evidence ? 'source-evidence-highlight' : undefined} className={evidence ? 'rounded-sm bg-primary/20 px-0.5 font-medium text-foreground ring-1 ring-primary/30' : undefined}>{content.slice(match.start, match.end)}</mark>)
    end = match.end
  })
  pieces.push(content.slice(end))
  return <>{pieces}</>
}
