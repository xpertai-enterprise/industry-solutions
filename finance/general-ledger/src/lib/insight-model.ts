import type { FinanceRole } from './roles.js'

export const subjects = {
  director: ['liquidity', 'collections', 'close', 'performance'],
  accountant: ['journal', 'banking', 'reconciliation', 'settlement'],
  reviewer: ['review', 'correction', 'evidence', 'close'],
  analyst: ['margin', 'cash', 'project', 'performance'],
  solo: ['journal', 'review', 'close', 'performance']
} as const
export type Resolution = 'accepted' | 'dismissed' | 'resolved'
export type InsightView = {
  id: string
  period: string
  revision: number
  role: FinanceRole
  subject: string
  title: string
  finding: string
  recommendation?: string
  proposedTask?: string
  priority: 'high' | 'normal' | 'low'
  status: 'open' | Resolution
  observed: string
  evidence: { period: string; title: string; rows: [string, string][] }[]
}
export const insightToolName = (role: FinanceRole) => 'finance_' + role + '_submit_insight'
