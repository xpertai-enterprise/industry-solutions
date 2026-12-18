import { createHash } from 'node:crypto'
import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../domain/errors'
import { documentEvidenceSchema, type DocumentEvidence } from './contracts'
import { sourceProductRows } from './product-source-rows'
import type { ProductEvidenceSource } from './product-evidence'
import type { ProductRow } from './product-row-contracts'
import { explicitProductLines } from './product-evidence-scope'

/** Text stays in the frozen source; tool arguments carry only identifiers and scope decisions. */
export const evidenceRefInputSchema = z.object({
  refId: z.string().regex(/^[a-f0-9]{64}$/).describe('Copy refId from evidenceRefs; never construct an ID.'),
  scopeRefId: z.string().regex(/^[a-f0-9]{64}$/).optional().describe('Clause applicability evidence, if different from the value reference.'),
  applicability: z.enum(['product', 'all_products']).optional().describe('Required for clause references; omitted for row cells. A scope decision, not approval.')
}).strict()
export const visualEvidenceInputSchema = documentEvidenceSchema.omit({ visualReceiptId: true, clauseRecord: true, rowAssociation: true, location: true }).extend({
  visualAssetId: z.string().min(1).max(240)
}).strict()
export const agentEvidenceInputSchema = z.union([evidenceRefInputSchema, visualEvidenceInputSchema])
export type EvidenceRef = { refId: string; kind: 'row' | 'clause'; text: string; sourceId: string; chunkId: string; rowId?: string; column?: string[] }
type ResolvedRef = EvidenceRef & { evidence: DocumentEvidence }
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

function catalog(sources: ProductEvidenceSource[], rows?: ProductRow[]): ResolvedRef[] {
  const refs: ResolvedRef[] = []
  for (const source of sources) {
    if (!source.revision) continue
    // Always discover all rows, including other products, before producing clause references.
    const sourceRows = sourceProductRows(source)
    const allowedRows = rows ? sourceRows.filter(row => rows.some(r => r.rowId === row.rowId && r.sourceRevision === row.sourceRevision)) : sourceRows
    const add = (chunk: ProductEvidenceSource['chunks'][number], text: string, row?: typeof sourceRows[number], column?: string[]) => {
      const ref = evidenceRefFor(source, chunk, text, row, column)
      if (ref) refs.push(ref)
    }
    for (const chunk of source.chunks) {
      for (const row of allowedRows.filter(r => r.chunkId === chunk.id)) for (const cell of row.cells) add(chunk, cell.quote, row, cell.columnPath)
      // Remove table rows by offsets, not keyword replacement: identical values may occur elsewhere.
      const intervals = sourceRows.filter(r => r.chunkId === chunk.id).sort((a, b) => a.start - b.start)
      let offset = 0
      const outside: string[] = []
      for (const row of intervals) { outside.push(chunk.text.slice(offset, row.start)); offset = Math.max(offset, row.end) }
      outside.push(chunk.text.slice(offset))
      for (const section of outside) for (const line of section.split(/\r?\n/)) {
        // Keep original characters, including quotes/backslashes; never ask the model to escape them.
        for (let start = 0; start < line.length; start += 1800) add(chunk, line.slice(start, start + 1800))
      }
    }
  }
  return [...new Map(refs.map(ref => [ref.refId, ref])).values()]
}

export function evidenceRefs(sources: ProductEvidenceSource[], rows?: ProductRow[]): EvidenceRef[] {
  return catalog(sources, rows).map(({ evidence: _evidence, ...ref }) => ref)
}

/** Single construction point for catalog references; read views must reuse it so returned IDs stay resolvable at write time. */
export function evidenceRefFor(source: ProductEvidenceSource, chunk: ProductEvidenceSource['chunks'][number], text: string, row?: ProductRow, column?: string[]): ResolvedRef | null {
  const quote = text.trim()
  if (!quote || quote.length > (row ? 8000 : 2000)) return null
  const evidence: DocumentEvidence = { sourceId: source.id, sourceRevision: source.revision!, chunkId: chunk.id, quote, ...(chunk.page ? { page: chunk.page } : {}), ...(row ? { productScope: { kind: 'row', rowId: row.rowId } as const } : {}) }
  return { refId: hash([evidence, column ?? []]), kind: row ? 'row' : 'clause', text: quote, sourceId: source.id, chunkId: chunk.id, ...(row ? { rowId: row.rowId, column } : {}), evidence }
}

/** Clause references with short previews for model selection; the frozen text stays server-side and write-time resolution is unchanged. */
export function slimClauseRefs(source: ProductEvidenceSource, previewChars = 120, productLineNo?: string): Array<{ refId: string; chunkId: string; page?: number; preview: string }> {
  return catalog([source]).filter(ref => ref.kind === 'clause')
    .filter(ref => { const lines = explicitProductLines(ref.text); return !productLineNo || !lines.length || lines.includes(productLineNo) })
    // Table wrapper fragments carry no clause content; the model selects clauses, never tags.
    .filter(ref => ref.text.replace(/<[^>]*>/g, '').trim().length > 0)
    .map(({ chunkId, refId, text, evidence }) => ({ refId, chunkId, ...(evidence.page ? { page: evidence.page } : {}), preview: text.slice(0, previewChars) }))
}

export function resolveEvidenceRefs(inputs: unknown[], sources: ProductEvidenceSource[], rows?: ProductRow[]): DocumentEvidence[] {
  const available = new Map(catalog(sources, rows).map(ref => [ref.refId, ref]))
  return inputs.map(raw => {
    const input = evidenceRefInputSchema.parse(raw)
    const ref = available.get(input.refId)
    if (!ref) throw new DomainRuleViolation('evidence_ref_not_current', 'Evidence reference is not in this product/source revision. Read current evidenceRefs again.')
    if (ref.kind === 'row') {
      if (input.scopeRefId || input.applicability) throw new DomainRuleViolation('evidence_ref_scope_invalid', 'Row cells already have a product scope; omit clause scope parameters.')
      return ref.evidence
    }
    const scope = available.get(input.scopeRefId ?? input.refId)
    if (!input.applicability || !scope || scope.kind !== 'clause' || scope.sourceId !== ref.sourceId) throw new DomainRuleViolation('evidence_ref_scope_invalid', 'Clause references require applicability and a clause scope reference in the same source.')
    return { ...ref.evidence, productScope: { kind: 'clause', scopeChunkId: scope.chunkId, scopeQuote: scope.text, applicability: input.applicability,
      rationale: 'Agent 选择此原文引用作为适用范围；系统保留原文及匹配记录，仍须核对产品适用性。' } }
  })
}
