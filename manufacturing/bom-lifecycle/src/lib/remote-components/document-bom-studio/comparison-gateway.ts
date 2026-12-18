import type { ComparisonQuery } from '../../document-bom/comparison-contracts'

export function comparisonRequest(query: ComparisonQuery, table: string, page = 1, candidateId?: string) {
  return { selectionId: query.caseId, page, parameters: { table, productLineId: query.productLineId, mode: query.mode,
    ...(query.searchId ? { searchId: query.searchId } : {}), ...(candidateId ? { candidateId } : {}) } }
}
