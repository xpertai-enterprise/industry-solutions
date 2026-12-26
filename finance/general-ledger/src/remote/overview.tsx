import { monthEnd } from '../domain/book'
import { useState } from 'react'
import {
  Icon,
  type IconSvgElement,
  Button,
  Table,
  TableRow,
  TableBody,
  TableHead,
  TableHeader,
  TableCell,
  cn
} from '@xpert-ai/shadcn-ui'
import {
  ArrowDownLeftIcon,
  ArrowLeftRightIcon,
  ArrowRight01Icon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  BankIcon,
  ChartIncreaseIcon,
  ChartLineDataIcon,
  ScrollTextIcon
} from '@hugeicons/core-free-icons'
import { dailyCash } from '../domain/page-data'
import { CloseProgress } from './close-progress'
import { statement, money } from '../domain/ledger'
import { Face, team, name, title, tr } from './shared'
import { priority, signal } from './team'
import type { FinanceProps, Page } from './view-types'

function Trend({ p }: { p: FinanceProps }) {
  const [metric, set] = useState<'bank' | 'net'>('bank')
  const [day, focus] = useState<number>()
  const t = tr(p.locale),
    s = p.data?.snapshot ?? statement(p.book, p.period),
    n = Number(monthEnd(p.period.id).slice(-2))
  const daily = p.data?.daily ?? dailyCash(p.book, p.period)
  let total = metric === 'bank' ? s.bankOpening : 0
  const vals = daily.map((v) => (total += v))
  const high = Math.max(...vals),
    low = Math.min(...vals)
  const step = Math.max(1, Math.pow(10, Math.floor(Math.log10(high - low || 100)) - 1))
  const unit = Math.ceil((high - low || 100) / 4 / step) * step
  const bottom = Math.floor((low - (unit * 5 - (high - low)) / 2) / step) * step
  const x = (i: number) => (100 * i) / (n - 1),
    y = (v: number) => 100 - ((v - bottom) / (5 * unit)) * 100
  const path = vals.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join(' ')
  const ticks = [0, 1, 2, 3, 4, 5].map((i) => bottom + i * unit)
  const i = day ?? n - 1
  return (
    <div className="fn-card fn-trend">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <h2 className="font-semibold text-[15px]">{t('资金走势', 'Cash movements')}</h2>
        <div className="flex gap-1 bg-muted/80 p-0.5 rounded-lg">
          {(['bank', 'net'] as const).map((k) => (
            <Button
              key={k}
              variant={metric === k ? 'outline' : 'ghost'}
              size="xs"
              aria-pressed={metric === k}
              onClick={() => {
                set(k)
                focus(undefined)
              }}
            >
              {k === 'bank' ? t('资金余额', 'Balance') : t('累计净流量', 'Net flows')}
            </Button>
          ))}
        </div>
      </div>
      <div className="flex gap-x-5 gap-y-1 flex-wrap text-xs text-muted-foreground mt-3">
        <span>
          {t('流入', 'In')} <b className="text-foreground font-medium">{money(s.cashIn)}</b>
        </span>
        <span>
          {t('流出', 'Out')} <b className="text-foreground font-medium">{money(s.cashOut)}</b>
        </span>
        <span className="ml-auto text-primary tabular-nums">
          {p.period.id.slice(-2)}/{String(i + 1).padStart(2, '0')}　{money(vals[i])}
        </span>
      </div>
      <div
        className="fn-plot"
        role="img"
        aria-label={t('按日资金变动，期末 ', 'Daily cash trend, ending at ') + money(vals[n - 1])}
        onPointerLeave={() => focus(undefined)}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          focus(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width) * (n - 1)))))
        }}
      >
        {ticks.map((v, j) => (
          <div key={j} className="fn-gridline" style={{ bottom: j * 20 + '%' }}>
            <span>{Number.isInteger(v / 100) ? (v / 100).toLocaleString('en-US') : Number((v / 100).toFixed(2))}</span>
          </div>
        ))}
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="finance-cash" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity=".21" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path d={path + ' L100 100 L0 100 Z'} fill="url(#finance-cash)" />
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="fn-dot" style={{ left: x(i) + '%', top: y(vals[i]) + '%' }} />
        {[0, 5, 11, 17, 23, n - 1].map((j) => (
          <span className="fn-axis" key={j} style={{ left: x(j) + '%' }}>
            {String(j + 1).padStart(2, '0')}
          </span>
        ))}
      </div>
    </div>
  )
}

