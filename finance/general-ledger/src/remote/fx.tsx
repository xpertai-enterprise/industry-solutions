import { remoteText } from './remote.locale'
import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, Partner, tr, Confirm } from './shared'
import { Field, Grid, Stats } from './operations-ui'
import type { FinanceProps } from './view-types'
import { carryingPart, equivalent, fxAt, openItems, type Item, type Revaluation } from '../domain/operations'
import { decimal, money, parseAmount } from '../domain/ledger'
import { monthEnd } from '../domain/book'

const currencies = ['USD', 'EUR', 'GBP', 'HKD'] as const
export function Fx(p: FinanceProps) {
  const { book, period, locale, run, go } = p
  const t = tr(locale),
    [item, choose] = useState(p.focus ?? ''),
    [currency, select] = useState<(typeof currencies)[number]>('USD'),
    [foreign, setAmount] = useState(''),
    [rate, price] = useState(''),
    [source, setSource] = useState(''),
    [ask, confirm] = useState(false)
  const [reason, explain] = useState(''),
    [withdraw, cancel] = useState(false)
  const rows = openItems(book, period).rows
  const lines = rows.filter(
    (x) => ['1122', '2202'].includes(x.code) && !x.receipt && !!x.remaining && (x.fx || x.amount === x.remaining)
  )
  const selected =
    lines.find((d) => d.id === item) ?? lines.find((d) => d.period === period.id && d.code === '1122') ?? lines[0]
  const history = fxAt(book, period)
  const revisions = history.records
  const prior = [...history.active, ...history.pending]
    .filter((x) => !x.payment && !x.reverses && x.item === selected?.id)
    .at(-1)
  const units = selected?.fx?.units ?? prior?.units ?? parseAmount(foreign) ?? 0
  const result = equivalent(units, rate)
  const base = selected?.remaining ?? 0
  const change = result === null ? 0 : (result - base) * (selected?.code === '2202' ? -1 : 1)
  const date = monthEnd(period.id)
  const writable = book.active && period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const enabled = writable && !selected?.locked && prior?.period !== period.id
  return (
    <div className="gl-work">
      <Partner role="reviewer" locale={locale}>
        {t(
          ...remoteText.fx.iCheckUnitsAndTranslationDifferencesMatchPostedPaymentsToTheForeignItemOnlyExchangeDifferencesNeedNewEntries
        )}
      </Partner>
      <section className="gl-panel">
        <h2>
          {t(...remoteText.fx.periodEndTranslation)} · {date}
        </h2>
        {selected ? (
          <>
            <Choose
              label={t(...remoteText.fx.openItem)}
              value={selected.id}
              change={(v) => {
                choose(v)
                price('')
                setSource('')
                setAmount('')
              }}
              choices={lines.map((d) => [d.id, [d.party, d.code, d.label, money(d.remaining)].join(' · ')])}
            />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="gl-field">
                {t(...remoteText.fx.currency)}
                <Choose
                  label={t(...remoteText.fx.currency)}
                  disabled={!!prior}
                  choices={currencies.map((k) => [k, k])}
                  value={prior?.currency ?? currency}
                  change={(v) => {
                    const c = currencies.find((x) => x === v)
                    if (c) {
                      select(c)
                      price('')
                    }
                  }}
                />
              </div>
              <Field
                label={t(...remoteText.fx.foreignAmount)}
                type="money"
                disabled={!!prior}
                value={prior ? decimal(units) : foreign}
                set={setAmount}
              />
              <Field label={t(...remoteText.fx.closingRate)} type="money" value={rate} set={price} hint="CNY / 1" />
              <Field label={t(...remoteText.fx.rateSource)} value={source} set={setSource} />
            </div>
            <Stats
              data={[
                [t(...remoteText.fx.carryingValue), money(base)],
                [t(...remoteText.fx.translated), result ? money(result) : '—'],
                [t(...remoteText.fx.fxGainLoss), result ? money(change) : '—']
              ]}
            />
            <p>
              {t(
                ...remoteText.fx.ratesUseUpToEightDecimalsRoundToCnyCentsRevalueRemainingUnitsOnlyZeroDifferencesRecordTheRateWithoutPosting
              )}
            </p>
            <div className="gl-toolbar">
              <Button disabled={!enabled || !result || !source.trim()} onClick={() => confirm(true)}>
                {result && !change ? t(...remoteText.fx.registerConversion) : t(...remoteText.fx.draftRevaluation)}
              </Button>
              {prior?.period === period.id && <span className="gl-pill">{t(...remoteText.fx.alreadyRecorded)}</span>}
            </div>
            {prior?.period === period.id &&
              period.status === 'open' &&
              period.vouchers.some((v) => v.id === prior.voucherId && ['draft', 'returned'].includes(v.status)) && (
                <>
                  <Field label={t(...remoteText.fx.withdrawalReason)} value={reason} set={explain} />
                  <Button variant="outline" disabled={!reason.trim()} onClick={() => cancel(true)}>
                    {t(...remoteText.fx.withdrawFxDraft)}
                  </Button>
                  {withdraw && (
                    <Confirm
                      locale={locale}
                      heading={t(...remoteText.fx.withdrawRevaluation)}
                      approve={t(...remoteText.fx.confirmWithdrawal)}
                      close={() => cancel(false)}
                      action={() => void run({ type: 'operations', op: { kind: 'withdrawFx', id: prior.id, reason } })}
                    >
                      {reason}
                    </Confirm>
                  )}
                </>
              )}
            {ask && (
              <Confirm
                locale={locale}
                heading={
                  change
                    ? t(...remoteText.fx.createRevaluationDraft)
                    : t(...remoteText.fx.recordAZeroDifferenceConversion)
                }
                approve={t(...remoteText.fx.confirmDraft)}
                close={() => confirm(false)}
                action={() =>
                  void run({
                    type: 'operations',
                    op: {
                      kind: 'fx',
                      item: selected.id,
                      units,
                      currency: prior?.currency ?? currency,
                      rate,
                      source,
                      date
                    }
                  })
                }
              >
                {selected.party} · {source} · {money(base)} → {money(result ?? 0)}
              </Confirm>
            )}
          </>
        ) : (
          <p>{t(...remoteText.fx.noFullyOpenItems)}</p>
        )}
      </section>
      {selected?.fx && (
        <FxPayment key={selected.id + '-' + book.revision} p={p} selected={selected} rows={rows} writable={writable} />
      )}
      <section className="gl-panel">
        <h2>{t(...remoteText.fx.revaluationAndSettlement)}</h2>
        <Grid
          labels={[
            t(...remoteText.analysis.date),
            t(...remoteText.fx.action),
            t(...remoteText.fx.item),
            t(...remoteText.fx.units),
            t(...remoteText.fx.carryingPayment),
            t(...remoteText.banking.reports.rate),
            t(...remoteText.analysis.basis),
            t(...remoteText.fx.change),
            t(...remoteText.banking.reports.voucher),
            t(...remoteText.fx.correction)
          ]}
          rows={revisions.map((f) => [
            f.date,
            f.reverses ? t(...remoteText.fx.reversal) : f.payment ? t(...remoteText.fx.settlement) : t(...remoteText.fx.revaluation),
            rows.find((x) => x.id === f.item)?.label ?? f.item,
            f.currency + ' ' + decimal(f.units),
            f.payment ? money(f.carrying ?? 0) + ' / ' + money(f.actual ?? 0) : money(f.base) + ' → ' + money(f.target),
            f.currency + ' ' + f.rate,
            f.source,
            money(f.adjustment),
            !f.voucherId ? (
              t(...remoteText.fx.noDifference)
            ) : (
              <Button size="sm" variant="link" onClick={() => go('journal', f.voucherId)}>
                {book.periods.find((p) => p.id === f.period)?.vouchers.find((v) => v.id === f.voucherId)?.number ??
                  t(...remoteText.fx.unposted)}
              </Button>
            ),
            history.cancelled.has(f.id) ? (
              t(...remoteText.fx.reversed)
            ) : writable &&
              ((history.active.filter((r) => r.item === f.item).at(-1)?.id === f.id &&
                !history.pending.some((r) => r.item === f.item)) ||
                ((f.payment || f.reverses || f.item !== selected?.id) &&
                  period.vouchers.some((v) => v.id === f.voucherId && ['draft', 'returned'].includes(v.status)))) ? (
              <FxCorrection p={p} row={f} pending={history.pending.includes(f)} />
            ) : (
              '—'
            )
          ])}
          empty={t(...remoteText.fx.noRevaluations)}
        />
      </section>
    </div>
  )
}

