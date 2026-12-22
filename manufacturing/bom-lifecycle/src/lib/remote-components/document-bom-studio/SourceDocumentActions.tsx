import * as React from 'react'
import { Delete02Icon, Loading02Icon, RefreshCwIcon } from '@hugeicons/core-free-icons'
import { Icon, AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Button } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioI18n } from './i18n'

export function SourceDocumentActions({ name, busy, disabled, deleteBlockReason, error, onRetry, onDelete, i18n }: {
  name: string; busy: boolean; disabled: boolean; deleteBlockReason?: string; error?: string; i18n: StudioI18n
  onRetry?: () => Promise<boolean>; onDelete?: () => Promise<boolean>
}) {
  const [confirm, setConfirm] = React.useState(false)
  const [pending, setPending] = React.useState<'retry' | 'delete'>()
  const [attemptedDelete, setAttemptedDelete] = React.useState(false)
  const reasonId = React.useId()
  const retryLabel = i18n.localize({ zh_Hans: '重试解析', en_US: 'Retry processing' })
  const deleteLabel = i18n.localize({ zh_Hans: '删除', en_US: 'Delete' })
  const retry = async () => {
    if (!onRetry || pending || busy || disabled) return
    setPending('retry')
    try { await onRetry() } finally { setPending(undefined) }
  }
  const remove = async () => {
    if (!onDelete || pending || busy || disabled || deleteBlockReason) return
    setPending('delete'); setAttemptedDelete(true)
    try { if (await onDelete()) setConfirm(false) } finally { setPending(undefined) }
  }
  return <>
    <div className="flex flex-wrap gap-2">
      {onRetry && <Button size="sm" variant="outline" disabled={busy || disabled || Boolean(pending)} aria-label={`${retryLabel}：${name}`} onClick={() => void retry()}>
        {pending === 'retry' ? <Icon icon={Loading02Icon} className="size-3.5 animate-spin" /> : <Icon icon={RefreshCwIcon} className="size-3.5" />}{retryLabel}
      </Button>}
      {onDelete && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={busy || disabled || Boolean(pending) || Boolean(deleteBlockReason)} aria-label={`${deleteLabel}：${name}`} aria-describedby={deleteBlockReason ? reasonId : undefined} onClick={() => { setAttemptedDelete(false); setConfirm(true) }}><Icon icon={Delete02Icon} className="size-3.5" />{deleteLabel}</Button>}
    </div>
    {onDelete && deleteBlockReason && <p id={reasonId} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{deleteBlockReason}</p>}
    <AlertDialog open={confirm} onOpenChange={open => { if (!busy && !pending) setConfirm(open) }}>
      <AlertDialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <AlertDialogHeader className="shrink-0 px-4 pb-3 pt-4"><AlertDialogTitle>{i18n.localize({ zh_Hans: '删除来源资料？', en_US: 'Delete source document?' })}</AlertDialogTitle></AlertDialogHeader>
        <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
          <div className="min-w-0 max-w-full space-y-3 px-4 pb-4 pt-1">
            <AlertDialogDescription className="space-y-2 [overflow-wrap:anywhere]">
              <span className="block font-medium text-foreground">{name}</span>
              <span className="block">{i18n.localize({ zh_Hans: '仅从当前 Case 移除此来源，知识库原文件和已识别的产品保留。删除后需重新核验产品的来源范围。', en_US: 'Remove this source from the current Case. Keep the original knowledge document and identified products. Recheck product source coverage after removal.' })}</span>
            </AlertDialogDescription>
            {deleteBlockReason && <p role="status" className="text-sm text-muted-foreground">{deleteBlockReason}</p>}
            {attemptedDelete && error && <p role="alert" className="whitespace-pre-wrap text-sm text-destructive [overflow-wrap:anywhere]">{error}</p>}
          </div>
        </div>
        <AlertDialogFooter className="mx-0 mb-0 shrink-0 p-4">
          <AlertDialogCancel disabled={busy || Boolean(pending)}>{i18n.localize({ zh_Hans: '取消', en_US: 'Cancel' })}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={!onDelete || busy || disabled || Boolean(pending) || Boolean(deleteBlockReason)} onClick={event => { event.preventDefault(); void remove() }}>
            {pending === 'delete' && <Icon icon={Loading02Icon} className="size-3.5 animate-spin" />}{i18n.localize({ zh_Hans: '确认删除', en_US: 'Confirm deletion' })}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
}
