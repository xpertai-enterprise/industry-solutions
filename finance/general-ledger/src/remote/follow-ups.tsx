import { useEffect, useRef, useState } from 'react'
import { Button, Icon, Sheet, SheetContent, SheetDescription, SheetTitle, cn } from '@xpert-ai/shadcn-ui'
import { ArrowRightIcon, TaskDone01Icon, HistoryIcon } from '@hugeicons/core-free-icons'
import type { FollowUpCard, FollowUpStage } from '../domain/follow-up-view'
import type { FinanceProps } from './view-types'
import { money } from '../domain/ledger'
import { Face, name, tr } from './shared'

type T = ReturnType<typeof tr>
const stages: Record<FollowUpStage, [string, string]> = {
  review: ['待复核', 'Awaiting review'],
  correct: ['待补正', 'Correction needed'],
  post: ['待记账', 'Awaiting posting'],
  verify: ['待复验', 'Awaiting recheck'],
  done: ['已完成', 'Completed'],
  blocked: ['需协调', 'Needs attention'],
  cancelled: ['已取消', 'Cancelled']
}
const events = new Map<string, [string, string]>([
  ['opened', ['创建任务', 'Task created']],
  ['retry', ['重新派发', 'Assistant reassigned']],
  ['claimed', ['认领任务', 'Claimed']],
  ['changed', ['更新状态', 'Status changed']],
  ['reminded', ['已提醒经办人', 'Handler reminded']],
  ['escalated', ['已升级给负责人', 'Escalated']],
  ['verified', ['复验通过', 'Recheck passed']],
  ['paused', ['暂停跟进', 'Follow-up paused']],
  ['resumed', ['恢复跟进', 'Follow-up resumed']],
  ['reassigned', ['重新分派', 'Reassigned']]
])

