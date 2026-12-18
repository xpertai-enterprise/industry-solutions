import { Injectable } from '@nestjs/common'
import type { FlowSlaClass } from '../../domain/flow-template.registry'

export const CN_STANDARD_WORK_CALENDAR_KEY = 'cn-standard-work-calendar@1'
export const OPERATIONS_SLA_POLICY_KEY = 'bom-lifecycle-operations-sla@1'

/**
 * 2026 dates follow 国办发明电〔2025〕7号. The finite horizon is
 * intentional: operations surfaces raise an alert before policy coverage ends.
 */
const HOLIDAYS_2026 = new Set([
  '2026-01-01', '2026-01-02', '2026-01-03',
  '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-21', '2026-02-22', '2026-02-23',
  '2026-04-04', '2026-04-05', '2026-04-06',
  '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05',
  '2026-06-19', '2026-06-20', '2026-06-21',
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07'
])
const MAKEUP_WORKDAYS_2026 = new Set(['2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10'])
const OFFSET_MS = 8 * 60 * 60 * 1000
const WORK_SEGMENTS = [[9 * 60, 12 * 60], [13 * 60, 18 * 60]] as const

export interface SlaBudget {
  responseMinutes: number
  completionMinutes: number
}

@Injectable()
export class OperationsWorkCalendarService {
  readonly calendarKey = CN_STANDARD_WORK_CALENDAR_KEY
  readonly slaPolicyKey = OPERATIONS_SLA_POLICY_KEY
  readonly timezone = 'Asia/Shanghai'
  readonly coverageThrough = '2026-12-31'

  budget(slaClass: FlowSlaClass): SlaBudget | undefined {
    if (slaClass === 'none') return undefined
    return {
      responseMinutes: 4 * 60,
      completionMinutes: slaClass === 'extended' ? 2 * 8 * 60 : 8 * 60
    }
  }

  addWorkingMinutes(start: Date, minutes: number): Date {
    if (minutes <= 0) return new Date(start)
    let cursor = new Date(start)
    let remaining = minutes
    let guard = 0
    while (remaining > 0 && guard++ < 800) {
      const local = localParts(cursor)
      const day = local.date
      if (!this.isWorkingDay(day, local.dayOfWeek)) {
        cursor = localDate(day, 24 * 60 + WORK_SEGMENTS[0][0])
        continue
      }
      const currentMinute = local.hour * 60 + local.minute + local.second / 60
      const segment = WORK_SEGMENTS.find(([, end]) => currentMinute < end)
      if (!segment) {
        cursor = localDate(day, 24 * 60 + WORK_SEGMENTS[0][0])
        continue
      }
      const effectiveMinute = Math.max(currentMinute, segment[0])
      if (effectiveMinute !== currentMinute) cursor = localDate(day, effectiveMinute)
      const available = segment[1] - effectiveMinute
      if (remaining <= available) return new Date(cursor.getTime() + remaining * 60_000)
      remaining -= Math.max(0, available)
      const next = WORK_SEGMENTS.find(([startMinute]) => startMinute > segment[0])
      cursor = next ? localDate(day, next[0]) : localDate(day, 24 * 60 + WORK_SEGMENTS[0][0])
    }
    if (remaining > 0) throw new Error('operations_sla_policy_missing')
    return cursor
  }

  workingMinutesBetween(start: Date, end: Date): number {
    if (end <= start) return 0
    let cursor = new Date(start)
    let minutes = 0
    let guard = 0
    while (cursor < end && guard++ < 800) {
      const local = localParts(cursor)
      const day = local.date
      if (!this.isWorkingDay(day, local.dayOfWeek)) {
        cursor = localDate(day, 24 * 60 + WORK_SEGMENTS[0][0])
        continue
      }
      const currentMinute = local.hour * 60 + local.minute + local.second / 60
      const segment = WORK_SEGMENTS.find(([, segmentEnd]) => currentMinute < segmentEnd)
      if (!segment) {
        cursor = localDate(day, 24 * 60 + WORK_SEGMENTS[0][0])
        continue
      }
      const effectiveMinute = Math.max(currentMinute, segment[0])
      const segmentStart = localDate(day, effectiveMinute)
      const segmentEnd = localDate(day, segment[1])
      const boundedEnd = segmentEnd < end ? segmentEnd : end
      if (boundedEnd > segmentStart) minutes += (boundedEnd.getTime() - segmentStart.getTime()) / 60_000
      cursor = segmentEnd
    }
    return Math.max(0, Math.round(minutes))
  }

  isCoverageExpiring(now = new Date()): boolean {
    return new Date(`${this.coverageThrough}T15:59:59.999Z`).getTime() - now.getTime() < 365 * 24 * 60 * 60 * 1000
  }

  private isWorkingDay(date: string, dayOfWeek: number) {
    if (MAKEUP_WORKDAYS_2026.has(date)) return true
    if (HOLIDAYS_2026.has(date)) return false
    return dayOfWeek >= 1 && dayOfWeek <= 5
  }
}

function localParts(value: Date) {
  const shifted = new Date(value.getTime() + OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = shifted.getUTCMonth() + 1
  const day = shifted.getUTCDate()
  return {
    date: `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`,
    dayOfWeek: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds()
  }
}

function localDate(date: string, minuteOfDay: number) {
  const [year, month, day] = date.split('-').map(Number)
  const dayOffset = Math.floor(minuteOfDay / (24 * 60))
  const minute = minuteOfDay % (24 * 60)
  return new Date(Date.UTC(year, month - 1, day + dayOffset, Math.floor(minute / 60), minute % 60) - OFFSET_MS)
}