function FxPayment({
  p,
  selected,
  rows,
  writable
}: {
  p: FinanceProps
  selected: Item
  rows: Item[]
  writable: boolean
}) {
  const t = tr(p.locale)
  const fx = selected.fx!
  const [payment, pick] = useState(''),
    [amount, change] = useState(''),
    [rate, price] = useState(''),
    [source, note] = useState(''),
    [date, day] = useState(monthEnd(p.period.id)),
    [ask, confirm] = useState(false)
  const choices = rows.filter(
    (r) => r.receipt && !r.locked && r.remaining && r.party === selected.party && r.code === selected.code
  )
  const paid = choices.find((r) => r.id === payment) ?? choices[0]
  const units = parseAmount(amount) ?? 0
  const actual = equivalent(units, rate)
  const carrying = carryingPart(selected.remaining, fx.units, units)
  const difference = actual && carrying ? (actual - carrying) * (selected.code === '1122' ? 1 : -1) : null
  const previous = fxAt(p.book, p.period)
    .active.filter((r) => r.item === selected.id)
    .at(-1)
  const invalidDate =
    !!paid &&
    (!date.startsWith(p.period.id + '-') ||
      date < paid.date ||
      date < selected.date ||
      (!!previous && previous.date > date))
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>{t(...remoteText.fx.foreignSettlement)}</h2>
        <span className="gl-pill">
          {selected.party} · {selected.label} · {fx.currency} {decimal(fx.units)}
        </span>
      </div>
      {selected.locked ? (
        <p>{t(...remoteText.fx.postOrWithdrawThePendingFxEntryFirst)}</p>
      ) : paid && writable ? (
        <>
          <Choose
            label={t(...remoteText.fx.postedPayment)}
            value={paid.id}
            choices={choices.map((r) => [r.id, [r.date, r.label, money(r.remaining)].join(' · ')])}
            change={pick}
          />
          <div className="op-fields">
            <Field
              label={t(...remoteText.fx.unitsSettled)}
              type="money"
              value={amount}
              hint={decimal(fx.units)}
              set={change}
            />
            <Field label={t(...remoteText.fx.settlementRate)} type="money" value={rate} set={price} />
            <Field label={t(...remoteText.fx.settlementDate)} type="date" value={date} set={day} />
            <Field label={t(...remoteText.fx.settlementReference)} value={source} set={note} />
          </div>
          <Stats
            data={[
              [t(...remoteText.fx.carryingPortion), carrying ? money(carrying) : '—'],
              [t(...remoteText.fx.actualCny), actual ? money(actual) : '—'],
              [t(...remoteText.fx.fxGainLoss), difference === null ? '—' : money(difference)],
              [t(...remoteText.fx.remainingUnits), carrying ? decimal(fx.units - units) : '—']
            ]}
          />
          {actual && actual > paid.remaining ? (
            <p className="gl-neg">
              {t(...remoteText.fx.convertedAmountExceedsTheAvailableCnyPayment)}
            </p>
          ) : invalidDate ? (
            <p className="gl-neg">
              {t(
                ...remoteText.fx.useThisPeriodAndADateOnOrAfterThePaymentAndLastConversion
              )}
            </p>
          ) : units && !carrying ? (
            <p className="gl-neg">
              {t(...remoteText.fx.checkForeignUnitsAndTheSmallestCnySettlementAmount)}
            </p>
          ) : (
            <p>
              {t(
                ...remoteText.fx.allocateCarryingValueProportionallyTheFinalSettlementAbsorbsRoundingVerifyActualCnyAgainstThePaymentEvidence
              )}
            </p>
          )}
          <div className="gl-toolbar">
            <Button variant="outline" onClick={() => change(decimal(fx.units))}>
              {t(...remoteText.fx.useAllUnits)}
            </Button>
            <Button
              disabled={!actual || actual > paid.remaining || !carrying || !source.trim() || invalidDate}
              onClick={() => confirm(true)}
            >
              {difference === 0 ? t(...remoteText.fx.settleAtPar) : t(...remoteText.fx.draftSettlementDifference)}
            </Button>
          </div>
          {ask && (
            <Confirm
              locale={p.locale}
              heading={
                difference
                  ? t(...remoteText.fx.takesEffectWhenPosted)
                  : t(...remoteText.fx.settleImmediately)
              }
              approve={t(...remoteText.fx.confirmSettlement)}
              close={() => confirm(false)}
              action={() =>
                p.run({
                  type: 'operations',
                  op: {
                    kind: 'settleFx',
                    item: selected.id,
                    payment: paid.id,
                    currency: fx.currency,
                    units,
                    rate,
                    source,
                    date
                  }
                })
              }
            >
              {selected.party} · {paid.label} · {decimal(units)} {fx.currency} · {money(actual ?? 0)} · {source}
            </Confirm>
          )}
        </>
      ) : (
        <p>
          {writable
            ? t(...remoteText.fx.noPostedPaymentsForThisPartyAndAccount)
            : t(...remoteText.cashbook.readOnly)}
        </p>
      )}
    </section>
  )
}

