import { Quote } from './Quote'
import { useState } from 'react'
import {
  Icon,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn
} from '@xpert-ai/shadcn-ui'
import { CheckmarkCircle02Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { balances, money, side } from '../domain/ledger'
import type { FinanceProps } from './view-types'
import type { Account } from '../domain/types'
import { labels } from './reports.locale'
import { detailLedger, groupedLedger, periodsTo, trialBalance, type Ledger } from './reports.model'
import { Amount, Directed, Empty, Frame, VoucherLink, directed, direction, linkStyle, tableStyle } from './reports.ui'
import { historicalView } from '../domain/report-run.js'
import { Statements } from './reports.statements'

export function Reports(p: FinanceProps) {
  const { book, period, page, focus, locale, go } = p
  const t = labels[locale]
  const key = [book.id, period.id, page, focus].join(':')
  if (!book.active || period.status === 'future') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-y py-5 text-sm text-muted-foreground">
        {book.active ? t.future : t.inactive}
        {!book.active && (
          <Button variant="outline" onClick={() => go('opening')}>
            {t.activate}
          </Button>
        )}
      </div>
    )
  }
  const scoped = { ...p, ...historicalView(book, period) }
  if (page === 'balance') return <Trial key={key} {...scoped} />
  if (page === 'reports') return <Statements key={key} {...scoped} />
  return <Accounts key={key} {...scoped} />
}

