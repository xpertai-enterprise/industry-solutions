import { Injectable } from '@nestjs/common'
import type { FlowSlaClass } from '../../domain/flow-template.registry'
import type { CaseOperationalStatus, OperationsSlaState } from './operations.types'
import { OperationsWorkCalendarService } from './work-calendar'

@Injectable()
export class OperationsSlaCalculatorService {
  constructor(private readonly calendar: OperationsWorkCalendarService) {}

  deadlines(readyAt: Date | undefined, slaClass: FlowSlaClass) {
    const budget = this.calendar.budget(slaClass)
    if (!readyAt || !budget) return {}
    return {
      responseDueAt: this.calendar.addWorkingMinutes(readyAt, budget.responseMinutes),
      completionDueAt: this.calendar.addWorkingMinutes(readyAt, budget.completionMinutes)
    }
  }

  state(input: {
    readyAt?: Date
    dueAt?: Date
    completedAt?: Date
    operationalStatus: CaseOperationalStatus
    now?: Date
    waitingExternal?: boolean
  }): OperationsSlaState {
    if (!input.dueAt) return 'not_applicable'
    if (input.completedAt) return input.completedAt <= input.dueAt ? 'stopped' : 'overdue'
    if (input.operationalStatus === 'paused' || input.operationalStatus === 'cancelled' || input.operationalStatus === 'archived' || input.waitingExternal) return 'stopped'
    const now = input.now ?? new Date()
    if (now > input.dueAt) return 'overdue'
    const remaining = this.calendar.workingMinutesBetween(now, input.dueAt)
    const total = input.readyAt ? Math.max(1, this.calendar.workingMinutesBetween(input.readyAt, input.dueAt)) : Number.POSITIVE_INFINITY
    return remaining <= 4 * 60 || remaining / total <= 0.2 ? 'due_soon' : 'on_track'
  }
}
