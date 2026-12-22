import { useRef, useState, useLayoutEffect } from 'react'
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
  const key = JSON.stringify([p.page, book.entityId, book.id, period.id, book.revision, selection, disabled])
  const current = useRef<string | null>(key)
  const pending = useRef(false)
  useLayoutEffect(() => {
    current.current = key
    return () => {
      current.current = null
    }
  }, [key])
  if (!quote || !book.active || period.status === 'future') return null
  const add = async () => {
    if (pending.current || disabled) return
    pending.current = true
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
        () => current.current === key,
        book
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
      } else if (status === 'denied') {
        p.notify(
          t(
            '当前账号或岗位无权引用这条记录。请核对账簿和页面授权。',
            'Your account or role cannot quote this record. Check book and page permissions.'
          )
        )
      } else if (status === 'failed') {
        p.notify(
          t(
            '未能生成引用，聊天草稿未修改。请刷新工作台后重试。',
            'Could not prepare the reference. The draft was not changed. Refresh and try again.'
          )
        )
      } else if (status === 'unavailable') {
        p.notify(
          t(
            '聊天输入框尚未就绪。请先打开当前助手的聊天，再返回工作台引用。',
            'The composer is not ready. Open this assistant’s chat before quoting.'
          )
        )
      } else if (status === 'stale') {
        p.notify(
          t('账簿版本或选择已变化，请刷新后重新引用。', 'Selection or ledger version changed. Refresh before quoting.')
        )
      } else {
        p.notify(
          t(
            '未收到聊天草稿的写入确认。请先查看草稿，避免重复引用。',
            'Check the chat draft. The reference could not be confirmed.'
          )
        )
      }
    } finally {
      pending.current = false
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
