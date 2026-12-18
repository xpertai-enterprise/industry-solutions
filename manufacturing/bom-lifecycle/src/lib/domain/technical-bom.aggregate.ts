import { DomainRuleViolation } from './errors'
import { assertNoErrors, validateTechnicalBom } from './policies'
import type { AggregateStatus, MaterialRequestFact, TechnicalBomLineFact, ValidationIssue } from './types'

export interface TechnicalBomState {
  id: string
  status: AggregateStatus
  changeSummary: string
  validationIssues: ValidationIssue[]
  lockedAt?: Date
  lockedById?: string
}

export class TechnicalBomAggregate {
  private constructor(private readonly state: TechnicalBomState) {}

  static restore(state: TechnicalBomState) {
    return new TechnicalBomAggregate({ ...state, validationIssues: [...state.validationIssues] })
  }

  get snapshot(): TechnicalBomState {
    return { ...this.state, validationIssues: [...this.state.validationIssues] }
  }

  assertEditable(): void {
    if (!['draft', 'reviewing', 'validated'].includes(this.state.status)) {
      throw new DomainRuleViolation('technical_bom_not_editable', 'Technical BOM is locked or superseded')
    }
  }

  validate(lines: TechnicalBomLineFact[], requests: MaterialRequestFact[], changeSummary: string): ValidationIssue[] {
    this.assertEditable()
    const issues = validateTechnicalBom(lines, requests)
    this.state.validationIssues = issues
    this.state.status = issues.some((issue) => issue.severity === 'error') ? 'reviewing' : 'validated'
    this.state.changeSummary = changeSummary
    return issues
  }

  lock(lines: TechnicalBomLineFact[], requests: MaterialRequestFact[], actorId: string | undefined, changeSummary: string, now = new Date()): void {
    const issues = this.validate(lines, requests, changeSummary)
    assertNoErrors(issues, 'technical_bom_validation_failed')
    this.state.status = 'locked'
    this.state.lockedAt = now
    this.state.lockedById = actorId
  }
}
