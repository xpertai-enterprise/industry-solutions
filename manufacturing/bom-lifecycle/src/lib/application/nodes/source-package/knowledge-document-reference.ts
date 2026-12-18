import type { I18nObject } from '@xpert-ai/contracts'
import type { KnowledgebaseDocumentRecord } from '@xpert-ai/plugin-sdk'

export type SourceProcessingStatus = 'registered' | 'processing' | 'recognized' | 'failed'

export interface KnowledgeDocumentReference {
  knowledgebaseId: string
  knowledgeDocumentId: string
  name: string
  platformStatus?: string
  status: SourceProcessingStatus
  processingProgress?: number
  processMessage?: string
  processorType?: string
  snapshotRevision?: string
  chunkCount?: number
  contentHash?: string
  recognitionProvider?: string
  processorLabel?: I18nObject
}

/**
 * Converts the platform KnowledgeDocument record into the bounded projection owned by this module.
 * File locations and provider-native OCR payloads deliberately never cross this boundary.
 */
export function toKnowledgeDocumentReference(
  document: KnowledgebaseDocumentRecord,
  requestedKnowledgebaseId?: string
): KnowledgeDocumentReference {
  const knowledgebaseId = cleanString(document.knowledgebaseId) ?? cleanString(requestedKnowledgebaseId)
  if (!knowledgebaseId) throw new Error('KnowledgeDocument does not expose a knowledgebaseId')
  const platformStatus = cleanString(document.status)?.toLowerCase()
  const transformSnapshot = objectValue(document.metadata?.['transformSnapshot'])
  const analysisSnapshot = objectValue(document.metadata?.['analysisSnapshot'])
  const processorType = firstString(
    document.processorType,
    document.metadata?.['processorType'],
    document.metadata?.['processorProvider'],
    document.metadata?.['processor_provider'],
    document.metadata?.['transformerProvider'],
    document.metadata?.['converterProvider'],
    transformSnapshot ? Reflect.get(transformSnapshot, 'provider') : undefined
  )
  const recognitionProvider = firstString(
    document.metadata?.['recognitionProvider'],
    document.metadata?.['ocrProvider'],
    processorType
  )
  const snapshotRevision = firstString(
    document.metadata?.['snapshotRevision'],
    document.metadata?.['transformFingerprint'],
    transformSnapshot ? Reflect.get(transformSnapshot, 'transformFingerprint') : undefined,
    analysisSnapshot ? Reflect.get(analysisSnapshot, 'transformFingerprint') : undefined
  )
  const chunkCount = firstInteger(
    document.chunkNum,
    document.metadata?.['chunkCount'],
    transformSnapshot ? Reflect.get(transformSnapshot, 'chunkCount') : undefined
  )
  const contentHash = firstString(
    document.contentHash,
    document.sourceHash,
    document.metadata?.['contentHash'],
    document.metadata?.['sourceHash']
  )
  return {
    knowledgebaseId,
    knowledgeDocumentId: document.id,
    name: cleanString(document.name) ?? document.id,
    platformStatus,
    status: mapPlatformStatus(platformStatus),
    processingProgress: boundedProgress(document.progress),
    processMessage: cleanString(document.processMsg)?.slice(0, 500),
    processorType: processorType?.slice(0, 120),
    processorLabel: document.processorLabel ?? undefined,
    snapshotRevision: snapshotRevision?.slice(0, 200),
    chunkCount,
    contentHash: contentHash?.slice(0, 200),
    recognitionProvider: recognitionProvider?.slice(0, 120)
  }
}

export function mapPlatformStatus(status?: string): SourceProcessingStatus {
  if (status === 'finish') return 'recognized'
  if (status === 'error' || status === 'cancel') return 'failed'
  if (status && ['waiting', 'validate', 'running', 'transformed', 'splitted', 'understood', 'embedding'].includes(status)) {
    return 'processing'
  }
  return 'registered'
}

function objectValue(value: unknown): object | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    const normalized = cleanString(value)
    if (normalized) return normalized
  }
  return undefined
}

function firstInteger(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value
  }
  return undefined
}

function boundedProgress(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined
}
