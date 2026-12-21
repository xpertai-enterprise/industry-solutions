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
    group: t('群内自主协作', 'Group collaboration'),
    inbox: t('仅收件', 'Inbox only'),
    immediate: t('个人会话提醒', 'Personal alert'),
    digest: t('个人会话摘要', 'Personal digest')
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
      setNotice(t('读取失败，请重试。', 'Cannot load subscriptions. Retry.'))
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
      if (!done) setNotice(t('未确认变更。请刷新查看授权状态。', 'Change unconfirmed. Refresh to check access.'))
    } catch {
      setNotice(
        t('请刷新核对。个人提醒需要从个人会话进入。', 'Refresh to check. Personal alerts require a personal chat.')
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
        aria-label={t('事件订阅', 'Subscriptions')}
        onClick={() => {
          setOpen(true)
          void refresh()
        }}
      >
        <Icon icon={Notification03Icon} />
        <span>{t('事件订阅', 'Subscriptions')}</span>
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
            {t('事件订阅', 'Subscriptions')}
          </SheetTitle>
          <SheetDescription className="mt-1 break-words">{account}</SheetDescription>
          <div className="flex items-center justify-between gap-2 py-3 text-sm">
            <strong>
              {t('已启用', 'Enabled')} · {rows.filter((r) => r.enabled).length}
            </strong>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void refresh()}>
                <Icon icon={RefreshIcon} />
                {t('刷新', 'Refresh')}
              </Button>
              <Button size="sm" disabled={busy} variant="outline" onClick={() => setCreating(!creating)}>
                <Icon icon={Add01Icon} />
                {t('新订阅', 'New')}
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
                <strong>{t('关注事项', 'Events')}</strong>
                <p className="text-xs text-muted-foreground">
                  {t(
                    '定时检查采用北京时间，9 点后由平台轮询触发。个人会话须先打开对话，选择提醒或摘要才会唤醒助手。',
                    'Schedules use China time. The platform checks after 09:00. Open a private chat and select alerts or digest to wake the assistant.'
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
                label={t('跟进方式', 'Handling')}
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
                    '由主管依据目标决定是否打扰团队。下一步选择群和允许接收任务的岗位。',
                    'The lead decides if the team should be involved. Select the group and eligible roles next.'
                  )}
                </p>
              )}
              {form.mode !== 'inbox' && (
                <>
                  <div className="flex items-center justify-between">
                    <span>{t('每天最多跟进', 'Daily limit')}</span>
                    <Choose
                      label={t('跟进次数', 'Daily limit')}
                      value={String(form.dailyLimit)}
                      choices={[1, 2, 4, 8, 12, 24].map((n) => [String(n), String(n)])}
                      change={(v) => edit({ ...form, dailyLimit: Number(v) })}
                    />
                  </div>
                  {form.mode === 'digest' && (
                    <Choose
                      label={t('合并窗口', 'Window')}
                      value={String(form.windowMinutes)}
                      choices={[15, 30, 60, 180].map((n) => [String(n), n + t(' 分钟', ' min')])}
                      change={(v) => edit({ ...form, windowMinutes: Number(v) })}
                    />
                  )}
                  <div className="space-y-2">
                    <span>{t('免打扰时段 · 北京时间', 'Quiet hours · UTC+8')}</span>
                    <div className="grid grid-cols-2 gap-2">
                      {hour('quietStart', t('开始', 'From'))}
                      {hour('quietEnd', t('结束', 'Until'))}
                    </div>
                  </div>
                </>
              )}
              <Button className="w-full" disabled={busy || !form.types.length} onClick={() => void manage(form)}>
                {t('下一步 · 确认授权', 'Next · Review access')}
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
                    {r.enabled ? t('已启用', 'Active') : r.generation ? t('已暂停', 'Paused') : t('待授权', 'Draft')}
                    {r.mode !== 'inbox' && ' · ' + r.dailyLimit + t(' 次/日', ' per day')}
                  </span>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void manage(r)}>
                    {t('管理与决策记录', 'Manage & decisions')}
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
