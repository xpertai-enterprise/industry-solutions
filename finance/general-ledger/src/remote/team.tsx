import { remoteFormat, remoteText } from './remote.locale'
import { Briefing } from './briefing'
import { Icon, Button, Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from '@xpert-ai/shadcn-ui'
import { ArrowRightIcon, UserCheck01Icon } from '@hugeicons/core-free-icons'
import type { FinanceProps, Page } from './view-types'
import type { FinanceRole as Role } from '../lib/roles'
import { auditLabel } from '../domain/audit'
import { checkPeriod, balances, statement, money, posted, validate } from '../domain/ledger'
import { Face, team, name, title, tr, pageTitle } from './shared'
type Brief = { role: Role; page: Page; focus?: string; message: string; label: string }
export function priority(p: FinanceProps): Brief {
  const { book, period, locale } = p
  const t = tr(locale),
    s = checkPeriod(book, period)
  const draft = s.open.filter((v) => v.status === 'draft' || v.status === 'returned')
  const review = s.open.filter((v) => v.status === 'pending')
  if (!book.active)
    return {
      role: 'accountant',
      page: 'opening',
      label: t(...remoteText.books.enterBalances),
      message: t(
        ...remoteText.team.iHavePreparedTheChartReconcileTheOpeningBalancesWithYourReviewer
      )
    }
  if (period.status === 'closed')
    return period.published
      ? {
          role: 'analyst',
          page: 'reports',
          label: t(...remoteText.team.viewPublishedStatements),
          message: t(
            ...remoteText.team.theStatementsArePublishedICanTraceAmountsToTheSourceEntries
          )
        }
      : {
          role: 'analyst',
          page: 'reports',
          label: t(...remoteText.team.reviewPublish),
          message: t(
            ...remoteText.team.thePeriodIsClosedAllThreeStatementsAwaitPublication
          )
        }
  const unmatched = period.cashRecords?.filter((row) => !row.voucherId).length ?? 0
  if (unmatched)
    return {
      role: 'accountant',
      page: 'cashbook',
      label: t(...remoteText.team.reconcileCashbook),
      message: remoteFormat.unmatchedCashbook(locale, unmatched)
    }
  if (s.missing.length)
    return {
      role: 'accountant',
      page: 'journal',
      label: t(...remoteText.team.prepareVouchers),
      message: remoteFormat.missingEvidence(locale, s.missing.length)
    }
  if (draft.length)
    return {
      role: 'accountant',
      page: 'journal',
      label: t(...remoteText.team.checkDrafts),
      message: remoteFormat.draftFollowUp(locale, draft.length, draft.find((v) => v.reason)?.reason)
    }
  if (review.length)
    return {
      role: 'reviewer',
      page: 'review',
      label: t(...remoteText.team.review),
      message: remoteFormat.reviewVouchers(locale, review.length)
    }
  if (s.open.length)
    return {
      role: 'reviewer',
      page: 'review',
      label: t(...remoteText.team.postEntries),
      message: remoteFormat.signedVouchers(locale, s.open.length)
    }
  return {
    role: 'director',
    page: 'close',
    label: s.canClose ? t(...remoteText.close.closePeriod) : t(...remoteText.team.checkClose),
    message: !s.ready
      ? t(...remoteText.team.closeChecksRequireInvestigation)
      : s.canClose
        ? t(
            ...remoteText.team.theLedgerReconcilesSupervisorApprovalIsRequiredToClose
          )
        : t(
            ...remoteText.team.businessEntriesArePostedISuggestLinXiPrepareTheTransferAndGuYanReviewIt
          )
  }
}
function insight(p: FinanceProps, role: Role): Brief {
  const { book, period, locale } = p
  const t = tr(locale),
    task = priority(p),
    s = statement(book, period),
    rows = balances(book, period),
    state = checkPeriod(book, period)
  const detail = (message: string, page: Page, focus?: string): Brief => ({
    role,
    message,
    page,
    focus,
    label: pageTitle(page, locale)
  })
  if (!book.active)
    return detail(
      t(...remoteText.team.iNeedTheOpeningApprovedBeforeQuotingBalances),
      'opening'
    )
  const op = rows.reduce((n, r) => n + r.debit, 0),
    delta = s.cashChange - s.profit
  const adjustment = (code: string) =>
    rows.find((r) => r.account.code === code)!.opening - rows.find((r) => r.account.code === code)!.closing
  const [ar, ap, wages] = ['1122', '2202', '2211'].map(adjustment)
  if (role === 'analyst') {
    const base = remoteFormat.profitCashInsight(locale, money(s.profit), money(s.cashChange))
    return detail(
      base +
        (delta === ar + ap + wages
          ? remoteFormat.balanceEffects(locale, money(ar), money(ap), money(wages))
          : remoteFormat.otherDifference(locale, money(delta - ar - ap - wages))),
      'reports',
      'cash'
    )
  }
  if (role === 'reviewer') {
    const bad = state.open.find((v) => validate(book, period, v, locale))
    if (bad) return detail(bad.summary + ' · ' + validate(book, period, bad, locale), 'journal', bad.id)
    const pair = period.vouchers.find((v) => v.kind === 'reversal')
    if (pair)
      return detail(
        t(...remoteText.team.iCheckedTheCorrectionChain) +
          (state.checks.corrections
            ? t(
                ...remoteText.team.theReversalOffsetsTheOriginalVerifyTheNewExpenseClassification
              )
            : t(...remoteText.team.correctionChainIncomplete)),
        'journal',
        pair.id
      )
    return detail(
      remoteFormat.reviewerCheck(locale, period.vouchers.length, state.open.length),
      'close'
    )
  }
  if (role === 'accountant')
    return detail(
      remoteFormat.accountantPosted(locale, posted(period).length, money(op)),
      'balance'
    )
  return {
    ...task,
    role,
    message:
      task.role === 'director'
        ? task.message
        : remoteFormat.suggestRole(locale, name(task.role, locale), task.label)
  }
}

// Short, role-specific signals for the team panel.
export function signal(p: FinanceProps, role: Role) {
  const t = tr(p.locale),
    m = statement(p.book, p.period),
    s = checkPeriod(p.book, p.period)
  if (!p.book.active) return priority(p).message
  if (role === 'director') {
    if (m.ar > 0)
      return remoteFormat.receivablesSuggestion(p.locale, money(m.ar))
    return priority(p).message
  }
  if (role === 'accountant')
    return remoteFormat.accountantSignal(p.locale, posted(p.period).length, s.missing.length)
  if (role === 'reviewer') {
    const pending = s.open.filter((v) => v.status === 'pending').length
    const changes = p.period.vouchers.filter((v) => v.kind === 'reversal').length
    return remoteFormat.reviewerSignal(p.locale, pending, changes)
  }
  if (role === 'solo')
    return t(
      ...remoteText.team.theSameUserPreparesSelfChecksPostsAndClosesEveryActionIsAudited
    )
  return remoteFormat.cashProfitGap(p.locale, money(m.cashChange), money(Math.abs(m.cashChange - m.profit)))
}
export function Team(p: FinanceProps) {
  const t = tr(p.locale)
  return (
    <div className="space-y-5">
      <Briefing {...p} />
      <div className="grid gap-4 lg:grid-cols-2">
        {team.map((r) => {
          const note = insight(p, r)
          return (
            <section className="fn-card p-5 grid gap-4" key={r}>
              <div className="flex items-center gap-3">
                <Face role={r} size={46} />
                <div className="mr-auto">
                  <h2 className="font-semibold text-base">{name(r, p.locale)}</h2>
                  <p className="text-xs text-muted-foreground">{title(r, p.locale)}</p>
                </div>
              </div>
              <div className="space-y-1">
                <p>{remoteFormat.roleResponsibility(p.locale, r)}</p>
                <p className="text-muted-foreground text-[13px]">{remoteFormat.roleVoice(p.locale, r)}</p>
              </div>
              <div className="bg-muted/60 p-3 rounded-lg text-[13px] leading-6">
                <strong>
                  {p.quote ? t(...remoteText.team.systemCalculation) : t(...remoteText.team.periodNote)}
                </strong>
                <p>{note.message}</p>
              </div>
              <Button className="justify-self-start px-0" variant="link" onClick={() => p.go(note.page, note.focus)}>
                {note.label}
                <Icon icon={ArrowRightIcon} />
              </Button>
            </section>
          )
        })}
      </div>
      <div className="flex gap-3 text-[13px] leading-6">
        <Icon icon={UserCheck01Icon} className="shrink-0 text-primary" />
        <div>
          <strong>
            {p.book.team ? t(...remoteText.team.individualRoles) : t(...remoteText.team.simulatedHumanSignatories)}
          </strong>
          <p>
            {p.book.team
              ? t(
                  ...remoteText.team.manageMembersInBookAdministrationAuthorsCannotSelfApproveAssistantsCannotSign
                )
              : t(
                  ...remoteText.team.zhangHePreparesWangNingReviewsLuYuanPostsAndChenLanClosesAndSignsReportsYouSimulateAllFourAssistantsCannotSign
                )}
          </p>
        </div>
      </div>
    </div>
  )
}
export function Activity(p: FinanceProps) {
  const t = tr(p.locale)
  return (
    <div className="fn-card overflow-hidden">
      <Table className="text-[13px]">
        <TableHeader className="bg-muted/60">
          <TableRow>
            {[t(...remoteText.analysis.period), t(...remoteText.team.signer), t(...remoteText.banking.reports.action), t(...remoteText.team.details)].map((k) => (
              <TableHead key={k}>{k}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {p.book.logs.map((e, i) => (
            <TableRow key={i}>
              <TableCell>{e.period}</TableCell>
              <TableCell>{e.actor}</TableCell>
              <TableCell>{auditLabel(e, p.locale)}</TableCell>
              <TableCell className="max-w-64 whitespace-normal break-words text-muted-foreground">{e.detail}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
