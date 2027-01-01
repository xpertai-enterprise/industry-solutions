import { remoteText } from './remote.locale'
import { useState } from 'react'
import { Icon, Button, Table, TableRow, TableBody, TableHeader, TableHead, TableCell } from '@xpert-ai/shadcn-ui'
import {
  ArrowRightIcon,
  CheckmarkCircle02Icon,
  CircleDashedIcon,
  LockKeyholeIcon,
  RefreshIcon
} from '@hugeicons/core-free-icons'
import type { FinanceProps, Page } from './view-types'
import { checkPeriod, closingOnlyMessage, money, statement, posted } from '../domain/ledger'
import { Confirm, Partner, tr, pageTitle } from './shared'
import { CloseProgress } from './close-progress'
import { priority } from './team'
export function Close(p: FinanceProps & { next: () => void }) {
  const { period, book, locale, run, go } = p,
    t = tr(locale),
    preview = p.data?.closing,
    state = preview ?? checkPeriod(book, period),
    note = priority(p)
  const [confirm, set] = useState<'closing' | 'close' | null>(null)
  const closed = period.status === 'closed'
  const s = p.data?.snapshot ?? statement(book, period)
  const checkRows: [string, boolean, Page, string][] = [
    [t(...remoteText.close.opening), state.checks.active, 'opening', t(...remoteText.close.enabled) + book.periods[0].id + '-01'],
    [
      t(...remoteText.close.bankMatching),
      state.checks.banking,
      'banking',
      state.checks.banking
        ? t(...remoteText.close.noBlockingDiscrepancies)
        : t(...remoteText.close.reviewOutstandingItemsAndSignOff)
    ],
    [
      t(...remoteText.close.subledgers),
      state.checks.subledger,
      'subledger',
      state.checks.subledger
        ? t(...remoteText.close.noOutstandingItems)
        : t(...remoteText.close.checkEntriesAndVouchers)
    ],
    [
      t(...remoteText.close.fxAndAllocations),
      state.checks.operations,
      'fx',
      state.checks.operations
        ? t(...remoteText.close.noBrokenLinks)
        : t(...remoteText.close.checkFxAndAllocations)
    ],
    [
      t(...remoteText.close.cashbookReconciliation),
      state.checks.cashbook,
      'cashbook',
      state.checks.cashbook
        ? t(...remoteText.close.allRecordedMovementsReconciled)
        : t(...remoteText.close.checkUnlinkedUnpostedOrUnmatchedEntries)
    ],
    [
      t(...remoteText.close.evidenceCovered),
      state.checks.sources,
      'journal',
      (typeof state.missing === 'number' ? state.missing : state.missing.length) + t(...remoteText.close.remaining)
    ],
    [
      t(...remoteText.close.allVouchersPosted),
      state.checks.posted,
      'review',
      (preview?.posted ?? posted(period).length) + ' / ' + (preview?.total ?? period.vouchers.length)
    ],
    [
      t(...remoteText.close.correctionIntegrity),
      state.checks.corrections,
      'journal',
      (preview?.reversals ?? period.vouchers.filter((v) => v.kind === 'reversal').length) + t(...remoteText.close.sets)
    ],
    [
      t(...remoteText.close.balanceSheet),
      state.checks.balance,
      'reports',
      t(...remoteText.close.gap) + money(s.assets - s.liabilities - s.equity)
    ],
    [
      t(...remoteText.close.cashRollForward),
      state.checks.cash,
      'balance',
      t(...remoteText.close.gap) + money(s.bank - s.bankOpening - s.cashChange)
    ],
    [
      t(...remoteText.close.earningsRollForward),
      state.checks.profit,
      'journal',
      state.reservedUsed ? closingOnlyMessage(locale) : t(...remoteText.close.gap) + money(state.profitGap)
    ],
    [
      t(...remoteText.close.closeProfitAndLoss),
      !(typeof state.remaining === 'number' ? state.remaining : state.remaining.length) && state.ready,
      'journal',
      (typeof state.remaining === 'number' ? state.remaining : state.remaining.length) / 2 +
        t(...remoteText.close.pendingBalances)
    ]
  ]
  const transfer = period.vouchers.find((v) => v.kind === 'closing')
  return (
    <div className="space-y-5">
      {p.client ? (
        <CloseProgress p={p} />
      ) : (
        <Partner {...p} role={note.role}>
          {note.message}
        </Partner>
      )}
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="text-base font-semibold flex items-center gap-2">
          {t(...remoteText.close.periodChecks)}
          <span className="text-xs text-muted-foreground">
            {checkRows.filter((r) => r[1]).length} / {checkRows.length}
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {p.client ? (
            <Button variant="outline" onClick={() => go('reports')}>
              {t(...remoteText.close.viewStatements)}
            </Button>
          ) : closed ? (
            <>
              {!!book.periods[book.periods.indexOf(period) + 1] && (
                <Button variant="outline" onClick={p.next}>
                  {period.id === '2026-10' ? t(...remoteText.app.continueInNovember) : t(...remoteText.app.nextPeriod)}
                </Button>
              )}
              <Button onClick={() => go('reports')}>
                {t(...remoteText.close.viewStatements)}
                <Icon icon={ArrowRightIcon} />
              </Button>
            </>
          ) : !state.ready ? (
            <Button onClick={() => go(note.page)} disabled={note.page === 'close'}>
              {note.label}
              <Icon icon={ArrowRightIcon} />
            </Button>
          ) : state.canClose ? (
            <Button onClick={() => set('close')}>
              <Icon icon={LockKeyholeIcon} />
              {t(...remoteText.close.closePeriod)}
            </Button>
          ) : (
            <Button disabled={state.locked} onClick={() => set('closing')}>
              <Icon icon={RefreshIcon} />
              {t(...remoteText.close.createClosingVoucher)}
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <section className="fn-card px-4 divide-y">
          {checkRows.map(([k, ok, link, detail]) => (
            <div className="flex flex-wrap items-center gap-2 py-3.5" key={k}>
              {ok ? (
                <Icon icon={CheckmarkCircle02Icon} className="size-4 text-primary" />
              ) : (
                <Icon icon={CircleDashedIcon} className="size-4 text-amber-600" />
              )}
              <span className="mr-auto text-[13px]">{k}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>
              {p.canVisit?.(link) !== false && (
                <Button size="sm" variant="link" className="px-0" onClick={() => go(link)}>
                  {pageTitle(link, locale)}
                  <Icon icon={ArrowRightIcon} />
                </Button>
              )}
            </div>
          ))}
        </section>
        <section className="fn-card overflow-hidden self-start">
          <div className="p-4 flex flex-wrap gap-2 justify-between">
            <h3 className="font-semibold">
              {transfer || preview?.transfer ? t(...remoteText.close.closingVoucher) : t(...remoteText.close.closingPreview)}
            </h3>
            {transfer && (
              <Button variant="link" className="p-0 h-auto" onClick={() => go('journal', transfer.id)}>
                {transfer.number ?? t(...remoteText.close.openVoucher)}
                <Icon icon={ArrowRightIcon} />
              </Button>
            )}
          </div>
          <Table className="text-[13px]">
            <TableHeader className="bg-muted/60">
              <TableRow>
                <TableHead>{t(...remoteText.analysis.accountLabel)}</TableHead>
                <TableHead className="text-right">{t(...remoteText.analysis.debit)}</TableHead>
                <TableHead className="text-right">{t(...remoteText.analysis.credit)}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(preview?.rows ?? transfer?.entries ?? (typeof state.remaining === 'number' ? [] : state.remaining)).map(
                (r, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      {preview?.rows[i]?.name ?? book.accounts.find((a) => a.code === r.code)?.name ?? r.code}{' '}
                      {'aux' in r ? r.aux : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.debit ? money(r.debit) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.credit ? money(r.credit) : '—'}</TableCell>
                  </TableRow>
                )
              )}
            </TableBody>
          </Table>
          <div className="p-4 space-y-3">
            <div className="flex justify-between gap-2 font-semibold">
              <span>{t(...remoteText.close.monthlyProfit)}</span>
              <span>{money(s.profit)}</span>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(
                ...remoteText.close.basedOnPostedEntriesClosingEntriesAreExcludedFromProfitSkipTransferIfThereIsNoActivity
              )}
            </p>
          </div>
        </section>
      </div>
      {confirm && (
        <Confirm
          locale={locale}
          close={() => set(null)}
          heading={confirm === 'closing' ? t(...remoteText.close.transferEarnings) : t(...remoteText.close.closePeriod)}
          approve={confirm === 'closing' ? t(...remoteText.close.createSubmit) : t(...remoteText.close.lockPeriod)}
          action={async () => {
            if ((await run({ type: confirm })) && confirm === 'closing') go('review')
          }}
        >
          {book.company} · {period.id} ·{' '}
          {confirm === 'closing'
            ? t(
                ...remoteText.close.createAClosingVoucherAndSubmitForReviewThisStopsOrdinaryPosting
              )
            : book.team
              ? t(
                  ...remoteText.close.theAdministratorWillLockThisPeriodAndCarryBalancesForward
                )
              : t(
                  ...remoteText.close.simulateApprovalByChenLanEntriesWillBeLockedAndBalancesCarriedForward
                )}
        </Confirm>
      )}
    </div>
  )
}
