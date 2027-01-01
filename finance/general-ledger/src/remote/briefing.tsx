import { remoteFormat, remoteText } from './remote.locale'
import { Quote } from './Quote'
import { useState } from 'react'
import { FileTextIcon, Link02Icon, TickDouble01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Input } from '@xpert-ai/shadcn-ui'
import type { FinanceProps } from './view-types'
import type { FinanceRole as Role } from '../lib/roles'
import { canRecordDecision, exposures, type Step } from '../domain/receivables'
import { money, statement } from '../domain/ledger'
import { Choose, Face, name, title, tr } from './shared'

export function Briefing(p: FinanceProps) {
  const { book, period, locale, go } = p,
    t = tr(locale)
  const rows = exposures(book, period)
  const [customer, set] = useState('')
  const [reason, edit] = useState('')
  const r = rows.find((item) => item.customer === customer) ?? rows[0]
  if (!r)
    return (
      <div className="fn-partner">
        <Face role="director" />
        <div>
          <strong>{name('director', locale)}</strong>
          <p className="mt-1">
            {t(
              ...remoteText.briefing.noPostedCustomerDebitBalancesIWillSuggestReconciliationWhenOpenItemsAppear
            )}
          </p>
        </div>
      </div>
    )
  const cash = statement(book, period).bank
  const step = r.current?.step
  const done = step === 'adopt' || step === 'defer'
  const send = async (step: Step) => {
    if (
      await p.run({
        type: 'decision',
        step,
        customer: r.customer,
        basis: r.basis,
        note: step === 'adopt' || step === 'defer' ? reason : ''
      })
    )
      edit('')
  }
  const proof = (
    <div className="flex flex-wrap gap-2 mt-2">
      {p.quote && <Quote p={p} selection={{ kind: 'receivables', customer: r.customer }} />}
      <Button size="xs" variant="outline" onClick={() => go('ledger', 'aux:1122')}>
        <Icon icon={Link02Icon} />
        {t(...remoteText.briefing.subledger)}
      </Button>
      {r.origins.map((v) => (
        <Button size="xs" key={v.id} title={v.summary} variant="outline" onClick={() => go('journal', v.id)}>
          {v.period} · {v.number}
        </Button>
      ))}
    </div>
  )
  // Only the offline training session stages role-play steps. A live team speaks in the native group.
  if (p.quote)
    return (
      <section className="fn-card p-4 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="font-semibold mr-auto">{t(...remoteText.briefing.receivablesReview)}</h2>
          <Choose
            label={t(...remoteText.briefing.customer)}
            value={r.customer}
            choices={rows.map((a) => [a.customer, a.customer])}
            change={set}
            cls="min-w-0 max-w-56"
          />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            [t(...remoteText.briefing.opening), money(r.opening)],
            [t(...remoteText.briefing.debits), money(r.debit)],
            [t(...remoteText.briefing.credits), money(r.credit)],
            [t(...remoteText.briefing.outstanding), money(r.balance)]
          ].map(([label, value]) => (
            <div key={label}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <strong className="tabular-nums">{value}</strong>
            </div>
          ))}
        </div>
        {proof}
        <p className="text-xs text-muted-foreground">
          {t(
            ...remoteText.briefing.inTheFinanceGroupQuoteACustomerForLinXiOrAVoucherForGuYanAllGroupMembersCanSeeReplies
          )}
        </p>
      </section>
    )
  function note(role: Role, body: string, detail?: React.ReactNode) {
    return (
      <div className="flex items-start gap-3" key={role}>
        <Face role={role} size={33} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap gap-2 items-baseline">
            <b className="font-semibold">{name(role, locale)}</b>
            <span className="text-xs text-muted-foreground">{title(role, locale)}</span>
          </div>
          <p className="mt-1 text-[13px] leading-6 break-words">{body}</p>
          {detail}
        </div>
      </div>
    )
  }
  const options: Step[] = ['assign', 'reconcile', 'verify', 'analyze', 'adopt', 'defer']
  const recorded = (kind: Step) =>
    period.decisions?.some((d) => d.customer === r.customer && d.basis === r.basis && d.step === kind)
  const action = {
    assign: t(...remoteText.briefing.assignReconciliation),
    reconcile: t(...remoteText.briefing.reconcileMovements),
    verify: t(...remoteText.briefing.reviewEvidence),
    analyze: t(...remoteText.briefing.modelCollection),
    adopt: t(...remoteText.briefing.draftReconciliationLetter),
    defer: t(...remoteText.briefing.defer)
  }
  return (
    <section className="fn-card overflow-hidden">
      <div className="flex gap-3 items-center justify-between flex-wrap border-b bg-muted/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-[15px]">{t(...remoteText.briefing.decisionReceivables)}</h2>
          <span className="fn-state">
            {done
              ? step === 'adopt'
                ? t(...remoteText.briefing.draftReady)
                : t(...remoteText.briefing.deferred)
              : step === 'analyze'
                ? t(...remoteText.briefing.awaitingDecision)
                : step
                  ? t(...remoteText.briefing.inProgress)
                  : t(...remoteText.briefing.proposed)}
          </span>
        </div>
        <div className="flex gap-2 items-center min-w-0 max-w-full">
          <Choose
            label={t(...remoteText.briefing.customer)}
            value={r.customer}
            choices={rows.map((a) => [a.customer, a.customer])}
            change={(v) => {
              set(v)
              edit('')
            }}
            cls="min-w-0 max-w-48"
          />
          <strong className="shrink-0 tabular-nums">{money(r.balance)}</strong>
        </div>
      </div>
      <div className="grid gap-4 p-4">
        {r.stale && (
          <p className="text-sm text-destructive">
            {t(
              ...remoteText.briefing.theBasisChangedAssignAFreshReview
            )}
          </p>
        )}
        {note(
          'director',
          remoteFormat.receivableDirector(locale, r.customer, money(r.balance))
        )}
        {recorded('reconcile') &&
          note(
            'accountant',
            remoteFormat.receivableLedger(
              locale,
              money(r.opening),
              money(r.debit),
              money(r.credit),
              money(r.balance)
            ),
            proof
          )}
        {recorded('verify') &&
          note(
            'reviewer',
            t(
              ...remoteText.briefing.theLedgerReconcilesNoContractualDueDateIsOnFileConfirmTheBalanceAndPaymentTermsBeforeClaimingArrears
            )
          )}
        {recorded('analyze') &&
          note(
            'analyst',
            remoteFormat.receivableScenario(locale, money(cash), money(cash + r.balance))
          )}
        {(step === 'analyze' || done) && (
          <div className="rounded-lg bg-muted/60 p-3 text-[13px] leading-6">
            <strong>
              {name('director', locale)} · {t(...remoteText.briefing.reconcileFirst)}
            </strong>
            <p>
              {t(
                ...remoteText.briefing.haveLinXiPrepareAStatementRequestVerifyAnyUnpostedReceiptsFirst
              )}
            </p>
            {done && (
              <p className="break-words mt-1">
                <Icon icon={TickDouble01Icon} size={15} className="inline mr-2" />
                {t(...remoteText.briefing.decision)} · {r.current?.note}
              </p>
            )}
          </div>
        )}
        {step === 'adopt' && (
          <div className="rounded-lg p-4 border leading-6 text-sm">
            <b>
              <Icon icon={FileTextIcon} size={16} className="inline mr-2" />
              {name('accountant', locale)} · {t(...remoteText.briefing.draftOnlyNotSent)}
            </b>
            <p className="mt-2 break-words">
              {remoteFormat.receivableReminder(locale, r.customer, book.company, period.id, money(r.balance))}
            </p>
          </div>
        )}
        {step !== 'adopt' && (
          <Input
            aria-label={t(...remoteText.briefing.rationale)}
            placeholder={t(...remoteText.briefing.recordWhyYouApproveOrDefer)}
            value={reason}
            onChange={(e) => edit(e.target.value)}
          />
        )}
        <div className="flex flex-wrap gap-2 items-center">
          {options
            .filter((kind) => canRecordDecision(r.current, kind))
            .map((kind) => (
              <Button
                key={kind}
                variant={kind === 'adopt' ? 'default' : 'outline'}
                size="sm"
                disabled={(kind === 'adopt' || kind === 'defer') && !reason.trim()}
                onClick={() => send(kind)}
              >
                {action[kind]}
              </Button>
            ))}
          <Button variant="link" size="sm" onClick={() => go('audit')}>
            {t(...remoteText.briefing.viewActivity)}
          </Button>
          <span className="text-xs text-muted-foreground">
            {t(...remoteText.briefing.simulationOnlyNoPostingOrDelivery)}
          </span>
        </div>
      </div>
    </section>
  )
}
