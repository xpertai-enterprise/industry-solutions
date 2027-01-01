import { remoteText } from './remote.locale'
import { useState, useMemo, useRef } from 'react'
import {
  Button,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@xpert-ai/shadcn-ui'
import { Add01Icon, BankIcon, FileInputIcon } from '@hugeicons/core-free-icons'
import { accountEnd, bankingContext, bankReport, enabledOn } from '../domain/banking.js'
import { money, decimal } from '../domain/ledger.js'
import { monthEnd } from '../domain/book.js'
import type { FinanceProps } from './view-types'
import { Choose, tr } from './shared'
import { ActionDialog } from './vouchers.ui'
import { OpenAccount, ImportDialog, providerName, type AccountView, type BankSubmit, type Base } from './banking-forms'
import { useQuote, nativeMoney } from './banking-fx'
import { enteredAmount } from './banking-import'
import { Matching, DailyReport, SignedReports } from './banking-reports'

type Tab = 'accounts' | 'statements' | 'match' | 'daily' | 'signs'
export function Banking(p: FinanceProps) {
  const t = tr(p.locale)
  const ctx = useMemo(() => bankingContext(p.book, p.period), [p.book, p.period])
  const [selected, set] = useState(p.focus ?? '')
  const account = ctx.accounts.find((a) => a.id === selected) ?? ctx.active[0] ?? ctx.accounts[0]
  const [tab, go] = useState<Tab>(() => (!account || ctx.mapped.some((m) => !m.balanced) ? 'accounts' : 'match'))
  const [modal, open] = useState<'open' | 'import'>()
  const [busy, setBusy] = useState(false)
  const guard = useRef(false)
  const writable =
    (!p.book.team?.as || p.book.team.as === 'cashier') &&
    p.book.active &&
    p.period.status === 'open' &&
    !p.period.vouchers.some((v) => v.kind === 'closing')
  const send: BankSubmit = async (op) => {
    if (!writable || guard.current) return false
    guard.current = true
    setBusy(true)
    try {
      const ok = await p.run({ type: 'banking', op })
      if (ok) {
        open(undefined)
        if (op.kind === 'open') {
          set('B' + (ctx.state.accounts.length + 1))
          go('accounts')
        } else if (op.kind === 'import') go('statements')
        else if (op.kind === 'sign') go('signs')
      }
      return ok
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  const base: Base = { ctx, p, send, busy, writable }
  const view: AccountView = { ...base, account, writable: writable && !!account && ctx.active.includes(account) }
  const report = account && bankReport(ctx, account, accountEnd(account, p.period))
  const tabs: [Tab, string][] = [
    ['accounts', t(...remoteText.banking.accounts)],
    ['statements', t(...remoteText.banking.statements)],
    ['match', t(...remoteText.banking.matchItems)],
    ['daily', t(...remoteText.banking.reconciliation)],
    ['signs', t(...remoteText.banking.signatures)]
  ]
  return (
    <section className="bn-page space-y-3">
      <div className="bn-bar">
        {account && (
          <Choose
            label={t(...remoteText.banking.selectAccount)}
            icon={<Icon icon={BankIcon} />}
            value={account.id}
            change={set}
            cls="max-w-full"
            choices={ctx.accounts.map((a) => [
              a.id,
              a.name + ' · ' + a.code + (a.end ? t(...remoteText.banking.inactiveSuffix) : '')
            ])}
          />
        )}
        {account && (
          <span className="bn-hint">
            {account.currency} ·{' '}
            {account.type === 'bank' ? account.bank + ' ••' + account.tail : t(...remoteText.banking.forms.cashBox)}
          </span>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {writable && (
            <Button size="sm" variant={account ? 'outline' : 'default'} onClick={() => open('open')}>
              <Icon icon={Add01Icon} />
              {t(...remoteText.banking.forms.newAccount)}
            </Button>
          )}
          {writable && account && !account.end && (
            <Button size="sm" onClick={() => open('import')}>
              <Icon icon={FileInputIcon} />
              {t(...remoteText.banking.forms.importStatement)}
            </Button>
          )}
        </div>
      </div>
      {!writable && (
        <p className="bn-hint">
          {t(...remoteText.banking.changesRequireAnActiveOpenPeriodBeforeClosingEntries)}
        </p>
      )}
      {!account ? (
        <div className="fn-surface bn-empty">
          <Icon icon={BankIcon} className="size-8 text-primary" />
          <h2>{t(...remoteText.banking.setUpAReconciliationAccount)}</h2>
          <p className="bn-hint">
            {t(
              ...remoteText.banking.aGlCodeCanCoverSeveralAccountsAssignOpeningBalancesAndPostedEntriesThenImportAStatementToReconcile
            )}
          </p>
          <p className="bn-hint">
            {t(...remoteText.banking.useFictionalDataOnlyNoBankConnection)}
          </p>
        </div>
      ) : (
        <>
          <dl className="bn-stats fn-card">
            {[
              [t(...remoteText.banking.allocatedGl), nativeMoney(account.currency, report.snapshot.ledger)],
              [t(...remoteText.banking.statementBalance), nativeMoney(account.currency, report.snapshot.balance)],
              [t(...remoteText.banking.openBankItems), report.bankOpen.length],
              [t(...remoteText.banking.openGlItems), report.ledgerOpen.length],
              [t(...remoteText.banking.accountUnassigned), report.scope.unassigned.length],
              [t(...remoteText.banking.monthEndSignOff), report.signed ? t(...remoteText.banking.reports.signed) : t(...remoteText.banking.reports.pending)]
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="bn-tabs">
            {tabs.map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={id === tab}
                size="sm"
                variant={id === tab ? 'secondary' : 'ghost'}
                onClick={() => go(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          {!!report.stale.length && (
            <p role="alert" className="bn-warning">
              {t(
                ...remoteText.banking.aVoucherWasCorrectedUndoStaleMatchesAndReassignItsReplacement
              )}
            </p>
          )}
          <div key={account.id + ':' + p.book.revision} className="space-y-3">
            {tab === 'accounts' && <Accounts {...view} select={set} />}
            {tab === 'statements' && <Statements {...view} />}
            {tab === 'match' && <Matching {...view} />}
            {tab === 'daily' && <DailyReport {...view} />}
            {tab === 'signs' && <SignedReports {...view} />}
          </div>
        </>
      )}
      {modal === 'open' && <OpenAccount {...base} close={() => open(undefined)} />}
      {modal === 'import' && account && <ImportDialog {...view} close={() => open(undefined)} />}
    </section>
  )
}
function Accounts({ p, ctx, account, send, busy, writable, select }: AccountView & { select: (id: string) => void }) {
  const t = tr(p.locale)
  const scope = ctx.mapped.find((m) => m.code === account.code)!
  const [picked, choose] = useState<string[]>([])
  const [modal, setModal] = useState<'opening' | 'retire' | 'resume'>()
  const [opening, adjust] = useState(decimal(account.opening))
  const [date, stop] = useState(monthEnd(p.period.id))
  const [target, to] = useState(account.id)
  const eligible = ctx.active.filter((a) => a.code === account.code && !a.end)
  const dest = eligible.find((a) => a.id === target)
  const [units, writeUnits] = useState('')
  const fx = useQuote(p, dest?.currency ?? 'CNY', enteredAmount(units))
  const startFx = useQuote(p, account.currency, enteredAmount(opening), account.fx)
  const assigned = ctx.ledger.filter((l) => l.code === account.code && l.date.startsWith(p.period.id + '-'))
  const movable = assigned.filter(
    (l) =>
      dest &&
      !ctx.active.find((a) => a.id === l.accountId)?.end &&
      enabledOn(dest, l.date) &&
      (l.accountId !== dest.id || dest.currency !== 'CNY') &&
      !l.originId &&
      !ctx.matches.some((m) => m.ledgerId === l.id)
  )
  const unassigned = movable.filter((l) => !l.accountId)
  return (
    <>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t(...remoteText.banking.accountRegister)}</h2>
          <span>
            {account.code} · {t(...remoteText.banking.allocated)} {money(scope.allocated)} / {t(...remoteText.banking.glTotal)}{' '}
            {money(scope.closing)}
          </span>
        </div>
        <div className="bn-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  t(...remoteText.banking.account),
                  t(...remoteText.banking.glCode),
                  t(...remoteText.banking.bank),
                  t(...remoteText.banking.startEnd),
                  t(...remoteText.banking.initialOpening),
                  t(...remoteText.banking.closing),
                  t(...remoteText.banking.forms.status)
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ctx.accounts.map((a) => {
                const report = bankReport(ctx, a, accountEnd(a, p.period))
                return (
                  <TableRow key={a.id} data-selected={a.id === account.id}>
                    <TableCell>
                      <Button type="button" variant="link" size="sm" className="bn-link h-auto p-0" onClick={() => select(a.id)}>
                        {a.name}
                      </Button>
                    </TableCell>
                    <TableCell>{a.code}</TableCell>
                    <TableCell>{a.type === 'bank' ? a.bank + ' ••' + a.tail : t(...remoteText.banking.forms.cashBox)}</TableCell>
                    <TableCell>
                      {a.start} / {a.end || '—'}
                    </TableCell>
                    <TableCell>{nativeMoney(a.currency, a.opening)}</TableCell>
                    <TableCell>{nativeMoney(a.currency, report.snapshot.ledger)}</TableCell>
                    <TableCell>
                      {a.end ? t(...remoteText.banking.inactive) : report.signed ? t(...remoteText.banking.reports.signed) : t(...remoteText.banking.review)}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        <div className="bn-bar p-3">
          <span className="bn-hint">
            {account.name} · {t(...remoteText.banking.unallocatedOpening)} {money(scope.difference)}
          </span>
          {writable && account.end && (
            <Button className="ml-auto" variant="outline" size="sm" onClick={() => setModal('resume')}>
              {t(...remoteText.banking.cancelRetirement)}
            </Button>
          )}
          {writable && !account.end && (
            <div className="ml-auto flex flex-wrap gap-2">
              {scope.first === p.period.id && account.start.endsWith('-01') && (
                <Button size="sm" variant="outline" onClick={() => setModal('opening')}>
                  {t(...remoteText.banking.editOpeningAllocation)}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setModal('retire')}>
                {t(...remoteText.banking.retireAccount)}
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t(...remoteText.banking.assignPostedLines)}</h2>
          <span>
            {scope.unassigned.length} {t(...remoteText.banking.entriesUnassigned)}
          </span>
        </div>
        <div className="bn-bar px-3 pb-3">
          {writable &&
          p.book.active &&
          p.period.status === 'open' &&
          eligible.length > 0 &&
          !p.period.vouchers.some((v) => v.kind === 'closing') ? (
            <>
              <Choose
                label={t(...remoteText.banking.assignTo)}
                value={dest?.id ?? ''}
                choices={eligible.map((a) => [a.id, a.name])}
                change={(v) => {
                  to(v)
                  choose([])
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!unassigned.length}
                onClick={() => choose(unassigned.slice(0, 500).map((l) => l.id))}
              >
                {t(...remoteText.banking.selectUnassigned)}
              </Button>
              <Button
                size="sm"
                disabled={
                  busy ||
                  !picked.length ||
                  !dest ||
                  picked.length > 500 ||
                  (dest.currency !== 'CNY' &&
                    (picked.length !== 1 || !fx.base || fx.base !== ctx.byLedger.get(picked[0])?.base))
                }
                onClick={() =>
                  send({
                    kind: 'assign',
                    accountId: target,
                    ledgerIds: picked,
                    fx: fx.fx ? { ...fx.fx, units: enteredAmount(units) ?? 0 } : undefined
                  })
                }
              >
                {t(...remoteText.banking.assignSelected)} ({picked.length})
              </Button>
              {dest && dest.currency !== 'CNY' && (
                <div className="bn-form w-full">
                  <Label className="fn-label">
                    {t(...remoteText.banking.selectOneLineSignedAmount)} ({dest.currency})
                    <Input value={units} onChange={(e) => writeUnits(e.target.value)} />
                  </Label>
                  {fx.fields}
                </div>
              )}
            </>
          ) : null}
          <p className="bn-hint">
            {t(
              ...remoteText.banking.assignmentsDoNotChangePostingsUndoMatchesBeforeReassigningBankGeneratedVouchersRetainTheirSourceAccount
            )}
          </p>
        </div>
        <div className="bn-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  t(...remoteText.banking.select),
                  t(...remoteText.analysis.date),
                  t(...remoteText.banking.reports.voucher),
                  t(...remoteText.analysis.summary),
                  t(...remoteText.banking.forms.amount),
                  t(...remoteText.banking.assignedAccount)
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {assigned.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    {writable && movable.includes(l) && (
                      <Checkbox
                        aria-label={t(...remoteText.banking.selectLine) + l.id}
                        checked={picked.includes(l.id)}
                        onCheckedChange={(checked) =>
                          choose(checked === true ? [...picked, l.id] : picked.filter((k) => k !== l.id))
                        }
                      />
                    )}
                  </TableCell>
                  <TableCell>{l.date}</TableCell>
                  <TableCell>
                    <Button type="button" variant="link" size="sm" className="bn-link h-auto p-0" onClick={() => p.go('journal', l.voucherId)}>
                      {l.number}
                    </Button>
                  </TableCell>
                  <TableCell className="bn-wrap">{l.summary}</TableCell>
                  <TableCell>
                    {money(l.base)}{' '}
                    {l.fx && (
                      <small>
                        {' '}
                        · {decimal(l.amount)} × {l.fx.rate}
                      </small>
                    )}
                  </TableCell>
                  <TableCell>{ctx.accounts.find((a) => a.id === l.accountId)?.name ?? t(...remoteText.banking.unassigned)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {!assigned.length && (
          <p className="bn-hint p-3">{t(...remoteText.banking.noPostedCashLinesThisMonth)}</p>
        )}
      </div>
      {modal === 'opening' && (
        <ActionDialog
          title={t(...remoteText.banking.editOpeningAllocation)}
          detail={account.name}
          close={() => setModal(undefined)}
          cancel={t(...remoteText.app.cancel)}
          action={t(...remoteText.banking.saveAllocation)}
          disabled={busy || startFx.base === null}
          submit={() =>
            send({ kind: 'opening', accountId: account.id, opening: enteredAmount(opening) ?? 0, fx: startFx.fx })
          }
        >
          <Label className="fn-label">
            {t(...remoteText.banking.openingBalance)}
            <Input value={opening} onChange={(e) => adjust(e.target.value)} />
          </Label>
          {startFx.fields}
        </ActionDialog>
      )}
      {modal === 'resume' && (
        <ActionDialog
          title={t(...remoteText.banking.cancelRetirement)}
          detail={account.name + ' · ' + account.end}
          close={() => setModal(undefined)}
          cancel={t(...remoteText.app.cancel)}
          action={t(...remoteText.banking.reactivate)}
          disabled={busy}
          submit={() => send({ kind: 'resume', accountId: account.id })}
        />
      )}
      {modal === 'retire' && (
        <ActionDialog
          title={t(...remoteText.banking.retireAccount)}
          detail={t(
            ...remoteText.banking.zeroBalanceAndNoOutstandingItemsRequiredHistoryIsRetained
          )}
          close={() => setModal(undefined)}
          cancel={t(...remoteText.app.cancel)}
          action={t(...remoteText.banking.confirmRetirement)}
          disabled={busy || !date}
          submit={() => send({ kind: 'retire', accountId: account.id, date })}
        >
          <Label className="fn-label">
            {t(...remoteText.banking.endDate)}
            <Input
              type="date"
              min={p.period.id + '-01'}
              max={monthEnd(p.period.id)}
              value={date}
              onChange={(e) => stop(e.target.value)}
            />
          </Label>
        </ActionDialog>
      )}
    </>
  )
}
function Statements({ ctx, p, account, send, writable, busy }: AccountView) {
  const t = tr(p.locale)
  const [item, edit] = useState(''),
    [category, setCategory] = useState('')
  const [row, exclude] = useState(''),
    [reason, write] = useState('')
  const batches = ctx.batches.filter((b) => b.accountId === account.id && b.period === p.period.id)
  const types = {
    normal: t(...remoteText.banking.normal),
    fee: t(...remoteText.banking.fee),
    refund: t(...remoteText.banking.refund),
    reversal: t(...remoteText.banking.reversal)
  }
  return (
    <>
      <div className="bn-bar">
        <p className="bn-hint">
          {t(
            ...remoteText.banking.reconcileInAccountCurrencyReviewAndExcludeRowsWithMismatchedCurrencies
          )}
        </p>
        {writable && !p.book.team?.as && (
          <Button className="ml-auto" variant="outline" size="sm" onClick={() => p.go('documents', 'bank')}>
            {t(...remoteText.banking.bankDrafts)}
          </Button>
        )}
      </div>
      {batches.length === 0 && (
        <p className="fn-surface bn-hint">{t(...remoteText.banking.importAStatementToBegin)}</p>
      )}
      {batches
        .slice()
        .reverse()
        .map((b) => (
          <div key={b.id} className="fn-card">
            <div className="bn-title">
              <h2>
                {b.id} · {b.file}
              </h2>
              <span>
                {providerName(b.provider, p)} · {b.rows.length} {t(...remoteText.banking.rows)}
              </span>
            </div>
            {b.mapping && (
              <Collapsible className="bn-details mx-3 mb-3">
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost" className="h-auto w-full justify-start rounded-none p-0 text-left">
                    {t(...remoteText.banking.sourceMapping)}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                {Object.entries(b.mapping)
                  .map(([k, v]) => k + ' ← ' + v)
                  .join(' · ')}
                </CollapsibleContent>
              </Collapsible>
            )}
            <div className="bn-scroll">
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      t(...remoteText.banking.forms.row),
                      t(...remoteText.analysis.date),
                      t(...remoteText.banking.forms.reference),
                      t(...remoteText.banking.type),
                      t(...remoteText.banking.summaryCategory),
                      t(...remoteText.banking.forms.amount),
                      t(...remoteText.banking.forms.status),
                      t(...remoteText.banking.actions)
                    ].map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {b.rows.map((l) => {
                    const used = ctx.matches.filter((m) => m.bankId === l.id).reduce((s, m) => s + m.amount, 0)
                    const valid = ctx.byBank.get(l.id)
                    const canExclude = writable && !l.duplicateOf && !l.excluded && !used && !ctx.owned.has(l.id)
                    return (
                      <TableRow key={l.id}>
                        <TableCell>{l.row}</TableCell>
                        <TableCell>{l.date}</TableCell>
                        <TableCell>{l.transaction}</TableCell>
                        <TableCell>{types[l.kind]}</TableCell>
                        <TableCell className="bn-wrap">
                          {[l.summary, valid?.category ?? l.category].filter(Boolean).join(' · ') || '—'}
                        </TableCell>
                        <TableCell>
                          {l.currency} {decimal(l.amount)}
                          {l.fx && valid && (
                            <small>
                              {' '}
                              × {l.fx.rate} · {l.fx.source} · {money(valid.base)}
                            </small>
                          )}
                        </TableCell>
                        <TableCell className="bn-wrap">
                          {l.duplicateOf
                            ? t(...remoteText.banking.forms.duplicate) + l.duplicateOf
                            : l.excluded
                              ? t(...remoteText.banking.excluded) + l.excluded
                              : l.currency !== account.currency
                                ? t(...remoteText.banking.pendingFx)
                                : used === Math.abs(l.amount)
                                  ? t(...remoteText.banking.reports.matched)
                                  : used
                                    ? t(...remoteText.banking.partial)
                                    : ctx.owned.has(l.id)
                                      ? t(...remoteText.banking.drafted)
                                      : t(...remoteText.banking.unmatched)}
                        </TableCell>
                        <TableCell>
                          {writable && valid && (
                            <Button
                              type="button"
                              variant="link"
                              size="sm"
                              className="bn-link mr-2 h-auto p-0"
                              onClick={() => {
                                edit(l.id)
                                setCategory(valid.category ?? '')
                              }}
                            >
                              {t(...remoteText.banking.changeCategory)}
                            </Button>
                          )}
                          {canExclude && (
                            <Button type="button" variant="link" size="sm" className="bn-link h-auto p-0" onClick={() => exclude(l.id)}>
                              {t(...remoteText.banking.exclude)}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        ))}
      {item && (
        <ActionDialog
          title={t(...remoteText.banking.editCashflowCategory)}
          detail={item}
          action={t(...remoteText.banking.saveCategory)}
          cancel={t(...remoteText.app.cancel)}
          close={() => edit('')}
          disabled={busy || !category.trim()}
          submit={() => send({ kind: 'category', accountId: account.id, bankId: item, category })}
        >
          <Label className="fn-label">
            {t(...remoteText.banking.category)}
            <Input maxLength={80} value={category} onChange={(e) => setCategory(e.target.value)} />
          </Label>
        </ActionDialog>
      )}
      {row && (
        <ActionDialog
          title={t(...remoteText.banking.excludeRow)}
          detail={
            row +
            ' · ' +
            t(
              ...remoteText.banking.theSourceAndReasonAreRetainedExcludedRowsHaveNoImpactOnBalances
            )
          }
          cancel={t(...remoteText.app.cancel)}
          close={() => exclude('')}
          action={t(...remoteText.banking.confirmExclusion)}
          disabled={busy || !reason.trim()}
          submit={() => send({ kind: 'exclude', accountId: account.id, bankId: row, reason })}
        >
          <Label className="fn-label">
            {t(...remoteText.banking.reason)}
            <Input value={reason} maxLength={240} onChange={(e) => write(e.target.value)} />
          </Label>
        </ActionDialog>
      )}
    </>
  )
}
