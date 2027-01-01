import { remoteText } from './remote.locale'
import { useMemo, useRef, useState } from 'react'
import { Button, Input, Label } from '@xpert-ai/shadcn-ui'
import {
  exampleMigration,
  inspectMigration,
  migrationDiff,
  signedTransfer,
  missingOriginals
} from '../domain/migration'
import { balances, decimal, money } from '../domain/ledger'
import { sameOpening } from '../domain/opening'
import { Choose, Confirm, tr } from './shared'
import { Stats, Grid, Field } from './operations-ui'
import type { FinanceProps } from './view-types'

const metrics = {
  bank: ['货币资金', 'Cash and bank'],
  ar: ['应收账款', 'Receivables'],
  ap: ['应付账款', 'Payables'],
  assets: ['资产', 'Assets'],
  liabilities: ['负债', 'Liabilities'],
  equity: ['所有者权益', 'Equity'],
  profit: ['本期利润', 'Period profit'],
  cashChange: ['资金净变动', 'Cash change']
} as const
const limit = 524288
export function Migration(p: FinanceProps) {
  if (p.book.team?.as)
    return <p>{tr(p.locale)(...remoteText.migration.onlyTheBookOwnerCanManageLegacyImports)}</p>
  return <Workspace key={p.book.id + '-' + p.period.id} {...p} />
}

