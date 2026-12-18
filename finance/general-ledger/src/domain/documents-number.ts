import type { Book, Period } from './types.js'
export type NumberRule = { period: string; prefix: string; width: number; first: number }
export function numberRule(book: Book, period: Period): NumberRule {
  return (
    book.documents?.numbering.find((r) => r.period === period.id) ?? {
      period: period.id,
      prefix: '记',
      width: 3,
      first: 1
    }
  )
}
export const officialNumber = (rule: NumberRule, n: number) => rule.prefix + '-' + String(n).padStart(rule.width, '0')
