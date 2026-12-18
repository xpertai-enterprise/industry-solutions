import type { DocumentActor, DocumentMutation, DocumentMutationReceipt } from './contracts'
import type { ReferenceMatchStatus } from './reference-match-recovery.service'

interface FeatureConfirmationCommands {
  confirmFeatures(actor: DocumentActor, input: DocumentMutation): Promise<DocumentMutationReceipt>
}
interface ReferenceMatchCommands {
  matchConfirmed(actor: DocumentActor, receipt: DocumentMutationReceipt): Promise<DocumentMutationReceipt>
  status(actor: DocumentActor, caseId: string, productLineId: string): Promise<ReferenceMatchStatus>
}

/** Confirmation is its own durable human decision; matching cannot roll it back. */
export async function confirmFeaturesAndMatch(products: FeatureConfirmationCommands, engineering: ReferenceMatchCommands,
  actor: DocumentActor, input: DocumentMutation) {
  const receipt = await products.confirmFeatures(actor, input)
  if (!receipt.artifactId) return { ...receipt, candidateStatus: 'failed' as const, candidateMessage: 'Confirmed feature version is missing' }
  try {
    const candidates = await engineering.matchConfirmed(actor, receipt)
    return { ...receipt, revision: candidates.revision, caseRevision: candidates.caseRevision,
      candidateStatus: 'ready' as const, candidateArtifactId: candidates.artifactId }
  } catch (error) {
    const current = await engineering.status(actor, receipt.caseId, receipt.productLineId!).catch(() => undefined)
    if (current && current.featuresId === receipt.artifactId && current.status !== 'idle') return {
      ...receipt, candidateStatus: current.status, candidateArtifactId: current.candidateArtifactId, candidateMessage: current.message
    }
    return { ...receipt, candidateStatus: 'unknown' as const,
      candidateMessage: error instanceof Error ? error.message : 'Reference matching status is unavailable; confirmed features are preserved' }
  }
}
