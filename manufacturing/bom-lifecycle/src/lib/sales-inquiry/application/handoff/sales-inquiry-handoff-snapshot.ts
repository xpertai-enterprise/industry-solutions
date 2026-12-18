import type { EvidenceReference, JsonObject, JsonValue } from '../../../domain/types'

interface HandoffCaseInput {
  id: string
  caseNo: string
  revision: number
  customerCode?: string
  productFamily?: string
}

interface HandoffInquiryInput {
  revision: number
  parameterCatalogVersion: string
  applicationScenario: string
  quantity: number
  requestedDeliveryDate?: string
  notes?: string
}

interface HandoffClassificationInput {
  revision: number
  productRoute: string
  driveType: string
  confidence: number
  reason: string
  factsHash: string
}

interface HandoffParameterInput {
  parameterKey: string
  rawValue: JsonValue
  normalizedValue: JsonValue
  unit?: string
  source: string
  confirmed: boolean
  evidence: EvidenceReference[]
}

interface HandoffDeviationInput {
  deviationKey: string
  title: string
  severity: string
  demandValue?: JsonValue
  referenceValue?: JsonValue
  disposition: string
  status: string
  reviewedAt?: Date | string
}

interface HandoffCandidateInput {
  pbomRootId: string
  pbomItemNumber: string
  pbomName: string
  pbomVersion: string
  pbomContentHash: string
  score: number
  matchedCount: number
  mismatchCount: number
  missingCount: number
  differences: JsonObject[]
  selectionJustification?: string
}

interface HandoffAgreementInput {
  id: string
  revision: number
  status: string
  content: JsonObject
  renderedText: string
  contentHash: string
  approvedAt?: Date | string
}

interface HandoffSourceInput {
  sourceType: string
  name: string
  fileId?: string
  contentHash?: string
  status: string
  snapshotRevision?: string
  chunkCount?: number
  knowledgebaseId?: string
  knowledgeDocumentId?: string
}

export interface SalesInquiryBomHandoffSnapshotInput {
  caseEntity: HandoffCaseInput
  inquiry: HandoffInquiryInput
  classification: HandoffClassificationInput
  parameters: HandoffParameterInput[]
  deviations: HandoffDeviationInput[]
  candidate: HandoffCandidateInput
  agreement: HandoffAgreementInput
  sources: HandoffSourceInput[]
}

export function buildSalesInquiryBomHandoffSnapshot(
  input: SalesInquiryBomHandoffSnapshotInput
): JsonObject {
  const { caseEntity, inquiry, classification, parameters, deviations, candidate, agreement, sources } = input
  return {
    sourceCaseId: caseEntity.id,
    sourceCaseNo: caseEntity.caseNo,
    sourceCaseRevision: caseEntity.revision,
    inquiryRevision: inquiry.revision,
    parameterCatalogVersion: inquiry.parameterCatalogVersion,
    customerCode: caseEntity.customerCode ?? '',
    productFamily: caseEntity.productFamily ?? '',
    applicationScenario: inquiry.applicationScenario,
    quantity: inquiry.quantity,
    requestedDeliveryDate: inquiry.requestedDeliveryDate ?? null,
    notes: inquiry.notes ?? '',
    classification: {
      revision: classification.revision,
      productRoute: classification.productRoute,
      driveType: classification.driveType,
      confidence: classification.confidence,
      reason: classification.reason,
      factsHash: classification.factsHash
    },
    parameters: parameters.map((parameter) => ({
      key: parameter.parameterKey,
      rawValue: parameter.rawValue,
      value: parameter.normalizedValue,
      unit: parameter.unit ?? '',
      source: parameter.source,
      confirmed: parameter.confirmed,
      evidence: parameter.evidence.map(evidenceReferenceToJson)
    })),
    deviations: deviations.map((deviation) => ({
      key: deviation.deviationKey,
      title: deviation.title,
      severity: deviation.severity,
      demandValue: deviation.demandValue ?? null,
      referenceValue: deviation.referenceValue ?? null,
      disposition: deviation.disposition,
      status: deviation.status,
      reviewedAt: toIsoString(deviation.reviewedAt)
    })),
    referencePbom: {
      rootId: candidate.pbomRootId,
      itemNumber: candidate.pbomItemNumber,
      name: candidate.pbomName,
      version: candidate.pbomVersion,
      contentHash: candidate.pbomContentHash,
      score: candidate.score,
      matchedCount: candidate.matchedCount,
      mismatchCount: candidate.mismatchCount,
      missingCount: candidate.missingCount,
      differences: candidate.differences,
      selectionJustification: candidate.selectionJustification ?? ''
    },
    agreement: {
      id: agreement.id,
      revision: agreement.revision,
      status: agreement.status,
      content: agreement.content,
      renderedText: agreement.renderedText,
      contentHash: agreement.contentHash,
      approvedAt: toIsoString(agreement.approvedAt)
    },
    sources: sources.map((source) => ({
      sourceType: source.sourceType,
      name: source.name,
      fileId: source.fileId ?? null,
      contentHash: source.contentHash ?? null,
      status: source.status,
      snapshotRevision: source.snapshotRevision ?? null,
      chunkCount: source.chunkCount ?? null,
      knowledgebaseId: source.knowledgebaseId ?? null,
      knowledgeDocumentId: source.knowledgeDocumentId ?? null
    }))
  }
}

function toIsoString(value?: Date | string): string | null {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : value
}

function evidenceReferenceToJson(evidence: EvidenceReference): JsonObject {
  return {
    sourceDocumentId: evidence.sourceDocumentId ?? null,
    knowledgebaseId: evidence.knowledgebaseId ?? null,
    knowledgeDocumentId: evidence.knowledgeDocumentId ?? null,
    chunkId: evidence.chunkId ?? null,
    sourceBlockIds: evidence.sourceBlockIds ?? [],
    snapshotRevision: evidence.snapshotRevision ?? null,
    textHash: evidence.textHash ?? null,
    sourceType: evidence.sourceType,
    page: evidence.page ?? null,
    evidenceText: evidence.evidenceText,
    locator: evidence.locator ?? null,
    recognitionConfidence: evidence.recognitionConfidence ?? null,
    agentContext: evidence.agentContext
      ? {
          xpertId: evidence.agentContext.xpertId ?? null,
          agentKey: evidence.agentContext.agentKey ?? null,
          conversationId: evidence.agentContext.conversationId ?? null,
          threadId: evidence.agentContext.threadId ?? null,
          executionId: evidence.agentContext.executionId ?? null,
          rootExecutionId: evidence.agentContext.rootExecutionId ?? null,
          taskId: evidence.agentContext.taskId ?? null,
          toolCallId: evidence.agentContext.toolCallId ?? null,
          toolName: evidence.agentContext.toolName
        }
      : null
  }
}