export function Overview(p: FinanceProps) {
  const { book, period, locale, go } = p,
    t = tr(locale),
    s = p.data?.snapshot ?? statement(book, period),
    note = priority(p)
  const index = book.periods.indexOf(period)
  const prev = book.periods[index - 1]
  const prior = prev && new Date(period.id + '-01T00:00:00Z')
  if (prior) prior.setUTCMonth(prior.getUTCMonth() - 1)
  const work = p.data?.work
  const info: import('../lib/session').FinanceProjection = book
  const before =
    prev && prior?.toISOString().startsWith(prev.id)
      ? p.client
        ? info.dashboard?.[prev.id]?.snapshot
        : statement(book, prev)
      : undefined
  const metrics: [string, number, number | undefined, Page, string, IconSvgElement, string][] = [
    [t('货币资金', 'Cash'), s.bank, s.bankOpening, 'reports', 'assets', BankIcon, 'mint'],
    [t('本月利润', 'Profit'), s.profit, before?.profit, 'reports', 'income', ChartLineDataIcon, 'blue'],
    [t('应收账款', 'Receivables'), s.ar, before?.ar, 'ledger', 'aux:1122', ArrowDownLeftIcon, 'sand'],
    [t('应付账款', 'Payables'), s.ap, before?.ap, 'ledger', 'aux:2202', ArrowUpRightIcon, 'lilac']
  ]
  if (p.client)
    metrics.push(
      [t('本月收入', 'Revenue'), s.revenue, before?.revenue, 'reports', 'income', ChartIncreaseIcon, 'mint'],
      [
        t('现金净变动', 'Net cash change'),
        s.cashChange,
        before?.cashChange,
        'reports',
        'cash',
        ArrowLeftRightIcon,
        'blue'
      ]
    )
  const recent = [...period.vouchers].reverse().slice(0, 5)
  const labels = {
    draft: t('草稿', 'Draft'),
    returned: t('退回', 'Returned'),
    pending: t('待复核', 'Pending'),
    approved: t('待记账', 'Approved'),
    posted: t('已记账', 'Posted')
  }
  return (
    <div className="fn-overview">
      {!p.client && (
        <section className="fn-lead">
          <Face role={note.role} size={46} />
          <div className="flex-1 min-w-36">
            <div className="flex gap-2 items-baseline">
              <strong>{name(note.role, locale)}</strong>
              <span className="text-muted-foreground text-xs">
                {title(note.role, locale)} · {t('本期安排', 'Next step')}
              </span>
            </div>
            <p className="mt-1 text-[13px] leading-5">{note.message}</p>
          </div>
          <Button size="sm" onClick={() => go(note.page, note.focus)}>
            {note.label}
            <Icon icon={ArrowRightIcon} />
          </Button>
        </section>
      )}
      <section className={cn('fn-metrics', p.client && 'fi-six')}>
        {metrics.map(([label, amount, basis, page, focus, glyph, color]) => {
          const delta = basis === undefined ? undefined : amount - basis
          return (
            <Button
              key={label}
              className="fn-metric"
              variant="ghost"
              onClick={() => (p.canVisit?.(page) === false ? go('reports', 'assets') : go(page, focus))}
            >
              <span className="flex items-center gap-2 font-normal">
                <span className={'fn-metric-icon ' + color}>
                  <Icon icon={glyph} size={16} />
                </span>
                {label}
                <Icon icon={ArrowRight01Icon} className="ml-auto text-muted-foreground" />
              </span>
              <strong>{money(amount)}</strong>
              <span className="text-xs font-normal text-muted-foreground">
                {delta === undefined
                  ? t('本期已记账口径', 'Posted only')
                  : t('较' + (page === 'reports' && focus !== 'assets' ? '上月' : '期初') + ' ', 'Change ')}
                {delta !== undefined && (
                  <span className={cn('tabular-nums font-medium', delta !== 0 && 'text-foreground')}>
                    {delta > 0 ? '+' : ''}
                    {money(delta)}
                  </span>
                )}
              </span>
            </Button>
          )
        })}
      </section>
      <div className="fn-two">
        <Trend p={p} />
        <div className="fn-card fn-people">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-[15px]">{t('财务团队', 'Finance team')}</h2>
            {p.canVisit?.('team') !== false && (
              <Button className="text-xs px-0" size="sm" variant="link" onClick={() => go('team')}>
                {t('经营协作', 'Decisions')}
                <Icon icon={ArrowRight01Icon} />
              </Button>
            )}
          </div>
          <div className="grid gap-1">
            {(p.assistantRole === 'solo' ? (['solo'] as const) : team).map((r) => (
              <div className="fn-person" key={r}>
                <Face role={r} size={35} />
                <span className="min-w-0 flex-1 grid gap-0.5 text-left">
                  <span className="flex items-baseline gap-2">
                    <b className="font-semibold">{name(r, locale)}</b>
                    <span className="font-normal text-xs text-muted-foreground">{title(r, locale)}</span>
                  </span>
                  <span className="truncate font-normal text-xs text-muted-foreground">
                    {work
                      ? {
                          director: work.ready
                            ? t('已具备结转条件', 'Ready for transfer')
                            : t('跟进月结检查', 'Review close checks'),
                          accountant:
                            t('待整理 ', 'Drafts ') + work.drafts + t(' · 待制证 ', ' · Unlinked ') + work.unlinked,
                          reviewer:
                            t('待审核 ', 'Pending ') +
                            work.pending +
                            t(' · 已记账 ', ' · Posted ') +
                            work.posted +
                            ' / ' +
                            work.total,
                          analyst:
                            t('收入 ', 'Revenue ') +
                            money(s.revenue) +
                            t(' · 现金净变动 ', ' · Cash Δ ') +
                            money(s.cashChange),
                          solo: t('全流程自查与确认', 'Self-check and confirm each step')
                        }[r]
                      : signal(p, r)}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {p.client ? (
        <CloseProgress p={p} compact />
      ) : (
        <div className="fn-card overflow-hidden">
          <div className="flex gap-2 px-5 pt-4 pb-3 items-center justify-between">
            <h2 className="text-[15px] font-semibold">{t('最近凭证', 'Recent vouchers')}</h2>
            <Button variant="link" className="px-0 text-xs" size="sm" onClick={() => go('journal')}>
              {t('查看全部', 'View all')}
              <Icon icon={ArrowRightIcon} />
            </Button>
          </div>
          <Table className="text-[13px]">
            <TableHeader className="bg-muted/60">
              <TableRow>
                {[
                  t('日期', 'Date'),
                  t('凭证号', 'Number'),
                  t('业务摘要', 'Summary'),
                  t('借贷各方金额', 'Amount per side'),
                  t('状态', 'Status')
                ].map((label, i) => (
                  <TableHead className={cn('px-5', i === 3 && 'text-right')} key={label}>
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="px-5 text-muted-foreground">{v.date}</TableCell>
                  <TableCell className="px-5">{v.number ?? '—'}</TableCell>
                  <TableCell className="px-5">
                    <Button size="sm" variant="link" className="px-0" onClick={() => go('journal', v.id)}>
                      <span className="max-w-60 truncate">{v.summary || t('未命名草稿', 'Untitled')}</span>
                    </Button>
                  </TableCell>
                  <TableCell className="px-5 text-right tabular-nums">
                    {money(v.entries.reduce((n, r) => n + r.debit, 0))}
                  </TableCell>
                  <TableCell className="px-5">
                    <span className="fn-state">{labels[v.status]}</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!recent.length && (
            <div className="text-sm text-muted-foreground text-center py-6">
              {t('本期还没有凭证', 'No entries yet')}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
