export type FollowUpStage = 'review' | 'correct' | 'post' | 'verify' | 'done' | 'blocked' | 'cancelled'
export interface FollowUpCard {
  id: string
  period: string
  version: number
  stage: FollowUpStage
  role: 'reviewer' | 'accountant' | 'director'
  date: string
  amount?: number
  voucherId?: string
  summary?: string
  claim: 'mine' | 'eligible' | 'taken' | 'self' | 'unavailable' | 'none'
  notice: 'new' | 'remind' | 'escalate' | 'quiet'
  paused: boolean
  canResume: boolean
  canRetry?: boolean
  assistant: 'waiting' | 'running' | 'submitted' | 'unavailable'
  advice?: string
  since: string
  round: number
  history: { at: string; stage: FollowUpStage; event: string }[]
}
