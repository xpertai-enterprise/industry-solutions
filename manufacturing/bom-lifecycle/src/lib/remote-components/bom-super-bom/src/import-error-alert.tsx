import { AlertCircleIcon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import type { TreeI18n } from './tree-i18n'

export function ImportErrorAlert({ message, onDismiss, i18n: { t } }: {
  message: string; onDismiss: () => void; i18n: TreeI18n
}) {
  return <div role="alert" className="flex min-w-0 shrink-0 items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
    <Icon icon={AlertCircleIcon} className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>
    <div className="min-w-0 flex-1"><p className="font-medium">{t('importFailed')}</p><p className="mt-1 break-words leading-5">{message}</p></div>
    <Button size="icon" variant="ghost" className="size-6 shrink-0 text-destructive" aria-label={t('dismissImportError')} onClick={onDismiss}><Icon icon={Cancel01Icon} className="size-4"/></Button>
  </div>
}