const archived = (item: FollowUpCard) => item.stage === 'cancelled' || item.stage === 'done'
const openCards = (c: FinanceProps) => c.followUps?.filter((item) => !archived(item)) ?? []
export function canContinueClose(c: FinanceProps) {
  const open = openCards(c)
  return !open.length || open.every((item) => item.canResume && !item.paused)
}
export function mayHandleVoucher(c: FinanceProps, id: string) {
  const item = c.followUps?.find((row) => row.voucherId === id && !archived(row))
  if (!item) return true
  const status = c.period.vouchers.find((v) => v.id === id)?.status
  return (
    !item.paused &&
    item.claim === 'mine' &&
    ((status === 'pending' && item.stage === 'review') || (status === 'approved' && item.stage === 'post'))
  )
}
function localTime(iso: string) {
  const value = Date.parse(iso)
  return Number.isFinite(value) ? new Date(value + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') : '—'
}

function instruction(item: FollowUpCard, t: T) {
  if (item.paused) return t('已暂停跟进，恢复后请重新核对状态。', 'Paused. Check the current status after resuming.')
  if (archived(item))
    return item.stage === 'done'
      ? t('复验已确认此项解除。', 'Recheck confirmed this issue is resolved.')
      : t('已停止跟进。', 'No further action.')
  if (item.claim === 'self')
    return t(
      '等待其他有权复核的真人认领或办理，你是制单人，不能审核或退回这张凭证。',
      'An authorized human reviewer must claim or process this task. You prepared this voucher and cannot approve or return it.'
    )
  if (item.claim === 'unavailable')
    return t('暂无合资格经办人，请由负责人核对授权。', 'No eligible handler. Ask the finance lead to check access.')
  if (item.stage === 'verify')
    return item.canResume
      ? t('本期待核事项已处理，请由有权负责人续办月结。', 'Items handled. An authorized lead can resume the close.')
      : t(
          '本项已处理，等待本期其他事项处理完毕及新一轮复验。',
          'This item was handled. Awaiting the next period recheck.'
        )
  if (item.stage === 'blocked') return t('请由负责人核查当前阻塞原因。', 'The finance lead needs to check the blocker.')
  if (item.stage === 'correct')
    return t(
      '原制单人核对退回原因，补正后重新送审。',
      'The preparer should check the return reason, correct and resubmit.'
    )
  const review = item.stage === 'review'
  if (item.claim === 'eligible')
    return review
      ? t('请先认领，再核对分录和原始依据。', 'Claim this item before checking the entries and evidence.')
      : t('请先认领，再核对复核签署和凭证版本。', 'Claim this item before checking the signature and voucher version.')
  if (item.claim === 'mine')
    return review
      ? t(
          '由你复核。请核对分录和原始依据，再决定通过或退回。',
          'Assigned to you. Check entries and evidence before approving or returning.'
        )
      : t(
          '由你记账。请核对复核签署和凭证版本。',
          'Assigned to you. Verify the signature and voucher version before posting.'
        )
  if (item.claim === 'taken') return t('其他经办人已接手。', 'Another handler has this task.')
  return review
    ? t('等待合资格复核人办理。', 'Awaiting an eligible reviewer.')
    : t('等待有记账权限的经办人办理。', 'Awaiting an authorized poster.')
}

function Advice({ text, t, compact }: { text: string; t: T; compact?: boolean }) {
  return (
    <div className="space-y-1 rounded-md bg-muted/50 px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <b className="font-medium">{t('助手建议', 'Assistant advice')}</b>
        <span className="text-muted-foreground">{t('办理权限以系统校验为准', 'The system verifies who can act.')}</span>
      </div>
      <p className={compact ? 'line-clamp-2 text-[13px]' : 'whitespace-pre-wrap leading-6'}>{text}</p>
    </div>
  )
}

function Detail({ context: p, item, close }: { context: FinanceProps; item: FollowUpCard; close: () => void }) {
  const t = tr(p.locale)
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <SheetContent className="gap-5 overflow-y-auto p-5 text-sm sm:max-w-lg [overflow-wrap:anywhere]">
        <div className="space-y-1 pr-6">
          <SheetTitle>{t('整改记录', 'Follow-up history')}</SheetTitle>
          <SheetDescription>
            {p.book.company} · {p.book.name} · {item.period}
          </SheetDescription>
        </div>
        <div className="space-y-2 rounded-lg border p-4">
          <div className="flex flex-wrap items-center gap-2 font-medium">
            <Face role={item.role} size={29} />
            {name(item.role, p.locale)} · {t(...stages[item.stage])}
            {item.amount !== undefined && <span className="ml-auto tabular-nums">{money(item.amount)}</span>}
          </div>
          <p className="text-muted-foreground">{[item.date, item.summary].filter(Boolean).join(' · ')}</p>
          <p>{instruction(item, t)}</p>
          {item.advice && <Advice text={item.advice} t={t} />}
        </div>
        <div>
          <h3 className="mb-2 font-semibold">
            {t('流转记录', 'Activity')}
            <span className="ml-2 text-xs font-normal text-muted-foreground">{t('北京时间', 'China time')}</span>
          </h3>
          <ol className="divide-y">
            {item.history.map((entry, index) => (
              <li key={index} className="flex flex-wrap items-center justify-between gap-1 py-3">
                <span>
                  {t(...(events.get(entry.event) ?? ['状态记录', 'Activity']))} · {t(...stages[entry.stage])}
                </span>
                <time className="text-xs tabular-nums text-muted-foreground">{localTime(entry.at)}</time>
              </li>
            ))}
          </ol>
          {!item.history.length && <p className="text-muted-foreground">{t('暂无流转记录', 'No activity yet')}</p>}
        </div>
        {p.book.monthCloseProjectId && p.client && (
          <Button
            variant="outline"
            onClick={async () => {
              const id = p.book.monthCloseProjectId
              if (!id || !(await p.client?.openPipeline(id)))
                p.notify(
                  t('请从项目中查看对应轮次的证据。', 'Open the project to view evidence from the relevant round.')
                )
            }}
          >
            {t('查看流水线证据', 'View pipeline evidence')}
            <Icon icon={ArrowRightIcon} />
          </Button>
        )}
      </SheetContent>
    </Sheet>
  )
}

