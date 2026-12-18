import type { DrawingExtractionRun } from './drawing-material.entities'

const HUMAN_CLASSIFICATION_OVERRIDE_PREFIX = '[human_classification_override] '
const MODEL_CLASSIFICATION_EVIDENCE_PREFIX = '\n[model_classification_evidence] '

type ClassificationOverrideState = Pick<
  DrawingExtractionRun,
  'categoryCode' | 'classificationEvidenceText'
>

export function buildHumanClassificationOverrideEvidence(comment: string): string {
  return `${HUMAN_CLASSIFICATION_OVERRIDE_PREFIX}${comment.trim()}`
}

export function appendModelClassificationEvidence(
  existingEvidence: string | undefined,
  modelEvidence: string
): string {
  const overrideComment = readHumanClassificationOverrideComment(existingEvidence)
  if (!overrideComment) return modelEvidence.trim()
  const normalizedModelEvidence = modelEvidence.trim()
  return normalizedModelEvidence
    ? `${buildHumanClassificationOverrideEvidence(overrideComment)}${MODEL_CLASSIFICATION_EVIDENCE_PREFIX}${normalizedModelEvidence}`
    : buildHumanClassificationOverrideEvidence(overrideComment)
}

export function isHumanClassificationOverride(
  run: ClassificationOverrideState
): boolean {
  return Boolean(
    run.categoryCode &&
      run.classificationEvidenceText?.startsWith(HUMAN_CLASSIFICATION_OVERRIDE_PREFIX)
  )
}

export function readHumanClassificationOverrideComment(
  evidence: string | undefined
): string | undefined {
  if (!evidence?.startsWith(HUMAN_CLASSIFICATION_OVERRIDE_PREFIX)) return undefined
  const body = evidence.slice(HUMAN_CLASSIFICATION_OVERRIDE_PREFIX.length)
  const separator = body.indexOf(MODEL_CLASSIFICATION_EVIDENCE_PREFIX)
  const comment = (separator >= 0 ? body.slice(0, separator) : body).trim()
  return comment || undefined
}

export function readModelClassificationEvidence(
  evidence: string | undefined
): string | undefined {
  if (!evidence) return undefined
  if (!evidence.startsWith(HUMAN_CLASSIFICATION_OVERRIDE_PREFIX)) return evidence.trim() || undefined
  const separator = evidence.indexOf(MODEL_CLASSIFICATION_EVIDENCE_PREFIX)
  if (separator < 0) return undefined
  const modelEvidence = evidence.slice(separator + MODEL_CLASSIFICATION_EVIDENCE_PREFIX.length).trim()
  return modelEvidence || undefined
}
