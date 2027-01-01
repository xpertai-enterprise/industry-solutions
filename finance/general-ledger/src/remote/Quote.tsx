import { remoteText } from './remote.locale'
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
            ...remoteText.app.addedToTheDraftUseToChooseAColleagueNotSent
          )
        )
      } else if (status === 'denied') {
        p.notify(
          t(
            ...remoteText.app.yourAccountOrRoleCannotQuoteThisRecordCheckBookAndPagePermissions
          )
        )
      } else if (status === 'failed') {
        p.notify(
          t(
            ...remoteText.app.couldNotPrepareTheReferenceTheDraftWasNotChangedRefreshAndTryAgain
          )
        )
      } else if (status === 'unavailable') {
        p.notify(
          t(
            ...remoteText.app.theComposerIsNotReadyOpenThisAssistantSChatBeforeQuoting
          )
        )
      } else if (status === 'stale') {
        p.notify(
          t(...remoteText.app.selectionOrLedgerVersionChangedRefreshBeforeQuoting)
        )
      } else {
        p.notify(
          t(
            ...remoteText.app.checkTheChatDraftTheReferenceCouldNotBeConfirmed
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
          ? t(...remoteText.app.saveChangesBeforeQuoting)
          : t(
              ...remoteText.app.quoteTheSavedSelectionGroupMessagesAreVisibleToAllMembers
            )
      }
    >
      <Icon icon={QuoteUpIcon} />
      {busy ? t(...remoteText.app.checking) : t(...remoteText.app.quoteInChat)}
    </Button>
  )
}
