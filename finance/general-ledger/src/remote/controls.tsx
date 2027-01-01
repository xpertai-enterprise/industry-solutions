import { remoteText } from './remote.locale'
import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, Confirm, tr } from './shared'
import { Field, Grid, Stats } from './operations-ui'
import { posted, parseAmount, money, decimal, value, profitAccount } from '../domain/ledger'
import { postingLines } from '../domain/report-run'
import { carriedTotals, effectiveFormulas, priorEligible, projectOf } from '../domain/controls'
import { monthEnd } from '../domain/book'
import type { FinanceProps } from './view-types'
import { download } from './cashbook.forms'
import { csv } from './reports.model'

export function Controls(props: FinanceProps) {
  const { book, period, run, go, locale } = props,
    t = tr(locale)
  const [view, tab] = useState(book.active ? 'projects' : 'ytd')
  const [tag, change] = useState(''),
    [project, setProject] = useState('')
  const [name, enter] = useState(''),
    [expression, setExpr] = useState('-5001-5401'),
    [basis, note] = useState('')
  const [formula, show] = useState('')
  const [legacy, choose] = useState(''),
    [reason, explain] = useState(''),
    [ask, confirm] = useState(false)
  const [opening, set] = useState(() =>
    Object.fromEntries((book.controls?.prior?.rows ?? []).map((r) => [r.code, [decimal(r.debit), decimal(r.credit)]]))
  )
  const list = postingLines([period]).filter(
    (r) =>
      r.voucher.kind !== 'closing' &&
      r.voucher.kind !== 'reversal' &&
      !period.vouchers.some((v) => v.corrects === r.voucher.id)
  )
  const rowKey = (r: (typeof list)[number]) => r.voucher.id + '#' + r.index
  const selected = list.find((r) => rowKey(r) === tag) ?? list[0]
  const inactive = !book.active || period.status !== 'open' || period.vouchers.some((v) => v.kind === 'closing')
  const canManage = !book.team?.as
  const code = (n: string) => n + ' ' + (book.accounts.find((a) => a.code === n)?.name ?? '')
  const prior = book.periods
    .filter((p) => p.status === 'closed' && p.id < period.id)
    .flatMap(posted)
    .filter((v) => priorEligible(book, v))
  const totals = carriedTotals(book, period)
  const yearly = totals.reduce((n, r) => n + (profitAccount(r.account) ? r.credit - r.debit : 0), 0)
  const rows = Object.entries(opening)
    .map(([code, [d, c]]) => ({ code, debit: parseAmount(d ?? '') ?? -1, credit: parseAmount(c ?? '') ?? -1 }))
    .filter((x) => x.credit || x.debit)
  const dr = rows.reduce((n, r) => n + r.debit, 0),
    cr = rows.reduce((n, r) => n + r.credit, 0)
  const priorOpen = !book.active && canManage && !period.id.endsWith('-01')
  const formulas = effectiveFormulas(book, period)
  const trimmed = expression.replaceAll(' ', '')
  const valid = /^[+-]?\d{4,8}([+-]\d{4,8})*$/.test(trimmed)
  const terms = Array.from(trimmed.matchAll(/([+-]?)(\d+)/g), (m) => ({
    code: m[2],
    factor: m[1] === '-' ? (-1 as const) : (1 as const)
  }))
  const link = (id: string, label?: string) => (
    <Button size="sm" variant="link" onClick={() => go('journal', id)}>
      {label ?? id}
    </Button>
  )
  const current = formulas.find((f) => f.name === formula) ?? formulas[0]
  const empty = t(...remoteText.common.controls.noRecords)
  const label = [
    t(...remoteText.analysis.accountLabel),
    t(...remoteText.common.controls.priorDebits),
    t(...remoteText.common.controls.priorCredits),
    t(...remoteText.common.controls.ytdDebit),
    t(...remoteText.common.controls.ytdCredit)
  ]
  return (
    <div className="gl-work">
      <Stats
        data={[
          [t(...remoteText.common.controls.ytdProfit), money(yearly)],
          [
            t(...remoteText.common.controls.allocatedProjects),
            new Set(list.map((r) => projectOf(book, r.voucher, r.index)).filter(Boolean)).size
          ],
          [t(...remoteText.common.controls.activeDefinitions), formulas.length],
          [t(...remoteText.common.controls.firstMonth), book.periods[0].id]
        ]}
      />
      <div className="gl-toolbar">
        {[
          ['projects', t(...remoteText.common.controls.entriesAndProjects)],
          ['ytd', t(...remoteText.common.controls.ytdMovements)],
          ['formula', t(...remoteText.common.controls.reportingRules)],
          ['adjust', t(...remoteText.common.controls.priorAdjustments)]
        ].map(([id, label]) => (
          <Button key={id} size="sm" variant={view === id ? 'default' : 'outline'} onClick={() => tab(id)}>
            {label}
          </Button>
        ))}
      </div>
      {view === 'projects' && (
        <section className="gl-panel">
          <h2>{t(...remoteText.common.controls.assignProjectsToPostedLines)}</h2>
          <p>
            {t(
              ...remoteText.common.controls.analysisOnlySignedVouchersStayUnchangedUnassignedLinesStayVisible
            )}
          </p>
          {selected && (
            <div className="gl-toolbar">
              <Choose
                label={t(...remoteText.common.controls.entry)}
                value={rowKey(selected)}
                choices={list.map((r) => [
                  rowKey(r),
                  r.voucher.number +
                    ' · ' +
                    r.voucher.summary +
                    ' · ' +
                    code(r.entry.code) +
                    ' · ' +
                    money(value(r.entry))
                ])}
                change={(v) => {
                  change(v)
                  const r = list.find((x) => rowKey(x) === v)
                  setProject(r ? (projectOf(book, r.voucher, r.index) ?? '') : '')
                }}
              />
              <Field label={t(...remoteText.common.controls.projectName)} value={project} set={setProject} />
              <Button
                disabled={inactive || !project.trim() || (!canManage && book.team?.as !== 'prepare')}
                onClick={() =>
                  void run({
                    type: 'controls',
                    op: { kind: 'project', voucher: selected.voucher.id, line: selected.index, project }
                  })
                }
              >
                {t(...remoteText.common.controls.assignProject)}
              </Button>
              <Button variant="outline" onClick={() => go('analysis')}>
                {t(...remoteText.common.controls.openAnalysis)}
              </Button>
            </div>
          )}
          <Grid
            labels={[
              t(...remoteText.common.controls.journal),
              t(...remoteText.analysis.summary),
              label[0],
              t(...remoteText.books.dimension),
              t(...remoteText.analysis.netDebit),
              t(...remoteText.analysis.project)
            ]}
            rows={list.map((r) => {
              const tag = projectOf(book, r.voucher, r.index)
              return [
                link(r.voucher.id, r.voucher.number),
                r.voucher.summary,
                code(r.entry.code),
                r.entry.aux ?? '—',
                money(value(r.entry)),
                tag ? (
                  <div className="flex gap-1 items-center">
                    {tag}
                    {!inactive && (canManage || book.team?.as === 'prepare') && (
                      <Button
                        size="sm"
                        variant="link"
                        onClick={() =>
                          void run({
                            type: 'controls',
                            op: { kind: 'project', voucher: r.voucher.id, line: r.index, project: null }
                          })
                        }
                      >
                        {t(...remoteText.common.controls.clear)}
                      </Button>
                    )}
                  </div>
                ) : (
                  t(...remoteText.common.controls.unassigned)
                )
              ]
            })}
            empty={empty}
          />
        </section>
      )}
      {view === 'ytd' && (
        <section className="gl-panel">
          <h2>{t(...remoteText.common.controls.yearToDateMovementsExcludesClosing)}</h2>
          <p>
            {t(
              ...remoteText.common.controls.enterPriorMovementsBeforeMidyearActivationTheseYtdComparativesNeverChangeOpeningBalances
            )}
          </p>
          <div className="gl-toolbar">
            {priorOpen ? (
              <>
                <Field label={t(...remoteText.common.controls.sourceReport)} value={basis} set={note} />
                <span>
                  {t(...remoteText.common.controls.gap)} {money(dr - cr)}
                </span>
                <Button
                  disabled={dr !== cr || !basis.trim() || rows.some((r) => r.debit < 0 || r.credit < 0)}
                  onClick={() => void run({ type: 'controls', op: { kind: 'prior', basis, rows } })}
                >
                  {t(...remoteText.common.controls.savePriorMovements)}
                </Button>
              </>
            ) : (
              <span>{book.controls?.prior?.basis ?? '—'}</span>
            )}
            <Button
              variant="outline"
              disabled={props.canExport === false}
              onClick={() =>
                void download(
                  props,
                  csv([
                    label,
                    ...totals.map((r) => [
                      code(r.account.code),
                      ...[r.previousDebit, r.previousCredit, r.debit, r.credit].map(decimal)
                    ])
                  ]),
                  'year-movements'
                )
              }
            >
              {t(...remoteText.common.controls.downloadYtd)}
            </Button>
          </div>
          <Grid
            labels={label}
            rows={totals.map((r) => {
              const a = r.account.code
              return [
                code(a),
                ...[0, 1].map((i) =>
                  priorOpen ? (
                    <Field
                      key={i}
                      type="money"
                      label={a + ' ' + label[i + 1]}
                      value={opening[a]?.[i] ?? ''}
                      set={(v) => {
                        const pair = [...(opening[a] ?? ['', ''])]
                        pair[i] = v
                        set({ ...opening, [a]: pair })
                      }}
                    />
                  ) : (
                    money(i ? r.previousCredit : r.previousDebit)
                  )
                ),
                money(r.debit),
                money(r.credit)
              ]
            })}
            empty={empty}
          />
        </section>
      )}
      {view === 'formula' && (
        <section className="gl-panel">
          <h2>{t(...remoteText.common.controls.managementRowsEffectiveVersions)}</h2>
          <p>
            {t(
              ...remoteText.common.controls.combineAccountCodesWithOrDebitsArePositivePostedActivityOnlyExcludingClosing
            )}
          </p>
          {canManage && !inactive && (
            <div className="gl-toolbar">
              <Field label={t(...remoteText.common.controls.rowName)} value={name} set={enter} />
              <Field label={t(...remoteText.common.controls.expression)} value={expression} set={setExpr} />
              <Field label={t(...remoteText.common.controls.policyReference)} value={basis} set={note} />
              <Button
                disabled={!valid || !name.trim() || !basis.trim()}
                onClick={() => void run({ type: 'controls', op: { kind: 'formula', terms, name, basis } })}
              >
                {t(...remoteText.common.controls.saveVersion)}
              </Button>
            </div>
          )}
          <Grid
            labels={[
              t(...remoteText.common.controls.row),
              t(...remoteText.common.controls.version),
              t(...remoteText.common.controls.appliesFrom),
              t(...remoteText.analysis.basis),
              t(...remoteText.common.controls.expression),
              t(...remoteText.common.controls.amount)
            ]}
            rows={formulas.map((f) => [
              <Button variant="link" onClick={() => show(f.name)}>
                {f.name}
              </Button>,
              f.version,
              f.start,
              f.basis,
              f.terms.map((i) => (i.factor > 0 ? '+' : '-') + i.code).join(''),
              money(f.amount)
            ])}
            empty={empty}
          />
          {current && (
            <>
              <h2>
                {current.name} · {t(...remoteText.common.controls.sources)}
              </h2>
              <Grid
                labels={[t(...remoteText.banking.reports.voucher), label[0], t(...remoteText.common.controls.contribution)]}
                rows={current.lines.map((r) => [link(r.voucher.id, r.voucher.number), code(r.code), money(r.amount)])}
                empty={empty}
              />
            </>
          )}
        </section>
      )}
      {view === 'adjust' && (
        <section className="gl-panel">
          <h2>{t(...remoteText.common.controls.priorPeriodAdjustmentDraft)}</h2>
          <p>
            {t(
              ...remoteText.common.controls.reverseAnEligiblePriorJournalInTheCurrentPeriodCheckTheApplicablePolicyNoCashSettlementOrSubledgerLinks
            )}
          </p>
          {!prior.length && (
            <p>
              {t(
                ...remoteText.common.controls.noEligiblePriorEntriesAlreadyAdjustedJournalsAndLinkedBusinessTransactionsAreExcluded
              )}
            </p>
          )}
          {prior.length > 0 && !inactive && canManage && (
            <div className="gl-toolbar">
              <Choose
                label={t(...remoteText.common.controls.priorJournal)}
                value={legacy}
                choices={prior.map((v) => [v.id, v.date + ' · ' + v.number + ' · ' + v.summary])}
                change={choose}
              />
              <Field label={t(...remoteText.common.controls.adjustmentBasis)} value={reason} set={explain} />
              <Button disabled={!prior.some((v) => v.id === legacy) || !reason.trim()} onClick={() => confirm(true)}>
                {t(...remoteText.common.controls.draftAdjustment)}
              </Button>
            </div>
          )}
          <Grid
            labels={[t(...remoteText.common.controls.original), t(...remoteText.analysis.basis), t(...remoteText.common.controls.adjustment)]}
            rows={(book.controls?.adjustments ?? []).map((a) => [
              link(a.source),
              a.reason,
              book.periods.some((m) => m.vouchers.some((v) => v.id === a.draft))
                ? link(a.draft)
                : t(...remoteText.common.controls.removed)
            ])}
            empty={empty}
          />
          {ask && (
            <Confirm
              locale={locale}
              heading={t(...remoteText.common.controls.reverseInThisMonth)}
              approve={t(...remoteText.common.controls.confirm)}
              close={() => confirm(false)}
              action={() =>
                void run({
                  type: 'controls',
                  op: { kind: 'adjust', reason, voucher: legacy, date: monthEnd(period.id) }
                })
              }
            >
              {legacy} · {reason}
            </Confirm>
          )}
        </section>
      )}
    </div>
  )
}
