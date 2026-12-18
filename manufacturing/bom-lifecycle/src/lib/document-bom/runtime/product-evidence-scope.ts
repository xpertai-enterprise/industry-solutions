import { DomainRuleViolation } from '../../domain/errors'
import type { DocumentEvidence, DocumentProductInput } from './contracts'
import { sourceProductRows, type RowSource } from './product-source-rows'
import { matchClauseText, fullyMatchesClauseText } from './clause-text-match'

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const explicitProductLines = (text: string) => [...text.matchAll(/(?:第|序号|行号|项号|行|item|line)\s*(\d+)(?=\s*[项行号条:：,，。;；]|\b)/gi)].map(m => m[1])

/** Source authentication is separate; this checks which product the authenticated quote describes. */
export function assertProductEvidenceScope(input: DocumentProductInput, evidence: DocumentEvidence, source: RowSource) {
  delete evidence.clauseRecord
  delete evidence.rowAssociation
  const warn = (code: NonNullable<DocumentEvidence['rowAssociation']>['code']) => { evidence.rowAssociation = { policy: 'warn', code } }
  if (!input.sourceReferences.some(r => r.sourceId === evidence.sourceId && r.sourceRevision === evidence.sourceRevision)) throw new DomainRuleViolation('product_source_mismatch', 'This source revision is not assigned to the product')
  const scope = evidence.productScope
  if (!scope) { warn('scope_unspecified'); return }
  if (scope.kind === 'row') {
    const row = input.rawExtraction?.rows.find(r => r.rowId === scope.rowId)
    if (!row || row.sourceId !== evidence.sourceId || row.sourceRevision !== evidence.sourceRevision || row.chunkId !== evidence.chunkId) {
      const available = sourceProductRows(source).find(r => r.rowId === scope.rowId)
      if (available?.lineNo && available.lineNo !== input.lineNo) throw new DomainRuleViolation('evidence_outside_product_row', 'The selected row explicitly belongs to another product line; choose this product evidence.')
      warn('row_unlinked'); return
    }
    if (!sourceProductRows(source).some(r => r.rowId === row.rowId)) { warn('row_stale'); return }
    if (!row.quote.includes(evidence.quote) && !row.cells.some(c => c.inheritedFrom && c.quote.includes(evidence.quote) && source.chunks.some(ch => ch.id === row.chunkId && ch.text.slice(c.inheritedFrom!.start, c.inheritedFrom!.end) === c.inheritedFrom!.quote))) warn('quote_outside_row')
    return
  }
  const scopeChunk = source.chunks.find(c => c.id === scope.scopeChunkId)
  if (!scopeChunk) throw new DomainRuleViolation('product_scope_quote_invalid', 'Read an existing scope chunk from the same current source')
  const valueChunk = source.chunks.find(c => c.id === evidence.chunkId)
  if (!valueChunk) throw new DomainRuleViolation('source_evidence_mismatch', 'Read the value source again')
  const rows = sourceProductRows(source)
  if (scope.tableId && !input.rawExtraction?.rows.some(r => r.tableId === scope.tableId)) {
    if (input.rawExtraction?.rows.length) throw new DomainRuleViolation('product_clause_scope_unclear', 'The referenced table is outside this product applicability')
    warn('table_unlinked')
  }
  // Do not turn a table value into a global clause merely by citing an unrelated heading.
  let outsideRows = valueChunk.text
  for (const row of rows.filter(r => r.chunkId === evidence.chunkId).sort((a, b) => b.start - a.start)) outsideRows = outsideRows.slice(0, row.start) + outsideRows.slice(row.end)
  if (rows.some(r => r.chunkId === evidence.chunkId && fullyMatchesClauseText(r.quote, evidence.quote)) && !fullyMatchesClauseText(outsideRows, evidence.quote)) {
    throw new DomainRuleViolation('product_table_requires_row_scope', 'Table values require their product rowId; a clause scope cannot authorize another row')
  }
  let supported = false
  const mentionedLines = explicitProductLines(scope.scopeQuote)
  if (mentionedLines.length && !mentionedLines.includes(input.lineNo) && fullyMatchesClauseText(scopeChunk.text, scope.scopeQuote)) throw new DomainRuleViolation('product_clause_scope_unclear', 'Scope must identify this product, not an explicitly different product line')
  if (scope.applicability === 'all_products') {
    const explicit = /(全部|所有|各台|各产品|每台|本合同|本订单|all\s+(?:products|motors|items)|each\s+(?:product|motor))/i.test(scope.scopeQuote)
    const tableRows = rows.filter(r => r.tableId === scope.tableId && r.chunkId === scope.scopeChunkId)
    const scopeStart = scopeChunk.text.indexOf(scope.scopeQuote)
    const lastRowEnd = Math.max(0, ...tableRows.map(r => r.end))
    const tableRemark = Boolean(scope.tableId && input.rawExtraction?.rows.some(r => r.tableId === scope.tableId) && tableRows.length
      && /(?:备注|说明|notes?\s*[:：])/i.test(scope.scopeQuote) && scopeStart >= lastRowEnd && scopeStart - lastRowEnd < 2000
      && !rows.some(r => r.tableId !== scope.tableId && r.start >= lastRowEnd && r.start < scopeStart && r.chunkId === scope.scopeChunkId))
    supported = scope.scopeChunkId === evidence.chunkId && fullyMatchesClauseText(scope.scopeQuote, evidence.quote) && (explicit || tableRemark)
  } else {
    const matchesIdentity = (id: string | undefined) => Boolean(id && new RegExp(`(?:^|[^a-z0-9_-])${escape(norm(id))}(?=$|[^a-z0-9_-])`, 'i').test(norm(scope.scopeQuote)))
    const targetClause = input.noticeInformation?.changes.some(c => c.quote === scope.scopeQuote && c.quote.includes(c.target))
    const explicitLine = new RegExp(`(?:第|序号|行号|项号|行|item|line)\\s*${escape(input.lineNo)}(?:\\s*[项行号条:：,，。;；]|\\b)`, 'i')
    supported = matchesIdentity(input.equipmentTag) || matchesIdentity(input.specifiedBom?.itemNumber) || Boolean(targetClause) || explicitLine.test(scope.scopeQuote)
  }
  const value = matchClauseText(valueChunk.text, evidence.quote), scopeMatch = matchClauseText(scopeChunk.text, scope.scopeQuote)
  evidence.clauseRecord = { policy: 'record_only', value, scope: scopeMatch,
    scopeAssessment: supported && ['exact', 'keywords'].includes(scopeMatch.status) ? 'supported' : 'unverified' }
}

export function evidenceHasProductScope(input: DocumentProductInput, evidence: DocumentEvidence[], sources: RowSource[]) {
  return evidence.length > 0 && evidence.every(e => {
    const source = sources.find(s => s.id === e.sourceId && s.revision === e.sourceRevision)
    if (!source) return false
    try { assertProductEvidenceScope(input, e, source); return true } catch { return false }
  })
}
