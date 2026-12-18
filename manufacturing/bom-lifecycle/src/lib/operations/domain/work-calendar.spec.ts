import { OperationsSlaCalculatorService } from './sla-calculator.service'
import { OperationsWorkCalendarService } from './work-calendar'

describe('OperationsWorkCalendarService', () => {
  const calendar = new OperationsWorkCalendarService()

  it('skips the lunch break when adding working minutes', () => {
    expect(calendar.addWorkingMinutes(new Date('2026-08-27T11:00:00+08:00'), 120).toISOString())
      .toBe(new Date('2026-08-27T14:00:00+08:00').toISOString())
  })

  it('honors a published makeup workday', () => {
    expect(calendar.addWorkingMinutes(new Date('2026-05-08T17:00:00+08:00'), 120).toISOString())
      .toBe(new Date('2026-05-09T10:00:00+08:00').toISOString())
  })

  it('skips the governed National Day holiday window', () => {
    expect(calendar.addWorkingMinutes(new Date('2026-10-01T09:00:00+08:00'), 60).toISOString())
      .toBe(new Date('2026-10-08T10:00:00+08:00').toISOString())
  })

  it('counts only working minutes across lunch and weekends', () => {
    expect(calendar.workingMinutesBetween(
      new Date('2026-08-28T11:00:00+08:00'),
      new Date('2026-08-31T10:00:00+08:00')
    )).toBe(420)
  })
})

describe('OperationsSlaCalculatorService', () => {
  const calendar = new OperationsWorkCalendarService()
  const sla = new OperationsSlaCalculatorService(calendar)

  it('uses four working hours for response and the configured class budget for completion', () => {
    const readyAt = new Date('2026-08-27T09:00:00+08:00')
    expect(sla.deadlines(readyAt, 'standard')).toEqual({
      responseDueAt: new Date('2026-08-27T14:00:00+08:00'),
      completionDueAt: new Date('2026-08-27T18:00:00+08:00')
    })
    expect(sla.deadlines(readyAt, 'extended').completionDueAt).toEqual(new Date('2026-08-28T18:00:00+08:00'))
  })

  it('marks 80 percent consumption, pauses and overdue completion deterministically', () => {
    const readyAt = new Date('2026-08-27T09:00:00+08:00')
    const dueAt = new Date('2026-08-28T09:00:00+08:00')
    expect(sla.state({ readyAt, dueAt, operationalStatus: 'active', now: new Date('2026-08-27T16:30:00+08:00') })).toBe('due_soon')
    expect(sla.state({ readyAt, dueAt, operationalStatus: 'paused', now: new Date('2026-08-31T09:00:00+08:00') })).toBe('stopped')
    expect(sla.state({ readyAt, dueAt, completedAt: new Date('2026-08-28T10:00:00+08:00'), operationalStatus: 'active' })).toBe('overdue')
  })
})
