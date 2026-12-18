import { z } from 'zod/v3'
import { digest } from './source'
import { evidence } from './agent-contracts'
import type { ImportEvidence, ImportSource } from './contracts'
import { hasReadableEvidenceText, verifyEvidence } from './validation'

export function evidenceRef(sourceId: string, chunkId: string) {
  return `E${digest({ sourceId, chunkId }).slice(0, 16)}`
}
/** Ignore only whitespace presentation differences; return the original continuous source substring. */
export function originalQuote(text: string, quote: string): string | undefined {
  const escaped = quote.trim().split(/\s+/u).map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  return escaped ? text.match(new RegExp(escaped, 'u'))?.[0] : undefined
}
export function resolveAgentEvidence(input: z.infer<typeof evidence>, sources: ImportSource[]): ImportEvidence {
  if (!input.ref && !hasReadableEvidenceText(input.quote ?? '')) throw new Error('图片链接不是证据，请先读取 OCR 原文。')
  const passages = sources.flatMap(source => source.chunks.filter(chunk => source.readChunks.includes(chunk.id)).map(chunk => ({ source, chunk, ref: evidenceRef(source.id, chunk.id) })))
  const matches = passages.filter(p => input.ref ? p.ref === input.ref || p.chunk.id === input.ref : Boolean(originalQuote(p.chunk.text, input.quote ?? '')))
  if (matches.length !== 1) {
    const candidates = matches.length ? matches : passages.filter(p => Boolean(originalQuote(p.chunk.text, input.quote ?? '')))
    throw new Error(matches.length > 1
      ? `引用在多个片段出现，请指定 evidence.ref：${candidates.map(p => `${p.ref} (${p.source.name})`).join('、')}`
      : '没有找到已读取的证据片段，请重新 read_import_sources 并复制其 evidenceRef ；也可只提供 ref。')
  }
  const match = matches[0]
  if (!hasReadableEvidenceText(match.chunk.text)) throw new Error('该来源片段只有图片链接，请先完成 OCR。')
  // A passage reference establishes provenance. Agent prose is never stored as a verbatim quote.
  const exact = input.quote ? originalQuote(match.chunk.text, input.quote) : undefined
  const canonical = exact ?? match.chunk.text.slice(0, 8000)
  const result = { sourceId: match.source.id, chunkId: match.chunk.id, quote: canonical, rationale: '已读取来源片段' }
  verifyEvidence(result, sources)
  return result
}
export function deterministicRequestId(input: object) {
  const hash = digest(input)
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}
export function draftRef(id: string, revision: number) { return `${id}@${revision}` }
export function parseDraftRef(value: string) {
  const [id, revision, extra] = value.split('@')
  if (extra !== undefined || !/^\d+$/.test(revision ?? '')) throw new Error('请原样复制工具返回的 draft 引用，不要手工构造修订号。')
  return { draftId: z.string().uuid().parse(id), expectedRevision: z.number().int().positive().safe().parse(Number(revision)) }
}
