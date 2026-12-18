import { useRef, useState, useEffect } from 'react'
import { QuoteUpIcon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/shadcn-ui'
import type { LedgerSelection } from '../domain/reference'
import type { FinanceProps } from './view-types'
import { tr } from './shared'

export function Quote({
  p,
  selection,
  disabled = false,
  onAdded
}: {
  p: FinanceProps
  selection: LedgerSelection
  disabled?: boolean
  onAdded?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const { book, period, locale, quote } = p
  const t = tr(locale)
  const key = JSON.stringify([book.entityId, book.id, period.id, book.revision, selection])
  const current = useRef<string | null>(key)
  useEffect(() => {
    current.current = key
    return () => {
      current.current = null
    }
  }, [key])
  if (!quote || !book.active || period.status === 'future') return null
  const add = async () => {
    if (busy || disabled) return
    setBusy(true)
    try {
      const status = await quote(
        {
          entityId: book.entityId,
          bookId: book.id,
          expectedRevision: book.revision,
          periodId: period.id,
          selection,
          locale
        },
        () => current.current === key
      )
      if (current.current !== key) return
      if (status === 'added') {
        onAdded?.()
        p.notify(
          t(
            '已加入对话草稿，可用 @ 指定负责人。尚未发送。',
            'Added to the draft. Use @ to choose a colleague. Not sent.'
          )
        )
      } else if (status === 'stale') {
        p.notify(
          t('账簿版本或选择已变化，请刷新后重新引用。', 'Selection or ledger version changed. Refresh before quoting.')
        )
      } else {
        p.notify(
          t('请核对原生聊天草稿，当前未能确认引用。', 'Check the chat draft. The reference could not be confirmed.')
        )
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={busy || disabled}
      onClick={add}
      title={
        disabled
          ? t('请先保存凭证更改', 'Save changes before quoting')
          : t(
              '只引用已保存的账簿范围。群内消息对全群可见。',
              'Quote the saved selection. Group messages are visible to all members.'
            )
      }
    >
      <Icon icon={QuoteUpIcon} />
      {busy ? t('核对中…', 'Checking…') : t('引用到对话', 'Quote in chat')}
    </Button>
  )
}
