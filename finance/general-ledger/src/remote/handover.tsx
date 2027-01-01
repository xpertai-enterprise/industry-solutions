import { remoteText } from './remote.locale'
import { useState, type ReactNode } from 'react'
import { Button, Input, Label } from '@xpert-ai/shadcn-ui'
import { roles, type MemberRole } from '../domain/access'
import { money } from '../domain/ledger'
import { inspectPack, openingPack, reconciliation } from '../domain/handover'
import { Choose, Confirm, tr } from './shared'
import { Field, Grid, Stats } from './operations-ui'
import type { FinanceProps } from './view-types'
import type { Locale, Book } from '../domain/types'

const memberLabels: Record<MemberRole, [string, string]> = {
  sign: ['结账签发', 'Close & publish'],
  prepare: ['制单', 'Prepare'],
  review: ['复核', 'Review'],
  post: ['记账', 'Post'],
  cashier: ['出纳', 'Cashier'],
  viewer: ['老板 · 仅签发汇总', 'Owner · Signed totals only']
}
export function CollaborationCode({ locale, code }: { locale: Locale; code: string }) {
  const [visible, show] = useState(false),
    t = tr(locale)
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <Button variant="outline" size="sm" onClick={() => show(!visible)}>
        {t(...remoteText.handover.myMemberCode)}
      </Button>
      {visible && (
        <Input
          className="max-w-[310px] font-mono text-xs"
          readOnly
          aria-label={t(...remoteText.handover.organizationMemberCode)}
          value={code}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  )
}
export function Viewer({
  book,
  books,
  select,
  locale,
  collaborationCode,
  children,
  add
}: FinanceProps & { books: Book[]; select: (id: string) => void; children: ReactNode; add: () => void }) {
  const t = tr(locale),
    published = book.team?.reports ?? []
  return (
    <div className="h-full overflow-auto p-5">
      <div className="gl-work max-w-5xl mx-auto">
        <div className="gl-toolbar">
          <strong className="text-lg">Xpert Finance</strong>
          <Choose
            label={t(...remoteText.handover.books)}
            value={book.id}
            change={select}
            choices={books.map((b) => [b.id, b.company + ' · ' + b.name])}
          />
          {collaborationCode && <CollaborationCode locale={locale} code={collaborationCode} />}
          <Button variant="outline" onClick={add}>
            {t(...remoteText.app.newBook)}
          </Button>
        </div>
        <section className="gl-panel">
          <h2>{t(...remoteText.handover.ownerViewSignedSummaries)}</h2>
          <Grid
            labels={[
              t(...remoteText.analysis.period),
              t(...remoteText.handover.revenue),
              t(...remoteText.analysis.profit),
              t(...remoteText.handover.funds),
              t(...remoteText.books.assets),
              t(...remoteText.books.liabilities),
              t(...remoteText.handover.equity)
            ]}
            rows={published.map(({ month, statement: s }) => [
              month,
              ...[s.revenue, s.profit, s.bank, s.assets, s.liabilities, s.equity].map(money)
            ])}
            empty={t(...remoteText.handover.noSignedStatements)}
          />
        </section>
        {children}
      </div>
    </div>
  )
}

function TeamAccess({ locale, collaborationCode, book, run }: FinanceProps) {
  const t = tr(locale)
  const [rights, setRights] = useState<import('../domain/access').Rights>({
    originals: false,
    export: false,
    payroll: 'none',
    employee: ''
  })
  const [code, enter] = useState(''),
    [role, select] = useState<MemberRole>('viewer'),
    [expires, setDate] = useState(''),
    [pending, ask] = useState('')
  if (!collaborationCode) return null
  return (
    <section className="gl-panel">
      <h2>{t(...remoteText.handover.membersAccess)}</h2>
      <CollaborationCode code={collaborationCode} locale={locale} />
      {!book.team ? (
        <p>
          {t(
            ...remoteText.handover.personalBooksRemainPrivateChooseSharedPracticeWhenCreatingAnEmptyBook
          )}
        </p>
      ) : book.team.as ? (
        <p>
          {t(...remoteText.handover.yourRole)} · {t(...memberLabels[book.team.as])}
        </p>
      ) : (
        <>
          <p>
            {t(
              ...remoteText.handover.useTheMemberCodeFromTheSameOrganizationStaffRolesSeeFullJournalsBankLinesTransactionReferencesAndSubledgersIncludingPayrollJournalTotalsGrantSeparateAccessForFilesPayslipsAndExportsExpiryUsesBeijingTime
            )}
          </p>
          <Field label={t(...remoteText.handover.memberCode)} value={code} set={(v) => enter(v.trim())} />
          <Choose
            label={t(...remoteText.handover.grantRole)}
            value={role}
            choices={roles.map((r) => [r, t(...memberLabels[r])])}
            change={(v) => {
              const found = roles.find((r) => r === v)
              if (found) select(found)
            }}
          />
          {role !== 'viewer' && (
            <>
              <Choose
                label={t(...remoteText.handover.voucherOriginals)}
                value={rights.originals ? 'yes' : 'no'}
                choices={[
                  ['no', t(...remoteText.handover.hidden)],
                  ['yes', t(...remoteText.handover.read)]
                ]}
                change={(v) => setRights({ ...rights, originals: v === 'yes' })}
              />
              <Choose
                label={t(...remoteText.handover.downloadsExports)}
                value={rights.export ? 'yes' : 'no'}
                choices={[
                  ['no', t(...remoteText.handover.disabled)],
                  ['yes', t(...remoteText.handover.allow)]
                ]}
                change={(v) => setRights({ ...rights, export: v === 'yes' })}
              />
              <Choose
                label={t(...remoteText.handover.payslipAccess)}
                value={rights.payroll}
                choices={[
                  ['none', t(...remoteText.handover.noDetails)],
                  ['all', t(...remoteText.handover.allEmployees)],
                  ['employee', t(...remoteText.handover.oneEmployee)]
                ]}
                change={(v) =>
                  setRights({
                    ...rights,
                    payroll: v === 'employee' ? 'employee' : v === 'all' ? 'all' : 'none',
                    employee: ''
                  })
                }
              />
              {rights.payroll === 'employee' && (
                <Choose
                  label={t(...remoteText.handover.employee)}
                  value={rights.employee}
                  choices={(book.payroll?.employees ?? []).map((e) => [e.code, e.code + ' · ' + e.name])}
                  change={(v) => setRights({ ...rights, employee: v })}
                />
              )}
            </>
          )}
          <Field type="date" label={t(...remoteText.handover.expires)} value={expires} set={setDate} />
          <Button
            disabled={
              !/^[a-f0-9]{32}$/.test(code) ||
              code === collaborationCode ||
              !expires ||
              (role !== 'viewer' && rights.payroll === 'employee' && !rights.employee)
            }
            onClick={() => ask('grant')}
          >
            {t(...remoteText.handover.reviewGrant)}
          </Button>
          {book.team.members.map((m) => (
            <div className="gl-row" key={m.code}>
              …{m.code.slice(-6)} · {t(...memberLabels[m.role])} · {m.expires}
              {m.rights?.export && t(...remoteText.handover.exportHint)}
              {m.rights?.originals && t(...remoteText.handover.originals)}
              {m.rights && m.rights.payroll !== 'none' && (m.rights.employee || t(...remoteText.handover.allPayslips))}
              <Button variant="outline" size="sm" onClick={() => ask(m.code)}>
                {t(...remoteText.handover.revoke)}
              </Button>
            </div>
          ))}
          {pending && (
            <Confirm
              locale={locale}
              heading={
                pending === 'grant'
                  ? t(...remoteText.handover.grantOrReplaceAccess)
                  : t(...remoteText.handover.revokeAccess)
              }
              approve={t(...remoteText.handover.confirm)}
              close={() => ask('')}
              action={() =>
                void run({
                  type: 'access',
                  ...(pending === 'grant' && role !== 'viewer' ? { rights } : {}),
                  role: pending === 'grant' ? role : 'revoke',
                  expires: pending === 'grant' ? expires : '',
                  code: pending === 'grant' ? code : pending
                })
              }
            >
              {book.company} · {book.name} ·{' '}
              {pending === 'grant'
                ? code.slice(-6) +
                  ' · ' +
                  t(...memberLabels[role]) +
                  ' · ' +
                  expires +
                  (role === 'viewer'
                    ? ''
                    : (rights.export ? t(...remoteText.handover.exportAllowed) : '') +
                      (rights.originals ? t(...remoteText.handover.originalsVisible) : '') +
                      (rights.payroll === 'none'
                        ? ''
                        : rights.employee
                          ? ' · ' + rights.employee
                          : t(...remoteText.handover.allPayslips)))
                : pending.slice(-6)}
            </Confirm>
          )}
        </>
      )}
    </section>
  )
}

export function Handover(p: FinanceProps) {
  const { locale, book, period, go, run, notify } = p,
    t = tr(locale)
  const [count, select] = useState('1'),
    [raw, read] = useState(''),
    [show, confirm] = useState(false)
  const last = book.periods.at(-1)!
  const report = reconciliation(book, period)
  const preview = raw ? inspectPack(raw, book, locale) : undefined
  const owner = !book.team?.as
  function download() {
    try {
      const url = URL.createObjectURL(new Blob([openingPack(book, period)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'finance-opening-' + period.id + '.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch {
      notify(t(...remoteText.handover.checkPublicationStatusAndEntryCount))
    }
  }
  return (
    <div className="gl-work">
      <Stats
        data={[
          [t(...remoteText.books.startMonth), book.periods[0].id],
          [t(...remoteText.handover.lastMonth), last.id],
          [t(...remoteText.handover.bookRevision), 'v' + book.revision],
          [t(...remoteText.handover.trialDifference), money(report.total)]
        ]}
      />
      <div className="gl-grid">
        <div className="space-y-4 min-w-0">
          <section className="gl-panel">
            <h2>{t(...remoteText.handover.accountingCalendar)}</h2>
            <p>
              {t(
                ...remoteText.handover.newMonthsFollowTheLastPeriodClosingAPeriodOpensItsSuccessorWithoutChangingPublishedResults
              )}
            </p>
            <div className="gl-toolbar">
              {book.periods.map((per) => (
                <span key={per.id} className={per.status === 'open' ? 'gl-pill' : 'gl-caption'}>
                  {per.id} {per.published ? '✓' : ''}
                </span>
              ))}
            </div>
            {owner && (
              <div className="gl-toolbar">
                <Choose
                  label={t(...remoteText.handover.addPeriods)}
                  choices={['1', '3', '6', '12'].map((n) => [n, n + t(...remoteText.handover.months)])}
                  value={count}
                  change={select}
                />
                <Button
                  disabled={!book.active || book.periods.length + Number(count) > 120}
                  onClick={() => confirm(true)}
                >
                  {t(...remoteText.handover.extendCalendar)}
                </Button>
              </div>
            )}
            {show && (
              <Confirm
                locale={locale}
                heading={t(...remoteText.handover.extendTheCalendar)}
                approve={t(...remoteText.handover.extend)}
                close={() => confirm(false)}
                action={() => void run({ type: 'operations', op: { kind: 'extend', months: Number(count) } })}
              >
                {book.name} · {last.id} + {count}
              </Confirm>
            )}
          </section>
          <section className="gl-panel">
            <h2>{t(...remoteText.handover.handoverChecks)}</h2>
            <Grid
              labels={[t(...remoteText.handover.check), t(...remoteText.handover.count), t(...remoteText.handover.view)]}
              empty=""
              rows={[
                [
                  t(...remoteText.handover.openItems),
                  report.open,
                  <Button size="sm" variant="link" onClick={() => go('settlement')}>
                    {t(...remoteText.handover.settlements)}
                  </Button>
                ],
                [
                  t(...remoteText.handover.unmatchedLines),
                  report.bank.unmatchedBank + report.bank.unmatchedLedger,
                  <Button size="sm" variant="link" onClick={() => go('banking')}>
                    {t(...remoteText.handover.reconciliation)}
                  </Button>
                ],
                [
                  t(...remoteText.handover.originalsToCheck),
                  owner ? report.documents.pending : '—',
                  owner && (
                    <Button size="sm" variant="link" onClick={() => go('documents')}>
                      {t(...remoteText.handover.viewOriginals)}
                    </Button>
                  )
                ],
                [
                  t(...remoteText.handover.pendingTransactions),
                  report.subledger.pending,
                  <Button size="sm" variant="link" onClick={() => go('subledger')}>
                    {t(...remoteText.handover.subledgers)}
                  </Button>
                ]
              ]}
            />
            <p>
              {t(
                ...remoteText.handover.theFileContainsSignedAccountAndDimensionBalancesIncludingPartyNamesItExcludesOpenDocumentsGrantsAndFilesUseOnlyForTheNextMonth
              )}
            </p>
            {owner && book.active && (
              <Button
                variant="outline"
                disabled={!period.published || !!report.total || report.unclosed}
                onClick={download}
              >
                {t(...remoteText.handover.exportClosingBalances)}
              </Button>
            )}
            {owner && !book.active && (
              <>
                <Label className="gl-field">
                  {t(...remoteText.handover.previewTransferFile)}
                  <Input
                    type="file"
                    accept=".json"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      read('')
                      if (file && file.size <= 700000) {
                        try {
                          read(await file.text())
                        } catch {
                          notify(t(...remoteText.handover.cannotReadFile))
                        }
                      } else if (file) notify(t(...remoteText.handover.fileExceeds700Kb))
                    }}
                  />
                </Label>
                {preview?.error && <p role="alert">{preview.error}</p>}
                {preview?.body && (
                  <>
                    <p>
                      {preview.body.month} · {preview.body.entries.length} {t(...remoteText.handover.lines)} ·{' '}
                      {money(preview.body.debit)} · SHA-256 {preview.digest.slice(0, 12)}…
                    </p>
                    <Grid
                      labels={[t(...remoteText.analysis.accountLabel), t(...remoteText.books.dimension), t(...remoteText.analysis.debit), t(...remoteText.analysis.credit)]}
                      rows={preview.body.entries.map((e) => [e.code, e.aux, money(e.debit), money(e.credit)])}
                      empty={t(...remoteText.handover.noBalances)}
                    />
                    <Button
                      onClick={async () => {
                        if (
                          preview.body &&
                          (await run({ type: 'opening', entries: preview.body.entries, activate: false }))
                        )
                          go('opening')
                      }}
                    >
                      {t(...remoteText.handover.saveOpeningForReview)}
                    </Button>
                  </>
                )}
              </>
            )}
          </section>
        </div>
        <TeamAccess {...p} />
      </div>
    </div>
  )
}