function Workspace(p: FinanceProps) {
  const { book, period, locale, go, run } = p,
    t = tr(locale)
  const [raw, set] = useState(''),
    [file, label] = useState(''),
    [error, fail] = useState(''),
    [page, tab] = useState('journals')
  const [review, note] = useState(''),
    [pending, ask] = useState<'stage' | 'load' | 'ack'>(),
    [month, select] = useState(period.id)
  const request = useRef(0)
  const start = book.periods[0].id
  const m = book.migration
  const available =
    !book.active &&
    !book.openingPreparedBy &&
    !book.opening.length &&
    !book.periods.some((q) => q.vouchers.length || q.sources.length) &&
    period.id === start
  const checked = useMemo(() => (raw && !m ? inspectMigration(book, raw, locale) : undefined), [book, raw, locale, m])
  const data = m?.data ?? checked?.data
  const digest = m?.digest ?? checked?.digest
  const eligible = !!data?.checks.find((q) => q.month === period.id)
  const batch = m?.batches.find((b) => b.month === period.id)
  const matched = !!m && sameOpening(m.data.opening, book.opening)
  const sign = m?.reviews.find((r) => r.month === period.id)
  const report = book.active && m && eligible && period.status !== 'future' ? migrationDiff(book, period) : []
  const lines = data?.journals.filter((j) => j.date.startsWith(month + '-')) ?? []
  const current = data?.journals.filter((j) => j.date.startsWith(period.id + '-')) ?? []
  const numbered =
    batch?.pairs.map((pair) => ({ ...pair, row: period.vouchers.find((v) => v.id === pair.voucher) })) ?? []
  const ready = !!batch && numbered.every((r) => r.row?.status === 'posted')
  const draft = numbered.find((r) => r.row?.status === 'draft' || r.row?.status === 'returned')
  const reviewed = numbered.find((r) => r.row?.status === 'pending' || r.row?.status === 'approved')
  const missing = missingOriginals(book, period)
  const difference = report.filter((r) => r.delta !== 0)
  const trial = report.length ? balances(book, period).reduce((n, r) => n + r.closing, 0) : 0
  const canLoad =
    !!m && matched && book.active && eligible && period.status === 'open' && !batch && !period.vouchers.length
  const canAck =
    !!m &&
    matched &&
    book.active &&
    ready &&
    period.published &&
    report.length > 0 &&
    !missing.length &&
    !difference.length &&
    !trial &&
    !sign
  const gap = data?.checks.some((c) => !book.periods.some((q) => q.id === c.month))
  const issue = error || checked?.error
  const reset = () => {
    request.current++
    set('')
    fail('')
    label('')
    select(period.id)
    tab('journals')
    ask(undefined)
  }
  const pick = async (f: File) => {
    reset()
    const token = request.current
    label(f.name)
    if (!f.size || f.size > limit) {
      fail(t(...remoteText.migration.chooseANonemptyFileUpTo512Kib))
      return
    }
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
      if (token === request.current) set(content)
    } catch {
      if (token === request.current) fail(t(...remoteText.migration.checkUtf8FileEncoding))
    }
  }
  const sample = () => {
    reset()
    try {
      set(exampleMigration(start))
      label('example-' + start + '.json')
    } catch {
      fail(t(...remoteText.migration.periodOutsideTheExampleRange))
    }
  }
  const saveExample = async (signed = false) => {
    if (p.canExport === false || (p.authorizeExport && !(await p.authorizeExport()))) return
    try {
      const href = URL.createObjectURL(
        new Blob([signed ? signedTransfer(book, period) : exampleMigration(start)], {
          type: 'application/json;charset=utf-8'
        })
      )
      const a = document.createElement('a')
      a.href = href
      a.download = (signed ? 'xpert-ledger-' + period.id + '-' : 'xpert-handoff-example-') + start + '.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 15000)
    } catch {
      p.notify(
        signed
          ? t(
              ...remoteText.migration.checkThe12PeriodLimitSignedReportsSettlementLinksAndFxJournals
            )
          : t(...remoteText.migration.cannotExportTheExampleCheckBrowserPermissions)
      )
    }
  }
  const submit = async () => {
    if (pending === 'stage' && checked?.data && available) {
      if (await run({ type: 'migration', op: { kind: 'stage', raw } })) reset()
    } else if (pending === 'load' && canLoad) {
      await run({ type: 'migration', op: { kind: 'load' } })
    } else if (pending === 'ack' && canAck && review.trim() && review.trim().length <= 100) {
      if (await run({ type: 'migration', op: { kind: 'ack', reason: review.trim() } })) note('')
    }
  }
  const empty = t(...remoteText.migration.noRecords)
  return (
    <div className="gl-work">
      <section className="gl-panel">
        <div className="gl-toolbar">
          <h2>
            {t(...remoteText.migration.targetBook)} · {book.company} · {book.name}
          </h2>
          <span className="gl-pill">
            {m
              ? book.active
                ? t(...remoteText.app.subscriptions.active)
                : t(...remoteText.migration.openingPendingReview)
              : t(...remoteText.migration.fileValidation)}
          </span>
          {period.published && p.canExport !== false && (
            <Button variant="outline" size="sm" onClick={() => void saveExample(true)}>
              {t(...remoteText.migration.exportSignedActivity)}
            </Button>
          )}
          {p.canExport !== false && (
            <Button className="ml-auto" size="sm" variant="outline" onClick={() => void saveExample()}>
              {t(...remoteText.migration.downloadExample)}
            </Button>
          )}
        </div>
        {!m && (
          <>
            <p>
              {t(
                ...remoteText.migration.useSyntheticDataInANewEmptyBookWithNoSampleEntriesOrSavedOpeningStartMonthsMustMatchValidationReadsTheFileLocallyStagingRetainsTheManifest
              )}
            </p>
            {!available ? (
              <div className="gl-toolbar">
                <span>{t(...remoteText.migration.thisBookIsUnavailableForImport)}</span>
                <Button size="sm" onClick={() => go('setup')}>
                  {t(...remoteText.migration.manageBooks)}
                </Button>
              </div>
            ) : (
              <div className="gl-toolbar">
                <Label className="gl-field max-w-sm">
                  {t(...remoteText.migration.checkMigrationFile)}
                  <Input
                    type="file"
                    accept=".json,application/json"
                    aria-label={t(...remoteText.migration.checkMigrationFile)}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void pick(f)
                    }}
                  />
                </Label>
                <Button size="sm" variant="outline" onClick={sample}>
                  {t(...remoteText.migration.loadExample)}
                </Button>
                {file && (
                  <Button size="sm" variant="ghost" onClick={reset}>
                    {t(...remoteText.migration.clearPreview)}
                  </Button>
                )}
              </div>
            )}
            {file && <span className="gl-caption">{file} · UTF-8 JSON · 512 KiB</span>}
            {issue && (
              <div role="alert" className="gl-neg">
                {issue}
              </div>
            )}
          </>
        )}
        {data && (
          <>
            <div className="gl-toolbar">
              <strong>{data.source}</strong>
              <span>
                {data.start} – {data.checks.at(-1)?.month} · CNY
              </span>
              {!m && <span className="gl-pill">{t(...remoteText.migration.validationPassed)}</span>}
            </div>
            <p className="break-all font-mono">SHA-256 · {digest}</p>
            <Stats
              data={[
                [t(...remoteText.migration.openingLines), data.opening.length],
                [t(...remoteText.migration.vouchers), data.journals.length],
                [t(...remoteText.migration.attachmentHashes), data.journals.reduce((n, j) => n + j.attachments.length, 0)],
                [t(...remoteText.migration.outstandingItems), data.outstanding.length]
              ]}
            />
            <p>
              {t(
                ...remoteText.migration.importedMonthsUseTheMappedJournalsExactlyNoExtraActivityOrChangesToSourceLines
              )}
            </p>
            {!!data.links?.length && (
              <p>
                {t(...remoteText.migration.settlementAndFxLinks)} · {data.links.length} ·{' '}
                {t(
                  ...remoteText.migration.verifyTheseUnderOpenItemsAndFilesPostAllVouchersForEachLinkedMonthTogetherEmptyMonthsRestoreLinksOnLoad
                )}
                {batch?.replayed && <span className="gl-pill">{t(...remoteText.migration.linksRestoredThisMonth)}</span>}
              </p>
            )}
            {gap && (
              <p>
                {t(
                  ...remoteText.migration.extendTheCalendarInHandoverAfterActivationToIncludeAllSourcePeriods
                )}
              </p>
            )}
            {!m ? (
              <div className="gl-toolbar">
                <Button disabled={!available} onClick={() => ask('stage')}>
                  {t(...remoteText.migration.stageOpening)}
                </Button>
                <p>
                  {t(
                    ...remoteText.migration.checkEntityAccountsPartiesAndOpeningBalancesTheDigestOnlyChecksIntegrity
                  )}
                </p>
              </div>
            ) : !book.active ? (
              <div className="gl-toolbar">
                <Button onClick={() => go('opening')}>{t(...remoteText.migration.reviewOpening)}</Button>
                <p>
                  {t(
                    ...remoteText.migration.returnHereAfterApprovingTheOpeningToLoadTheFirstMonth
                  )}
                </p>
              </div>
            ) : !matched ? (
              <p role="alert" className="gl-neg">
                {t(...remoteText.migration.openingDiffersFromTheManifestStopAndReview)}
              </p>
            ) : !eligible ? (
              <p>{t(...remoteText.migration.selectASourceMonthInTheHeader)}</p>
            ) : !batch ? (
              <div className="gl-toolbar">
                <Button disabled={!canLoad} onClick={() => ask('load')}>
                  {t(...remoteText.migration.loadMonthlyDrafts)} ({current.length})
                </Button>
                <p>
                  {!canLoad
                    ? t(...remoteText.migration.chooseAnOpenMonthWithoutVouchers)
                    : !current.length && data.links?.some((link) => link.month === period.id)
                      ? t(
                          ...remoteText.migration.noJournalsThisMonthLoadingRestoresCheckedSettlementAndFxLinks
                        )
                      : t(
                          ...remoteText.migration.loadDraftsOnlyReviewApproveAndPostThemSeparately
                        )}
                </p>
              </div>
            ) : (
              <>
                <div className="gl-toolbar">
                  <b>
                    {period.id} · {t(...remoteText.migration.loaded)} {batch.pairs.length} · {t(...remoteText.cashbook.posted)}{' '}
                    {numbered.filter((r) => r.row?.status === 'posted').length}
                  </b>
                  {draft ? (
                    <Button onClick={() => go('journal', draft.voucher)}>
                      {t(...remoteText.migration.reviewDraftsAndSubmit)}
                    </Button>
                  ) : reviewed ? (
                    <Button onClick={() => go('review', reviewed.voucher)}>
                      {t(...remoteText.migration.approveAndPost)}
                    </Button>
                  ) : ready && !period.published ? (
                    <Button onClick={() => go(period.status === 'closed' ? 'reports' : 'close')}>
                      {period.status === 'closed'
                        ? t(...remoteText.migration.publishStatements)
                        : t(...remoteText.migration.checkClose)}
                    </Button>
                  ) : null}
                </div>
                <Grid
                  labels={[t(...remoteText.migration.sourceDocument), t(...remoteText.banking.reports.voucher), t(...remoteText.banking.forms.status)]}
                  rows={numbered.map((r) => [
                    r.ref,
                    r.row ? (
                      <Button size="sm" variant="link" onClick={() => go('journal', r.voucher)}>
                        {r.row.number ?? r.row.summary}
                      </Button>
                    ) : (
                      '—'
                    ),
                    r.row
                      ? {
                          draft: t(...remoteText.migration.draft),
                          pending: t(...remoteText.migration.pendingReview),
                          approved: t(...remoteText.migration.approved),
                          returned: t(...remoteText.migration.returned),
                          posted: t(...remoteText.cashbook.posted)
                        }[r.row.status]
                      : t(...remoteText.migration.missing)
                  ])}
                  empty={empty}
                />
              </>
            )}
          </>
        )}
      </section>
      {!!report.length && (
        <section className="gl-panel">
          <div className="gl-toolbar">
            <h2>
              {t(...remoteText.migration.sourceVsTarget)} · {period.id}
            </h2>
            <span className="gl-pill">
              {period.published ? t(...remoteText.migration.published) : t(...remoteText.migration.postedToDate)}
            </span>
          </div>
          <Grid
            labels={[t(...remoteText.migration.metric), t(...remoteText.migration.legacySource), t(...remoteText.migration.newBook), t(...remoteText.migration.difference)]}
            rows={report.map((r) => [
              metrics[r.key][locale === 'zh-CN' ? 0 : 1],
              money(r.target),
              money(r.actual),
              <span className={r.delta ? 'gl-neg' : ''}>{money(r.delta)}</span>
            ])}
            empty={empty}
          />
          <strong>
            {t(...remoteText.migration.trialDifference)}
            {money(trial)} · {t(...remoteText.migration.differences)}
            {difference.length}
          </strong>
          {!!missing.length && (
            <p className="gl-neg">
              {t(...remoteText.migration.missingVerifiedAttachmentsLinkBeforeClosing)}{' '}
              {missing.map((r) => r.ref + ' · ' + r.hash.slice(0, 10)).join(' / ')}
            </p>
          )}
          {sign ? (
            <p>
              {t(...remoteText.migration.reviewed)} · {sign.actor} · v{sign.revision} · {sign.reason}
            </p>
          ) : (
            <>
              <p>
                {t(
                  ...remoteText.migration.completePostingTrialPublicationAndReconciliationBeforeAcknowledgementVerifyAttachmentsAndOutstandingItemsSeparately
                )}
              </p>
              <Field
                label={t(...remoteText.migration.reviewEvidence)}
                value={review}
                set={(s) => note(s.slice(0, 100))}
                disabled={!canAck}
              />
              <Button className="justify-self-start" disabled={!canAck || !review.trim()} onClick={() => ask('ack')}>
                {t(...remoteText.migration.acknowledgeReconciliation)}
              </Button>
            </>
          )}
        </section>
      )}
      {data && (
        <section className="gl-panel">
          <h2>{t(...remoteText.migration.manifest)}</h2>
          <div className="gl-toolbar">
            <Choose
              label={t(...remoteText.migration.manifestView)}
              value={page}
              change={tab}
              choices={[
                ['journals', t(...remoteText.migration.entries)],
                ['opening', t(...remoteText.migration.opening)],
                ['mapping', t(...remoteText.migration.mappings)],
                ['outstanding', t(...remoteText.migration.openItemsAndFiles)],
                ['checks', t(...remoteText.migration.monthlyProgress)]
              ]}
            />
            {page === 'journals' && (
              <Choose
                label={t(...remoteText.migration.previewMonth)}
                value={month}
                change={select}
                choices={data.checks.map((c) => [c.month, c.month])}
              />
            )}
          </div>
          {page === 'journals' && (
            <Grid
              labels={[
                t(...remoteText.migration.sourceReference),
                t(...remoteText.analysis.date),
                t(...remoteText.analysis.summary),
                t(...remoteText.analysis.accountLabel),
                t(...remoteText.migration.dimension),
                t(...remoteText.analysis.debit),
                t(...remoteText.analysis.credit)
              ]}
              rows={lines.flatMap((j) =>
                j.entries.map((e) => [
                  j.ref,
                  j.date,
                  j.corrects
                    ? j.summary +
                      ' · ' +
                      (j.kind === 'reversal' ? t(...remoteText.migration.reverses) : t(...remoteText.migration.replaces)) +
                      ' ' +
                      j.corrects
                    : j.summary,
                  e.code,
                  e.aux ?? '—',
                  money(e.debit),
                  money(e.credit)
                ])
              )}
              empty={empty}
            />
          )}
          {page === 'opening' && (
            <Grid
              labels={[t(...remoteText.analysis.accountLabel), t(...remoteText.migration.dimension), t(...remoteText.analysis.debit), t(...remoteText.analysis.credit)]}
              rows={data.opening.map((e) => [e.code, e.aux ?? '—', money(e.debit), money(e.credit)])}
              empty={t(...remoteText.migration.zeroOpeningBalances)}
            />
          )}
          {page === 'mapping' && (
            <Grid
              labels={[t(...remoteText.migration.kind), t(...remoteText.banking.forms.source), t(...remoteText.migration.target)]}
              rows={[
                ...data.accounts.map((a) => [
                  t(...remoteText.analysis.accountLabel),
                  a.from,
                  a.to + ' ' + (book.accounts.find((x) => x.code === a.to)?.name ?? '')
                ]),
                ...data.parties.map((a) => [t(...remoteText.migration.businessParty), a.from, a.to])
              ]}
              empty={t(...remoteText.migration.noExplicitMappingsSourceValuesRetained)}
            />
          )}
          {page === 'outstanding' && (
            <>
              {!!data.links?.length && (
                <>
                  <b>{t(...remoteText.migration.sourceSettlementsAndFxCalculations)}</b>
                  <Grid
                    labels={[
                      t(...remoteText.migration.month),
                      t(...remoteText.migration.type),
                      t(...remoteText.migration.evidence),
                      t(...remoteText.migration.amountOrCurrency),
                      t(...remoteText.migration.fxVoucher)
                    ]}
                    rows={data.links.map(({ month, op, voucher }) => [
                      month,
                      op.kind === 'allocate'
                        ? t(...remoteText.migration.allocate)
                        : op.kind === 'reverse'
                          ? t(...remoteText.migration.undoAllocation)
                          : op.kind === 'splitOpening'
                            ? t(...remoteText.migration.splitOpening)
                            : op.kind === 'restoreOpening'
                              ? t(...remoteText.migration.restoreOpening)
                              : op.kind === 'fx'
                                ? t(...remoteText.migration.revalue)
                                : op.kind === 'settleFx'
                                  ? t(...remoteText.migration.settleFx)
                                  : t(...remoteText.migration.reverseFx),
                      'source' in op ? op.source : 'basis' in op ? op.basis : 'reason' in op ? op.reason : '—',
                      'units' in op
                        ? op.currency + ' ' + decimal(op.units) + ' × ' + op.rate
                        : 'parts' in op
                          ? money(op.parts.reduce((sum, r) => sum + r.amount, 0))
                          : '—',
                      voucher ? (data.journals[Number(voucher.slice(1))]?.ref ?? '—') : '—'
                    ])}
                    empty={empty}
                  />
                </>
              )}
              <p>
                {t(
                  ...remoteText.migration.outstandingItemsAndHashesAreForComparisonOnlyVerifyOriginalFilesAndOpenItemsSeparatelyWithoutPostingThemTwice
                )}
              </p>
              <Grid
                labels={[
                  t(...remoteText.migration.referenceNumber),
                  t(...remoteText.migration.type),
                  t(...remoteText.analysis.date),
                  t(...remoteText.migration.party),
                  t(...remoteText.banking.forms.amount)
                ]}
                rows={data.outstanding.map((o) => [
                  o.reference,
                  { bank: t(...remoteText.banking.reports.bank), receivable: t(...remoteText.migration.ar), payable: t(...remoteText.migration.ap) }[o.kind],
                  o.date,
                  o.party,
                  money(o.amount)
                ])}
                empty={empty}
              />
              {data.journals.flatMap((j) =>
                j.attachments.map((hash, i) => (
                  <p key={j.ref + '-' + i} className="break-all font-mono">
                    {j.ref} · SHA-256 · {hash}
                  </p>
                ))
              )}
            </>
          )}
          {page === 'checks' && (
            <Grid
              labels={[
                t(...remoteText.migration.month),
                t(...remoteText.migration.sourceCount),
                t(...remoteText.migration.sourceAssets),
                t(...remoteText.migration.sourceProfit),
                t(...remoteText.migration.load),
                t(...remoteText.migration.review)
              ]}
              rows={data.checks.map((c) => [
                c.month,
                data.journals.filter((j) => j.date.startsWith(c.month)).length,
                money(c.assets),
                money(c.profit),
                m?.batches.some((x) => x.month === c.month) ? t(...remoteText.migration.loaded) : '—',
                m?.reviews.find((r) => r.month === c.month)?.actor ?? '—'
              ])}
              empty={empty}
            />
          )}
        </section>
      )}
      {pending && data && (
        <Confirm
          locale={locale}
          heading={
            pending === 'stage'
              ? t(...remoteText.migration.stageOpeningAndManifest)
              : pending === 'load'
                ? t(...remoteText.migration.confirmLoadMonthlyDrafts)
                : t(...remoteText.migration.confirmReconciliation)
          }
          approve={
            pending === 'stage'
              ? t(...remoteText.migration.stage)
              : pending === 'load'
                ? t(...remoteText.migration.loadDrafts)
                : t(...remoteText.migration.acknowledge)
          }
          close={() => ask(undefined)}
          action={submit}
        >
          {data.source} → {book.company} · {book.name} · {period.id} ·{' '}
          {pending === 'ack'
            ? review
            : pending === 'load'
              ? current.length + ' ' + t(...remoteText.migration.drafts)
              : digest?.slice(0, 16)}
        </Confirm>
      )}
    </div>
  )
}
