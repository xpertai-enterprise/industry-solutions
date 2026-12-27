import { erpEvidenceRefSchema, type ErpEvidenceRef } from './evidence-ref.js'

export function hasEvidenceIntegrity(evidence: ErpEvidenceRef): boolean {
  return evidence.contentHash !== undefined || evidence.sourceRevision !== undefined
}

export function parseErpEvidenceRef(input: unknown): ErpEvidenceRef {
  return erpEvidenceRefSchema.parse(input)
}
