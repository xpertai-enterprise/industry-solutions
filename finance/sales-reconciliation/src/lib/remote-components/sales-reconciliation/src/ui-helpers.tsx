import * as React from 'react'
import { Badge } from '@xpert-ai/shadcn-ui'
import type { Locale } from './types'

export function money(value: number, locale: Locale) {
  return new Intl.NumberFormat(locale === 'zh-Hans' ? 'zh-CN' : 'en-US', {
    style: 'currency',
    currency: 'CNY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value)
}

export function dateTime(value?: string, locale: Locale = 'zh-Hans') {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale === 'zh-Hans' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date)
}

export function StatusBadge({ status, locale }: { status: string; locale: Locale }) {
  const labels = locale === 'zh-Hans' ? ZH_STATUS : EN_STATUS
  return (
    <Badge variant="outline" className={`sr-status sr-status-${status}`}>
      <span className="sr-status-dot" aria-hidden="true" />
      {labels[status] ?? status}
    </Badge>
  )
}

export function SeverityBadge({ severity, locale }: { severity: string; locale: Locale }) {
  const labels: Record<string, string> = locale === 'zh-Hans'
    ? { high: '高', medium: '中', low: '低' }
    : { high: 'High', medium: 'Medium', low: 'Low' }
  return <Badge variant="outline" className={`sr-severity sr-severity-${severity}`}>{labels[severity] ?? severity}</Badge>
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="sr-empty">
      <div className="sr-empty-mark" aria-hidden="true">✓</div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  )
}

const ZH_STATUS: Record<string, string> = {
  draft: '草稿',
  validating: '校验中',
  running: '对账中',
  reviewing: '待复核',
  sealed: '已封账',
  failed: '失败',
  pending: '待对账',
  matched: '已匹配',
  difference: '有差异',
  missing: '缺票',
  mapping: '待映射',
  open: '待处理',
  reviewed: '已复核',
  resolved: '已解决',
  active: '启用',
  paused: '停用',
  queued: '排队中',
  success: '成功',
  cancelled: '已取消'
}

const EN_STATUS: Record<string, string> = {
  draft: 'Draft',
  validating: 'Validating',
  running: 'Running',
  reviewing: 'Review',
  sealed: 'Sealed',
  failed: 'Failed',
  pending: 'Pending',
  matched: 'Matched',
  difference: 'Difference',
  missing: 'Missing',
  mapping: 'Mapping',
  open: 'Open',
  reviewed: 'Reviewed',
  resolved: 'Resolved',
  active: 'Active',
  paused: 'Paused',
  queued: 'Queued',
  success: 'Success',
  cancelled: 'Cancelled'
}
