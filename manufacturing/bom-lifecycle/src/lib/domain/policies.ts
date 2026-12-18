import { DomainRuleViolation } from './errors'
import type {
  ConfidenceBand,
  LifecycleStage,
  MaterialRequestFact,
  RequirementFact,
  TechnicalBomLineFact,
  ValidationIssue
} from './types'

/**
 * LifecycleStage remains a compatibility checkpoint for receipts and legacy
 * clients. Template nodes and artifact gates now own route legality.
 */
export function assertStageTransition(_current: LifecycleStage, _next: LifecycleStage): void {
  // Intentionally no global transition graph. See FlowTemplateRegistry.
}

export function classifyConfidence(confidence: number | undefined, riskLevel: RequirementFact['riskLevel']): ConfidenceBand {
  if (riskLevel === 'critical' || riskLevel === 'high') return 'low'
  if (confidence === undefined || confidence < 0.7) return 'low'
  if (confidence < 0.9) return 'medium'
  return 'high'
}

export function validateRequirementBaseline(items: RequirementFact[]): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!items.length) {
    issues.push({ code: 'baseline_empty', severity: 'error', message: 'Requirement baseline has no facts' })
    return issues
  }
  for (const item of items) {
    if (item.status === 'conflict') {
      issues.push({
        code: 'requirement_conflict',
        severity: 'error',
        target: item.id ?? item.requirementKey,
        message: `Requirement '${item.requirementKey}' has conflicting values`
      })
    }
    if ((item.riskLevel === 'critical' || item.riskLevel === 'high') && item.status === 'confirmed' && !item.evidence.length) {
      issues.push({
        code: 'critical_requirement_without_evidence',
        severity: 'error',
        target: item.id ?? item.requirementKey,
        message: `High-risk requirement '${item.requirementKey}' has no evidence`
      })
    }
    if (item.status === 'confirmed' && item.confidenceBand === 'low' && item.evidence.every((evidence) => evidence.sourceType !== 'human')) {
      issues.push({
        code: 'low_confidence_requirement_unreviewed',
        severity: 'error',
        target: item.id ?? item.requirementKey,
        message: `Low-confidence requirement '${item.requirementKey}' needs human evidence`
      })
    }
  }
  return issues
}

export function validateTechnicalBom(
  lines: TechnicalBomLineFact[],
  materialRequests: MaterialRequestFact[]
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const activeLines = lines.filter((line) => line.status === 'active')
  const lineKeys = new Set(activeLines.map((line) => line.lineKey))
  const requestKeys = new Set(materialRequests.map((request) => request.placeholderKey))
  if (!activeLines.length) {
    issues.push({ code: 'technical_bom_empty', severity: 'error', message: 'Technical BOM has no active lines' })
  }
  for (const line of activeLines) {
    if (line.level < 0 || !Number.isInteger(line.level)) {
      issues.push({ code: 'invalid_level', severity: 'error', target: line.lineKey, message: 'BOM line level must be a non-negative integer' })
    }
    if (line.parentLineKey && !lineKeys.has(line.parentLineKey)) {
      issues.push({ code: 'missing_parent', severity: 'error', target: line.lineKey, message: `BOM line '${line.lineKey}' references a missing parent` })
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      issues.push({ code: 'invalid_quantity', severity: 'error', target: line.lineKey, message: `BOM line '${line.lineKey}' must have a positive quantity` })
    }
    if (line.materialReferenceStatus === 'formal' && !line.materialNo?.trim()) {
      issues.push({ code: 'missing_material_number', severity: 'error', target: line.lineKey, message: `Formal BOM line '${line.lineKey}' has no material number` })
    }
    if (line.materialReferenceStatus === 'placeholder' && !requestKeys.has(line.lineKey)) {
      issues.push({ code: 'material_request_missing', severity: 'error', target: line.lineKey, message: `Placeholder BOM line '${line.lineKey}' has no governed material request` })
    }
  }
  for (const request of materialRequests.filter((item) => item.status !== 'coded' && item.status !== 'cancelled')) {
    issues.push({
      code: 'material_request_open',
      severity: 'error',
      target: request.id ?? request.placeholderKey,
      message: `Material request '${request.placeholderKey}' is not resolved`
    })
  }
  return issues
}

export function assertNoErrors(issues: ValidationIssue[], code: string): void {
  const errors = issues.filter((issue) => issue.severity === 'error')
  if (errors.length) {
    throw new DomainRuleViolation(code, errors.map((issue) => issue.message).join('; '), errors.flatMap((issue) => issue.target ? [issue.target] : []))
  }
}
