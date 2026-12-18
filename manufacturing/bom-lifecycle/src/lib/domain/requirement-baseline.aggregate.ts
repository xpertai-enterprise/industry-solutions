import { DomainRuleViolation } from './errors'
import { assertNoErrors, validateRequirementBaseline } from './policies'
import type { AggregateStatus, RequirementFact, ValidationIssue } from './types'

export interface RequirementBaselineState {
  id: string
  status: AggregateStatus
  revision: number
  changeSummary: string
  lockedAt?: Date
  lockedById?: string
}

export class RequirementBaselineAggregate {
  private constructor(private readonly state: RequirementBaselineState) {}

  static restore(state: RequirementBaselineState) {
    return new RequirementBaselineAggregate({ ...state })
  }

  get snapshot(): RequirementBaselineState {
    return { ...this.state }
  }

  assertEditable(): void {
    if (this.state.status !== 'draft') throw new DomainRuleViolation('baseline_not_editable', 'Requirement baseline is not a draft')
  }

  validate(items: RequirementFact[]): ValidationIssue[] {
    this.assertEditable()
    return validateRequirementBaseline(items)
  }

  lock(items: RequirementFact[], actorId: string | undefined, changeSummary: string, now = new Date()): void {
    const issues = this.validate(items)
    assertNoErrors(issues, 'baseline_validation_failed')
    this.state.status = 'locked'
    this.state.lockedAt = now
    this.state.lockedById = actorId
    this.state.changeSummary = changeSummary
  }
}
