import { remoteText } from './remote.locale'
import { useEffect, useState } from 'react'
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription
} from '@xpert-ai/shadcn-ui'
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
    open: t(...remoteText.assistantInsights.new),
    accepted: t(...remoteText.assistantInsights.toDo),
    resolved: t(...remoteText.assistantInsights.done),
    dismissed: t(...remoteText.assistantInsights.dismissed)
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
        wait(t(...remoteText.assistantInsights.noNewInsightYetCheckTheConversation))
        return
      }
      running = true
      try {
        const data = await platform.readInsights(book)
        if (!live) return
        if (!data) {
          track(undefined)
          wait(t(...remoteText.assistantInsights.refreshToVerifyAccessAndRevision))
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
      if (!ok) wait(t(...remoteText.assistantInsights.requestUnconfirmedCheckChatFirst))
      else if (!discuss) {
        track(time)
        wait(t(...remoteText.assistantInsights.requestedAReviewWaitingForEvidenceAndRecommendations))
      } else {
        show(false)
        p.notify(t(...remoteText.assistantInsights.addedToTheComposer))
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
      if (!ok || !fresh) wait(t(...remoteText.assistantInsights.refreshToCheckTheResult))
      else wait('')
    } finally {
      lock(false)
    }
  }
  return (
    <section className="fi-insight" aria-label={t(...remoteText.assistantInsights.roleInsights)}>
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
                : period.id + '  ·  ' + t(...remoteText.assistantInsights.postedEntries) + '  ·  v' + book.revision}
            </small>
          )}
        </div>
        <div className="fi-actions">
          <Button variant="outline" size="sm" onClick={() => show(true)}>
            {t(...remoteText.assistantInsights.actions)} {todos ? ' · ' + todos : all.length ? ' · ' + all.length : ''}
          </Button>
          <Button size="sm" disabled={busy || !!pending} onClick={() => void analyze()}>
            {pending
              ? t(...remoteText.assistantInsights.pending)
              : latest
                ? t(...remoteText.assistantInsights.refreshAnalysis)
                : t(...remoteText.assistantInsights.requestAnalysis)}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => fold(!collapsed)} aria-expanded={!collapsed}>
            {collapsed ? t(...remoteText.assistantInsights.expand) : t(...remoteText.assistantInsights.hide)}
          </Button>
        </div>
      </div>
      {!collapsed && latest && (
        <div className="fi-note">
          <b>{old ? t(...remoteText.assistantInsights.ledgerChangedReviewRequired) : latest.title}</b>
          {!old && <p>{latest.finding}</p>}
          <Button size="sm" variant="link" onClick={() => show(true)}>
            {t(...remoteText.assistantInsights.evidenceAndRecommendations)} →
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
            {name(role, locale)} · {t(...remoteText.assistantInsights.recommendationsAndTasks)}
          </SheetTitle>
          <SheetDescription>
            {book.company} · {book.name} · {period.id} · v{book.revision}
          </SheetDescription>
          <p className="text-sm text-muted-foreground">
            {t(
              ...remoteText.assistantInsights.acceptingAddsAPersonalFinanceTaskWithoutChangingEntriesOrSigningDecisions
            )}
          </p>
          {progress && <p role="status">{progress}</p>}
          {!all.length && (
            <p className="fi-empty">
              {t(
                ...remoteText.assistantInsights.noInsightsThisMonthRequestAReviewOrEnableEventFollowUp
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
                    {status[i.status]} {i.priority === 'high' && t(...remoteText.assistantInsights.priority)}
                  </b>
                  <span>
                    {new Date(i.observed).toLocaleString(locale)} · v{i.revision}
                  </span>
                </div>
                <h3>{i.title}</h3>
                {stale && (
                  <p className="text-amber-600">
                    {t(...remoteText.assistantInsights.historicalResultRecheckTheCurrentVersion)}
                  </p>
                )}
                <p>{i.finding}</p>
                {i.recommendation && <p>{i.recommendation}</p>}
                {i.proposedTask && (
                  <p>
                    <b>{t(...remoteText.assistantInsights.nextStep)}</b>　{i.proposedTask}
                  </p>
                )}
                <Collapsible>
                  <CollapsibleTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="h-auto justify-start px-0 text-left">
                      {t(...remoteText.assistantInsights.evidence)} · {i.evidence.length}
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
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
                  </CollapsibleContent>
                </Collapsible>
                <div className="fi-actions">
                  {i.status === 'open' && !stale && i.proposedTask && (
                    <Button size="sm" disabled={busy} onClick={() => void decide(i, 'accepted')}>
                      {t(...remoteText.assistantInsights.addTask)}
                    </Button>
                  )}
                  {i.status === 'accepted' && !stale && (
                    <Button size="sm" disabled={busy} onClick={() => void decide(i, 'resolved')}>
                      {t(...remoteText.assistantInsights.markDone)}
                    </Button>
                  )}
                  {i.status === 'open' && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(i, 'dismissed')}>
                      {t(...remoteText.assistantInsights.dismiss)}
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
                    onClick={() => void analyze(t(...remoteText.assistantInsights.recheck) + ' ' + i.title)}
                  >
                    {t(...remoteText.assistantInsights.discuss)}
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
