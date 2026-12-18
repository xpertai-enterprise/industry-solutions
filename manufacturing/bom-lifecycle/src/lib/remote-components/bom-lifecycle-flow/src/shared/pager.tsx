import * as React from 'react'
import { ArrowLeft01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import type { I18n } from '../i18n'

export function Pager({ page, pageSize, total, loading, i18n, onPrevious, onNext }: {
  page: number
  pageSize: number
  total: number
  loading: boolean
  i18n: I18n
  onPrevious: () => void
  onNext: () => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
    <span>{i18n.t('workspace.pagination', { page, pages, total })}</span>
    <div className="flex gap-1">
      <Button size="icon" variant="ghost" aria-label={i18n.t('workspace.previous')} disabled={loading || page <= 1} onClick={onPrevious}><Icon icon={ArrowLeft01Icon} className="size-4" /></Button>
      <Button size="icon" variant="ghost" aria-label={i18n.t('workspace.next')} disabled={loading || page >= pages} onClick={onNext}><Icon icon={ArrowRight01Icon} className="size-4" /></Button>
    </div>
  </div>
}
