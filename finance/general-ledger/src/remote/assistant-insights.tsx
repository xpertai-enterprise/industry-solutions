import { useEffect, useState } from 'react'
import { Button, Sheet, SheetContent, SheetTitle, SheetDescription } from '@xpert-ai/shadcn-ui'
import { Face, name, pageTitle, title, tr } from './shared'
import type { FinanceProps, Page } from './view-types'
import type { FinanceProjection } from '../lib/session'
import type { PlatformClient } from './bridge'
import type { FinanceRole } from '../lib/roles'
import type { InsightView, Resolution } from '../lib/insight-model'

const destinations: Record<string, Page> = {
  liquidity: 'overview',
  collections: 'overview',
  close: 'close',
  performance: 'analysis',
  journal: 'journal',
  banking: 'banking',
  settlement: 'settlement',
  reconciliation: 'banking',
  review: 'review',
  correction: 'review',
  evidence: 'documents',
  margin: 'analysis',
  cash: 'analysis',
  project: 'analysis'
}
type Props = { p: FinanceProps; platform: PlatformClient; role: FinanceRole; book: FinanceProjection }
export function AssistantInsights({ p, platform, role, book }: Props) {
  const { period, locale } = p
  const t = tr(locale)
  const [drawer, show] = useState(false)
  const [progress, wait] = useState('')
  const [busy, lock] = useState(false)
  const [pending, track] = useState<number>()
  const [collapsed, fold] = useState(false)
  const [items, update] = useState(book.insights ?? [])
  useEffect(() => update(book.insights ?? []), [book])
  const all = items.filter((i) => i.period === period.id && i.role === role)
  const current = all.filter((i) => i.status === 'open' || i.status === 'accepted')
  const latest = current.find((i) => destinations[i.subject] === p.page) ?? current[0]
  const old = latest && latest.revision !== book.revision
  const todos = current.filter((i) => i.status === 'accepted').length
  const status = {
    open: t('待查看', 'New'),
    accepted: t('待办', 'To do'),
    resolved: t('已完成', 'Done'),
    dismissed: t('已忽略', 'Dismissed')
  }
  const label = pageTitle(p.page, locale)
  useEffect(() => {
    if (!pending) return
    let live = true,
      running = false
    const timer = setInterval(async () => {
      if (!live || running) return
      if (Date.now() - pending > 120000) {
        track(undefined)
        wait(t('尚未收到新结论，请在对话中核实。', 'No new insight yet. Check the conversation.'))
        return
      }
      running = true
      try {
        const data = await platform.readInsights(book)
        if (!live) return
        if (!data) {
          track(undefined)
          wait(t('请刷新账簿，核对版本与访问权限。', 'Refresh to verify access and revision.'))
          update([])
          return
        }
        update(data)
        if (data.some((i) => i.period === period.id && Date.parse(i.observed) >= pending)) {
          track(undefined)
          wait('')
        }
      } finally {
        running = false
      }
    }, 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [pending, book, platform, period.id, locale])
  async function analyze(discuss?: string) {
    if (busy) return
    lock(true)
    wait('')
    const time = Date.now()
    try {
      const ok = await platform.analyze(book, period.id, label, discuss)
      if (!ok) wait(t('未确认对话请求，请先查看当前对话。', 'Request unconfirmed. Check chat first.'))
      else if (!discuss) {
        track(time)
        wait(t('已请求查账，等待助手提交依据与建议。', 'Requested a review. Waiting for evidence and recommendations.'))
      } else {
        show(false)
        p.notify(t('已放入对话输入框。', 'Added to the composer.'))
      }
    } finally {
      lock(false)
    }
  }
  async function decide(i: InsightView, decision: Resolution) {
    if (busy) return
    lock(true)
    try {
      const ok = await platform.decideInsight(book, i.id, decision, i.observed)
      const fresh = await platform.readInsights(book)
      update(fresh ?? [])
      if (!ok || !fresh) wait(t('处理结果待核实，请刷新。', 'Refresh to check the result.'))
      else wait('')
    } finally {
      lock(false)
    }
  }
  return (
    <section className="fi-insight" aria-label={t('岗位分析', 'Role insights')}>
      <div className="fi-intro">
        <Face role={role} size={42} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline flex-wrap gap-x-2">
            <b>{name(role, locale)}</b>
            <span>{title(role, locale)}</span>
          </div>
          {!collapsed && (
            <small>
              {latest
                ? new Date(latest.observed).toLocaleString(locale) + ' · v' + latest.revision
                : period.id + '  ·  ' + t('已记账口径', 'Posted entries') + '  ·  v' + book.revision}
            </small>
          )}
        </div>
        <div className="fi-actions">
          <Button variant="outline" size="sm" onClick={() => show(true)}>
            {t('建议与待办', 'Actions')} {todos ? ' · ' + todos : all.length ? ' · ' + all.length : ''}
          </Button>
          <Button size="sm" disabled={busy || !!pending} onClick={() => void analyze()}>
            {pending
              ? t('等待分析', 'Pending')
              : latest
                ? t('重新分析', 'Refresh analysis')
                : t('请助手分析', 'Request analysis')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => fold(!collapsed)} aria-expanded={!collapsed}>
            {collapsed ? t('展开', 'Expand') : t('收起', 'Hide')}
          </Button>
        </div>
      </div>
      {!collapsed && latest && (
        <div className="fi-note">
          <b>{old ? t('账簿已更新，结论待复核', 'Ledger changed. Review required.') : latest.title}</b>
          {!old && <p>{latest.finding}</p>}
          <Button size="sm" variant="link" onClick={() => show(true)}>
            {t('查看依据与建议', 'Evidence and recommendations')} →
          </Button>
        </div>
      )}
      {!!progress && (
        <p className="text-sm pt-2" role="status">
          {progress}
        </p>
      )}
      <Sheet open={drawer} onOpenChange={show}>
        <SheetContent className="overflow-y-auto p-6 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          <SheetTitle className="pr-8">
            {name(role, locale)} · {t('建议与待办', 'Recommendations and tasks')}
          </SheetTitle>
          <SheetDescription>
            {book.company} · {book.name} · {period.id} · v{book.revision}
          </SheetDescription>
          <p className="text-sm text-muted-foreground">
            {t(
              '采纳后进入本人的财务待办，不会更改凭证或代签月结。',
              'Accepting adds a personal finance task without changing entries or signing decisions.'
            )}
          </p>
          {progress && <p role="status">{progress}</p>}
          {!all.length && (
            <p className="fi-empty">
              {t(
                '本月还没有分析成果。可请助手查账，或在事件订阅中开启主动跟进。',
                'No insights this month. Request a review or enable event follow-up.'
              )}
            </p>
          )}
          {all.map((i) => {
            const stale = i.revision !== book.revision
            const target = destinations[i.subject]
            return (
              <article className="fi-result" key={i.id}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <b>
                    {status[i.status]} {i.priority === 'high' && t(' · 重点', ' · Priority')}
                  </b>
                  <span>
                    {new Date(i.observed).toLocaleString(locale)} · v{i.revision}
                  </span>
                </div>
                <h3>{i.title}</h3>
                {stale && (
                  <p className="text-amber-600">
                    {t('历史结论，账簿已更新，请重新分析。', 'Historical result. Recheck the current version.')}
                  </p>
                )}
                <p>{i.finding}</p>
                {i.recommendation && <p>{i.recommendation}</p>}
                {i.proposedTask && (
                  <p>
                    <b>{t('跟进事项', 'Next step')}</b>　{i.proposedTask}
                  </p>
                )}
                <details>
                  <summary>
                    {t('查账依据', 'Evidence')} · {i.evidence.length}
                  </summary>
                  {i.evidence.map((e, n) => (
                    <section className="py-2" key={n}>
                      <b>
                        {e.period} · {e.title}
                      </b>
                      {e.rows.map(([label, v], j) => (
                        <div key={j} className="flex justify-between gap-3 py-1">
                          <span>{label}</span>
                          <span>{v}</span>
                        </div>
                      ))}
                    </section>
                  ))}
                </details>
                <div className="fi-actions">
                  {i.status === 'open' && !stale && i.proposedTask && (
                    <Button size="sm" disabled={busy} onClick={() => void decide(i, 'accepted')}>
                      {t('采纳为待办', 'Add task')}
                    </Button>
                  )}
                  {i.status === 'accepted' && !stale && (
                    <Button size="sm" disabled={busy} onClick={() => void decide(i, 'resolved')}>
                      {t('标记完成', 'Mark done')}
                    </Button>
                  )}
                  {i.status === 'open' && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(i, 'dismissed')}>
                      {t('暂不处理', 'Dismiss')}
                    </Button>
                  )}
                  {target && target !== p.page && p.canVisit?.(target) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        show(false)
                        p.go(target)
                      }}
                    >
                      {pageTitle(target, locale)}
                    </Button>
                  )}
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => void analyze(t('请继续核实', 'Recheck') + ' ' + i.title)}
                  >
                    {t('继续讨论', 'Discuss')}
                  </Button>
                </div>
              </article>
            )
          })}
        </SheetContent>
      </Sheet>
    </section>
  )
}
