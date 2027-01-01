import { remoteText } from './remote.locale'
import { useState } from 'react'
import {
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn
} from '@xpert-ai/shadcn-ui'
import { balances, money } from '../domain/ledger.js'
import {
  activeRows,
  assetCard,
  invoiceEvidence,
  invoiceEstimate,
  billState,
  supplementalValue,
  refKey,
  settlementLimit,
  payrollBasis,
  recordStatus,
  related,
  stockBalance,
  voucherOf,
  type Group,
  type SubledgerRecord
} from '../domain/subledger.js'
import { Choose, Confirm } from './shared'
import { Preview } from './vouchers.ui'
import { RecordEditor } from './subledger.editor'
import { actionOf, actions, groups, labels, nextActions, type Action } from './subledger.model'
import type { FinanceProps } from './view-types'

type RecordType = SubledgerRecord
const effective = (p: FinanceProps, r: RecordType) => ['posted', 'linked'].includes(recordStatus(p.book, r))
function Metrics({ p, group, rows }: { p: FinanceProps; group: Group; rows: RecordType[] }) {
  const { t } = labels(p)
  const done = rows.filter((r) => effective(p, r))
  const current = done.filter((r) => r.period === p.period.id)
  const bal = balances(p.book, p.period)
  const gl = (code: string) => bal.find((x) => x.account.code === code)?.closing ?? 0
  const cards = done
    .filter((r) => r.event.kind === 'asset')
    .map((r) => assetCard(done, r))
    .filter((x) => !x.retired)
  const wage = current.find((x) => x.event.kind === 'payroll')
  const paid = current.filter((x) => x.event.kind === 'pay').reduce((a, b) => a + b.amount, 0)
  const estimate = invoiceEstimate(p.book, p.period)
  const inventory = done.reduce((a, b) => a + (b.stock?.value ?? 0), 0)
  const held = done
    .filter((r) => r.event.kind === 'bill')
    .map((r) => billState(done, r))
    .filter((x) => x.held > 0)
  const billAmount = held.reduce((s, r) => s + r.held, 0)
  const info: Record<Group, [string, string][]> = {
    invoice: [
      [t(...remoteText.subledger.outputVat), money(estimate.sale)],
      [t(...remoteText.subledger.inputVat), money(estimate.purchase)],
      [t(...remoteText.subledger.netOnInvoices), money(estimate.difference)]
    ],
    payroll: [
      [t(...remoteText.subledger.currentGross), money(wage?.amount ?? 0)],
      [t(...remoteText.subledger.paymentsPosted), money(paid)],
      [t(...remoteText.subledger.glPayrollPayable), money(-gl('2211'))]
    ],
    asset: [
      [t(...remoteText.subledger.activeCards), String(cards.length)],
      [t(...remoteText.subledger.netBookValue), money(cards.reduce((s, x) => s + x.net, 0))],
      [t(...remoteText.subledger.netGlAssets), money(gl('1601') + gl('1602') + gl('1701') + gl('1702'))]
    ],
    stock: [
      [t(...remoteText.subledger.unitsOnHand), String(done.reduce((a, b) => a + (b.stock?.quantity ?? 0), 0))],
      [t(...remoteText.subledger.inventoryCost), money(inventory)],
      [t(...remoteText.subledger.differenceVs1405), money(gl('1405') - inventory)]
    ],
    bill: [
      [t(...remoteText.subledger.billsHeld), String(held.length)],
      [t(...remoteText.subledger.heldFaceValue), money(billAmount)],
      [t(...remoteText.subledger.differenceVs1121), money(gl('1121') - billAmount)]
    ]
  }
  const pending = rows.filter((x) => x.period === p.period.id && !effective(p, x)).length
  return (
    <div className="sl-metrics">
      {[...info[group], [t(...remoteText.subledger.openThisMonth), String(pending)]].map(([k, v], i) => (
        <div key={k}>
          <p className="text-muted-foreground text-xs mb-1">{k}</p>
          <b className={cn('tabular-nums font-semibold', i === 3 && pending && 'text-amber-700')}>{v}</b>
        </div>
      ))}
    </div>
  )
}