export function FollowUps({
  context: p,
  view,
  selected
}: {
  context: FinanceProps
  view?: (id: string) => void
  selected?: string
}) {
  const { book, page, period, client, locale } = p
  const t = tr(locale)
  const [busy, lock] = useState(false)
  const [error, warn] = useState('')
  const [all, expand] = useState(false)
  const [detail, inspect] = useState<string>()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // Recheck delayed Assistant receipts and stage hand-offs after a successful voucher write.
  // Only the host supplies new status. Never replay the write or interrupt unsaved work.
  const sync = p.followUps
    ?.filter((item) => {
      if (item.paused || archived(item)) return false
      if (item.assistant === 'waiting' || item.assistant === 'running') return true
      const voucher = period.vouchers.find((v) => v.id === item.voucherId)
      return (
        !!voucher &&
        ((item.stage === 'review' && voucher.status !== 'pending') ||
          (item.stage === 'post' && voucher.status !== 'approved') ||
          (item.stage === 'correct' && voucher.status === 'pending'))
      )
    })
    .map((item) => item.id + item.stage + item.assistant)
    .join(',')
  const reload = useRef(p.refresh)
  reload.current = p.refresh
  useEffect(() => {
    if (!sync || !client) return
    const timers = [2000, 6000, 14000, 30000, 60000].map((delay) =>
      window.setTimeout(() => {
        if (!document.hidden) void reload.current?.(true)
      }, delay)
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [client, sync, book.id, period.id, page])
  if (!client || !book.team || client.assistantRole === 'analyst') return null
  const current = p.followUps?.filter((item) => !selected || item.voucherId === selected) ?? []
  const active = current.filter((item) => !archived(item))
  const history = current.filter(archived)
  const visible = all ? [...active, ...history] : active.slice(0, 2)
  const card = current.find((item) => item.id === detail)
  const canCheck =
    page === 'close' &&
    p.allows?.('reconcileFollowUps') &&
    !!book.monthCloseProjectId &&
    period.status === 'open' &&
    period.monthCloseStatus?.completed?.includes('check_journals') &&
    !p.data?.closing?.transfer &&
    !current.length &&
    (p.data?.closing?.total ?? 0) > (p.data?.closing?.posted ?? 0)
  if (!current.length && !canCheck) return null
  async function perform(item?: FollowUpCard, operation: 'claim' | 'retry' = 'claim') {
    if (busy || !client) return
    lock(true)
    warn('')
    try {
      const ticket = item && { id: item.id, version: item.version, operation }
      const count = await client.followUp(book, period.id, ticket)
      if (!mounted.current) return
      p.notify(
        operation === 'retry'
          ? t('已重新请求助手跟进', 'Assistant follow-up requested again')
          : item
            ? t('已认领整改任务', 'Task claimed')
            : count
              ? t('已核查 ' + count + ' 项整改任务', 'Checked ' + count + ' follow-up(s)')
              : t('当前没有可新增的整改任务', 'No new follow-ups to create')
      )
    } catch (err) {
      if (mounted.current)
        warn(
          err instanceof Error ? err.message : t('请刷新后核对任务状态。', 'Please refresh and check the task status.')
        )
    } finally {
      if (mounted.current) await p.refresh?.()
      if (mounted.current) lock(false)
    }
  }
  return (
    <section
      className="mb-4 min-w-0 rounded-xl border bg-card text-sm text-card-foreground [overflow-wrap:anywhere]"
      aria-label={t('月结整改', 'Close follow-ups')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Icon icon={TaskDone01Icon} className="size-[18px] text-primary" />
          <h2 className="font-semibold">{t('月结整改', 'Close follow-ups')}</h2>
          <span className="text-xs tabular-nums text-muted-foreground">
            {period.id}
            {current.length > 0 && ' · ' + t(active.length + ' 项跟进中', active.length + ' open')}
          </span>
        </div>
        {canCheck && (
          <Button disabled={busy} size="sm" onClick={() => void perform()}>
            {busy ? t('核查中…', 'Checking…') : t('核查并生成整改任务', 'Check and create tasks')}
          </Button>
        )}
        {current.length > Math.min(active.length, 2) && (
          <Button size="sm" variant="outline" onClick={() => expand(!all)}>
            {all ? t('收起', 'Collapse') : t('查看全部', 'View all') + ' (' + current.length + ')'}
          </Button>
        )}
      </div>
      {canCheck && (
        <p className="px-4 pb-3 text-[13px] text-muted-foreground">
          {t(
            '有未记账凭证。核查本轮后，符合条件的事项将交给相应岗位跟进。',
            'Unposted vouchers remain. Check this round to assign eligible items to the appropriate roles.'
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="px-4 pb-3 text-destructive">
          {error}
        </p>
      )}
      {visible.map((item) => {
        const mine = item.claim === 'mine' && !item.paused
        const onReviewPage = page === 'review'
        const journal = item.stage === 'correct'
        const dest = journal ? 'journal' : 'review'
        const canOpen = item.voucherId && item.voucherId !== selected && (view || p.canVisit?.(dest))
        const canRetry =
          page === 'close' &&
          item.canRetry === true &&
          !item.paused &&
          !archived(item) &&
          p.allows?.('reconcileFollowUps')
        const canClaim =
          !item.paused &&
          item.claim === 'eligible' &&
          onReviewPage &&
          p.allows?.('claimFollowUp') &&
          ['review', 'post'].includes(item.stage)
        const roleName = name(item.role, locale)
        const issue = item.stage === 'blocked' || item.claim === 'unavailable' || item.notice === 'escalate'
        const action =
          mine && item.stage === 'review' && onReviewPage
            ? t('去复核', 'Review voucher')
            : mine && item.stage === 'post' && onReviewPage
              ? t('去记账', 'Open for posting')
              : journal && page === 'journal' && p.allows?.('save')
                ? t('去补正', 'Correct voucher')
                : t('查看凭证', 'View voucher')
        const actor =
          item.role === 'director'
            ? t('负责人', 'Finance lead')
            : item.stage === 'post'
              ? t('记账岗', 'Posting')
              : item.stage === 'correct'
                ? t('原制单人', 'Preparer')
                : t('复核岗', 'Reviewer')
        return (
          <div key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <div className="min-w-0 flex-1 basis-64 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'rounded-md bg-muted px-2 py-1 text-xs font-medium',
                    issue ? 'text-destructive' : 'text-primary'
                  )}
                >
                  {item.paused ? t('暂停跟进', 'Paused') : t(...stages[item.stage])}
                </span>
                <span className="text-xs text-muted-foreground">{item.date}</span>
                {item.summary && <b className="font-medium">{item.summary}</b>}
                {item.amount !== undefined && <b className="font-semibold tabular-nums">{money(item.amount)}</b>}
                {item.notice === 'escalate' && (
                  <span className="text-xs text-destructive">{t('已升级', 'Escalated')}</span>
                )}
                {item.notice === 'remind' && (
                  <span className="text-xs text-muted-foreground">{t('已提醒', 'Reminder sent')}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <Face role={item.role} size={23} />
                <span>{t(roleName + ' 跟进', roleName + ' follows up')}</span>
                <span>· {t('第 ' + item.round + ' 轮', 'Round ' + item.round)}</span>
                {!archived(item) && (
                  <span>
                    · {t('经办', 'Handler')} {actor}
                  </span>
                )}
                <time className="tabular-nums">{localTime(item.since)}</time>
              </div>
              <p className="text-[13px]">{instruction(item, t)}</p>
              {item.advice && <Advice text={item.advice} t={t} compact />}
              {!item.paused && !archived(item) && item.assistant !== 'submitted' && (
                <p className="text-xs text-muted-foreground">
                  {item.assistant === 'unavailable'
                    ? t('助手跟进待恢复，授权人员仍可办理。', 'Assistant unavailable. Authorized staff may continue.')
                    : item.assistant === 'running'
                      ? t('助手正在核对…', 'Assistant checking…')
                      : t('等待助手核对', 'Awaiting assistant review')}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => inspect(item.id)}>
                <Icon icon={HistoryIcon} />
                {t('记录', 'History')}
              </Button>
              {canOpen && (
                <Button
                  size="sm"
                  variant={mine ? 'default' : 'outline'}
                  onClick={() => {
                    if (!item.voucherId) return
                    if (view) {
                      if (period.vouchers.some((v) => v.id === item.voucherId)) view(item.voucherId)
                      else p.notify(t('凭证已变化，请刷新账簿。', 'Voucher changed. Refresh the book.'))
                    } else p.go(dest, item.voucherId)
                  }}
                >
                  {action}
                  <Icon icon={ArrowRightIcon} />
                </Button>
              )}
              {canRetry && (
                <Button disabled={busy} size="sm" onClick={() => void perform(item, 'retry')}>
                  {t('重新请助手跟进', 'Ask assistant again')}
                </Button>
              )}
              {canClaim && (
                <Button disabled={busy} size="sm" onClick={() => void perform(item)}>
                  {t('认领任务', 'Claim task')}
                </Button>
              )}
              {page === 'overview' && item.canResume && p.canVisit?.('close') && (
                <Button size="sm" onClick={() => p.go('close')}>
                  {t('前往复验', 'Open recheck')}
                </Button>
              )}
            </div>
          </div>
        )
      })}
      {card && <Detail item={card} context={p} close={() => inspect(undefined)} />}
    </section>
  )
}
