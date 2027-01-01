import { remoteText } from './remote.locale'
import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, tr } from './shared'
import type { FinanceProps } from './view-types'
import { Field, Grid } from './operations-ui'
import { aging, openingsAt, partnersAt, type Item, type PartnerProfile } from '../domain/operations'
import { money, decimal, parseAmount } from '../domain/ledger'
import { monthEnd } from '../domain/book'
import { csv } from './reports.model'
import { download } from './cashbook.forms'

type Props = { p: FinanceProps; entries: Item[]; chosen?: string; code: string; writable: boolean; close: () => void }
const roles = ['customer', 'supplier', 'both'] as const
export function Register({ p, chosen, code, writable, close }: Props) {
  const { locale, book, period } = p,
    t = tr(locale)
  const profiles = partnersAt(book, period)
  const [creating, create] = useState(!chosen)
  const current = profiles.find((r) => r.party === chosen)
  const [party, set] = useState(chosen ?? '')
  const [role, select] = useState<PartnerProfile['role']>(
    current?.role ?? (book.accounts.find((a) => a.code === code)?.aux === 'supplier' ? 'supplier' : 'customer')
  )
  const [reference, ref] = useState(current?.reference ?? ''),
    [days, count] = useState(String(current?.days ?? 30)),
    [source, note] = useState(current?.source ?? '')
  const labels = { supplier: t(...remoteText.analysis.supplier), customer: t(...remoteText.analysis.customer), both: t(...remoteText.operations.both) }
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>
          {t(...remoteText.operations.counterparties)} · {profiles.length}
        </h2>
        {writable && chosen && !creating && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              create(true)
              set('')
              ref('')
              count('30')
              note('')
            }}
          >
            {t(...remoteText.operations.newCounterparty)}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={close}>
          {t(...remoteText.operations.close)}
        </Button>
      </div>
      {writable && (
        <>
          <div className="op-fields">
            <Field label={t(...remoteText.operations.partyName)} disabled={!creating} value={party} set={set} />
            <Field label={t(...remoteText.operations.partyCode)} value={reference} set={ref} />
            <div className="gl-field">
              {t(...remoteText.operations.role)}
              <Choose
                label={t(...remoteText.operations.counterpartyRole)}
                choices={roles.map((r) => [r, labels[r]])}
                value={role}
                change={(v) => {
                  const r = roles.find((k) => v === k)
                  if (r) select(r)
                }}
              />
            </div>
            <Field label={t(...remoteText.operations.paymentTermsDays)} value={days} set={count} />
            <Field label={t(...remoteText.operations.contractOrTerms)} value={source} set={note} />
          </div>
          <div className="gl-toolbar">
            <Button
              disabled={
                !party.trim() || !source.trim() || !reference.trim() || !/^\d{1,4}$/.test(days) || Number(days) > 3650
              }
              onClick={async () => {
                if (
                  await p.run({
                    type: 'operations',
                    op: {
                      kind: 'partner',
                      party,
                      role,
                      reference,
                      days: Number(days),
                      source,
                      prior: creating ? undefined : current?.id
                    }
                  })
                )
                  close()
              }}
            >
              {t(...remoteText.operations.saveProfile)}
            </Button>
            <p>
              {t(
                ...remoteText.operations.matchByExactDimensionNameCheckEachProposedDueDateBeforeRecordingIt
              )}
            </p>
          </div>
        </>
      )}
      <Grid
        empty={t(...remoteText.operations.noSavedCounterparties)}
        labels={[
          t(...remoteText.operations.ref),
          t(...remoteText.operations.party),
          t(...remoteText.operations.role),
          t(...remoteText.operations.days),
          t(...remoteText.analysis.basis),
          t(...remoteText.operations.updated)
        ]}
        rows={profiles.map((r) => [r.reference, r.party, labels[r.role], r.days, r.source, r.period])}
      />
    </section>
  )
}
const empty = () => ({ ref: '', date: '', due: '', amount: '' })
export function OpeningSplit({ p, entries, close }: Props) {
  const { locale, book, period } = p,
    t = tr(locale)
  const roots = [...new Set(entries.flatMap((r) => (r.opening ? [r.opening] : [])))]
  const [idx, pick] = useState(roots[0]),
    [basis, note] = useState('')
  const originals = entries.filter((r) => r.opening === idx)
  const current = openingsAt(book, period).get(idx)
  const total = originals.reduce((n, i) => n + i.amount, 0)
  const initial = (id: string) =>
    entries
      .filter((r) => r.opening === id && r.age !== undefined)
      .map((r) => ({ ref: r.label, date: r.date, due: r.due ?? '', amount: decimal(r.amount) }))
  const seed = (id: string) => (initial(id).length ? initial(id) : [empty(), empty()])
  const [lines, set] = useState(() => seed(idx))
  const parts = lines.map((l) => ({ ...l, due: l.due || undefined, amount: parseAmount(l.amount) ?? 0 }))
  const delta = total - parts.reduce((n, l) => n + l.amount, 0)
  const locked = originals.some((r) => r.locked || r.fx || r.amount !== r.remaining)
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>{t(...remoteText.operations.openingDocuments)}</h2>
        <Choose
          label={t(...remoteText.operations.openingLine)}
          value={idx}
          choices={roots.map((id) => [
            id,
            id + ' · ' + money(entries.filter((r) => r.opening === id).reduce((n, r) => n + r.amount, 0))
          ])}
          change={(v) => {
            pick(v)
            set(seed(v))
            note('')
          }}
        />
        <Button size="sm" variant="ghost" onClick={close}>
          {t(...remoteText.operations.close)}
        </Button>
      </div>
      <p>
        {t(
          ...remoteText.operations.splitBySourceDateAndReferenceThisReplacesDetailsAndTermsPreservingPriorVersionsAndGlUseDatesBefore
        )}
        {book.periods[0].id}-01
      </p>
      {locked ? (
        <p>
          {t(
            ...remoteText.operations.settleOutstandingCorrectionsAndReverseLinkedOperationsFirst
          )}
        </p>
      ) : (
        <>
          {lines.map((l, i) => {
            const edit = (k: keyof typeof l, v: string) =>
              set(lines.map((row, j) => (j === i ? { ...row, [k]: v } : row)))
            return (
              <div className="op-fields" key={i}>
                <Field label={t(...remoteText.operations.originalReference) + (i + 1)} value={l.ref} set={(v) => edit('ref', v)} />
                <Field
                  type="date"
                  label={t(...remoteText.operations.datePrefix) + (i + 1)}
                  value={l.date}
                  set={(v) => edit('date', v)}
                />
                <Field
                  type="date"
                  label={t(...remoteText.operations.dueOptional) + (i + 1)}
                  value={l.due}
                  set={(v) => edit('due', v)}
                />
                <Field
                  type="money"
                  label={t(...remoteText.operations.amount) + (i + 1)}
                  value={l.amount}
                  set={(v) => edit('amount', v)}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={lines.length === 1}
                  onClick={() => set(lines.filter((_, j) => j !== i))}
                >
                  {t(...remoteText.documents.bank.remove)}
                </Button>
              </div>
            )
          })}
          <div className="gl-toolbar">
            <Button variant="outline" size="sm" disabled={lines.length >= 100} onClick={() => set([...lines, empty()])}>
              {t(...remoteText.operations.addLine)}
            </Button>
            <strong className={delta ? 'gl-neg' : ''}>
              {t(...remoteText.operations.difference)}
              {money(delta)}
            </strong>
          </div>
          <Field label={t(...remoteText.operations.evidenceOrCorrectionReason)} value={basis} set={note} />
          <div className="gl-toolbar">
            <Button
              disabled={!!delta || !basis.trim() || parts.some((l) => !l.ref.trim() || !l.date || !l.amount)}
              onClick={async () => {
                if (
                  await p.run({
                    type: 'operations',
                    op: { kind: 'splitOpening', parts, basis, item: idx, prior: current?.id }
                  })
                )
                  close()
              }}
            >
              {t(...remoteText.operations.saveOpeningDetails)}
            </Button>
            {current?.kind === 'splitOpening' && (
              <Button
                variant="outline"
                disabled={!basis.trim()}
                onClick={async () => {
                  if (
                    await p.run({
                      type: 'operations',
                      op: { kind: 'restoreOpening', item: idx, prior: current.id, reason: basis }
                    })
                  )
                    close()
                }}
              >
                {t(...remoteText.operations.restoreOriginalOpening)}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
export function Aging({ p, entries, chosen, close }: Props) {
  const t = tr(p.locale),
    date = monthEnd(p.period.id)
  const rows = entries.filter((r) => r.remaining > 0 && !r.receipt)
  const unknown = t(...remoteText.operations.unknown)
  const bands = [unknown, '0–30', '31–60', '61–90', '91–180', '181–365', '366+']
  const unpaid = entries.some((r) => r.receipt && r.remaining)
  const labels = [
    t(...remoteText.operations.party),
    t(...remoteText.analysis.accountLabel),
    t(...remoteText.operations.document),
    t(...remoteText.operations.date),
    t(...remoteText.operations.age),
    t(...remoteText.operations.balance),
    t(...remoteText.operations.due),
    t(...remoteText.operations.overdueDays)
  ]
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>
          {t(...remoteText.operations.aging)} · {chosen} · {date}
        </h2>
        {p.canExport !== false && (
          <Button
            variant="outline"
            size="sm"
            disabled={!rows.length}
            onClick={async () => {
              if (p.authorizeExport && !(await p.authorizeExport())) return
              download(
                p,
                csv([
                  labels,
                  ...rows.map((r) => [
                    r.party,
                    r.code,
                    r.label,
                    r.age === undefined ? unknown : r.date,
                    r.age?.toString() ?? unknown,
                    r.remaining,
                    r.due ?? unknown,
                    unpaid ? unknown : (r.late?.toString() ?? unknown)
                  ])
                ]),
                t(...remoteText.operations.aging)
              )
            }}
          >
            {t(...remoteText.operations.exportAging)}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={close}>
          {t(...remoteText.operations.close)}
        </Button>
      </div>
      <Grid labels={bands} rows={[aging(rows).map((b) => money(b.amount) + ' · ' + b.count)]} empty="—" />
      <p>
        {t(
          ...remoteText.operations.openChargesByDaysSinceIssueAmountAndCountAtMonthEndUndatedOpeningsHaveUnknownAgeUnallocatedPaymentsDeferOverdueConclusions
        )}
      </p>
    </section>
  )
}