function Facts({ p, row, rows }: { p: FinanceProps; row: RecordType; rows: RecordType[] }) {
  const { t, action } = labels(p)
  const e = row.event
  const posted = rows.filter((x) => effective(p, x))
  const facts: [string, string][] = []
  const add = (name: string, val: string | number) => facts.push([name, String(val)])
  const price = (name: string, val: number) => add(name, money(val))
  if ('party' in e) add(t(...remoteText.subledger.party), e.party)
  if ('parent' in e) add(t(...remoteText.subledger.sourceDocument), rows.find((r) => r.id === e.parent)?.ref ?? '—')
  if (e.kind === 'settle' && e.also) {
    for (const part of [{ parent: e.parent, amount: e.amount }, ...e.also])
      price(rows.find((x) => x.id === part.parent)?.ref ?? part.parent, part.amount)
  }
  if (e.kind === 'credit') price(t(...remoteText.subledger.model.taxCredit), e.tax)
  if (e.kind === 'invoice' || e.kind === 'supplement') {
    add(
      t(...remoteText.subledger.direction),
      (
        e.kind === 'invoice'
          ? e.route === 'sale'
          : row.invoiceSide === 'sale' ||
            (!row.invoiceSide && voucherOf(p.book, row)?.entries.some((x) => x.code === '1122' && x.debit))
      )
        ? t(...remoteText.subledger.output)
        : t(...remoteText.subledger.input)
    )
    const proof = invoiceEvidence(p.book, row)
    const status = {
      missing: t(...remoteText.subledger.noOriginal),
      pending: t(...remoteText.subledger.pendingReview),
      approved: t(...remoteText.subledger.reviewed),
      amount: t(...remoteText.subledger.amountMismatch),
      rejected: t(...remoteText.migration.returned),
      restricted: t(...remoteText.subledger.restricted)
    }
    add(
      t(...remoteText.subledger.matchingOriginal),
      p.book.team?.as ? status.restricted : [proof.current?.id, status[proof.status]].filter(Boolean).join(' · ')
    )
    if (e.kind === 'supplement')
      price(t(...remoteText.subledger.netAttached), row.amount - related(posted, row.id).reduce((s, x) => s + x.amount, 0))
    price(t(...remoteText.subledger.beforeTax), e.amount - e.tax)
    price(t(...remoteText.subledger.model.tax), e.tax)
    add(t(...remoteText.banking.forms.source), e.format === 'manual' ? t(...remoteText.subledger.manual) : e.format.toUpperCase())
    add(t(...remoteText.subledger.internalCheck), t(...remoteText.subledger.amountAndNumberChecked))
    add(t(...remoteText.subledger.externalCheck), t(...remoteText.subledger.notVerified))
    add(t(...remoteText.subledger.taxPurpose), t(...remoteText.subledger.unconfirmed))
  }
  if (e.kind === 'payroll') {
    const { gross, net } = payrollBasis(e)
    add(t(...remoteText.subledger.model.headcount), e.people)
    price(t(...remoteText.subledger.model.basePay), e.base)
    price(t(...remoteText.subledger.model.bonus), e.bonus)
    price(t(...remoteText.subledger.model.absence), e.leave)
    price(t(...remoteText.subledger.grossPay), gross)
    price(t(...remoteText.subledger.insuranceAndFund), e.insurance + e.housing)
    price(t(...remoteText.subledger.taxWithheld), e.withheld)
    price(t(...remoteText.subledger.netPay), net)
    price(
      t(...remoteText.subledger.bankPaymentPosted),
      related(posted, row.id).reduce((s, x) => s + x.amount, 0)
    )
  }
  if (e.kind === 'asset') {
    const card = assetCard(posted, row)
    add(t(...remoteText.subledger.asset), e.name)
    add(t(...remoteText.subledger.assignedTo), card.department)
    add(t(...remoteText.subledger.category), card.intangible ? t(...remoteText.subledger.intangible) : t(...remoteText.subledger.editor.fixedAsset))
    add(t(...remoteText.subledger.currentPlanMonths), card.months + ' / ' + card.term)
    price(t(...remoteText.subledger.model.residual), card.residual)
    price(card.intangible ? t(...remoteText.subledger.amortized) : t(...remoteText.subledger.depreciated), card.charged)
    if (!card.retired && effective(p, row)) price(t(...remoteText.subledger.dueThisMonth), card.charge(p.period.id))
    price(card.retired ? t(...remoteText.subledger.valueAtRetirement) : t(...remoteText.subledger.netBookValue), card.net)
  }
  if ('reason' in e) add(t(...remoteText.analysis.basis), e.reason)
  if (e.kind === 'change') {
    add(t(...remoteText.subledger.revisedMonths), e.months)
    price(t(...remoteText.subledger.model.newResidual), e.residual)
  }
  if (e.kind === 'count') {
    add(t(...remoteText.subledger.beforeCount), e.counted - (row.stock?.quantity ?? 0))
    add(t(...remoteText.subledger.counted), e.counted)
  }
  if (e.kind === 'sale' || e.kind === 'receipt') {
    const all = activeRows(p.book, p.period).filter((x) => effective(p, x))
    const attached = row.voucherId ? supplementalValue(all, row.voucherId) : 0
    const returned = related(posted, row.id).filter((x) => x.event.kind === 'return')
    add(
      t(...remoteText.subledger.returnedUnits),
      returned.reduce((s, r) => s + (r.event.kind === 'return' ? r.event.qty : 0), 0)
    )
    price(t(...remoteText.subledger.netInvoiced), attached)
    if (effective(p, row))
      price(t(...remoteText.subledger.availableForInvoice), row.amount - returned.reduce((s, r) => s + r.amount, 0) - attached)
  }
  if (e.kind === 'receipt') {
    const qty = posted.reduce(
      (s, x) =>
        s +
        (x.event.kind === 'receipt' &&
        refKey(x.event.order) === refKey(e.order) &&
        refKey(x.event.sku) === refKey(e.sku)
          ? x.event.qty
          : 0),
      0
    )
    add(t(...remoteText.subledger.model.purchaseOrder), e.order)
    add(t(...remoteText.subledger.receivedOrdered), qty + ' / ' + e.ordered)
  }
  if (row.stock) {
    const b = stockBalance(posted, row.stock.sku, row.stock.warehouse)
    add(t(...remoteText.subledger.skuAndWarehouse), row.stock.sku + ' · ' + row.stock.warehouse)
    add(t(...remoteText.subledger.unitsMoved), row.stock.quantity)
    price(t(...remoteText.subledger.costMovement), row.stock.value)
    add(t(...remoteText.subledger.postedInventory), b.quantity + ' · ' + money(b.value))
  }
  if (e.kind === 'bill') {
    add(t(...remoteText.subledger.model.maturity), e.due)
    const state = billState(posted, row)
    const next = related(posted, row.id).at(-1)
    if (effective(p, row)) {
      price(t(...remoteText.subledger.remainingFace), state.held)
      price(t(...remoteText.subledger.collected), state.redeemed)
      price(t(...remoteText.subledger.claimOutstanding), state.claim)
      price(t(...remoteText.subledger.recovered), state.recovered)
    }
    add(
      t(...remoteText.subledger.disposition),
      next
        ? state.held
          ? t(...remoteText.subledger.partiallyCollected)
          : state.claim
            ? t(...remoteText.subledger.claimPending)
            : action[actionOf(next.event)]
        : effective(p, row)
          ? t(...remoteText.subledger.heldNoCash)
          : t(...remoteText.subledger.awaitingPosting)
    )
  }
  if (e.kind === 'discount') price(t(...remoteText.subledger.discountFee), e.fee)
  if (e.kind === 'endorse') add(t(...remoteText.subledger.endorsee), e.supplier)
  if (e.kind === 'transfer') add(t(...remoteText.subledger.newDepartment), e.department)
  if (effective(p, row) && ['asset', 'invoice', 'receipt', 'sale'].includes(e.kind))
    price(t(...remoteText.subledger.openOnThisDocument), settlementLimit(p.book, p.period, posted, row))
  return (
    <dl className="sl-facts">
      {facts.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Subledger(p: FinanceProps) {
  const { book, period, locale, go, run } = p
  const text = labels(p),
    { t } = text
  const available = groups.filter((g) => g !== 'payroll' || !book.team?.as || book.team.rights?.payroll === 'all')
  const [group, setGroup] = useState<Group>(available.find((g) => g === p.focus) ?? 'invoice')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [selected, setSelected] = useState('')
  const [edit, setEdit] = useState<{ kind: Action; root?: RecordType }>()
  const [confirm, setConfirm] = useState<{ kind: 'draft' | 'void'; id: string }>()
  const [busy, setBusy] = useState(false)
  const open = book.active && period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const missingBill = group === 'bill' && !book.accounts.some((a) => a.code === '1121')
  const active = activeRows(book, period)
  const rows = active.filter((r) => r.group === group)
  const risks =
    group === 'invoice' && !book.team?.as
      ? rows.filter(
          (r) => ['supplement', 'invoice'].includes(r.event.kind) && invoiceEvidence(book, r).status !== 'approved'
        )
      : []
  const list = (book.subledger?.rows ?? [])
    .filter((r) => {
      if (r.group !== group || r.period > period.id) return false
      if (scope === 'risk' && !risks.includes(r)) return false
      if (scope === 'void') return !!r.voidedBy
      if (r.voidedBy || (scope === 'current' && r.period !== period.id) || (scope === 'open' && effective(p, r)))
        return false
      const e = r.event
      return [
        r.ref,
        r.id,
        r.stock?.sku,
        r.stock?.warehouse,
        'party' in e && e.party,
        e.kind === 'asset' && e.name,
        text.action[actionOf(e)],
        voucherOf(book, r)?.number
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    })
    .reverse()
  const row = list.find((r) => r.id === selected) ?? list[0]
  const voucher = row && voucherOf(book, row)
  const status = row && recordStatus(book, row)
  const mayVoid =
    row &&
    open &&
    row.period === period.id &&
    !row.voidedBy &&
    !related(active, row.id).length &&
    (!row.draft || ['registered', 'draft', 'returned'].includes(status))
  const clear = (id = '') => {
    setSelected(id)
    setScope('all')
    setQuery('')
  }
  const hints: Record<Group, string> = {
    invoice: t(
      ...remoteText.subledger.includesLinkedInvoicesAndCreditsInputEligibilityIsUnverifiedThisEstimateIsNotTaxDue
    ),
    payroll: t(
      ...remoteText.subledger.practiceTotalsOnlyNoPersonalDataEnterAggregateWithholdingAlreadyCalculated
    ),
    asset: t(
      ...remoteText.subledger.depreciateNextMonthOrAmortizeOnAcquisitionChangesApplyFromNextMonth
    ),
    stock: t(
      ...remoteText.subledger.movingWeightedAverageByWarehouseAndSkuUsePreTaxTotalsStockIncludesPostedMovementsOnly
    ),
    bill: t(
      ...remoteText.subledger.aBillReclassifiesReceivablesRecordBankProceedsOnlyOnCollectionOrNonRecourseDiscount
    )
  }
  const act = async () => {
    if (!confirm || busy) return
    setBusy(true)
    try {
      if (await run({ type: 'subledger', op: confirm })) clear(confirm.kind === 'draft' ? confirm.id : '')
    } finally {
      setBusy(false)
      setConfirm(undefined)
    }
  }
  return (
    <div className="sl-page space-y-3">
      <div className="sl-top rounded-xl border bg-card">
        <div className="sl-tabs" role="group" aria-label={t(...remoteText.subledger.subledgerCategories)}>
          {available.map((g) => (
            <Button
              key={g}
              variant="ghost"
              aria-pressed={group === g}
              onClick={() => {
                setGroup(g)
                clear()
              }}
            >
              {text.group[g]}
            </Button>
          ))}
        </div>
        <Metrics p={p} rows={rows} group={group} />
        <p className="px-4 pb-3 text-xs leading-5 text-muted-foreground">{hints[group]}</p>
      </div>
      {group === 'invoice' && !book.team?.as && (
        <div className="flex items-center flex-wrap gap-2 text-xs text-muted-foreground">
          <Button
            size="sm"
            variant="outline"
            aria-pressed={scope === 'risk'}
            onClick={() => {
              setQuery('')
              setScope(scope === 'risk' ? 'all' : 'risk')
            }}
          >
            {t(...remoteText.subledger.originalRisks) + ' (' + risks.length + ')'}
          </Button>
          <span>
            {t(
              ...remoteText.subledger.checkMissingPendingRejectedOrMismatchedOriginals
            )}
          </span>
          <Button variant="link" size="sm" onClick={() => go('documents')}>
            {t(...remoteText.subledger.documents)}
          </Button>
        </div>
      )}
      {group === 'asset' && ['1701', '1702'].some((code) => !book.accounts.some((x) => x.code === code)) && (
        <p className="text-xs text-muted-foreground">
          {t(
            ...remoteText.subledger.intangiblesRequireAccounts1701And1702
          )}
          <Button size="sm" variant="link" onClick={() => go('accounts')}>
            {t(...remoteText.subledger.openAccounts)}
          </Button>
        </p>
      )}
      {!open && (
        <div className="bg-muted border rounded-md px-3 py-2 text-sm">
          {t(
            ...remoteText.subledger.readOnlyRegisterInAnActivePeriodBeforeClosing
          )}
        </div>
      )}
      {missingBill && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-3 text-sm">
          {t(...remoteText.subledger.addAssetAccount1121NotesReceivableFirst)}
          <Button variant="outline" size="sm" onClick={() => go('accounts')}>
            {t(...remoteText.subledger.openAccounts)}
          </Button>
        </div>
      )}
      <div className="sl-actions">
        <Input
          aria-label={t(...remoteText.subledger.searchRecords)}
          className="h-9 min-w-0 flex-1"
          value={query}
          placeholder={t(...remoteText.subledger.documentPartySku)}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Choose
          label={t(...remoteText.subledger.view)}
          value={scope}
          change={setScope}
          choices={[
            ['all', t(...remoteText.subledger.throughPeriod)],
            ['current', t(...remoteText.subledger.thisPeriod)],
            ['open', t(...remoteText.subledger.open)],
            ...(group === 'invoice' && !book.team?.as
              ? [['risk', t(...remoteText.subledger.originalRisks)] as [string, string]]
              : []),
            ['void', t(...remoteText.subledger.model.voided)]
          ]}
        />
        <div className="flex gap-2 flex-wrap">
          {open &&
            !missingBill &&
            actions[group].map((kind, i) => (
              <Button key={kind} variant={i ? 'outline' : 'default'} onClick={() => setEdit({ kind })}>
                {text.action[kind]}
              </Button>
            ))}
        </div>
      </div>
      <div className="sl-grid">
        <section className="min-w-0 rounded-xl border bg-card overflow-hidden">
          <Table aria-label={text.group[group]} className="sl-records text-[13px] tabular-nums">
            <TableHeader>
              <TableRow>
                <TableHead>{t(...remoteText.subledger.date)}</TableHead>
                <TableHead>{t(...remoteText.subledger.referenceAction)}</TableHead>
                <TableHead className="text-right">{t(...remoteText.banking.forms.amount)}</TableHead>
                <TableHead>{t(...remoteText.subledger.status)}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((r) => {
                const s = recordStatus(book, r)
                return (
                  <TableRow
                    key={r.id}
                    data-state={r === row ? 'selected' : undefined}
                    className="cursor-pointer"
                    onClick={() => setSelected(r.id)}
                  >
                    <TableCell>{r.event.date}</TableCell>
                    <TableCell>
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto whitespace-normal p-0 text-left"
                        onClick={() => setSelected(r.id)}
                      >
                        {r.ref}
                      </Button>
                      <p className="mt-0.5 text-xs text-muted-foreground">{text.action[actionOf(r.event)]}</p>
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {r.event.kind === 'transfer' ? '—' : money(r.amount)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={s === 'mismatch' ? 'destructive' : effective(p, r) ? 'secondary' : 'outline'}>
                        {text.status[s]}
                      </Badge>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {!list.length && (
            <p className="px-3 py-12 text-center text-sm text-muted-foreground">
              {query || scope !== 'all'
                ? t(...remoteText.subledger.noMatchingRecords)
                : open && !missingBill
                  ? t(...remoteText.subledger.registerTheFirstTransactionAbove)
                  : t(...remoteText.subledger.noRecords)}
            </p>
          )}
          <div className="border-t px-4 py-2 text-muted-foreground text-xs">
            {t(...remoteText.subledger.records) +
              list.length +
              ' · ' +
              t(...remoteText.subledger.totalsUseOnlyPostedAndLinkedRecords)}
          </div>
        </section>
        <aside className="min-w-0 rounded-xl border bg-card px-4 py-3 space-y-3">
          <div className="flex gap-2 items-center justify-between">
            <h2 className="text-sm font-semibold">{t(...remoteText.subledger.reconciliation)}</h2>
            {row && <span className="text-muted-foreground text-xs">{row.id}</span>}
          </div>
          {!row ? (
            <p className="text-[13px] text-muted-foreground leading-6">
              {t(
                ...remoteText.subledger.reviewEachRecordAndGenerateADraftHereSubmitAndPostViaTheJournal
              )}
            </p>
          ) : (
            <>
              <div className="flex justify-between gap-2 text-sm break-all">
                <b>{row.ref}</b>
                <span className="shrink-0">{text.status[status]}</span>
              </div>
              <Facts p={p} row={row} rows={rows} />
              {row.draft && (
                <div className="rounded-md bg-muted/60 p-2.5 space-y-1">
                  <p className="font-medium text-xs">{row.draft.summary}</p>
                  <Preview context={p} entries={row.draft.entries} />
                </div>
              )}
              {voucher && !row.voidedBy && (
                <Button variant="outline" size="sm" className="w-full" onClick={() => go('journal', voucher.id)}>
                  {[t(...remoteText.close.openVoucher), voucher.number].filter(Boolean).join(' · ')}
                </Button>
              )}
              {!row.voidedBy &&
                effective(p, row) &&
                row.draft?.entries.some((entry) => ['1122', '2202'].includes(entry.code)) && (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto whitespace-normal p-0 text-left"
                    onClick={() => go('settlement')}
                  >
                    {t(...remoteText.subledger.reviewAllocationsInSettlements)}
                  </Button>
                )}
              {row.voidedBy ? (
                <p className="text-xs text-muted-foreground">{t(...remoteText.subledger.voidedBy) + row.voidedBy}</p>
              ) : (
                <>
                  {open && (
                    <div className="flex flex-wrap gap-2">
                      {status === 'registered' && (
                        <Button size="sm" onClick={() => setConfirm({ kind: 'draft', id: row.id })}>
                          {t(...remoteText.subledger.createDraft)}
                        </Button>
                      )}
                      {nextActions(p, row).map((kind) => (
                        <Button key={kind} size="sm" variant="outline" onClick={() => setEdit({ kind, root: row })}>
                          {kind === 'depreciate' && row.event.kind === 'asset' && row.event.category === 'intangible'
                            ? t(...remoteText.subledger.editor.amortize)
                            : text.action[kind]}
                        </Button>
                      ))}
                      {mayVoid && (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm({ kind: 'void', id: row.id })}>
                          {t(...remoteText.subledger.voidEntry)}
                        </Button>
                      )}
                    </div>
                  )}
                  {rows
                    .filter((x) => related([x], row.id).length > 0 || related([row], x.id).length > 0)
                    .map((r) => (
                      <Button
                        key={r.id}
                        variant="link"
                        size="sm"
                        className="h-auto whitespace-normal text-left p-0"
                        onClick={() => clear(r.id)}
                      >
                        {[r.ref, text.action[actionOf(r.event)], text.status[recordStatus(book, r)]].join(' · ')}
                      </Button>
                    ))}
                </>
              )}
            </>
          )}
        </aside>
      </div>
      {edit && (
        <RecordEditor
          p={p}
          kind={edit.kind}
          root={edit.root}
          close={() => setEdit(undefined)}
          saved={(id) => {
            setEdit(undefined)
            clear(id)
          }}
        />
      )}
      {confirm && (
        <Confirm
          locale={locale}
          close={() => setConfirm(undefined)}
          action={act}
          heading={confirm.kind === 'draft' ? t(...remoteText.subledger.createDraft) : t(...remoteText.subledger.voidRecord)}
          approve={confirm.kind === 'draft' ? t(...remoteText.subledger.create) : t(...remoteText.subledger.void)}
        >
          {row?.ref +
            ' · ' +
            (confirm.kind === 'draft'
              ? t(...remoteText.subledger.onlyADraftWillBeCreated)
              : t(
                  ...remoteText.subledger.removeTheUnsubmittedGeneratedDraftExistingLinkedOriginalsRemain
                ))}
        </Confirm>
      )}
    </div>
  )
}