function Trial(p: FinanceProps) {
  const { book, period, locale, go } = p
  const t = labels[locale]
  const [query, setQuery] = useState('')
  const start = periodsTo(book, period)[0].id
  const headings = [t.opening, t.activity, t.from(start), t.closing]
  const all = trialBalance(book, period).map((r) => {
    const open = side(r.opening),
      end = side(r.closing)
    return {
      account: r.account,
      amounts: [open.debit, open.credit, r.debit, r.credit, r.debitToDate, r.creditToDate, end.debit, end.credit]
    }
  })
  const filter = query.trim().toLocaleLowerCase()
  const shown = all.filter(({ account }) => accountName(account).toLocaleLowerCase().includes(filter))
  const totals = (rows: typeof all) =>
    Array.from({ length: 8 }, (_, i) => rows.reduce((sum, r) => sum + r.amounts[i], 0))
  const complete = totals(all)
  const displayed = filter ? totals(shown) : complete
  const difference = Math.max(...[0, 2, 4, 6].map((i) => Math.abs(complete[i] - complete[i + 1])))
  const totalLabel = filter ? t.subtotal : t.total
  return (
    <Frame
      p={p}
      title={t.balance}
      disabled={!shown.length}
      advice={t.trialText(money(complete[2]), money(complete[3]))}
      note={
        difference ? (
          <span className="text-destructive">{t.mismatch(money(difference))}</span>
        ) : (
          <span className="inline-flex items-center gap-1 text-primary">
            <Icon icon={CheckmarkCircle02Icon} className="size-3.5" aria-hidden />
            {t.balanced}
          </span>
        )
      }
      rows={[
        [t.account, ...headings.flatMap((label) => [label + ' · ' + t.debit, label + ' · ' + t.credit])],
        ...shown.map((r) => [accountName(r.account), ...r.amounts]),
        [totalLabel, ...displayed]
      ]}
      controls={
        <>
          <div className="relative w-56 max-w-full">
            <Icon icon={Search01Icon}
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              className="h-8 pl-8 text-[13px]"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t.accountSearch}
              placeholder={t.accountSearch}
            />
          </div>
          {query && (
            <Button variant="ghost" size="sm" onClick={() => setQuery('')}>
              {t.reset}
            </Button>
          )}
        </>
      }
    >
      <div className="overflow-hidden rounded-md border">
        <Table className={cn(tableStyle, 'min-w-[870px] [&_td:nth-child(even)]:border-l')}>
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2} className="sticky left-0 z-10 min-w-40 bg-muted!">
                {t.account}
              </TableHead>
              {headings.map((h) => (
                <TableHead key={h} className="border-l text-center" colSpan={2}>
                  {h}
                </TableHead>
              ))}
            </TableRow>
            <TableRow>
              {headings.flatMap((h) =>
                [t.debit, t.credit].map((side, i) => (
                  <TableHead key={h + side} className={cn('min-w-[88px] text-right', !i && 'border-l')}>
                    {side}
                  </TableHead>
                ))
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map(({ account, amounts }) => (
              <TableRow key={account.code}>
                <TableCell className="sticky left-0 z-10 bg-background">
                  <Button variant="link" className={linkStyle} onClick={() => go('ledger', account.code)}>
                    <span className="text-xs text-muted-foreground">{account.code}</span>
                    {account.name}
                  </Button>
                </TableCell>
                {amounts.map((n, i) => (
                  <Amount key={i} n={n} />
                ))}
              </TableRow>
            ))}
            {!shown.length && <Empty cols={9}>{t.blank}</Empty>}
          </TableBody>
          {!!shown.length && (
            <TableFooter>
              <TableRow>
                <TableCell className="sticky left-0 z-10 bg-muted">{totalLabel}</TableCell>
                {displayed.map((n, i) => (
                  <Amount key={i} n={n} strong />
                ))}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">{t.basis(start)}</p>
    </Frame>
  )
}

function accountName(a: Account) {
  return a.code + ' ' + a.name
}

function Accounts(p: FinanceProps) {
  const { locale, book, period, focus } = p
  const t = labels[locale]
  const target = book.accounts.find((a) => a.code === focus?.replace(/^aux:/, ''))
  const [tab, setTab] = useState<Ledger>(focus?.startsWith('aux:') ? 'auxiliary' : target ? 'detail' : 'general')
  const [code, setCode] = useState(target?.code ?? '1002')
  const [aux, setAux] = useState<string>()
  const available = tab === 'auxiliary' ? book.accounts.filter((a) => a.aux) : book.accounts
  const account = available.find((a) => a.code === code) ?? available[0]
  const current = account?.code ?? ''
  const history = periodsTo(book, period)
  const totals = history.flatMap((month) => {
    const b = balances(book, month).find((row) => row.account.code === current)
    return b ? [{ name: month.id, ...b }] : []
  })
  const groups = groupedLedger(book, period, current)
  const details = detailLedger(book, period, current, tab === 'detail' ? aux : undefined)
  const rows = tab === 'general' ? totals : groups
  const name = account ? accountName(account) : t.noAccount
  const selected = aux === undefined ? '' : ' · ' + (aux || t.unassigned)
  const total = directed(t, details.closing)
  const isDetail = tab === 'detail'
  const dimension = tab === 'general' ? t.period : t.dimension
  const advice = isDetail
    ? t.ledgerText(name + selected, directed(t, details.opening), total)
    : tab === 'general'
      ? t.generalText(name, total)
      : t.auxText(name, total)
  const balancesCsv = (n: number) => [direction(t, n), Math.abs(n)]
  function changeAccount(next: string) {
    setCode(next)
    setAux(undefined)
  }
  function selectTab(next: string) {
    if (next !== 'detail' && next !== 'auxiliary' && next !== 'general') return
    changeAccount(next === 'auxiliary' && !account?.aux ? '1122' : current)
    setTab(next)
  }
  function inspect(group?: string) {
    setCode(current)
    setAux(group)
    setTab('detail')
  }
  const tabs: Ledger[] = ['general', 'detail', 'auxiliary']
  return (
    <Tabs value={tab} onValueChange={selectTab} className="min-w-0">
      <Frame
        p={p}
        title={t[tab] + ' · ' + name + selected}
        advice={advice}
        disabled={!account}
        controls={
          <>
            <TabsList className="h-auto! max-w-full flex-wrap">
              {tabs.map((id) => (
                <TabsTrigger className="px-2 text-[13px]" key={id} value={id}>
                  {t[id]}
                </TabsTrigger>
              ))}
            </TabsList>
            <Quote
              p={p}
              selection={
                current === '1122' && isDetail && aux
                  ? { kind: 'receivables', customer: aux }
                  : { kind: 'account', account: current }
              }
              disabled={!current}
            />
            <Select value={current} onValueChange={changeAccount} disabled={!available.length}>
              <SelectTrigger size="sm" className="w-52 max-w-full text-[13px]" aria-label={t.account}>
                <SelectValue placeholder={t.noAccount} />
              </SelectTrigger>
              <SelectContent>
                {available.map((a) => (
                  <SelectItem value={a.code} key={a.code}>
                    {accountName(a)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isDetail && !!account?.aux && (
              <Select
                value={aux === undefined ? '*' : '=' + aux}
                onValueChange={(next) => setAux(next === '*' ? undefined : next.slice(1))}
              >
                <SelectTrigger size="sm" className="w-40 max-w-full text-[13px]" aria-label={t.dimension}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="*">{t.all}</SelectItem>
                  {groups.map((r) => (
                    <SelectItem key={r.name} value={'=' + r.name}>
                      {r.name || t.unassigned}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </>
        }
        rows={
          isDetail
            ? [
                [t.date, t.number, t.summary, t.dimension, t.debit, t.credit, t.direction, t.running, t.source],
                ['', '', t.opening, '', '', '', ...balancesCsv(details.opening), ''],
                ...details.lines.map(({ voucher: v, entry: e, closing }) => [
                  v.date,
                  v.number ?? v.id,
                  e.memo || v.summary,
                  e.aux ?? '',
                  e.debit,
                  e.credit,
                  ...balancesCsv(closing),
                  v.evidence
                ]),
                ['', '', t.periodTotal, '', details.debit, details.credit, ...balancesCsv(details.closing), '']
              ]
            : [
                [dimension, t.direction, t.opening, t.debitPeriod, t.creditPeriod, t.direction, t.closing],
                ...rows.map((r) => [
                  r.name || t.unassigned,
                  ...balancesCsv(r.opening),
                  r.debit,
                  r.credit,
                  ...balancesCsv(r.closing)
                ]),
                ...(tab === 'auxiliary'
                  ? [
                      [
                        t.total,
                        ...balancesCsv(details.opening),
                        details.debit,
                        details.credit,
                        ...balancesCsv(details.closing)
                      ]
                    ]
                  : [])
              ]
        }
      >
        <TabsContent value={tab} className="space-y-2">
          <div className="overflow-hidden rounded-md border">
            {isDetail ? (
              <Table className={tableStyle}>
                <TableHeader>
                  <TableRow>
                    {[t.date, t.number, t.summary, t.dimension, t.debit, t.credit, t.running].map((h, i) => (
                      <TableHead key={h} className={cn(i >= 4 && 'text-right')}>
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="text-muted-foreground">
                    <TableCell colSpan={6}>{t.opening}</TableCell>
                    <Directed t={t} n={details.opening} />
                  </TableRow>
                  {details.lines.map(({ voucher: v, entry: e, closing, index }) => (
                    <TableRow key={v.id + ':' + index}>
                      <TableCell>{v.date}</TableCell>
                      <TableCell>
                        <VoucherLink p={p} voucher={v} />
                      </TableCell>
                      <TableCell className="min-w-40 max-w-sm whitespace-normal [overflow-wrap:anywhere]">
                        {e.memo || v.summary}
                      </TableCell>
                      <TableCell>{e.aux ?? '—'}</TableCell>
                      <Amount n={e.debit} />
                      <Amount n={e.credit} />
                      <Directed t={t} n={closing} />
                    </TableRow>
                  ))}
                  {!details.lines.length && <Empty cols={7}>{t.noEntries}</Empty>}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={4}>{t.periodTotal}</TableCell>
                    <Amount n={details.debit} />
                    <Amount n={details.credit} />
                    <Directed t={t} n={details.closing} />
                  </TableRow>
                </TableFooter>
              </Table>
            ) : (
              <Table className={tableStyle}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{dimension}</TableHead>
                    {[t.opening, t.debitPeriod, t.creditPeriod, t.closing].map((h) => (
                      <TableHead className="text-right" key={h}>
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.name}>
                      <TableCell>
                        {tab === 'general' && r.name !== period.id ? (
                          r.name
                        ) : (
                          <Button
                            variant="link"
                            className={linkStyle}
                            onClick={() => inspect(tab === 'general' ? undefined : r.name)}
                          >
                            {r.name || t.unassigned}
                          </Button>
                        )}
                      </TableCell>
                      <Directed t={t} n={r.opening} />
                      <Amount n={r.debit} />
                      <Amount n={r.credit} />
                      <Directed t={t} n={r.closing} />
                    </TableRow>
                  ))}
                  {!rows.length && <Empty cols={5}>{t.noAux}</Empty>}
                </TableBody>
                {tab === 'auxiliary' && !!rows.length && (
                  <TableFooter>
                    <TableRow>
                      <TableCell>{t.total}</TableCell>
                      <Directed t={t} n={details.opening} />
                      <Amount n={details.debit} />
                      <Amount n={details.credit} />
                      <Directed t={t} n={details.closing} />
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            )}
          </div>
          {tab === 'general' && totals.length > 1 && <p className="text-xs text-muted-foreground">{t.priorHint}</p>}
        </TabsContent>
      </Frame>
    </Tabs>
  )
}
