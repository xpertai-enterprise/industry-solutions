import { DomainRuleViolation } from './errors'
import type { AggregateStatus } from './types'

export interface QuotationState {
  id: string
  status: AggregateStatus
  totalAmount?: string
  changeSummary: string
  lockedAt?: Date
  lockedById?: string
}

export class QuotationAggregate {
  private constructor(private readonly state: QuotationState) {}

  static restore(state: QuotationState) {
    return new QuotationAggregate({ ...state })
  }

  get snapshot(): QuotationState {
    return { ...this.state }
  }

  lock(actorId: string | undefined, changeSummary: string, now = new Date()): void {
    if (this.state.status === 'locked') throw new DomainRuleViolation('quotation_already_locked', 'Quotation is already locked')
    if (!['draft', 'reviewing', 'validated'].includes(this.state.status)) throw new DomainRuleViolation('quotation_not_lockable', 'Quotation cannot be locked in its current state')
    if (!this.state.totalAmount) throw new DomainRuleViolation('quotation_total_missing', 'Quotation total amount is required before lock')
    this.state.status = 'locked'
    this.state.lockedAt = now
    this.state.lockedById = actorId
    this.state.changeSummary = changeSummary
  }
}
