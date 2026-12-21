import { Quote } from './Quote'
import { useState } from 'react'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn
} from '@xpert-ai/shadcn-ui'
import {
  ArrowRight01Icon,
  ArrowUpRightIcon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  FileVerifiedIcon
} from '@hugeicons/core-free-icons'
import { money, posted, statement, value } from '../domain/ledger'
import type { FinanceProps } from './view-types'
import type { Voucher } from '../domain/types'
import { labels, metricName, version } from './reports.locale'
import {
  amount,
  cashBridge,
  statementRows,
  groupedLedger,
  periodsTo,
  reportRows,
  trace,
  type Metric,
  type Posting,
  type Report
} from './reports.model'
import { Amount, Directed, Frame, VoucherLink, linkStyle, number, tableStyle } from './reports.ui'

const tabs: Report[] = ['assets', 'income', 'cash']
type Selection = { id: Metric; comparison: boolean }

export function Statements(p: FinanceProps) {
  const { book, period, locale, focus } = p
  const t = labels[locale]
  const [tab, setTab] = useState<Report>(tabs.find((x) => x === focus) ?? 'assets')
  const [selection, select] = useState<Selection>()
  const start = periodsTo(book, period)[0].id
  const projected = p.data?.statements
  const result = p.data?.snapshot ?? statement(book, period)
  const items = (
    projected ? projected[tab].map((row) => ({ ...row, accounts: () => false })) : statementRows(book, period, tab)
  ).map((row) => ({
    ...row,
    title: metricName(locale, row.id, tab === 'cash')
  }))
  const selected = items.find((row) => row.id === selection?.id)
  const cash =
    period.reportRun?.rows.find((row) => row.report === 'cash' && row.id === 'operating')?.current ??
    amount(result, 'operating')
  const bridge = tab === 'cash' && (projected ? projected.bridge : cashBridge(book, period, result))
  const signed = (n: number) => (n > 0 ? '+' : '') + money(n)
  const advice =
    tab === 'assets'
      ? t.bsText(money(result.assets), money(result.ar))
      : tab === 'income'
        ? t.plText(money(result.revenue), money(result.cost), money(result.profit))
        : bridge
          ? t.cashBridge(
              money(result.profit),
              money(cash),
              signed(bridge.gap),
              signed(bridge.receivables),
              signed(bridge.payables),
              signed(bridge.payroll)
            )
          : t.cashText(money(cash), money(result.profit), money(cash - result.profit))
  const difference =
    tab === 'assets'
      ? result.assets - result.liabilities - result.equity
      : result.bank - result.bankOpening - result.cashChange
  const current = tab === 'assets' ? t.closing : t.amount
  const comparison = tab === 'assets' ? t.opening : t.from(start)
  const check =
    tab === 'income' ? null : difference ? (
      <span className="text-destructive">{t.mismatch(money(Math.abs(difference)))}</span>
    ) : (
      <span className="inline-flex items-center gap-1 text-primary">
        <Icon icon={CheckmarkCircle02Icon} className="size-3.5" aria-hidden />
        {tab === 'assets' ? t.tie : t.cashTied}
      </span>
    )
  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        if (next === 'assets' || next === 'income' || next === 'cash') {
          select(undefined)
          setTab(next)
        }
      }}
      className="min-w-0"
    >
      <Frame
        p={p}
        title={t[tab]}
        advice={advice}
        note={check}
        controls={
          <TabsList className="h-auto! max-w-full flex-wrap">
            {tabs.map((id) => (
              <TabsTrigger key={id} value={id} className="px-2 text-[13px]">
                {t[id]}
              </TabsTrigger>
            ))}
          </TabsList>
        }
        actions={
          p.client ? (
            p.canVisit?.('close') && !period.published ? (
              <Button variant="outline" size="sm" onClick={() => p.go('close')}>
                {t.toClose}
                <Icon icon={ArrowRight01Icon} />
              </Button>
            ) : null
          ) : period.status !== 'closed' ? (
            <Button variant="outline" size="sm" onClick={() => p.go('close')}>
              {t.toClose}
              <Icon icon={ArrowRight01Icon} aria-hidden />
            </Button>
          ) : (
            !period.published && <Publish {...p} />
          )
        }
        rows={[[t.item, current, comparison], ...items.map((r) => [r.title, r.current, r.comparison])]}
      >
        <TabsContent value={tab} className="space-y-2">
          <div className="overflow-hidden rounded-md border">
            <Table className={cn(tableStyle, 'fn-statement [&_td]:py-1!')}>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/2">{t.item}</TableHead>
                  <TableHead className="text-right">{current}</TableHead>
                  <TableHead className="text-right">{comparison}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map(({ id, title, current: n, comparison: otherAmount, total }) => (
                  <TableRow key={id} className={cn('group', total && 'bg-muted/45')}>
                    <TableCell className="min-w-36 whitespace-normal">
                      <Button
                        variant="link"
                        className={cn(
                          linkStyle,
                          'whitespace-normal text-left text-foreground group-hover:text-primary',
                          total ? 'font-semibold' : 'font-normal'
                        )}
                        onClick={() => select({ id, comparison: false })}
                      >
                        {title}
                        <Icon
                          icon={ArrowRight01Icon}
                          aria-hidden
                          className="size-3.5 text-muted-foreground group-hover:text-primary"
                        />
                      </Button>
                    </TableCell>
                    {[n, otherAmount].map((amt, i) => (
                      <TableCell key={i} className="min-w-28 text-right">
                        <Button
                          variant="link"
                          className={cn(
                            linkStyle,
                            'tabular-nums',
                            i || amt === 0 ? 'text-muted-foreground' : 'text-foreground',
                            total ? 'font-semibold' : 'font-normal',
                            'hover:text-primary'
                          )}
                          aria-label={[title, i ? comparison : current, number(amt), t.trace].join(' ')}
                          onClick={() => select({ id, comparison: !!i })}
                        >
                          {number(amt)}
                        </Button>
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
            <span>{t.lineHint}</span>
            {tab !== 'assets' && <span>{t.basis(start)}</span>}
            {tab === 'cash' && <span>{t.flowHint}</span>}
          </div>
        </TabsContent>
      </Frame>
      {selection && selected && (
        <Provenance
          p={p}
          report={tab}
          row={selected}
          close={() => select(undefined)}
          scope={selection.comparison ? comparison : current}
          title={selected.title}
          comparison={selection.comparison}
          expected={selection.comparison ? selected.comparison : selected.current}
        />
      )}
    </Tabs>
  )
}

function Publish(p: FinanceProps) {
  const t = labels[p.locale]
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm">
          <Icon icon={FileVerifiedIcon} aria-hidden />
          {t.publish}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.prompt}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.publication(p.book.company + ' · ' + p.book.name, p.period.id)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={() => p.run({ type: 'publish' })}>{t.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Provenance({
  p,
  report,
  row,
  close,
  scope,
  title,
  comparison,
  expected
}: {
  p: FinanceProps
  report: Report
  row: (typeof reportRows)[Report][number]
  close: () => void
  scope: string
  title: string
  comparison: boolean
  expected: number
}) {
  const { book, period, locale } = p
  const t = labels[locale]
  const [dimension, setDimension] = useState<string>()
  const item = p.data?.statements?.[report].find((x) => x.id === row.id)
  const parts = item && (comparison ? item.previousParts : item.currentParts)
  const accounts = parts ? [] : trace(book, period, report, row, comparison)
  const openingOnly = row.basis === 'opening' || (report === 'assets' && comparison)
  const position = row.basis === 'closing' || row.basis === 'opening'
  const formula = openingOnly
    ? t.formulaOpening
    : row.basis === 'cash'
      ? t.formulaCash
      : row.id === 'profit'
        ? t.formulaProfit
        : row.basis === 'activity'
          ? t.formulaIncome
          : row.id === 'result'
            ? t.formulaResult
            : t.formulaClosing
  const all = parts ? parts.reduce((n, a) => n + a.contribution, 0) : accounts.reduce((n, a) => n + a.contribution, 0)
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <SheetContent showCloseButton={false} className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="border-b pr-14">
          <SheetTitle>
            {title} · {money(expected)}
          </SheetTitle>
          <SheetDescription className="break-words text-xs">
            {t.trace} · {period.id} · {scope} · {version(t, period)}
            {period.reportRun && (
              <span className="mt-1 block">
                {t.definition(period.reportRun.definitionVersion)} · {t.cutoff(period.reportRun.cutoffSeq)} ·{' '}
                {period.reportRun.publishedBy}
              </span>
            )}
          </SheetDescription>
          <Quote p={p} selection={{ kind: 'report', metric: row.id, comparison }} onAdded={close} />
          <SheetClose asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t.close} className="absolute right-3 top-3">
              <Icon icon={Cancel01Icon} aria-hidden />
            </Button>
          </SheetClose>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
          <div className="space-y-1">
            <p>{formula}</p>
            <p className="text-xs text-muted-foreground">
              {t.contribution} · {row.factor === 1 ? t.debited : t.credited} · {t.currency}
            </p>
            {all !== expected && (
              <p className="text-destructive" role="alert">
                {t.drillError}
              </p>
            )}
          </div>
          {parts?.map((a) => (
            <div key={a.code} className="flex flex-wrap items-center justify-between gap-2 border-b py-3">
              <span>
                {p.canVisit?.('ledger') ? (
                  <Button variant="link" size="sm" onClick={() => p.go('ledger', a.code)}>
                    {a.code} · {a.name}
                  </Button>
                ) : (
                  a.code + ' · ' + a.name
                )}
              </span>
              <strong className="tabular-nums">{money(a.contribution)}</strong>
            </div>
          ))}
          {!parts?.length && !accounts.length && <div className="text-muted-foreground">{t.noAccount}</div>}
          {accounts.map(({ account, contribution, opening, entries, previous, initial }) => {
            const groups =
              account.aux && accounts.length === 1 && position && !openingOnly
                ? groupedLedger(book, period, account.code)
                : []
            const filtered = entries.filter(({ entry }) => dimension === undefined || (entry.aux ?? '') === dimension)
            return (
              <section key={account.code} className="space-y-2 border-t pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold [overflow-wrap:anywhere]">
                    {account.code} {account.name}
                  </h3>
                  <span className="font-semibold tabular-nums">{money(contribution)}</span>
                </div>
                {position && (
                  <Collapsible defaultOpen={openingOnly}>
                    <CollapsibleTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full justify-between bg-muted/40 text-xs text-muted-foreground [&[aria-expanded=true]>svg]:rotate-90"
                      >
                        <Icon icon={ArrowRight01Icon} aria-hidden />
                        <span className="mr-auto">{t.priorOpening}</span>
                        <span className="tabular-nums">{money(row.factor * opening)}</span>
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="space-y-2 py-2">
                      {initial.map((entry, index) => (
                        <div key={index} className="flex flex-wrap justify-between gap-2 text-xs">
                          <span>{[t.openingOrigin, entry.aux, entry.memo].filter(Boolean).join(' · ')}</span>
                          <span className="tabular-nums">{money(row.factor * value(entry))}</span>
                        </div>
                      ))}
                      {(!previous.length || !!initial.length) && (
                        <Button variant="link" className={linkStyle} onClick={() => p.go('opening')}>
                          {t.openingLink}
                          <Icon icon={ArrowUpRightIcon} aria-hidden />
                        </Button>
                      )}
                      <Evidence p={p} postings={previous} />
                    </CollapsibleContent>
                  </Collapsible>
                )}
                {!!groups.length && (
                  <div className="overflow-hidden rounded-md border">
                    <Table className={cn(tableStyle, 'text-xs')}>
                      <TableHeader>
                        <TableRow>
                          {[t.breakdown, t.openingShort, t.debit, t.credit, t.closingShort].map((h, i) => (
                            <TableHead key={h} className={cn(i > 0 && 'text-right')}>
                              {h}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {groups.map((g) => (
                          <TableRow key={g.name} data-state={dimension === g.name ? 'selected' : undefined}>
                            <TableCell>
                              <Button
                                variant="link"
                                className={linkStyle}
                                aria-pressed={dimension === g.name}
                                onClick={() => setDimension(dimension === g.name ? undefined : g.name)}
                              >
                                {g.name || t.unassigned}
                              </Button>
                            </TableCell>
                            <Directed t={t} n={g.opening} />
                            <Amount n={g.debit} />
                            <Amount n={g.credit} />
                            <Directed t={t} n={g.closing} />
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {!openingOnly && (
                    <>
                      {!!account.aux && (
                        <Button
                          variant="link"
                          className={linkStyle}
                          onClick={() => p.go('ledger', 'aux:' + account.code)}
                        >
                          {t.auxiliaryLink}
                          <Icon icon={ArrowUpRightIcon} aria-hidden />
                        </Button>
                      )}
                      <Button variant="link" className={linkStyle} onClick={() => p.go('ledger', account.code)}>
                        {t.detailLink}
                        <Icon icon={ArrowUpRightIcon} aria-hidden />
                      </Button>
                    </>
                  )}
                  {dimension !== undefined && (
                    <>
                      <span className="text-xs">
                        {t.totals} · {dimension || t.unassigned}
                      </span>
                      <Button variant="ghost" size="sm" onClick={() => setDimension(undefined)}>
                        {t.reset}
                      </Button>
                    </>
                  )}
                </div>
                {!openingOnly && !filtered.length && <p className="text-xs text-muted-foreground">{t.noEntries}</p>}
                <Evidence p={p} postings={filtered} />
              </section>
            )
          })}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Evidence({ p, postings }: { p: FinanceProps; postings: Posting[] }) {
  const t = labels[p.locale]
  const corrections = new Set<string>()
  return postings.map(({ voucher: v, entry: e, index }) => {
    const id = v.corrects ?? v.id
    const includeCorrections = !corrections.has(id)
    corrections.add(id)
    return (
      <div key={v.id + ':' + index} className="border-l-2 pl-3 leading-5 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-xs text-muted-foreground">{v.date}</span>
          <VoucherLink p={p} voucher={v} />
          {e.aux && <span>{e.aux}</span>}
          <span className="ml-auto tabular-nums">
            {e.debit ? t.dr : t.cr} {number(Math.abs(value(e)))}
          </span>
        </div>
        <p>{e.memo || v.summary}</p>
        <p className="text-xs leading-5 text-muted-foreground">
          {t.source} · {v.evidence}
        </p>
        {includeCorrections && <Corrections p={p} voucher={v} />}
      </div>
    )
  })
}

function Corrections({ p, voucher }: { p: FinanceProps; voucher: Voucher }) {
  const t = labels[p.locale]
  const month = p.book.periods.find((m) => voucher.date.startsWith(m.id + '-'))
  if (!month) return null
  const id = voucher.corrects ?? voucher.id
  const group = posted(month).filter((v) => v.id === id || v.corrects === id)
  if (group.length <= 1) return null
  return (
    <div className="mt-1.5 space-y-1 rounded-md bg-muted/50 px-2.5 py-2 text-xs">
      <div className="font-medium">{t.correction}</div>
      {group.map((v) => (
        <div key={v.id} className="flex flex-wrap items-baseline gap-x-2">
          <span>{v.id === id ? t.original : v.kind === 'reversal' ? t.reversal : t.replacement}</span>
          <VoucherLink p={p} voucher={v} />
          <span>{v.summary}</span>
          <span className="w-full text-muted-foreground">{v.evidence}</span>
        </div>
      ))}
    </div>
  )
}
