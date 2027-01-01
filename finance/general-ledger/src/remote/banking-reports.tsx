import { remoteText } from './remote.locale'
import { useState } from 'react'
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@xpert-ai/shadcn-ui'
import { accountEnd, bankReport, type BankStatement, type BankSign } from '../domain/banking.js'
import { nativeMoney } from './banking-fx'
import { decimal, money as cny } from '../domain/ledger.js'
import { tr } from './shared'
import { ActionDialog } from './vouchers.ui'
import type { AccountView } from './banking-forms'
import { enteredAmount } from './banking-import'
import { download } from './cashbook.forms'
import { csv } from './reports.model'
import type { FinanceProps } from './view-types'

type Selected = { side: 'bank' | 'ledger'; id: string }
export function Matching({ ctx, account, p, writable, busy, send }: AccountView) {
  const t = tr(p.locale)
  const money = (n: number) => nativeMoney(account.currency, n)
  const report = bankReport(ctx, account, accountEnd(account, p.period))
  const [external, bank] = useState(''),
    [posted, ledger] = useState('')
  const [amount, write] = useState('')
  const [reason, describe] = useState(''),
    [owner, assign] = useState('')
  const [undo, revoke] = useState(''),
    [note, explain] = useState<Selected>()
  const source = report.bankOpen.find((l) => l.id === external),
    entry = report.ledgerOpen.find((l) => l.id === posted)
  const max = source && entry ? Math.min(Math.abs(source.remaining), Math.abs(entry.remaining)) : 0
  const correct =
    !!source &&
    !!entry &&
    (account.currency === 'CNY' || Number(source.fx?.rate) === Number(entry.fx?.rate)) &&
    Math.sign(source.amount) === Math.sign(entry.amount) &&
    (entry.originId ? entry.originId === source.id : !ctx.owned.has(source.id))
  const allocated = amount ? enteredAmount(amount) : max
  const matches = ctx.matches.filter((m) => m.accountId === account.id && m.period === p.period.id)
  const close = () => {
    describe('')
    assign('')
    revoke('')
    explain(undefined)
  }
  function table(side: Selected['side']) {
    const lines = side === 'bank' ? report.bankOpen : report.ledgerOpen
    return (
      <div className="fn-card">
        <div className="bn-title">
          <h2>{side === 'bank' ? t(...remoteText.banking.reports.statementItems) : t(...remoteText.banking.reports.postedEntries)}</h2>
          <span>
            {lines.length} {t(...remoteText.banking.reports.outstandingEntries)}
          </span>
        </div>
        <div className="bn-scroll max-h-80">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t(...remoteText.banking.reports.pick)}</TableHead>
                <TableHead>{t(...remoteText.banking.reports.dateSource)}</TableHead>
                <TableHead>{t(...remoteText.banking.reports.openOriginal)}</TableHead>
                <TableHead>{t(...remoteText.banking.reports.explanation)}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l) => {
                const pick = side === 'bank' ? bank : ledger
                const checked = l.id === (side === 'bank' ? external : posted)
                return (
                  <TableRow key={l.id} data-selected={checked}>
                    <TableCell>
                      {writable && (
                        <Button
                          type="button"
                          variant={checked ? 'default' : 'outline'}
                          size="icon-xs"
                          className="rounded-full p-0"
                          aria-label={t(...remoteText.banking.reports.match) + l.id}
                          role="radio"
                          aria-checked={checked}
                          onClick={() => {
                            pick(l.id)
                            write('')
                          }}
                        >
                          <span className={checked ? 'size-2 rounded-full bg-primary-foreground' : 'size-2 rounded-full bg-muted-foreground/40'} aria-hidden="true" />
                        </Button>
                      )}
                    </TableCell>
                    <TableCell className="bn-wrap">
                      {'transaction' in l ? (
                        <strong>{l.transaction}</strong>
                      ) : (
                        <Button type="button" variant="link" size="sm" className="bn-link h-auto p-0" onClick={() => p.go('journal', l.voucherId)}>
                          {l.number}
                        </Button>
                      )}
                      <small>
                        {l.date} · {l.id}
                      </small>
                      <small>{l.summary}</small>
                    </TableCell>
                    <TableCell>
                      {money(l.remaining)}
                      <small>
                        {money(l.amount)} {l.fx && `× ${l.fx.rate} · ${cny(l.base)}`}
                      </small>
                    </TableCell>
                    <TableCell className="bn-wrap">
                      {l.explanation && (
                        <small>
                          {l.explanation.owner} · {l.explanation.reason}
                        </small>
                      )}
                      {writable && (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="bn-link h-auto p-0"
                          onClick={() => {
                            explain({ side, id: l.id })
                            assign(l.explanation?.owner ?? '')
                            describe(l.explanation?.reason ?? '')
                          }}
                        >
                          {l.explanation ? t(...remoteText.banking.reports.editReason) : t(...remoteText.banking.reports.explain)}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        {!lines.length && <p className="bn-hint p-3">{t(...remoteText.banking.reports.noOutstandingItems)}</p>}
      </div>
    )
  }
  return (
    <>
      <p className="bn-hint">
        {t(
          ...remoteText.banking.reports.selectOneItemOnEachSideAllocateAPartialAmountAndRepeatToSplitOrCombinePaymentsCarriedItemsKeepTheirOriginalDate
        )}
      </p>
      <div className="bn-pair">
        {table('bank')}
        {table('ledger')}
      </div>
      {writable && (
        <div className="bn-bar fn-card p-3">
          <span className="text-sm">
            {source?.transaction || '—'} ↔ {entry?.number || '—'}
          </span>
          <span className="bn-hint">
            {source && entry && !correct
              ? t(...remoteText.banking.reports.checkDirectionRateOrVoucherOrigin)
              : t(...remoteText.banking.reports.available) + money(max)}
          </span>
          <Label className="ml-auto flex items-center gap-2 text-sm">
            {t(...remoteText.banking.reports.allocate)}
            <Input
              className="w-32"
              inputMode="decimal"
              value={amount}
              placeholder={decimal(max)}
              onChange={(e) => write(e.target.value)}
            />
          </Label>
          <Button
            size="sm"
            disabled={busy || !correct || !allocated || allocated < 0 || allocated > max}
            onClick={() =>
              send({
                kind: 'match',
                accountId: account.id,
                rows: [{ bankId: external, ledgerId: posted, amount: allocated ?? 0 }]
              })
            }
          >
            {t(...remoteText.banking.reports.confirmMatch)}
          </Button>
        </div>
      )}
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t(...remoteText.banking.reports.matchesThisPeriod)}</h2>
          <span>
            {matches.length} {t(...remoteText.banking.reports.active)}
          </span>
        </div>
        <div className="bn-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  t(...remoteText.banking.reports.id),
                  t(...remoteText.banking.reports.transaction),
                  t(...remoteText.banking.reports.voucher),
                  t(...remoteText.banking.reports.allocated),
                  t(...remoteText.banking.forms.status),
                  t(...remoteText.banking.reports.action)
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ctx.state.matches
                .filter((m) => m.accountId === account.id && m.period === p.period.id)
                .slice()
                .reverse()
                .map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>{m.id}</TableCell>
                    <TableCell>{ctx.rows.find((l) => l.id === m.bankId)?.transaction ?? m.bankId}</TableCell>
                    <TableCell>{ctx.byLedger.get(m.ledgerId)?.number ?? m.ledgerId}</TableCell>
                    <TableCell>{money(m.amount)}</TableCell>
                    <TableCell className="bn-wrap">
                      {m.undone
                        ? t(...remoteText.banking.reports.undone) + m.undone
                        : ctx.stale.includes(m)
                          ? t(...remoteText.banking.reports.stale)
                          : t(...remoteText.banking.reports.matched)}
                    </TableCell>
                    <TableCell>
                      {writable && !m.undone && (
                        <Button type="button" variant="link" size="sm" className="bn-link h-auto p-0" onClick={() => revoke(m.id)}>
                          {t(...remoteText.banking.reports.undo)}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </div>
      {(note || undo) && (
        <ActionDialog
          title={note ? t(...remoteText.banking.reports.outstandingItem) : t(...remoteText.banking.reports.undoMatch)}
          detail={
            (note?.id ?? undo) +
            ' · ' +
            t(
              ...remoteText.banking.reports.reconciliationChangesAreTrackedPriorSignaturesArePreserved
            )
          }
          close={close}
          cancel={t(...remoteText.app.cancel)}
          action={note ? t(...remoteText.banking.reports.saveExplanation) : t(...remoteText.banking.reports.confirmUndo)}
          disabled={busy || !reason.trim() || (!!note && !owner.trim())}
          submit={() =>
            send(
              note
                ? { kind: 'explain', accountId: account.id, side: note.side, lineId: note.id, reason, owner }
                : { kind: 'undo', accountId: account.id, matchId: undo, reason }
            )
          }
        >
          {note && (
            <Label className="fn-label">
              {t(...remoteText.banking.reports.owner)}
              <Input maxLength={60} value={owner} onChange={(e) => assign(e.target.value)} />
            </Label>
          )}
          <Label className="fn-label">
            {t(...remoteText.banking.reports.reasonAndEvidence)}
            <Input maxLength={240} value={reason} onChange={(e) => describe(e.target.value)} />
          </Label>
        </ActionDialog>
      )}
    </>
  )
}
function Reconciliation({ s, p, actual }: { s: BankStatement; p: FinanceProps; actual?: number | null }) {
  const t = tr(p.locale)
  const money = (n: number) => nativeMoney(s.currency ?? 'CNY', n)
  const remaining = s.entries.filter((l) => l.remaining)
  const total = (side: 'bank' | 'ledger', sign: number) =>
    remaining
      .filter((l) => l.side === side && Math.sign(l.remaining) === sign)
      .reduce((n, l) => n + Math.abs(l.remaining), 0)
  const balance = actual ?? s.balance
  const delta = balance - s.balance
  return (
    <>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t(...remoteText.banking.reports.balanceReconciliation)}</h2>
          <span>
            {s.date} · {s.currency ?? 'CNY'}{' '}
            {s.currency && (
              <small>
                {t(...remoteText.banking.reports.glInCny)} {cny(s.baseLedger ?? 0)} · {t(...remoteText.banking.reports.bankInCny)}{' '}
                {cny(s.baseStatement ?? 0)}
              </small>
            )}
          </span>
        </div>
        <div className="bn-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t(...remoteText.banking.reports.statement)}</TableHead>
                <TableHead>{t(...remoteText.banking.forms.amount)}</TableHead>
                <TableHead>{t(...remoteText.banking.reports.company)}</TableHead>
                <TableHead>{t(...remoteText.banking.forms.amount)}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                [
                  actual == null ? t(...remoteText.banking.reports.calculatedEnding) : t(...remoteText.banking.reports.actualEnding),
                  balance,
                  t(...remoteText.banking.reports.glBalance),
                  s.ledger
                ],
                [
                  t(...remoteText.banking.reports.addReceiptsInTransit),
                  total('ledger', 1),
                  t(...remoteText.banking.reports.addUnpostedReceipts),
                  total('bank', 1)
                ],
                [
                  t(...remoteText.banking.reports.lessOutstandingPayments),
                  total('ledger', -1),
                  t(...remoteText.banking.reports.lessUnpostedPayments),
                  total('bank', -1)
                ],
                [
                  t(...remoteText.banking.reports.adjustedStatement),
                  s.bankAdjusted + delta,
                  t(...remoteText.banking.reports.adjustedGlBalance),
                  s.ledgerAdjusted
                ]
              ].map(([left, a, right, b]) => (
                <TableRow key={left}>
                  <TableCell>{left}</TableCell>
                  <TableCell>{money(Number(a))}</TableCell>
                  <TableCell>{right}</TableCell>
                  <TableCell>{money(Number(b))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="bn-hint p-3">
          {t(...remoteText.banking.reports.adjustedDifference)}
          {money(s.bankAdjusted + delta - s.ledgerAdjusted)} ·{' '}
          {t(...remoteText.banking.reports.outstandingItemsRequireFollowUpEvenWhenTotalsAgree)}
        </p>
      </div>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t(...remoteText.banking.reports.outstandingItems)}</h2>
          <span>{remaining.length}</span>
        </div>
        <div className="bn-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  t(...remoteText.banking.reports.side),
                  t(...remoteText.analysis.date),
                  t(...remoteText.banking.forms.source),
                  t(...remoteText.banking.reports.openAmount),
                  t(...remoteText.banking.reports.owner),
                  t(...remoteText.banking.reports.evidence)
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {remaining.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{l.side === 'bank' ? t(...remoteText.banking.reports.bank) : t(...remoteText.banking.reports.gl)}</TableCell>
                  <TableCell>{l.date}</TableCell>
                  <TableCell>{l.id}</TableCell>
                  <TableCell>{money(l.remaining)}</TableCell>
                  <TableCell>{l.owner || '—'}</TableCell>
                  <TableCell className="bn-wrap">{l.reason || t(...remoteText.banking.reports.noExplanation)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </>
  )
}
export function DailyReport({ ctx, p, account, send, writable, busy }: AccountView) {
  const t = tr(p.locale),
    end = accountEnd(account, p.period)
  const [date, setDate] = useState(end)
  const [value, balance] = useState(''),
    [note, write] = useState('')
  const report = bankReport(ctx, account, date)
  const actual = enteredAmount(value)
  const groups = new Map<string, { count: number; income: number; expense: number; base: number }>()
  const kinds = {
    normal: t(...remoteText.banking.reports.other),
    fee: t(...remoteText.banking.reports.fees),
    refund: t(...remoteText.banking.reports.refunds),
    reversal: t(...remoteText.banking.reports.reversals)
  }
  for (const l of report.bank.filter((l) => l.date === date)) {
    const key = l.category || kinds[l.kind],
      g = groups.get(key) ?? { count: 0, income: 0, expense: 0, base: 0 }
    g.count++
    g.income += Math.max(0, l.amount)
    g.expense += Math.max(0, -l.amount)
    g.base += l.base
    groups.set(key, g)
  }
  const money = (n: number) => nativeMoney(account.currency, n)
  const log = report.snapshot.entries.filter((l) => l.side === 'ledger' && l.date === date)
  const income = log.reduce((n, l) => n + Math.max(0, l.amount), 0)
  const expense = log.reduce((n, l) => n + Math.max(0, -l.amount), 0)
  const opening = report.snapshot.ledger - income + expense
  return (
    <>
      <div className="bn-bar">
        <Label className="flex max-w-full items-center gap-2 text-sm">
          <span className="shrink-0">{t(...remoteText.banking.reports.asOf)}</span>
          <Input
            type="date"
            value={date}
            min={[account.start, p.period.id + '-01'].sort().at(-1)}
            max={end}
            onChange={(e) => {
              if (e.target.validity.valid && e.target.value) {
                setDate(e.target.value)
                balance('')
                write('')
              }
            }}
          />
        </Label>
        <span className="bn-hint">
          {t(
            ...remoteText.banking.reports.dailyFiguresUsePostedEntriesReviewChangesAfterSigning
          )}
        </span>
      </div>
      <dl className="bn-stats fn-card">
        {[
          [t(...remoteText.banking.reports.dayOpening), opening],
          [t(...remoteText.banking.reports.dailyReceipts), income],
          [t(...remoteText.banking.reports.dailyPayments), expense],
          [t(...remoteText.banking.reports.dayClosing), report.snapshot.ledger]
        ].map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{money(Number(n))}</dd>
          </div>
        ))}
      </dl>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t(...remoteText.banking.reports.dailyReportStatementCategories)}</h2>
          <span>
            {date} · {account.currency}
          </span>
        </div>
        {groups.size ? (
            <div className="bn-scroll">
            <Table>
              <TableHeader>
                <TableRow>
                  {[
                    t(...remoteText.banking.reports.category),
                    t(...remoteText.banking.reports.count),
                    t(...remoteText.banking.reports.receipts),
                    t(...remoteText.banking.reports.payments),
                    t(...remoteText.banking.reports.netCny)
                  ].map((h) => (
                    <TableHead key={h}>{h}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {Array.from(groups, ([key, g]) => (
                  <TableRow key={key}>
                    <TableCell>{key}</TableCell>
                    <TableCell>{g.count}</TableCell>
                    <TableCell>{money(g.income)}</TableCell>
                    <TableCell>{money(g.expense)}</TableCell>
                    <TableCell>{cny(g.base)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="bn-hint p-3">{t(...remoteText.banking.reports.noStatementMovementsOnThisDate)}</p>
        )}
      </div>
      <Reconciliation p={p} s={report.snapshot} actual={actual} />
      <div className="fn-surface space-y-3">
        <h2>
          {t(...remoteText.banking.reports.dailySignOff)} · {report.signed ? t(...remoteText.banking.reports.signed) : t(...remoteText.banking.reports.pending)}
        </h2>
        <p className="bn-hint">
          {t(
            ...remoteText.banking.reports.simulatedRoleCheckTheStatementOrCashCountIndependentlyNoBankActionIsPerformed
          )}
        </p>
        {!report.clear && (
          <p className="bn-warning">
            {t(...remoteText.banking.reports.review)} · {t(...remoteText.banking.reports.openingGap)}
            {cny(report.scope.difference)} · {t(...remoteText.banking.reports.fxGap)}
            {Number.isFinite(report.baseGap) ? cny(report.baseGap) : '—'} · {t(...remoteText.banking.reports.unassigned)}
            {report.missing.length} · {t(...remoteText.banking.reports.unexplained)}
            {report.unexplained.length} · {t(...remoteText.banking.reports.fx)}
            {report.pending.length} · {t(...remoteText.banking.reports.staleMatches)}
            {report.stale.length}
          </p>
        )}
        {writable && !report.signed && (
          <>
            <div className="bn-form">
              <Label className="fn-label">
                {t(...remoteText.banking.reports.statementActualBalance)}
                <Input value={value} inputMode="decimal" placeholder="0.00" onChange={(e) => balance(e.target.value)} />
              </Label>
              <Label className="fn-label">
                {t(...remoteText.banking.reports.signOffEvidence)}
                <Input value={note} maxLength={240} onChange={(e) => write(e.target.value)} />
              </Label>
            </div>
            {actual !== null && actual !== report.snapshot.balance && (
              <p className="bn-warning">
                {t(
                  ...remoteText.banking.reports.checkMissingOrIncorrectStatementRowsBeforeSigning
                )}
              </p>
            )}
            <Button
              disabled={busy || !report.clear || actual !== report.snapshot.balance || !note.trim()}
              onClick={() => send({ kind: 'sign', date, balance: actual!, note, accountId: account.id })}
            >
              {t(...remoteText.banking.reports.signReconciliation)}
            </Button>
          </>
        )}
      </div>
    </>
  )
}
export function SignedReports({ ctx, p, account }: AccountView) {
  const t = tr(p.locale)
  const versions = ctx.state.signs
    .filter((s) => s.accountId === account.id && s.date.slice(0, 7) <= p.period.id)
    .slice()
    .reverse()
  function exportReport(s: BankSign) {
    if (p.canExport === false) return
    const rows = [
      [t(...remoteText.banking.reports.account), account.name, s.date, 'v' + s.revision, s.actor, s.note, s.currency ?? 'CNY'],
      [t(...remoteText.banking.reports.actualBalance), s.balance, t(...remoteText.banking.reports.glBalance), s.ledger],
      [t(...remoteText.banking.reports.adjustedBank), s.bankAdjusted, t(...remoteText.banking.reports.adjustedGl), s.ledgerAdjusted],
      [
        t(...remoteText.banking.reports.side),
        t(...remoteText.banking.forms.source),
        t(...remoteText.analysis.date),
        t(...remoteText.banking.forms.amount),
        t(...remoteText.banking.reports.outstandingAmount),
        t(...remoteText.banking.reports.owner),
        t(...remoteText.banking.reports.evidence),
        t(...remoteText.banking.reports.cny),
        t(...remoteText.banking.reports.rate),
        t(...remoteText.banking.reports.rateSource)
      ],
      ...s.entries.map((l) => [
        l.side,
        l.id,
        l.date,
        l.amount,
        l.remaining,
        l.owner ?? '',
        l.reason ?? '',
        l.base ?? l.amount,
        l.fx?.rate ?? '',
        l.fx?.source ?? ''
      ])
    ]
    download(p, csv(rows), account.id + '-' + s.date + '-v' + s.revision)
  }
  if (!versions.length)
    return (
      <p className="fn-surface bn-hint">
        {t(
          ...remoteText.banking.reports.verifyTheActualBalanceAndOutstandingItemsBeforeSigning
        )}
      </p>
    )
  return (
    <>
      {versions.map((s, i) => (
        <Collapsible className="fn-surface space-y-3 bn-history" key={s.revision} defaultOpen={i === 0}>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" className="h-auto w-full justify-start rounded-none p-0 text-left">
              {s.date} · v{s.revision} · {s.actor} · {s.note}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
          <div className="bn-bar">
            <span className="bn-hint">
              {t(...remoteText.banking.reports.historicalSnapshotLaterMatchesDoNotModifyThisVersion)}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              disabled={p.canExport === false}
              onClick={() => exportReport(s)}
            >
              {t(...remoteText.banking.reports.exportSignedItems)}
            </Button>
          </div>
          <Reconciliation s={s} p={p} actual={s.balance} />
          </CollapsibleContent>
        </Collapsible>
      ))}
    </>
  )
}
