import { remoteText } from './remote.locale'
import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, Partner, tr, Confirm } from './shared'
import { money, parseAmount } from '../domain/ledger'
import { afterDays, openItems, partnersAt, settlementCodes } from '../domain/operations'
import { Aging, OpeningSplit, Register } from './operations-register'
import { Field, Grid, Stats } from './operations-ui'
import type { FinanceProps } from './view-types'

export function Settlement(p: FinanceProps) {
  const { book, period, locale, run, go } = p,
    t = tr(locale)
  const [code, setCode] = useState('1122'),
    [party, setParty] = useState(''),
    [payment, select] = useState(''),
    [editing, edit] = useState(''),
    [contract, sign] = useState(''),
    [due, date] = useState(''),
    [reason, basis] = useState(''),
    [explain, note] = useState(''),
    [reverse, undo] = useState('')
  const [parts, update] = useState<Record<string, string>>({})
  const [panel, show] = useState('')
  const writable = book.active && period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const all = openItems(book, period)
  const profiles = partnersAt(book, period)
  const names = [
    ...new Set([
      ...all.rows.filter((x) => x.code === code).map((x) => x.party),
      ...profiles
        .filter((r) => r.role === 'both' || r.role === book.accounts.find((a) => a.code === code)?.aux)
        .map((r) => r.party)
    ])
  ]
  const chosen = names.includes(party) ? party : names[0]
  const profile = profiles.find((r) => r.party === chosen)
  const entries = all.rows
    .filter((x) => x.party === chosen && x.code === code)
    .sort((a, b) => a.date.localeCompare(b.date))
  const documents = entries.filter((x) => !x.receipt)
  const ordinary = documents.filter((d) => !d.locked && !d.fx && d.remaining)
  const payments = entries.filter((x) => x.receipt && x.remaining > 0)
  const available = payments.filter((x) => !x.locked)
  const paid = available.find((r) => r.id === payment) ?? available[0]
  const item = documents.find((x) => x.id === editing)
  const outstanding = documents.reduce((n, d) => n + d.remaining, 0)
  const unassigned = payments.reduce((n, d) => n + d.remaining, 0)
  const slices = ordinary
    .filter((d) => d.remaining && parts[d.id]?.trim())
    .map((d) => ({ item: d.id, amount: parseAmount(parts[d.id]) ?? -1 }))
  const amount = slices.reduce((n, s) => n + s.amount, 0)
  const invalid = slices.some(
    (s) => s.amount <= 0 || s.amount > (documents.find((d) => d.id === s.item)?.remaining ?? 0)
  )
  const history = (book.operations?.allocations ?? []).filter(
    (a) => a.period <= period.id && entries.some((e) => e.id === a.payment)
  )
  const empty = t(...remoteText.settlement.noItemsInThisPeriod)
  const reset = () => {
    show('')
    update({})
    select('')
    edit('')
    basis('')
    sign('')
    date('')
    note('')
    undo('')
  }
  const props = { p, entries, chosen, code, writable, close: reset }
  return (
    <div className="gl-work">
      <Partner locale={locale} role="accountant">
        {t(
          ...remoteText.settlement.iTraceSettlementsToTheirPostedLinesAllocatingAReceiptDoesNotPostItAgain
        )}
      </Partner>
      <div className="gl-toolbar">
        <Choose
          label={t(...remoteText.settlement.account)}
          choices={settlementCodes.map((code) => [
            code,
            code + ' ' + (book.accounts.find((a) => a.code === code)?.name ?? '')
          ])}
          value={code}
          change={(v) => {
            setCode(v)
            setParty('')
            reset()
          }}
        />
        {!!chosen && (
          <Choose
            label={t(...remoteText.cashbook.batch.counterparty)}
            value={chosen}
            choices={names.map((n) => [n, n])}
            change={(v) => {
              setParty(v)
              reset()
            }}
          />
        )}
        <span className="gl-caption">
          {t(...remoteText.settlement.asOf)} {period.id} · {book.currency}
        </span>
        <Button size="sm" variant="outline" onClick={() => show('register')}>
          {t(...remoteText.operations.counterparties)}
        </Button>
        {chosen && (
          <Button size="sm" variant="outline" onClick={() => show('aging')}>
            {t(...remoteText.operations.aging)}
          </Button>
        )}
        {writable && entries.some((d) => d.opening) && (
          <Button size="sm" variant="outline" onClick={() => show('opening')}>
            {t(...remoteText.migration.splitOpening)}
          </Button>
        )}
      </div>
      {panel === 'register' && <Register {...props} />}
      {panel === 'aging' && <Aging {...props} />}
      {panel === 'opening' && <OpeningSplit {...props} />}
      <Stats
        data={[
          [t(...remoteText.settlement.openCharges), money(outstanding)],
          [t(...remoteText.settlement.unallocatedPayments), money(unassigned)],
          [t(...remoteText.settlement.netBalance), money(outstanding - unassigned)],
          [t(...remoteText.settlement.unknownOrDisputedDates), documents.filter((d) => d.remaining && !d.due).length]
        ]}
      />
      <div className="gl-grid">
        <section className="gl-panel">
          <h2>{t(...remoteText.settlement.openItemsAging)}</h2>
          <Grid
            labels={[
              t(...remoteText.operations.document),
              t(...remoteText.operations.date),
              t(...remoteText.settlement.ageDays),
              t(...remoteText.settlement.outstanding),
              t(...remoteText.settlement.paymentTerms),
              t(...remoteText.settlement.daysLate)
            ]}
            empty={empty}
            rows={documents.map((d) => [
              d.voucherId ? (
                <Button size="sm" variant="link" onClick={() => go('journal', d.voucherId)}>
                  {d.label}
                </Button>
              ) : (
                d.label
              ),
              d.age === undefined ? '—' : d.date,
              d.age ?? '—',
              money(d.remaining),
              d.remaining ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    edit(d.id)
                    sign('')
                    date('')
                    note('')
                  }}
                >
                  {d.conflict ? t(...remoteText.settlement.conflict) : (d.due ?? t(...remoteText.settlement.unknown))}
                </Button>
              ) : (
                t(...remoteText.settlement.settled)
              ),
              d.remaining && d.late !== undefined && !unassigned ? d.late : '—'
            ])}
          />
          {item && (
            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <b>
                {item.label} · {t(...remoteText.settlement.contractAndDueDate)}
              </b>
              {item.contracts.map((c) => (
                <p key={c.id}>
                  {c.contract} · {c.due}
                </p>
              ))}
              {item.conflict && (
                <p className="gl-neg">
                  {t(...remoteText.settlement.conflictingDatesCheckTheContractVersions)}
                </p>
              )}
              {writable && !item.locked && (
                <>
                  {profile && item.age !== undefined && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        sign(profile.source)
                        date(afterDays(item.date, profile.days))
                      }}
                    >
                      {t(...remoteText.settlement.applyProfileTerms)} · {profile.reference} · {profile.days}
                      {t(...remoteText.settlement.d)}
                    </Button>
                  )}
                  <Field label={t(...remoteText.settlement.contractReference)} value={contract} set={sign} />
                  <Field type="date" label={t(...remoteText.settlement.agreedDueDate)} value={due} set={date} />
                  {item.conflict && <Field label={t(...remoteText.settlement.resolutionEvidence)} value={explain} set={note} />}
                  <Button
                    disabled={!contract.trim() || !due || (item.conflict && !explain.trim())}
                    onClick={async () => {
                      if (
                        await run({
                          type: 'operations',
                          op: item.conflict
                            ? { kind: 'resolve', item: item.id, contract, due, reason: explain }
                            : { kind: 'terms', item: item.id, contract, due }
                        })
                      )
                        edit('')
                    }}
                  >
                    {item.conflict ? t(...remoteText.settlement.resolveDates) : t(...remoteText.settlement.recordTerms)}
                  </Button>
                </>
              )}
            </div>
          )}
          <p>
            {t(
              ...remoteText.settlement.doNotInferOverdueStatusWithoutClearTermsAllocateReceiptsBeforeFollowingUp
            )}
          </p>
        </section>
        <section className="gl-panel">
          <h2>{t(...remoteText.settlement.allocateAPayment)}</h2>
          {documents.some((r) => r.fx || r.locked) && (
            <Button variant="outline" onClick={() => go('fx', documents.find((r) => r.fx && r.remaining)?.id)}>
              {t(...remoteText.settlement.reviewForeignSettlements)}
            </Button>
          )}
          {paid && writable && ordinary.length ? (
            <>
              <Choose
                label={t(...remoteText.settlement.payment)}
                choices={available.map((d) => [d.id, d.date + ' · ' + d.label + ' · ' + money(d.remaining)])}
                value={paid.id}
                change={(v) => {
                  select(v)
                  update({})
                }}
              />
              <div className="gl-toolbar">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    let left = paid.remaining
                    const next: Record<string, string> = {}
                    for (const d of ordinary) {
                      const n = Math.min(left, d.remaining)
                      if (n > 0) next[d.id] = (n / 100).toFixed(2)
                      left -= n
                    }
                    update(next)
                  }}
                >
                  {t(...remoteText.settlement.previewOldestFirst)}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => update({})}>
                  {t(...remoteText.settlement.clear)}
                </Button>
              </div>
              {ordinary
                .filter((d) => d.remaining)
                .map((d) => (
                  <Field
                    key={d.id}
                    label={d.label + ' · ' + t(...remoteText.settlement.allocate)}
                    type="money"
                    value={parts[d.id] ?? ''}
                    set={(v) => update({ ...parts, [d.id]: v })}
                    hint={money(d.remaining)}
                  />
                ))}
              <Field label={t(...remoteText.settlement.allocationBasis)} value={reason} set={basis} />
              <strong className={invalid || amount > paid.remaining ? 'gl-neg' : ''}>
                {invalid
                  ? t(...remoteText.settlement.checkAmountsAndBalances)
                  : t(...remoteText.settlement.remainder) + money(paid.remaining - amount)}
              </strong>
              <Button
                disabled={invalid || amount <= 0 || amount > paid.remaining || !reason.trim()}
                onClick={async () => {
                  if (
                    await run({
                      type: 'operations',
                      op: { kind: 'allocate', payment: paid.id, parts: slices, basis: reason }
                    })
                  )
                    reset()
                }}
              >
                {t(...remoteText.settlement.confirmAllocation)}
              </Button>
            </>
          ) : (
            <p>
              {writable
                ? t(...remoteText.settlement.noAvailableCnyPaymentsAndChargesToMatch)
                : t(...remoteText.cashbook.readOnly)}
            </p>
          )}
        </section>
      </div>
      <div className="gl-panel">
        <h2>{t(...remoteText.settlement.allocationHistory)}</h2>
        {!history.length && <p>{empty}</p>}
        {history.map((a) => (
          <div className="gl-row" key={a.id}>
            <div>
              {a.period} · {entries.find((e) => e.id === a.payment)?.label} →{' '}
              {a.parts.map((s) => entries.find((e) => e.id === s.item)?.label + ' ' + money(s.amount)).join(' / ')}
              <p>
                {a.basis} · {a.actor}
              </p>
            </div>
            {a.reversal && a.reversal.period <= period.id ? (
              <p>
                {t(...remoteText.settlement.reversed)} · {a.reversal.reason}
              </p>
            ) : (
              writable && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    edit('')
                    undo(a.id)
                    note('')
                  }}
                >
                  {t(...remoteText.settlement.reverseAllocation)}
                </Button>
              )
            )}
          </div>
        ))}
        {!!reverse && (
          <>
            <Field label={t(...remoteText.settlement.reason)} value={explain} set={note} />
            <Button disabled={!explain.trim()} variant="outline" onClick={() => undo('!' + reverse)}>
              {t(...remoteText.settlement.reviewReversal)}
            </Button>
          </>
        )}
        {reverse.startsWith('!') && (
          <Confirm
            locale={locale}
            heading={t(...remoteText.settlement.confirmReverseAllocation)}
            approve={t(...remoteText.settlement.confirmReversal)}
            close={() => undo('')}
            action={() =>
              void run({ type: 'operations', op: { kind: 'reverse', id: reverse.slice(1), reason: explain } })
            }
          >
            {explain}
          </Confirm>
        )}
      </div>
    </div>
  )
}
