import * as React from 'react'
import {
  CheckmarkCircle02Icon,
  DatabaseIcon,
  ExternalLinkIcon,
  Loading02Icon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue, type JsonObject } from '../bridge'
import type { I18n } from '../i18n'

export function MasterDataContextDialog({ open, overview, binding, openingSuperBom, i18n, onOpenChange, onBind, onOpenSuperBom, canBind = true }: {
  canBind?: boolean
  open: boolean
  overview?: JsonObject
  binding: boolean
  openingSuperBom: boolean
  i18n: I18n
  onOpenChange: (open: boolean) => void
  onBind: (versionId: string) => Promise<boolean>
  onOpenSuperBom: (versionId: string) => Promise<boolean>
}) {
  const context = objectValue(overview?.['masterDataContext'])
  const options = objectArray(overview?.['masterDataOptions'])
  const superBom = objectValue(context?.['superBom'])
  const ontology = objectValue(context?.['ontology'])
  const standardProductProfile = objectValue(context?.['standardProductProfile'])
  const superBomVersionId = stringValue(superBom?.['versionId'])
  const [versionId, setVersionId] = React.useState('')

  React.useEffect(() => {
    if (!open) return
    setVersionId(stringValue(options[0]?.['versionId']))
  }, [open, options.length])

  const submit = async () => {
    if (!versionId || binding) return
    if (!canBind) return
    const success = await onBind(versionId)
    if (success) onOpenChange(false)
  }

  const openSuperBom = async () => {
    if (!superBomVersionId || openingSuperBom) return
    const success = await onOpenSuperBom(superBomVersionId)
    if (success) onOpenChange(false)
  }

  return <Dialog open={open} onOpenChange={(next) => !binding && onOpenChange(next)}>
    <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" data-testid="master-data-context-dialog">
      <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12">
        <DialogTitle className="flex items-center gap-2"><Icon icon={DatabaseIcon} className="size-5" />{i18n.t('masterData.title')}</DialogTitle>
        <DialogDescription>{i18n.t('masterData.description')}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 w-full flex-1 overflow-y-auto"><div className="px-4 pb-4 pt-1">{context ? <div className="space-y-4 py-2">
        <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"><Icon icon={ShieldCheckIcon} className="size-5" /></span><div><strong className="block text-sm">{i18n.t('masterData.frozen')}</strong><span className="text-xs text-muted-foreground">{i18n.t('masterData.immutableHint')}</span></div></div>
          <Badge variant="outline" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-300"><Icon icon={CheckmarkCircle02Icon} className="mr-1 size-3" />R{String(context['revision'] ?? 1)}</Badge>
        </div>
        <div className={`grid gap-3 ${ontology ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <ContextCard
            label={i18n.t('masterData.superBom')}
            value={`${stringValue(superBom?.['familyCode'])} / ${stringValue(superBom?.['version'])}`}
            meta={`R${String(superBom?.['revision'] ?? 0)} · ${shortHash(stringValue(superBom?.['contentHash']))}`}
            actionLabel={i18n.t('masterData.openSuperBom')}
            actionAriaLabel={i18n.t('masterData.openSuperBomAria', { version: stringValue(superBom?.['version']) })}
            actionPending={openingSuperBom}
            onOpen={superBomVersionId ? () => void openSuperBom() : undefined}
            testId="open-super-bom-version"
          />
          {ontology ? <ContextCard label={i18n.t('masterData.ontology')} value={stringValue(ontology?.['semanticVersion'])} meta={`R${String(ontology?.['revision'] ?? 0)} · ${shortHash(stringValue(ontology?.['contentHash']))}`} /> : null}
          <ContextCard label={i18n.t('masterData.standardProductProfile')} value={i18n.t('masterData.profileFromPbom')} meta={stringValue(standardProductProfile?.['source']) || 'pbom_revision'} />
        </div>
        <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{i18n.t('masterData.selectionMode')}: {stringValue(context['selectionMode']) || '—'}</p>
      </div> : <div className="space-y-4 py-3">
        {options.length ? <>
          <div className="grid gap-2">
            <label className="text-sm font-medium">{i18n.t('masterData.selectPublished')}</label>
            <Select value={versionId} onValueChange={setVersionId}>
              <SelectTrigger data-testid="master-data-version-select"><SelectValue placeholder={i18n.t('masterData.selectPlaceholder')} /></SelectTrigger>
              <SelectContent position="popper">{options.map((option) => <SelectItem key={stringValue(option['versionId'])} value={stringValue(option['versionId'])}>{stringValue(option['familyCode'])} · {stringValue(option['familyName'])} / {stringValue(option['version'])} · {i18n.t('masterData.featureCount', { count: Number(option['featureCount'] ?? 0) })}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <p className="rounded-lg border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">{i18n.t('masterData.freezeHint')}</p>
        </> : <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-800 dark:text-amber-200">{i18n.t('masterData.noPublished')}</div>}
      </div>}
      </div></div>
      <DialogFooter className="shrink-0 border-t p-4">
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={binding}>{i18n.t('actions.close')}</Button>
        {!context && <Button onClick={() => void submit()} disabled={!canBind || !versionId || binding} data-testid="bind-master-data-context">{binding && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{i18n.t('masterData.freeze')}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function ContextCard({ label, value, meta, actionLabel, actionAriaLabel, actionPending = false, onOpen, testId }: {
  label: string
  value: string
  meta: string
  actionLabel?: string
  actionAriaLabel?: string
  actionPending?: boolean
  onOpen?: () => void
  testId?: string
}) {
  return <div className="rounded-lg border bg-card p-3">
    <span className="text-xs text-muted-foreground">{label}</span>
    <strong className="mt-1 block truncate text-sm" title={value}>{value || '—'}</strong>
    <code className="mt-1 block truncate text-[10px] text-muted-foreground">{meta || '—'}</code>
    {onOpen && <Button
      type="button"
      variant="ghost"
      size="sm"
      className="mt-2 w-full justify-between px-1 text-primary hover:text-primary"
      aria-label={actionAriaLabel || actionLabel}
      data-testid={testId}
      disabled={actionPending}
      onClick={onOpen}
    >
      {actionLabel}
      {actionPending ? <Icon icon={Loading02Icon} className="size-3.5 animate-spin" /> : <Icon icon={ExternalLinkIcon} className="size-3.5" />}
    </Button>}
  </div>
}

function shortHash(value: string) {
  return value ? value.slice(0, 12) : '—'
}
