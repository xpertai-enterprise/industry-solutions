import { RuleContent } from './RuleContent'
import * as React from 'react'
import { ArrowUpRight03Icon, Loading02Icon, RefreshCwIcon } from '@hugeicons/core-free-icons'
import { Icon, AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription,
  AlertDialogFooter, AlertDialogCancel, Button, Badge, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { bomRuleStatusResultSchema, type BomRuleStatus } from '../../../evolution/bom-rule-admin.contracts'
import { remoteBridge } from './bridge'
import type { Locale } from './i18n'
import { ruleAdminI18n } from './rule-admin-i18n'

export function RuleAdminPanel({ locale }: { locale: Locale }) {
  const t = ruleAdminI18n(locale)
  const [items, setItems] = React.useState<BomRuleStatus[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [pending, setPending] = React.useState<BomRuleStatus | null>(null)
  const [reason, setReason] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const request = React.useRef(0)
  const load = async () => {
    const id = ++request.current
    setLoading(true); setError('')
    try {
      const result = bomRuleStatusResultSchema.parse(await remoteBridge.requestData({ parameters: { table: 'rule_baselines' } }))
      if (id === request.current) setItems(result.items)
    } catch {
      if (id === request.current) { setItems([]); setError(t('error')) }
    } finally { if (id === request.current) setLoading(false) }
  }
  React.useEffect(() => { void load(); return () => { request.current += 1 } }, [])
  const publish = async () => {
    if (!pending || busy || reason.trim().length < 3) return
    setBusy(true); setError('')
    try {
      const response = await remoteBridge.executeAction('publish_rule_baseline', {
        targetId: pending.targetId, mode: pending.current ? 'update' : 'initialize',
        expectedRevision: pending.current?.revision ?? 0, expectedHash: pending.preview.hash, reason: reason.trim()
      })
      if (response['success'] !== true) throw new Error('publication_failed')
      setPending(null); setReason(''); remoteBridge.notify('success', t('success')); await load()
    } catch { setError(t('failed')) }
    finally { setBusy(false) }
  }
  const openPlatform = async (targetId: string) => {
    try { await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'agent-evolution.target', targetId }) }
    catch { setError(t('error')) }
  }
  return <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-testid="rule-admin">
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b p-4">
      <div className="min-w-0"><h1 className="text-lg font-semibold">{t('title')}</h1><p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('subtitle')}</p></div>
      <Button variant="outline" disabled={loading || busy} onClick={() => void load()}><Icon icon={RefreshCwIcon} className="size-4" />{t('check')}</Button>
    </header>
    <div className="min-h-0 flex-1 overflow-auto px-4">
      {error && !pending && <div role="alert" className="flex flex-wrap items-center gap-3 py-4 text-sm text-destructive">{error}<Button variant="outline" onClick={() => void load()}>{t('retry')}</Button></div>}
      {loading ? <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-4 animate-spin" />{t('loading')}</p> : items.map(item => <article key={item.targetId} className="min-w-0 border-b py-5 last:border-0" data-testid={item.targetId}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-medium">{t(item.targetId)}</h2><Badge variant={item.status === 'blocked' ? 'destructive' : 'outline'}>{t(item.status === 'blocked' && item.preview.issues.includes('published_super_bom_incompatible') ? 'incompatible' : item.status)}</Badge></div>
            <p className="mt-2 text-sm text-muted-foreground">{t(`source.${item.targetId}`)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{item.current ? `${t('version')} ${item.current.sequence} · ${new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.current.updatedAt))}` : t('noVersion')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => void openPlatform(item.targetId)}>{t('view')}<Icon icon={ArrowUpRight03Icon} className="size-4" /></Button>
            {item.canManage && ['missing', 'update_available'].includes(item.status) && <Button size="sm" disabled={busy} onClick={() => { setError(''); setReason(''); setPending(item) }}>{t(item.current ? 'publish' : 'initialize')}</Button>}
          </div>
        </div>
        {!item.canManage && <p className="mt-2 text-xs text-muted-foreground">{t('readonly')}</p>}
        {item.status === 'blocked' && <p className="mt-2 text-sm text-destructive">{t(item.preview.issues.includes('published_super_bom_incompatible') ? 'incompatibleHint' : 'blockedHint')}</p>}
        {item.status === 'managed_release' && <p className="mt-2 text-sm text-muted-foreground">{t('managedHint')}</p>}
        <div className="mt-4"><RuleContent title={t('active')} content={item.current?.contentJson} targetId={item.targetId} t={t} /></div>
        <details className="mt-3"><summary className="cursor-pointer text-sm text-muted-foreground">{t('details')}</summary>
          <div className="mt-3 grid min-w-0 gap-4 lg:grid-cols-2">
            <RuleContent title={t('active')} content={item.current?.contentJson} targetId={item.targetId} t={t} />
            <RuleContent title={t('source')} content={item.preview.contentJson} targetId={item.targetId} t={t} />
          </div>
        </details>
      </article>)}
    </div>
    <AlertDialog open={Boolean(pending)} onOpenChange={open => { if (!open && !busy) { setPending(null); setError('') } }}>
      <AlertDialogContent className="flex max-h-[85dvh] flex-col overflow-hidden p-0"><AlertDialogHeader className="shrink-0 px-4 pt-4"><AlertDialogTitle>{t('confirmTitle')}</AlertDialogTitle><AlertDialogDescription>{t('confirmBody')}</AlertDialogDescription></AlertDialogHeader>
        <div className="min-h-0 w-full flex-1 overflow-y-auto overflow-x-hidden"><div className="space-y-3 px-4 py-4">
        {pending && <p className="text-sm font-medium">{t(pending.targetId)}</p>}
        <label className="grid gap-2 text-sm">{t('reason')}<Textarea value={reason} maxLength={1000} disabled={busy} placeholder={t('reasonPlaceholder')} onChange={event => setReason(event.target.value)} /></label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div></div>
        <AlertDialogFooter className="shrink-0 px-4 pb-4"><AlertDialogCancel disabled={busy}>{t('cancel')}</AlertDialogCancel><Button disabled={busy || reason.trim().length < 3} onClick={() => void publish()}>{busy && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{t('confirm')}</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
}
