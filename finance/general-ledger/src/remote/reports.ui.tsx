import { type ReactNode } from 'react'
import { Icon, Badge, Button, TableCell, TableRow, cn } from '@xpert-ai/shadcn-ui'
import { Download01Icon } from '@hugeicons/core-free-icons'
import { money, posted } from '../domain/ledger'
import type { FinanceProps } from './view-types'
import type { Voucher } from '../domain/types'
import { labels, version, type Labels } from './reports.locale'
import { csv, type Cell } from './reports.model'
import { Partner } from './shared'

export const tableStyle =
  'text-[13px] tabular-nums [&_th]:h-9 [&_th]:bg-muted/50 [&_th]:text-xs [&_th]:text-muted-foreground [&_td]:py-1.5 [&_th:first-child]:pl-3 [&_td:first-child]:pl-3 [&_td:last-child]:pr-3 [&_th:last-child]:pr-3'
export const linkStyle =
  'h-auto max-w-full justify-start rounded-sm px-0 py-0.5 text-[13px] font-medium text-primary underline-offset-4 hover:underline'
export const number = (n: number) => money(n).replace('¥', '')
export const direction = (t: Labels, n: number) => (n > 0 ? t.dr : n < 0 ? t.cr : t.zero)
export const directed = (t: Labels, n: number) => direction(t, n) + ' ' + money(Math.abs(n))

export function Amount({ n, strong = false }: { n: number; strong?: boolean }) {
  return (
    <TableCell className={cn('text-right tabular-nums', strong && 'font-medium', !n && 'text-muted-foreground')}>
      {number(n)}
    </TableCell>
  )
}

export function Directed({ t, n }: { t: Labels; n: number }) {
  return (
    <TableCell className="text-right tabular-nums">
      <span className="mr-1.5 text-xs text-muted-foreground">{direction(t, n)}</span>
      {number(Math.abs(n))}
    </TableCell>
  )
}

export function Empty({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <TableRow>
      <TableCell colSpan={cols} className="h-16 text-center text-muted-foreground">
        {children}
      </TableCell>
    </TableRow>
  )
}

export function VoucherLink({ p, voucher }: { p: FinanceProps; voucher: Voucher }) {
  const t = labels[p.locale]
  const id = voucher.number ?? voucher.id
  const historical = !voucher.date.startsWith(p.period.id + '-')
  if (p.canVisit?.('journal') === false && p.canVisit?.('review') === false) return <span>{id}</span>
  const label = historical ? voucher.date.slice(0, 7) + ' · ' + id : id
  return (
    <Button
      variant="link"
      className={linkStyle}
      aria-label={t.inspect + ' ' + label}
      title={historical ? t.earlier : undefined}
      onClick={() => p.go(p.canVisit?.('journal') === false ? 'review' : 'journal', voucher.id)}
    >
      {label}
    </Button>
  )
}

export function Frame({
  p,
  title,
  note,
  advice,
  actions,
  controls,
  rows,
  children,
  disabled
}: {
  p: FinanceProps
  title: string
  note?: ReactNode
  advice: string
  actions?: ReactNode
  controls?: ReactNode
  rows: Cell[][]
  children: ReactNode
  disabled?: boolean
}) {
  const { book, period, locale } = p
  const t = labels[locale]
  const state = version(t, period)
  const close = period.closeRun
  const signed = period.reportRun
  const count = period.postedVoucherCount ?? posted(period).length
  const excluded = period.vouchers.length ? period.vouchers.length - count : undefined
  async function download() {
    if (p.canExport === false || (p.authorizeExport && !(await p.authorizeExport()))) return
    const data = csv([
      [title, t.company, book.company, t.book, book.name, t.period, period.id],
      [t.version, state, t.currency, t.posted, t.periods(count)],
      ...(close ? [[t.closeRun, close.id, t.cutoff(close.cutoffSeq)]] : []),
      ...(signed
        ? [[t.reportRun, signed.id, t.definition(signed.definitionVersion), t.publishedBy, signed.publishedBy]]
        : []),
      ...rows
    ])
    try {
      const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }))
      try {
        const a = document.createElement('a')
        a.href = url
        a.download = [book.company, book.name, period.id, title, state].join('_').replace(/[\\/:*?"<>|]/g, '_') + '.csv'
        a.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 10000)
      }
    } catch {
      p.notify(t.exportError)
    }
  }
  return (
    <section className="@container min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">{controls}</div>
        <div className="flex flex-wrap items-center gap-2">
          {p.canExport !== false && (
            <Button variant="outline" size="sm" onClick={download} disabled={disabled}>
              <Icon icon={Download01Icon} aria-hidden />
              {t.export}
            </Button>
          )}
          {actions}
        </div>
      </div>
      <Partner role="analyst" locale={locale}>
        {advice}
      </Partner>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <Badge variant={period.published ? 'success' : period.status === 'open' ? 'warning' : 'secondary'}>
          {state}
        </Badge>
        <span>{period.id}</span>
        <span>·</span>
        <span>{t.currency}</span>
        <span>·</span>
        <span>{t.periods(count)}</span>
        {close && <span title={t.closeRun + ' · ' + close.id}>· {t.cutoff(close.cutoffSeq)}</span>}
        {signed && <span title={t.reportRun + ' · ' + signed.id}>· {t.definition(signed.definitionVersion)}</span>}
        {excluded !== undefined && excluded > 0 && <Badge variant="warning">{t.excluded(excluded)}</Badge>}
        <div className="ml-auto flex flex-wrap items-center gap-2">{note}</div>
      </div>
      {children}
    </section>
  )
}
