import { remoteText } from './remote.locale'
import { topics, eventLabels, financeEvents } from '../domain/events'
import { useState } from 'react'
import {
  Add01Icon,
  ArrowRightIcon,
  InboxIcon,
  Notification03Icon,
  RefreshIcon,
  UserGroupIcon
} from '@hugeicons/core-free-icons'
import { Icon, Button, Sheet, SheetContent, SheetTitle, SheetDescription } from '@xpert-ai/shadcn-ui'
import type { Book, Locale } from '../domain/types'
import type { PlatformClient, SubscriptionRow, PolicyForm } from './bridge'
import { Choose, tr } from './shared'

export function Subscriptions({ platform, book, locale }: { platform: PlatformClient; book: Book; locale: Locale }) {
  const t = tr(locale)
  const events = topics[platform.assistantRole ?? 'director']
  const groupAllowed = platform.assistantRole === 'director' && !book.team
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [rows, setRows] = useState<SubscriptionRow[]>([])
  const [form, edit] = useState<PolicyForm>({
    bookId: book.id,
    types: [events[0]],
    mode: 'digest',
    dailyLimit: 4,
    quietStart: 22,
    quietEnd: 8,
    windowMinutes: 30
  })
  const [creating, setCreating] = useState(false)
  const modes = {
    group: t(...remoteText.app.subscriptions.groupCollaboration),
    inbox: t(...remoteText.app.subscriptions.inboxOnly),
    immediate: t(...remoteText.app.subscriptions.personalAlert),
    digest: t(...remoteText.app.subscriptions.personalDigest)
  }
  const topic = (type: string) =>
    eventLabels[financeEvents.find((e) => e === type) ?? 'finance.voucher.posted'][locale === 'zh-CN' ? 0 : 1]
  const message = (i: PolicyForm | SubscriptionRow) => i.types.map(topic).join(' / ') + ' · ' + modes[i.mode]
  const account = book.company + ' · ' + book.name
  const refresh = async () => {
    setBusy(true)
    setNotice('')
    try {
      const result = await platform.subscriptions(book.id)
      setRows(result)
      setCreating(!result.length)
    } catch {
      setNotice(t(...remoteText.app.subscriptions.cannotLoadSubscriptionsRetry))
    } finally {
      setBusy(false)
    }
  }
  async function manage(i: PolicyForm | SubscriptionRow) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const done = await platform.manage(i, account + ' · ' + message(i))
      setRows(await platform.subscriptions(book.id))
      setCreating(false)
      if (!done) setNotice(t(...remoteText.app.subscriptions.changeUnconfirmedRefreshToCheckAccess))
    } catch {
      setNotice(
        t(...remoteText.app.subscriptions.refreshToCheckPersonalAlertsRequireAPersonalChat)
      )
    } finally {
      setBusy(false)
    }
  }
  const hour = (field: 'quietStart' | 'quietEnd', label: string) => (
    <Choose
      cls="w-full"
      label={label}
      choices={Array.from({ length: 24 }, (_, i) => [String(i), String(i).padStart(2, '0') + ':00'])}
      value={String(form[field])}
      change={(s) => edit({ ...form, [field]: Number(s) })}
    />
  )
  return (
    <>
      <Button
        variant="ghost"
        className="fn-nav-btn"
        aria-label={t(...remoteText.app.subscriptions.subscriptions)}
        onClick={() => {
          setOpen(true)
          void refresh()
        }}
      >
        <Icon icon={Notification03Icon} />
        <span>{t(...remoteText.app.subscriptions.subscriptions)}</span>
      </Button>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next)
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto p-5 sm:max-w-lg">
          <SheetTitle className="flex items-center gap-2">
            <Icon icon={Notification03Icon} className="size-5" />
            {t(...remoteText.app.subscriptions.subscriptions)}
          </SheetTitle>
          <SheetDescription className="mt-1 break-words">{account}</SheetDescription>
          <div className="flex items-center justify-between gap-2 py-3 text-sm">
            <strong>
              {t(...remoteText.app.subscriptions.enabled)} · {rows.filter((r) => r.enabled).length}
            </strong>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void refresh()}>
                <Icon icon={RefreshIcon} />
                {t(...remoteText.app.refresh)}
              </Button>
              <Button size="sm" disabled={busy} variant="outline" onClick={() => setCreating(!creating)}>
                <Icon icon={Add01Icon} />
                {t(...remoteText.app.subscriptions.new)}
              </Button>
            </div>
          </div>
          {notice && (
            <p role="status" className="mb-3 text-sm text-destructive">
              {notice}
            </p>
          )}
          {creating && (
            <div className="mb-5 space-y-4 rounded-xl border bg-muted/40 p-4 text-sm">
              <div className="space-y-2">
                <strong>{t(...remoteText.app.subscriptions.events)}</strong>
                <p className="text-xs text-muted-foreground">
                  {t(
                    ...remoteText.app.subscriptions.schedulesUseChinaTimeThePlatformChecksAfter0900OpenAPrivateChatAndSelectAlertsOrDigestToWakeTheAssistant
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  {events.map((id) => (
                    <Button
                      key={id}
                      disabled={
                        busy ||
                        (form.mode === 'group' &&
                          id !== 'finance.voucher.posted' &&
                          id !== 'finance.receivable.changed')
                      }
                      size="sm"
                      variant={form.types.includes(id) ? 'default' : 'outline'}
                      aria-pressed={form.types.includes(id)}
                      onClick={() =>
                        edit({
                          ...form,
                          types: form.types.includes(id)
                            ? form.types.filter((k) => k !== id)
                            : [
                                ...form.types.filter(
                                  (k) => !id.startsWith('finance.check.') || !k.startsWith('finance.check.')
                                ),
                                id
                              ]
                        })
                      }
                    >
                      {topic(id)}
                    </Button>
                  ))}
                </div>
              </div>
              <Choose
                label={t(...remoteText.app.subscriptions.handling)}
                cls="w-full"
                value={form.mode}
                choices={Object.entries(modes).filter(([id]) => id !== 'group' || groupAllowed)}
                change={(v) => {
                  if (v === 'group' || v === 'inbox' || v === 'digest' || v === 'immediate')
                    edit({ ...form, mode: v, types: v === 'group' ? ['finance.voucher.posted'] : form.types })
                }}
              />
              {form.mode === 'group' && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t(
                    ...remoteText.app.subscriptions.theLeadDecidesIfTheTeamShouldBeInvolvedSelectTheGroupAndEligibleRolesNext
                  )}
                </p>
              )}
              {form.mode !== 'inbox' && (
                <>
                  <div className="flex items-center justify-between">
                    <span>{t(...remoteText.app.subscriptions.maxDailyFollowUps)}</span>
                    <Choose
                      label={t(...remoteText.app.subscriptions.followUpCount)}
                      value={String(form.dailyLimit)}
                      choices={[1, 2, 4, 8, 12, 24].map((n) => [String(n), String(n)])}
                      change={(v) => edit({ ...form, dailyLimit: Number(v) })}
                    />
                  </div>
                  {form.mode === 'digest' && (
                    <Choose
                      label={t(...remoteText.app.subscriptions.window)}
                      value={String(form.windowMinutes)}
                      choices={[15, 30, 60, 180].map((n) => [String(n), n + t(...remoteText.app.subscriptions.min)])}
                      change={(v) => edit({ ...form, windowMinutes: Number(v) })}
                    />
                  )}
                  <div className="space-y-2">
                    <span>{t(...remoteText.app.subscriptions.quietHoursUtc8)}</span>
                    <div className="grid grid-cols-2 gap-2">
                      {hour('quietStart', t(...remoteText.app.subscriptions.from))}
                      {hour('quietEnd', t(...remoteText.app.subscriptions.until))}
                    </div>
                  </div>
                </>
              )}
              <Button className="w-full" disabled={busy || !form.types.length} onClick={() => void manage(form)}>
                {t(...remoteText.app.subscriptions.nextReviewAccess)}
                <Icon icon={ArrowRightIcon} />
              </Button>
            </div>
          )}
          <div className="space-y-3">
            {rows.map((r) => (
              <div className="space-y-2 rounded-xl border p-3 text-sm" key={r.sourceBindingRef}>
                <div className="flex items-start gap-2">
                  {r.mode === 'group' ? (
                    <Icon icon={UserGroupIcon} className="size-4 shrink-0" />
                  ) : (
                    <Icon icon={InboxIcon} className="size-4 shrink-0" />
                  )}
                  <strong>{message(r)}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    {r.enabled ? t(...remoteText.app.subscriptions.active) : r.generation ? t(...remoteText.app.subscriptions.paused) : t(...remoteText.app.subscriptions.pendingAuthorization)}
                    {r.mode !== 'inbox' && ' · ' + r.dailyLimit + t(...remoteText.app.subscriptions.perDay)}
                  </span>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void manage(r)}>
                    {t(...remoteText.app.subscriptions.manageDecisions)}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