function FxCorrection({ p, row, pending }: { p: FinanceProps; row: Revaluation; pending: boolean }) {
  const t = tr(p.locale)
  const [reason, note] = useState(''),
    [ask, confirm] = useState(false)
  const title = pending ? t(...remoteText.fx.withdrawDraft) : t(...remoteText.fx.reverse)
  return (
    <div className="flex gap-1">
      <Field label={t(...remoteText.fx.reason) + row.id} value={reason} set={note} />
      <Button size="sm" variant="outline" className="self-end" disabled={!reason.trim()} onClick={() => confirm(true)}>
        {title}
      </Button>
      {ask && (
        <Confirm
          locale={p.locale}
          heading={title + ' · ' + row.id}
          approve={t(...remoteText.fx.confirmCorrection)}
          close={() => confirm(false)}
          action={() =>
            p.run({
              type: 'operations',
              op: pending ? { kind: 'withdrawFx', id: row.id, reason } : { kind: 'reverseFx', id: row.id, reason }
            })
          }
        >
          {pending
            ? t(...remoteText.fx.withdrawThisUnpostedTransactionAndDraft)
            : row.adjustment
              ? t(
                  ...remoteText.fx.generateTheOppositeAdjustmentAndRestoreBalancesOncePosted
                )
              : t(...remoteText.fx.noDifferenceRestoreBalancesImmediately)}{' '}
          · {reason}
        </Confirm>
      )}
    </div>
  )
}
